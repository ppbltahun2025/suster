const FIELD_PATTERNS = [
  ['id', [/^(id|kode|uid)$/, /^(id|kode|nomor id|no id)\b/, /^(npsn|nib|nup)$/, /^(no|nomor|no urut|nomor urut)$/]],
  ['desa', [/^(nama )?(desa|kelurahan)\b/, /^lokasi$/]],
  ['kecamatan', [/^(nama )?kecamatan$/, /^kec$/]],
  ['alamat', [/alamat/, /^(nama )?jalan$/]],
  ['status', [/^status\b/]],
  ['kategori', [/^(kategori|jenis|tipe)\b/]],
  ['nama', [/^nama\b/, /^(objek|bangunan|uraian)\b/]]
];
const OBJECT_FIELDS = ['nama', 'kecamatan', 'desa', 'alamat', 'kategori', 'status'];

function normHeader_(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Nama header unik: header kembar menjadi "Kondisi", "Kondisi (2)". Kolom tanpa header bernilai ''. */
function headerKeys_(row) {
  const seen = {};
  return row.map(c => {
    const name = String(c).replace(/\s+/g, ' ').trim();
    if (!name) return '';
    seen[name] = (seen[name] || 0) + 1;
    return seen[name] > 1 ? name + ' (' + seen[name] + ')' : name;
  });
}

/** Nomor baris (mulai 1) yang paling mirip header, dicari di 20 baris pertama. */
function detectHeaderRow_(rows) {
  let best = { score: 0, row: 1 };
  rows.slice(0, 20).forEach((row, i) => {
    const cells = row.map(c => String(c).trim()).filter(Boolean);
    if (cells.length < 2) return;
    const text = cells.filter(c => !/^[\d.,\-\/\s]+$/.test(c)).length;
    const known = cells.filter(c => FIELD_PATTERNS.some(p => p[1].some(re => re.test(normHeader_(c))))).length;
    const score = new Set(cells).size + text + known * 3;
    if (score > best.score) best = { score, row: i + 1 };
  });
  return best.row;
}

function suggestMapping_(headers) {
  const used = {};
  const mapping = { id: [], extra: [] };
  FIELD_PATTERNS.forEach(([field, patterns]) => {
    for (const re of patterns) {
      const h = headers.find(x => x && !used[x] && re.test(normHeader_(x)));
      if (h) {
        used[h] = true;
        if (field === 'id') mapping.id = [h]; else mapping[field] = h;
        return;
      }
    }
  });
  mapping.extra = headers.filter(h => h && !used[h]);
  return mapping;
}

function mappedHeaders_(source) {
  const m = source.mapping;
  return m.id.concat(OBJECT_FIELDS.map(f => m[f]), m.extra || []).filter(Boolean);
}

function diffSchema_(source, headers) {
  const old = source.headers;
  const removed = old.filter(h => h && headers.indexOf(h) < 0);
  const added = headers.filter(h => h && old.indexOf(h) < 0);
  const common = h => h && old.indexOf(h) >= 0 && headers.indexOf(h) >= 0;
  const moved = old.filter(common).join('\n') !== headers.filter(common).join('\n');
  const mapped = mappedHeaders_(source);
  return { removed, added, moved, broken: removed.filter(h => mapped.indexOf(h) >= 0) };
}

function parseFileId_(input) {
  const s = String(input || '').trim();
  const m = s.match(/\/(?:d|folders)\/([\w-]{20,})/) || s.match(/[?&]id=([\w-]{20,})/) || s.match(/^([\w-]{20,})$/);
  if (!m) fail_('INVALID', 'URL atau ID Google tidak valid.');
  return m[1];
}

/**
 * Backend berjalan sebagai akun SUSTER, jadi admin hanya boleh menghubungkan file yang memang boleh ia edit sendiri.
 * Tanpa pemeriksaan ini admin survei bisa membaca semua file milik akun SUSTER.
 */
function assertOwnAccess_(user, item) {
  if (user.role === 'super_admin') return;
  const p = item.getAccess(user.email);
  const ok = [DriveApp.Permission.OWNER, DriveApp.Permission.EDIT, DriveApp.Permission.ORGANIZER, DriveApp.Permission.FILE_ORGANIZER];
  if (ok.indexOf(p) < 0) fail_('FORBIDDEN', 'Akun Anda (' + user.email + ') harus punya akses edit ke file atau folder ini.');
}

function openSpreadsheet_(id) {
  if (id === PropertiesService.getScriptProperties().getProperty('DB_ID')) fail_('FORBIDDEN', 'Spreadsheet ini dipakai sistem.');
  try {
    return SpreadsheetApp.openById(id);
  } catch (e) {
    fail_('NO_ACCESS', 'Spreadsheet tidak dapat dibuka. Bagikan sebagai Editor ke ' + Session.getEffectiveUser().getEmail() + ', lalu coba lagi.');
  }
}

function sheetById_(ss, sheetId) {
  return ss.getSheets().find(s => s.getSheetId() === sheetId) || null;
}

function sheetInspect_(user, d) {
  requireProject_(user, d.projectId, ['admin']);
  const ss = openSpreadsheet_(parseFileId_(d.url));
  assertOwnAccess_(user, DriveApp.getFileById(ss.getId()));
  const sheets = ss.getSheets().map(s => ({ sheetId: s.getSheetId(), name: s.getName(), rows: s.getLastRow(), columns: s.getLastColumn() }));
  const out = { spreadsheetId: ss.getId(), spreadsheetName: ss.getName(), url: ss.getUrl(), sheets };
  if (d.sheetId === undefined || d.sheetId === null) return out;
  const sheet = sheetById_(ss, d.sheetId);
  if (!sheet || !sheet.getLastRow()) fail_('INVALID', 'Worksheet kosong atau tidak ditemukan.');
  const values = sheet.getRange(1, 1, Math.min(sheet.getLastRow(), 40), sheet.getLastColumn()).getDisplayValues();
  const headerRow = d.headerRow || detectHeaderRow_(values);
  if (headerRow > values.length) fail_('INVALID', 'Baris header di luar data.');
  const headers = headerKeys_(values[headerRow - 1]);
  return Object.assign(out, {
    sheetId: d.sheetId, sheetName: sheet.getName(), headerRow, headers,
    suggestion: suggestMapping_(headers), preview: values.slice(headerRow, headerRow + 8)
  });
}

/**
 * Membaca worksheet project dan menyelesaikan posisi kolom dari nama header, bukan dari nomor kolom.
 * Perubahan yang memutus pemetaan menghentikan pembacaan sampai admin memvalidasi ulang.
 */
function readSource_(project) {
  const source = project.config.source;
  if (!source) fail_('NO_SOURCE', 'Spreadsheet project belum dihubungkan.');
  const ss = openSpreadsheet_(source.spreadsheetId);
  const sheet = sheetById_(ss, source.sheetId);
  if (!sheet) fail_('SCHEMA_CHANGED', 'Worksheet "' + source.sheetName + '" sudah tidak ada. Admin perlu memetakan ulang.');
  const values = sheet.getDataRange().getDisplayValues();
  const mapped = mappedHeaders_(source);
  const hasAll = i => {
    const h = headerKeys_(values[i] || []);
    return mapped.every(x => h.indexOf(x) >= 0);
  };
  let headerRow = source.headerRow;
  if (!hasAll(headerRow - 1)) {
    const i = values.slice(0, 30).findIndex((_, n) => hasAll(n));
    if (i >= 0) headerRow = i + 1;
  }
  const headers = headerKeys_(values[headerRow - 1] || []);
  const diff = diffSchema_(source, headers);
  if (diff.broken.length) {
    fail_('SCHEMA_CHANGED', 'Kolom yang dipetakan tidak ditemukan lagi: ' + diff.broken.join(', ') + '. Admin perlu memvalidasi pemetaan.');
  }
  const changed = headerRow !== source.headerRow || headers.join('\n') !== source.headers.join('\n') || sheet.getName() !== source.sheetName;
  return { ss, sheet, values, headers, headerRow, diff, changed };
}

function buildObjects_(source, read) {
  const col = h => (h ? read.headers.indexOf(h) : -1);
  const idCols = source.mapping.id.map(col);
  const fieldCols = OBJECT_FIELDS.map(f => [f, col(source.mapping[f])]);
  const extraCols = (source.mapping.extra || []).map(h => [h, col(h)]);
  const count = {};
  const objects = [];
  let blank = 0;
  read.values.slice(read.headerRow).forEach((cells, i) => {
    if (cells.every(c => !String(c).trim())) return;
    const parts = idCols.map(c => String(cells[c]).trim());
    if (parts.some(p => !p)) { blank++; return; }
    const o = { key: parts.join(' | '), row: read.headerRow + 1 + i, extra: {} };
    fieldCols.forEach(([f, c]) => { o[f] = c < 0 ? '' : String(cells[c]).trim(); });
    extraCols.forEach(([h, c]) => { o.extra[h] = String(cells[c]).trim(); });
    count[o.key] = (count[o.key] || 0) + 1;
    objects.push(o);
  });
  const duplicates = Object.keys(count).filter(k => count[k] > 1);
  // ID ganda tidak punya baris yang pasti, jadi tidak boleh disurvei sampai diperbaiki.
  return { objects: objects.filter(o => count[o.key] === 1), issues: { blank, duplicates } };
}

function loadObjects_(project) {
  const read = readSource_(project);
  return Object.assign({ read }, buildObjects_(project.config.source, read));
}

function sourceSave_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin']);
  const info = sheetInspect_(user, { projectId: d.projectId, url: d.spreadsheetId, sheetId: d.sheetId, headerRow: d.headerRow });
  const m = d.mapping || {};
  const known = h => {
    if (info.headers.indexOf(h) < 0) fail_('INVALID', 'Kolom "' + h + '" tidak ada di worksheet.');
    return h;
  };
  const mapping = { id: (m.id || []).filter(Boolean).map(known), extra: (m.extra || []).map(known) };
  if (!mapping.id.length) fail_('INVALID', 'Pilih minimal satu kolom sebagai ID objek.');
  OBJECT_FIELDS.forEach(f => { if (m[f]) mapping[f] = known(m[f]); });
  const source = {
    spreadsheetId: info.spreadsheetId, spreadsheetName: info.spreadsheetName, url: info.url, sheetId: info.sheetId,
    sheetName: info.sheetName, headerRow: info.headerRow, headers: info.headers, fingerprint: hash_(info.headers.join('\n')),
    mapping, checkedAt: now_(), warning: ''
  };
  const old = project.config.source;
  const sameTarget = old && old.spreadsheetId === source.spreadsheetId && old.sheetId === source.sheetId
    && old.mapping.id.join('\n') === mapping.id.join('\n');
  if (old && !sameTarget && Db.all('photos').some(p => p.project_id === project.id && p.status !== 'void')) {
    fail_('INVALID', 'Project ini sudah punya foto. Ganti spreadsheet, worksheet, atau kolom ID dengan membuat project baru agar foto tidak tertukar objek.');
  }
  saveConfig_(project.id, { source });
  log_(user, project.id, 'spreadsheet dipetakan', source.spreadsheetName + ' / ' + source.sheetName);
  return sourceCheck_(user, { projectId: project.id });
}

