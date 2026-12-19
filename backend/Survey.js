const LOCK_HOURS = 8;
const COUNTED = ['drive_uploaded', 'spreadsheet_pending', 'completed'];
const FILE_KINDS = { original: 'ORIGINAL', geotagged: 'GEOTAGGED' };

function inScope_(user, projectId, role, object) {
  if (role !== 'petugas') return true;
  const s = Db.all('members').find(x => x.project_id === projectId && x.user_id === user.id).scope;
  return s.type === 'all' || s.values.indexOf(s.type === 'objects' ? object.key : object[s.type]) >= 0;
}

function objectState_(projectId, key) {
  return Db.get('object_states', hash_(projectId + '\n' + key));
}

/** Foto yang lokasinya belum valid tidak dihitung bila project mewajibkan GPS. */
function photoCounts_(project) {
  const n = {};
  Db.all('photos').forEach(p => {
    if (p.project_id !== project.id || COUNTED.indexOf(p.status) < 0 || (project.config.gps.required && !p.gps_valid)) return;
    const c = n[p.object_key] || (n[p.object_key] = {});
    c[p.requirement_id] = (c[p.requirement_id] || 0) + 1;
  });
  return n;
}

function missingPhotos_(project, counts) {
  return project.config.photos.filter(r => r.required && ((counts || {})[r.id] || 0) < r.min).map(r => r.name);
}

function objectView_(project, o, counts) {
  const s = objectState_(project.id, o.key) || {};
  const locker = s.locked_by && s.lock_until > now_() ? Db.get('users', s.locked_by) : null;
  return Object.assign({}, o, {
    sheet_status: o.status, status: s.status || 'belum', tag: s.tag || null, tag_values: s.tag_values || null,
    locked_by: locker ? { id: locker.id, name: locker.name } : null, completed_by: s.completed_by || null,
    counts: counts[o.key] || {}, missing: missingPhotos_(project, counts[o.key])
  });
}

function objectList_(user, d) {
  const { project, role } = requireProject_(user, d.projectId);
  const { objects, issues } = loadObjects_(project);
  const counts = photoCounts_(project);
  return {
    issues: role === 'admin' ? issues : null,
    objects: objects.filter(o => inScope_(user, project.id, role, o)).map(o => objectView_(project, o, counts))
  };
}

/** Objek dibaca ulang dari spreadsheet setiap kali, jadi hak akses dan ID selalu memakai data terbaru. */
function requireObject_(user, projectId, key, roles) {
  const { project, role } = requireProject_(user, projectId, roles);
  const object = loadObjects_(project).objects.find(o => o.key === key);
  if (!object || !inScope_(user, project.id, role, object)) fail_('NOT_FOUND', 'Objek tidak ditemukan di daftar tugas Anda.');
  return { project, role, object };
}

function requireActive_(project) {
  if (project.status !== 'aktif') fail_('INVALID', 'Project ini sedang tidak aktif.');
}

/** Mengunci objek untuk satu petugas. Harus dipanggil di dalam withLock_. */
function takeLock_(user, projectId, key) {
  const s = objectState_(projectId, key) || Db.insert('object_states', {
    id: hash_(projectId + '\n' + key), project_id: projectId, object_key: key, status: 'belum', written: {}
  });
  if (s.locked_by && s.locked_by !== user.id && s.lock_until > now_()) {
    fail_('LOCKED', 'Objek ini sedang dikerjakan ' + Db.get('users', s.locked_by).name + '.');
  }
  return Db.update('object_states', s.id, {
    locked_by: user.id, lock_until: new Date(Date.now() + LOCK_HOURS * 36e5).toISOString(),
    status: s.status === 'belum' ? 'proses' : s.status, updated_at: now_()
  });
}

function objectGet_(user, d) {
  const { project, object } = requireObject_(user, d.projectId, d.key);
  return Object.assign(objectView_(project, object, photoCounts_(project)), {
    photos: Db.filter('photos', p => p.project_id === project.id && p.object_key === object.key && p.status !== 'void')
  });
}

