const WATERMARK_ITEMS = ['app', 'project', 'category', 'tag', 'nama', 'desa', 'kecamatan', 'address', 'coords', 'accuracy', 'petugas', 'custom'];
const ROW_VALUES = ['tag', 'status', 'latitude', 'longitude', 'address', 'petugas', 'photo_count', 'photo_urls'];

function defaultConfig_() {
  return {
    source: null,
    photos: [],
    tag: { fields: [], template: '', uppercase: true, sequence: { digits: 3, start: 1, prefix: '', groupBy: [] } },
    drive: { mode: 'admin', rootFolderId: '', rootFolderName: '', folderTemplate: '{{project}}/{{desa}}/{{tag}}', shareWith: [] },
    gps: { maxAccuracy: 50, required: true },
    watermark: {
      position: 'bottom-left', scale: 1, font: 'sans', textColor: '#ffffff', background: '#0b1f3a', opacity: 0.72,
      items: ['app', 'project', 'category', 'tag', 'desa', 'address', 'coords'], custom: '', logoFileId: ''
    },
    sync: { mode: 'log', logSheetName: 'APP_FOTO_LOG', rowMap: [] }
  };
}

function saveConfig_(projectId, patch) {
  return withLock_(() => {
    const p = Db.get('projects', projectId);
    return Db.update('projects', projectId, { config: Object.assign({}, p.config, patch), updated_at: now_() });
  });
}

function text_(v, label, max, required) {
  const s = String(v === undefined || v === null ? '' : v).trim();
  if (required && !s) fail_('INVALID', label + ' wajib diisi.');
  if (s.length > max) fail_('INVALID', label + ' maksimal ' + max + ' karakter.');
  return s;
}

function number_(v, label, min, max) {
  const n = Number(v);
  if (v === '' || v === null || !isFinite(n) || n < min || n > max) fail_('INVALID', label + ' harus antara ' + min + ' dan ' + max + '.');
  return n;
}

function oneOf_(v, label, options) {
  if (options.indexOf(v) < 0) fail_('INVALID', label + ' tidak dikenal.');
  return v;
}

function unique_(list, label) {
  if (new Set(list).size !== list.length) fail_('INVALID', label + ' tidak boleh kembar.');
}

