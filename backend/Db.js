const TABLES = {
  users: ['id', 'email', 'name', 'picture', 'role', 'active', 'created_at', 'last_login'],
  sessions: ['id', 'user_id', 'expires_at'],
  projects: ['id', 'name', 'description', 'status', 'config', 'created_by', 'created_at', 'updated_at'],
  members: ['id', 'project_id', 'user_id', 'role', 'scope', 'created_at'],
  object_states: ['id', 'project_id', 'object_key', 'status', 'locked_by', 'lock_until', 'tag', 'tag_values', 'seq_group', 'seq',
    'written', 'completed_by', 'completed_at', 'updated_at'],
  sequences: ['id', 'project_id', 'seq_group', 'value'],
  folders: ['id', 'folder_id'],
  photos: ['id', 'project_id', 'object_key', 'object_name', 'desa', 'kecamatan', 'requirement_id', 'requirement_name', 'user_id', 'user_name',
    'tag', 'lat', 'lng', 'accuracy', 'gps_valid', 'address', 'source', 'drive_mode', 'original_file_id', 'original_url',
    'geotagged_file_id', 'geotagged_url', 'status', 'error', 'attempts', 'created_at', 'updated_at'],
  activity: ['id', 'at', 'user_id', 'user_name', 'project_id', 'action', 'detail']
};

let lockDepth_ = 0;

/** Semua tulis database lewat sini: satu penulis pada satu waktu, data dibaca ulang setelah lock didapat. */
function withLock_(fn) {
  if (lockDepth_) return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('BUSY', 'Server sedang sibuk. Coba lagi sebentar.');
  lockDepth_++;
  Db.reset();
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lockDepth_--;
    lock.releaseLock();
  }
}

// Tiap sel disimpan sebagai JSON supaya "001" tidak menjadi 1 dan "=..." tidak menjadi formula.
const encodeCell_ = v => (v === undefined || v === null ? '' : JSON.stringify(v));
const decodeCell_ = v => (v === '' ? null : typeof v === 'string' ? JSON.parse(v) : v);

// shortcut: tabel dibaca utuh per request, pindah ke PostgreSQL bila tabel photos melewati sekitar 20.000 baris.
const Db = {
  cache: {},
  book: null,

  reset() { Db.cache = {}; },

  open() {
    if (!Db.book) {
      const id = PropertiesService.getScriptProperties().getProperty('DB_ID');
      if (!id) fail_('NOT_SETUP', 'Backend belum disiapkan. Jalankan fungsi setup di editor Apps Script.');
      Db.book = SpreadsheetApp.openById(id);
    }
    return Db.book;
  },

  table(name) {
    if (Db.cache[name]) return Db.cache[name];
    const sheet = Db.open().getSheetByName(name);
    const values = sheet.getDataRange().getValues();
    const columns = values[0];
    const rows = values.slice(1).map((cells, i) => {
      const rec = {};
      columns.forEach((c, j) => { rec[c] = decodeCell_(cells[j]); });
      Object.defineProperty(rec, '_row', { value: i + 2, enumerable: false });
      return rec;
    });
    return (Db.cache[name] = { sheet, columns, rows });
  },

  all(name) { return Db.table(name).rows; },
  get(name, id) { return Db.all(name).find(r => r.id === id) || null; },
  filter(name, pred) { return Db.all(name).filter(pred); },

  insert(name, rec) {
    return withLock_(() => {
      // Cukup baris header yang dibaca, supaya log yang panjang tidak memperlambat setiap tulis.
      const sheet = Db.open().getSheetByName(name);
      const columns = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      sheet.appendRow(columns.map(c => encodeCell_(rec[c])));
      delete Db.cache[name];
      return rec;
    });
  },

  update(name, id, patch) {
    return withLock_(() => {
      const t = Db.table(name);
      const rec = t.rows.find(r => r.id === id);
      if (!rec) fail_('NOT_FOUND', 'Data tidak ditemukan.');
      Object.assign(rec, patch);
      t.sheet.getRange(rec._row, 1, 1, t.columns.length).setValues([t.columns.map(c => encodeCell_(rec[c]))]);
      return rec;
    });
  },

  remove(name, pred) {
    withLock_(() => {
      const t = Db.table(name);
      t.rows.filter(pred).reverse().forEach(r => t.sheet.deleteRow(r._row));
      delete Db.cache[name];
    });
  }
};

function now_() { return new Date().toISOString(); }
function uuid_() { return Utilities.getUuid(); }

function fail_(code, message) {
  const e = new Error(message);
  e.code = code;
  throw e;
}

function log_(user, projectId, action, detail) {
  Db.insert('activity', {
    id: uuid_(), at: now_(), user_id: user ? user.id : null, user_name: user ? user.name || user.email : 'Sistem',
    project_id: projectId || null, action, detail: String(detail || '').slice(0, 500)
  });
}