/** Menetapkan tag dan nomor urut. Idempoten: isian yang sama mengembalikan tag yang sudah ada. */
function tagAssign_(user, d) {
  const { project, object } = requireObject_(user, d.projectId, d.key, ['admin', 'petugas']);
  requireActive_(project);
  const cfg = project.config.tag;
  return withLock_(() => {
    if (!cfg.template) {
      takeLock_(user, project.id, object.key);
      return { tag: null, tag_values: {} };
    }
    const values = tagValues_(cfg, d.values, object);
    const s = takeLock_(user, project.id, object.key);
    if (s.tag && JSON.stringify(s.tag_values) === JSON.stringify(values)) return { tag: s.tag, tag_values: values };
    if (s.tag && Db.all('photos').some(p => p.project_id === project.id && p.object_key === object.key && p.status !== 'void')) {
      fail_('INVALID', 'Tag tidak bisa diubah karena objek ini sudah punya foto bertag ' + s.tag + '.');
    }
    const patch = { tag_values: values, updated_at: now_() };
    if (cfg.fields.some(f => f.type === 'sequence')) {
      const group = sequenceGroup_(cfg, values);
      const same = typeof s.seq === 'number' && s.seq_group === group;
      patch.seq = same ? s.seq : nextSequence_(project, group);
      patch.seq_group = group;
    }
    patch.tag = buildTag_(cfg, values, patch.seq);
    Db.update('object_states', s.id, patch);
    log_(user, project.id, 'tag ditetapkan', object.key + ' = ' + patch.tag);
    return { tag: patch.tag, tag_values: values };
  });
}

function objectUnlock_(user, d) {
  const { project, role } = requireProject_(user, d.projectId, ['admin', 'petugas']);
  const s = objectState_(project.id, d.key);
  if (!s || !s.locked_by) return true;
  if (s.locked_by !== user.id && role !== 'admin') fail_('FORBIDDEN', 'Hanya admin yang dapat melepas kunci petugas lain.');
  Db.update('object_states', s.id, { locked_by: null, lock_until: null });
  log_(user, project.id, 'kunci objek dilepas', d.key);
  return true;
}

function objectComplete_(user, d) {
  const { project, object } = requireObject_(user, d.projectId, d.key, ['admin', 'petugas']);
  requireActive_(project);
  withLock_(() => {
    const s = takeLock_(user, project.id, object.key);
    if (!project.config.photos.length) fail_('INVALID', 'Kategori foto project belum diatur.');
    const missing = missingPhotos_(project, photoCounts_(project)[object.key]);
    if (missing.length) fail_('INVALID', 'Foto wajib belum lengkap: ' + missing.join(', ') + '.');
    const waiting = Db.all('photos').some(p => p.project_id === project.id && p.object_key === object.key && ['completed', 'void'].indexOf(p.status) < 0);
    if (waiting) fail_('INVALID', 'Masih ada foto yang belum selesai disinkronkan.');
    const before = { status: s.status, completed_by: s.completed_by, completed_at: s.completed_at };
    Db.update('object_states', s.id, { status: 'selesai', completed_by: user.id, completed_at: now_() });
    try {
      writeObjectRow_(project, object.key);
    } catch (e) {
      Db.update('object_states', s.id, before);
      throw e;
    }
    Db.update('object_states', s.id, { locked_by: null, lock_until: null });
  });
  log_(user, project.id, 'objek selesai', object.key);
  return objectGet_(user, d);
}

function coords_(d) {
  const lat = Number(d.lat), lng = Number(d.lng);
  if (d.lat === null || d.lng === null || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) fail_('INVALID', 'Koordinat tidak valid.');
  return { lat, lng };
}

function geocode_(user, d) {
  const { lat, lng } = coords_(d);
  return { address: address_(lat, lng) };
}

// Satu-satunya tempat yang memanggil penyedia geocoding. Ganti isi fungsi ini untuk memakai penyedia lain.
function address_(lat, lng) {
  const cache = CacheService.getScriptCache();
  const key = 'geo:' + lat.toFixed(5) + ',' + lng.toFixed(5);
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const r = Maps.newGeocoder().setLanguage('id').reverseGeocode(lat, lng);
    const address = r.status === 'OK' && r.results.length ? r.results[0].formatted_address : '';
    if (address) cache.put(key, address, 21600);
    return address;
  } catch (e) {
    console.warn('Geocoder gagal: ' + e.message);
    return '';
  }
}