const CONFIG_VALIDATORS = {
  photos(v) {
    const out = (Array.isArray(v) ? v : []).map(p => {
      const min = number_(p.min, 'Jumlah minimal', 0, 50);
      const max = number_(p.max, 'Jumlah maksimal', 1, 50);
      if (max < min) fail_('INVALID', 'Jumlah maksimal tidak boleh lebih kecil dari minimal.');
      return {
        id: text_(p.id, 'ID kategori', 60) || uuid_(), name: text_(p.name, 'Nama kategori', 60, true), hint: text_(p.hint, 'Petunjuk', 300),
        required: !!p.required, min: p.required ? Math.max(1, min) : min, max, gallery: !!p.gallery
      };
    });
    unique_(out.map(p => p.name.toLowerCase()), 'Nama kategori foto');
    unique_(out.map(p => p.id), 'ID kategori foto');
    return out;
  },

  tag(v) {
    const fields = (v.fields || []).map(f => ({
      key: String(f.key || ''), label: text_(f.label, 'Label field', 60, true), type: oneOf_(f.type, 'Jenis field', TAG_TYPES),
      options: (f.options || []).map(o => text_(o, 'Pilihan', 80)).filter(Boolean), required: !!f.required,
      source: f.source ? oneOf_(f.source, 'Sumber field', OBJECT_FIELDS) : ''
    }));
    fields.forEach(f => {
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(f.key)) fail_('INVALID', 'Kunci "' + f.key + '" harus huruf kecil, angka, atau garis bawah.');
      if (['dropdown', 'multiselect'].indexOf(f.type) >= 0 && !f.options.length && !f.source) {
        fail_('INVALID', 'Field "' + f.label + '" butuh pilihan atau sumber kolom.');
      }
    });
    const keys = fields.map(f => f.key);
    unique_(keys, 'Kunci field tag');
    const template = text_(v.template, 'Format tag', 200);
    if (fields.length && !template) fail_('INVALID', 'Format tag wajib diisi.');
    templateTokens_(template).forEach(t => { if (keys.indexOf(t) < 0) fail_('INVALID', 'Format tag memakai {{' + t + '}} yang belum ada.'); });
    const s = v.sequence || {};
    const groupBy = (s.groupBy || []).map(k => {
      const f = fields.find(x => x.key === k);
      if (!f || f.type === 'sequence') fail_('INVALID', 'Pengelompokan nomor urut memakai field yang tidak ada: ' + k);
      return k;
    });
    return {
      fields, template, uppercase: v.uppercase !== false,
      sequence: {
        digits: number_(s.digits, 'Jumlah digit', 1, 10), start: number_(s.start, 'Nomor awal', 0, 1e9),
        prefix: text_(s.prefix, 'Prefix', 20), groupBy
      }
    };
  },

  drive(v, user, project) {
    let rootFolderId = '', rootFolderName = '';
    if (v.rootFolderId) {
      const folder = openFolder_(parseFileId_(v.rootFolderId));
      if (folder.getId() !== project.config.drive.rootFolderId) assertOwnAccess_(user, folder);
      rootFolderId = folder.getId();
      rootFolderName = folder.getName();
    }
    const folderTemplate = text_(v.folderTemplate, 'Struktur folder', 200, true);
    const allowed = ['project', 'id', 'tag'].concat(OBJECT_FIELDS, project.config.tag.fields.filter(f => f.type !== 'sequence').map(f => f.key));
    templateTokens_(folderTemplate).forEach(t => {
      if (allowed.indexOf(t) < 0) fail_('INVALID', 'Struktur folder memakai {{' + t + '}} yang tidak dikenal.');
    });
    return {
      mode: oneOf_(v.mode, 'Mode penyimpanan', ['admin', 'petugas']), rootFolderId, rootFolderName, folderTemplate,
      shareWith: (v.shareWith || []).filter(Boolean).map(normEmail_)
    };
  },

  gps(v) {
    return { maxAccuracy: number_(v.maxAccuracy, 'Batas akurasi', 1, 5000), required: !!v.required };
  },

  watermark(v, user, project) {
    const color = c => {
      if (!/^#[0-9a-f]{6}$/i.test(c)) fail_('INVALID', 'Warna tidak valid.');
      return c;
    };
    return {
      position: oneOf_(v.position, 'Posisi', ['bottom-left', 'bottom-right', 'top-left', 'top-right', 'bottom']),
      scale: number_(v.scale, 'Ukuran', 0.6, 2), font: oneOf_(v.font, 'Font', ['sans', 'condensed', 'serif', 'mono']),
      textColor: color(v.textColor), background: color(v.background), opacity: number_(v.opacity, 'Kepekatan latar', 0, 1),
      items: (v.items || []).map(i => oneOf_(i, 'Isi watermark', WATERMARK_ITEMS)), custom: text_(v.custom, 'Teks tambahan', 120),
      logoFileId: project.config.watermark.logoFileId
    };
  },

  sync(v, user, project) {
    const ids = project.config.photos.map(p => 'url:' + p.id);
    const rowMap = (v.rowMap || []).map(m => ({
      value: oneOf_(m.value, 'Data hasil', ROW_VALUES.concat(ids)), header: text_(m.header, 'Nama kolom', 100, true)
    }));
    const source = project.config.source;
    if (source) {
      rowMap.forEach(m => {
        const isStatus = m.value === 'status' && m.header === source.mapping.status;
        if (mappedHeaders_(source).indexOf(m.header) >= 0 && !isStatus) {
          fail_('INVALID', 'Kolom "' + m.header + '" berisi data sumber dan tidak boleh ditulisi.');
        }
      });
    }
    unique_(rowMap.map(m => m.header), 'Kolom tujuan');
    const mode = oneOf_(v.mode, 'Metode pencatatan', ['row', 'log', 'both']);
    if (mode !== 'log' && !rowMap.length) fail_('INVALID', 'Petakan minimal satu kolom untuk pencatatan di baris objek.');
    const logSheetName = text_(v.logSheetName, 'Nama worksheet log', 90, mode !== 'row');
    if (source && mode !== 'row' && logSheetName === source.sheetName) fail_('INVALID', 'Worksheet log tidak boleh sama dengan worksheet data.');
    return { mode, logSheetName, rowMap };
  }
};

function projectView_(p, role) {
  return { id: p.id, name: p.name, description: p.description, status: p.status, role, config: p.config, updated_at: p.updated_at };
}

function projectList_(user) {
  return Db.all('projects')
    .map(p => ({ p, role: projectRole_(user, p.id) }))
    .filter(x => x.role && (x.role === 'admin' || x.p.status === 'aktif'))
    .map(x => projectView_(x.p, x.role));
}

function projectSave_(user, d) {
  const patch = { name: text_(d.name, 'Nama kegiatan', 100, true), description: text_(d.description, 'Keterangan', 500), updated_at: now_() };
  if (d.id) {
    requireProject_(user, d.id, ['admin']);
    const saved = Db.update('projects', d.id, patch);
    log_(user, saved.id, 'project diubah', saved.name);
    return projectView_(saved, 'admin');
  }
  requireRole_(user, ['super_admin', 'admin']);
  const created = withLock_(() => {
    const rec = Db.insert('projects', Object.assign({
      id: uuid_(), status: 'nonaktif', config: defaultConfig_(), created_by: user.id, created_at: now_()
    }, patch));
    Db.insert('members', { id: uuid_(), project_id: rec.id, user_id: user.id, role: 'admin', scope: { type: 'all', values: [] }, created_at: now_() });
    return rec;
  });
  log_(user, created.id, 'project dibuat', created.name);
  return projectView_(created, 'admin');
}