/** Memeriksa struktur. Perubahan aman memperbarui metadata, perubahan berisiko hanya memberi peringatan. */
function sourceCheck_(user, d) {
  const { project } = requireProject_(user, d.projectId, ['admin']);
  const source = project.config.source;
  let result;
  try {
    const data = loadObjects_(project);
    const r = data.read;
    result = { ok: true, diff: r.diff, total: data.objects.length, issues: data.issues, sample: data.objects.slice(0, 8) };
    saveConfig_(project.id, {
      source: Object.assign({}, source, {
        sheetName: r.sheet.getName(), spreadsheetName: r.ss.getName(), headerRow: r.headerRow, headers: r.headers,
        fingerprint: hash_(r.headers.join('\n')), checkedAt: now_(), warning: ''
      })
    });
    if (r.changed) log_(user, project.id, 'struktur spreadsheet diperbarui', 'ditambah: ' + r.diff.added.join(', ') + '; dihapus: ' + r.diff.removed.join(', '));
  } catch (e) {
    if (!e.code || e.code === 'BUSY') throw e;
    if (source) saveConfig_(project.id, { source: Object.assign({}, source, { checkedAt: now_(), warning: e.message }) });
    result = { ok: false, error: e.message };
  }
  result.source = Db.get('projects', project.id).config.source;
  return result;
}

function sourceDisconnect_(user, d) {
  requireProject_(user, d.projectId, ['admin']);
  if (Db.all('photos').some(p => p.project_id === d.projectId && ['completed', 'void'].indexOf(p.status) < 0)) {
    fail_('INVALID', 'Masih ada foto yang belum tersinkron. Selesaikan dulu sebelum memutus spreadsheet.');
  }
  saveConfig_(d.projectId, { source: null });
  log_(user, d.projectId, 'spreadsheet diputus', '');
  return true;
}