/** Mendaftarkan foto. ID dibuat di HP dan menjadi kunci idempotensi untuk seluruh proses unggah. */
function photoBegin_(user, d) {
  if (!/^[0-9a-f-]{36}$/.test(String(d.id))) fail_('INVALID', 'ID foto tidak valid.');
  if (Db.get('photos', d.id)) return ownPhoto_(user, d.id).photo;
  const { project, object } = requireObject_(user, d.projectId, d.key, ['admin', 'petugas']);
  requireActive_(project);
  const req = project.config.photos.find(r => r.id === d.requirementId);
  if (!req) fail_('INVALID', 'Kategori foto sudah tidak ada. Muat ulang project.');
  const source = oneOf_(d.source, 'Sumber foto', ['camera', 'gallery']);
  if (source === 'gallery' && !req.gallery) fail_('INVALID', 'Kategori "' + req.name + '" wajib difoto langsung dengan kamera.');
  const hasFix = d.lat !== null && d.lat !== undefined;
  const { lat, lng } = hasFix ? coords_(d) : { lat: null, lng: null };
  const accuracy = hasFix ? number_(d.accuracy, 'Akurasi GPS', 0, 1e7) : null;
  const max = project.config.gps.maxAccuracy;
  const gpsValid = hasFix && accuracy <= max;
  if (project.config.gps.required && !gpsValid) {
    fail_('INVALID', hasFix ? 'Akurasi GPS ' + Math.round(accuracy) + ' m melebihi batas ' + max + ' m.' : 'Lokasi GPS wajib ada untuk project ini.');
  }
  const address = hasFix ? address_(lat, lng) : '';
  return withLock_(() => {
    if (Db.get('photos', d.id)) return ownPhoto_(user, d.id).photo;
    const s = takeLock_(user, project.id, object.key);
    if (project.config.tag.template && !s.tag) fail_('INVALID', 'Tag objek belum ditetapkan.');
    const n = Db.all('photos').filter(p => p.project_id === project.id && p.object_key === object.key && p.requirement_id === req.id && p.status !== 'void').length;
    if (n >= req.max) fail_('INVALID', 'Kategori "' + req.name + '" sudah mencapai batas ' + req.max + ' foto.');
    return Db.insert('photos', {
      id: d.id, project_id: project.id, object_key: object.key, object_name: object.nama, desa: object.desa, kecamatan: object.kecamatan,
      requirement_id: req.id, requirement_name: req.name, user_id: user.id, user_name: user.name, tag: s.tag, lat, lng, accuracy,
      gps_valid: gpsValid, address, source, drive_mode: project.config.drive.mode, status: 'uploading', attempts: 0, created_at: now_(), updated_at: now_()
    });
  });
}

function ownPhoto_(user, id) {
  const photo = Db.get('photos', id);
  if (!photo) fail_('NOT_FOUND', 'Foto tidak ditemukan.');
  const { project, role } = requireProject_(user, photo.project_id, ['admin', 'petugas']);
  if (role !== 'admin' && photo.user_id !== user.id) fail_('NOT_FOUND', 'Foto tidak ditemukan.');
  if (photo.status === 'void') fail_('INVALID', 'Foto ini sudah dibatalkan.');
  return { photo, project };
}

function savePhotoFile_(photo, kind, file) {
  return withLock_(() => {
    const p = Db.update('photos', photo.id, { [kind + '_file_id']: file.getId(), [kind + '_url']: file.getUrl(), error: null, updated_at: now_() });
    const ready = p.status === 'uploading' && p.original_file_id && p.geotagged_file_id;
    return ready ? Db.update('photos', p.id, { status: 'drive_uploaded' }) : p;
  });
}

/** Mode Drive admin: file dikirim ke backend. File yang sudah tercatat tidak diunggah lagi. */
function photoFile_(user, d) {
  const { photo, project } = ownPhoto_(user, d.id);
  if (!has_(FILE_KINDS, d.kind)) fail_('INVALID', 'Jenis file tidak dikenal.');
  if (photo.drive_mode !== 'admin') fail_('INVALID', 'Foto ini memakai Drive petugas.');
  if (photo[d.kind + '_file_id']) return photo;
  const object = loadObjects_(project).objects.find(o => o.key === photo.object_key);
  if (!object) fail_('NOT_FOUND', 'Objek foto ini sudah tidak ada di spreadsheet.');
  let file;
  try {
    file = storeImage_(project, object, objectState_(project.id, object.key), photo, FILE_KINDS[d.kind], d.base64);
  } catch (e) {
    if (e.code) throw e;
    Db.update('photos', photo.id, { error: e.message, updated_at: now_() });
    const quota = /quota|storage|kuota|penyimpanan/i.test(e.message);
    fail_('DRIVE_ERROR', quota ? 'Kuota Google Drive habis. Hubungi administrator.' : 'Google Drive menolak file: ' + e.message);
  }
  return savePhotoFile_(photo, d.kind, file);
}

