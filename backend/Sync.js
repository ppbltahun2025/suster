const LOG_COLUMNS = [
  ['Record ID', p => p.id], ['ID Objek', p => p.object_key], ['Nama Objek', p => p.object_name], ['Desa', p => p.desa], ['Kecamatan', p => p.kecamatan],
  ['Kategori Foto', p => p.requirement_name], ['Tag', p => p.tag], ['Latitude', p => p.lat], ['Longitude', p => p.lng],
  ['Akurasi (m)', p => (p.accuracy === null ? '' : Math.round(p.accuracy))], ['Lokasi', p => (p.gps_valid ? 'Valid' : 'Belum tervalidasi')],
  ['Alamat', p => p.address], ['Petugas', p => p.user_name], ['Sumber', p => (p.source === 'gallery' ? 'Galeri' : 'Kamera')],
  ['Drive File ID', p => p.geotagged_file_id], ['URL', p => p.geotagged_url], ['Original File ID', p => p.original_file_id],
  ['Original URL', p => p.original_url], ['Status', p => (p.status === 'void' ? 'Dibatalkan' : 'Aktif')]
];

/** Teks dari pengguna tidak boleh menjadi formula, dan ID seperti 001 tidak boleh menjadi angka atau tanggal. */
function safeCell_(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return v;
  const s = String(v);
  return /^[=+\-@']/.test(s) || /^[\d.,\/\-:\s]+$/.test(s) ? "'" + s : s;
}

function logSheetCreate_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin']);
  const name = project.config.sync.logSheetName;
  if (!name) fail_('INVALID', 'Nama worksheet log belum diatur.');
  withLock_(() => {
    const { ss } = readSource_(project);
    if (ss.getSheetByName(name)) fail_('INVALID', 'Worksheet "' + name + '" sudah ada.');
    const sheet = ss.insertSheet(name, ss.getSheets().length);
    sheet.getRange(1, 1, 1, LOG_COLUMNS.length).setValues([LOG_COLUMNS.map(c => c[0])]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  });
  log_(user, project.id, 'worksheet log dibuat', name);
  return syncStatus_(user, d);
}

/** Menambah kolom hasil di ujung kanan worksheet data. Kolom yang sudah ada tidak disentuh. */
function columnsCreate_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin']);
  const added = withLock_(() => {
    const r = readSource_(project);
    const missing = project.config.sync.rowMap.map(m => m.header).filter(h => r.headers.indexOf(h) < 0);
    if (missing.length) {
      const last = r.sheet.getLastColumn();
      const lack = last + missing.length - r.sheet.getMaxColumns();
      if (lack > 0) r.sheet.insertColumnsAfter(r.sheet.getMaxColumns(), lack);
      r.sheet.getRange(r.headerRow, last + 1, 1, missing.length).setValues([missing.map(safeCell_)]);
    }
    return missing;
  });
  if (added.length) log_(user, project.id, 'kolom hasil ditambahkan', added.join(', '));
  sourceCheck_(user, d);
  return syncStatus_(user, d);
}

function syncStatus_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin']);
  const { ss, headers } = readSource_(project);
  const c = project.config.sync;
  return {
    logSheetExists: !!(c.logSheetName && ss.getSheetByName(c.logSheetName)),
    missingColumns: c.rowMap.map(m => m.header).filter(h => headers.indexOf(h) < 0)
  };
}

function writeLog_(project, ss, photo) {
  const name = project.config.sync.logSheetName;
  const sheet = ss.getSheetByName(name);
  if (!sheet) fail_('SHEET_ERROR', 'Worksheet "' + name + '" belum dibuat. Admin dapat membuatnya di menu Sinkronisasi.');
  const values = sheet.getDataRange().getDisplayValues();
  const headers = headerKeys_(values[0]);
  const idCol = headers.indexOf('Record ID');
  if (idCol < 0) fail_('SHEET_ERROR', 'Worksheet "' + name + '" tidak punya kolom Record ID, jadi tidak ditulisi.');
  const cells = LOG_COLUMNS.filter(c => headers.indexOf(c[0]) >= 0).map(c => [headers.indexOf(c[0]), safeCell_(c[1](photo))]);
  const at = values.findIndex((r, i) => i > 0 && r[idCol] === photo.id);
  if (at >= 0) {
    cells.forEach(([i, v]) => sheet.getRange(at + 1, i + 1).setValue(v));
    return;
  }
  const row = headers.map(() => '');
  cells.forEach(([i, v]) => { row[i] = v; });
  sheet.appendRow(row);
}