function projectStatus_(user, d) {
  const { project } = requireProject_(user, d.id, ['admin']);
  oneOf_(d.status, 'Status', ['aktif', 'nonaktif', 'arsip']);
  if (d.status === 'aktif') {
    if (!project.config.source) fail_('INVALID', 'Hubungkan spreadsheet sebelum mengaktifkan project.');
    if (!project.config.photos.length) fail_('INVALID', 'Atur minimal satu kategori foto sebelum mengaktifkan project.');
  }
  const p = Db.update('projects', d.id, { status: d.status, updated_at: now_() });
  log_(user, p.id, 'status project', d.status);
  return projectView_(p, 'admin');
}

function projectConfigSave_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin']);
  if (!has_(CONFIG_VALIDATORS, d.section)) fail_('INVALID', 'Bagian konfigurasi tidak dikenal.');
  const value = CONFIG_VALIDATORS[d.section](d.value || {}, user, project);
  if (d.section === 'photos') {
    const keep = value.map(p => p.id);
    const usedIds = Db.filter('photos', p => p.project_id === project.id && p.status !== 'void').map(p => p.requirement_id);
    const lost = project.config.photos.find(p => keep.indexOf(p.id) < 0 && usedIds.indexOf(p.id) >= 0);
    if (lost) fail_('INVALID', 'Kategori "' + lost.name + '" sudah punya foto, jadi tidak bisa dihapus.');
  }
  const p = saveConfig_(project.id, { [d.section]: value });
  log_(user, project.id, 'konfigurasi diubah', d.section);
  return projectView_(p, 'admin');
}

function logoSave_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin']);
  let logoFileId = '';
  if (d.base64) {
    logoFileId = rootFolder_(project).createFile(imageBlob_(d.base64, 'logo-' + project.id, 1)).getId();
  }
  const p = saveConfig_(project.id, { watermark: Object.assign({}, project.config.watermark, { logoFileId }) });
  log_(user, project.id, 'logo watermark', logoFileId ? 'diunggah' : 'dihapus');
  return projectView_(p, 'admin');
}

function logoGet_(user, d) {
  const { project } = requireProject_(user, d.projectId);
  const id = project.config.watermark.logoFileId;
  return id ? dataUrl_(DriveApp.getFileById(id).getBlob()) : '';
}

function memberList_(user, d) {
  requireProject_(user, d.projectId, ['admin']);
  return Db.filter('members', m => m.project_id === d.projectId)
    .map(m => ({ id: m.id, role: m.role, scope: m.scope, user: publicUser_(Db.get('users', m.user_id)) }));
}

/** Beberapa email sekaligus berarti satu kelompok petugas dengan tugas yang sama. */
function memberSave_(user, d) {
  requireProject_(user, d.projectId, ['admin']);
  oneOf_(d.role, 'Peran', ['admin', 'petugas', 'viewer']);
  const raw = d.scope || {};
  const scope = { type: oneOf_(raw.type, 'Cakupan tugas', ['all', 'desa', 'kecamatan', 'objects']), values: (raw.values || []).map(String) };
  if (scope.type !== 'all' && !scope.values.length) fail_('INVALID', 'Pilih minimal satu isi cakupan tugas.');
  const emails = (d.emails || []).map(normEmail_);
  if (!emails.length) fail_('INVALID', 'Isi minimal satu email.');
  withLock_(() => {
    emails.forEach(email => {
      const found = Db.all('users').find(x => x.email === email);
      if (d.role === 'admin' && (!found || ['admin', 'super_admin'].indexOf(found.role) < 0)) {
        fail_('INVALID', email + ' belum berperan Admin Survei. Super Admin perlu mengubah perannya dulu.');
      }
      if (d.role === 'petugas' && found && found.role === 'viewer') {
        fail_('INVALID', email + ' berperan Viewer. Super Admin perlu mengubah perannya dulu.');
      }
      if (email === user.email && d.role !== 'admin') fail_('INVALID', 'Anda tidak dapat menurunkan peran sendiri.');
    });
    emails.forEach(email => {
      const u = Db.all('users').find(x => x.email === email) || Db.insert('users', {
        id: uuid_(), email, name: email, picture: '', role: d.role === 'viewer' ? 'viewer' : 'petugas', active: true, created_at: now_()
      });
      const old = Db.all('members').find(m => m.project_id === d.projectId && m.user_id === u.id);
      if (old) Db.update('members', old.id, { role: d.role, scope });
      else Db.insert('members', { id: uuid_(), project_id: d.projectId, user_id: u.id, role: d.role, scope, created_at: now_() });
    });
  });
  log_(user, d.projectId, 'anggota disimpan', emails.join(', ') + ' sebagai ' + d.role);
  return memberList_(user, d);
}

function memberRemove_(user, d) {
  requireProject_(user, d.projectId, ['admin']);
  const m = Db.get('members', d.id);
  if (!m || m.project_id !== d.projectId) fail_('NOT_FOUND', 'Anggota tidak ditemukan.');
  if (m.user_id === user.id) fail_('INVALID', 'Anda tidak dapat mengeluarkan diri sendiri.');
  Db.remove('members', x => x.id === d.id);
  log_(user, d.projectId, 'anggota dikeluarkan', Db.get('users', m.user_id).email);
  return true;
}