/** Mode Drive petugas: file diunggah dari HP. Backend memastikan file itu milik petugas dan benar-benar bisa dibuka. */
function photoExternal_(user, d) {
  const { photo } = ownPhoto_(user, d.id);
  if (photo.drive_mode !== 'petugas') fail_('INVALID', 'Foto ini memakai Drive admin.');
  Object.keys(FILE_KINDS).filter(kind => !photo[kind + '_file_id']).forEach(kind => {
    savePhotoFile_(photo, kind, externalFile_(user, d[kind + 'FileId']));
  });
  return Db.get('photos', photo.id);
}

function externalFile_(user, id) {
  let file, owner;
  try {
    file = DriveApp.getFileById(String(id));
    owner = file.getOwner();
  } catch (e) {
    fail_('NO_ACCESS', 'File di Drive petugas belum dapat dibuka oleh akun SUSTER. Periksa izin berbagi file.');
  }
  if (!owner || owner.getEmail().toLowerCase() !== user.email) fail_('FORBIDDEN', 'File bukan milik akun Google yang sedang login.');
  if (file.getMimeType().indexOf('image/') !== 0) fail_('INVALID', 'File harus berupa gambar.');
  return file;
}

/** Foto dibatalkan, bukan dihapus: file tetap ada di Drive dan baris log ditandai. */
function photoVoid_(user, d) {
  const { photo, project } = ownPhoto_(user, d.id);
  const recorded = COUNTED.indexOf(photo.status) >= 0;
  withLock_(() => {
    Db.update('photos', photo.id, { status: 'void', updated_at: now_() });
    const s = objectState_(project.id, photo.object_key);
    if (s.status === 'selesai' && missingPhotos_(project, photoCounts_(project)[photo.object_key]).length) {
      Db.update('object_states', s.id, { status: 'proses', completed_by: null, completed_at: null });
    }
    if (!recorded) return;
    try {
      writePhoto_(project, Db.get('photos', photo.id));
    } catch (e) {
      Db.update('photos', photo.id, { error: 'Pembatalan belum tercatat di spreadsheet: ' + e.message });
    }
  });
  log_(user, project.id, 'foto dibatalkan', photo.object_key + ' / ' + photo.requirement_name);
  return true;
}

/** Foto dikirim lewat backend, jadi file di Drive tidak perlu dibuka untuk umum. */
function photoImage_(user, d) {
  const photo = Db.get('photos', d.id);
  if (!photo) fail_('NOT_FOUND', 'Foto tidak ditemukan.');
  const { project, role } = requireProject_(user, photo.project_id);
  if (role === 'petugas' && photo.user_id !== user.id) requireObject_(user, project.id, photo.object_key);
  const id = photo[(d.kind === 'original' ? 'original' : 'geotagged') + '_file_id'];
  if (!id) fail_('NOT_FOUND', 'File belum diunggah.');
  let file;
  try { file = DriveApp.getFileById(id); } catch (e) { fail_('NO_ACCESS', 'File tidak dapat dibuka di Google Drive.'); }
  return dataUrl_((d.thumb && file.getThumbnail()) || file.getBlob());
}

/** Rencana unggah untuk mode Drive petugas: folder, nama file, dan akun yang diberi akses lihat. */
function drivePlan_(user, d) {
  const { photo, project } = ownPhoto_(user, d.id);
  const object = loadObjects_(project).objects.find(o => o.key === photo.object_key);
  if (!object) fail_('NOT_FOUND', 'Objek foto ini sudah tidak ada di spreadsheet.');
  const shareWith = [Session.getEffectiveUser().getEmail()].concat(project.config.drive.shareWith).filter(e => e.toLowerCase() !== user.email);
  return {
    path: folderPath_(project, object, objectState_(project.id, object.key)),
    name: cleanName_([photo.tag || photo.object_key, photo.requirement_name].join('_')), shareWith
  };
}