function rowValues_(project, key) {
  const photos = Db.filter('photos', p => p.project_id === project.id && p.object_key === key && COUNTED.indexOf(p.status) >= 0);
  const last = photos[photos.length - 1] || {};
  const state = objectState_(project.id, key);
  const urls = list => list.map(p => p.geotagged_url).join('\n');
  const out = {
    tag: state.tag, status: { belum: 'Belum', proses: 'Proses', selesai: 'Selesai' }[state.status], latitude: last.lat, longitude: last.lng,
    address: last.address, petugas: last.user_name, photo_count: photos.length, photo_urls: urls(photos)
  };
  project.config.photos.forEach(r => { out['url:' + r.id] = urls(photos.filter(p => p.requirement_id === r.id)); });
  return out;
}

/** Mengisi kolom hasil pada baris objek. Baris dicari dari ID, dan sel berisi data orang lain tidak ditimpa. */
function writeObjectRow_(project, key) {
  const c = project.config.sync;
  if (c.mode === 'log') return;
  const { read, objects } = loadObjects_(project);
  const object = objects.find(o => o.key === key);
  if (!object) fail_('SHEET_ERROR', 'Baris objek ' + key + ' tidak ditemukan atau ID-nya kembar.');
  const state = objectState_(project.id, key);
  const written = Object.assign({}, state.written);
  const values = rowValues_(project, key);
  const plan = c.rowMap.map(m => {
    const col = read.headers.indexOf(m.header);
    if (col < 0) fail_('SHEET_ERROR', 'Kolom "' + m.header + '" belum ada. Admin dapat menambahkannya di menu Sinkronisasi.');
    const range = read.sheet.getRange(object.row, col + 1);
    const v = values[m.value] === undefined || values[m.value] === null ? '' : values[m.value];
    const current = String(range.getValue());
    const isStatus = m.header === project.config.source.mapping.status;
    if (current !== '' && current !== String(written[m.header]) && current !== String(v) && !isStatus) {
      fail_('SHEET_ERROR', 'Sel "' + m.header + '" pada objek ' + key + ' sudah berisi data lain, jadi tidak ditimpa.');
    }
    return { header: m.header, range, v };
  });
  plan.forEach(p => {
    p.range.setValue(safeCell_(p.v));
    written[p.header] = p.v;
  });
  Db.update('object_states', state.id, { written });
}

function writePhoto_(project, photo) {
  const mode = project.config.sync.mode;
  if (mode !== 'row') writeLog_(project, readSource_(project).ss, photo);
  if (mode !== 'log') writeObjectRow_(project, photo.object_key);
}

/** Menulis metadata ke spreadsheet. File di Drive tidak pernah diunggah ulang di sini. */
function syncPhoto_(project, photoId) {
  return withLock_(() => {
    const photo = Db.get('photos', photoId);
    if (photo.status === 'completed') return photo;
    if (COUNTED.indexOf(photo.status) < 0) fail_('INVALID', 'File foto belum lengkap di Google Drive.');
    try {
      writePhoto_(project, photo);
      SpreadsheetApp.flush();
      return Db.update('photos', photo.id, { status: 'completed', error: null, updated_at: now_() });
    } catch (e) {
      return Db.update('photos', photo.id, { status: 'spreadsheet_pending', error: e.message, attempts: (photo.attempts || 0) + 1, updated_at: now_() });
    }
  });
}

function photoSync_(user, d) {
  const { photo, project } = ownPhoto_(user, d.id);
  const before = photo.status;
  const p = syncPhoto_(project, photo.id);
  if (p.status === 'completed' && before !== 'completed') log_(user, project.id, 'foto selesai', p.object_key + ' / ' + p.requirement_name);
  return p;
}

/** Dipanggil trigger tiap 10 menit. */
function retryPendingSyncs() {
  const until = Date.now() + 240000;
  const pending = Db.filter('photos', p => ['drive_uploaded', 'spreadsheet_pending'].indexOf(p.status) >= 0)
    .sort((a, b) => (a.attempts || 0) - (b.attempts || 0)).map(p => [p.project_id, p.id]);
  for (const [projectId, id] of pending) {
    if (Date.now() > until) return;
    syncPhoto_(Db.get('projects', projectId), id);
  }
}
