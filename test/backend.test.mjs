import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createGas } from './gas.mjs';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).toString('base64');
const GEDUNG = [
  ['REKAP SURVEI 2026'], [],
  ['No', 'Desa', 'Nama Bangunan', 'Alamat', 'Catatan'],
  ['001', 'Kebomas', 'Gedung A', 'Jl. Raya', 'penting'], ['002', 'Kebomas', 'Gedung B', 'Jl. Dua', ''], ['003', 'Gresik', 'Gedung C', 'Jl. Tiga', '']
];
const DRAINASE = [
  ['ID', 'Kecamatan', 'Desa', 'Nama Saluran', 'Kondisi'],
  ['D-1', 'Manyar', 'Sukomulyo', 'Saluran 1', 'Baik'], ['D-2', 'Cerme', 'Betiting', 'Saluran 2', 'Rusak']
];
const TAG = {
  fields: [{ key: 'desa', label: 'Desa', type: 'dropdown', options: [], source: 'desa', required: true }, { key: 'nomor_urut', label: 'Nomor', type: 'sequence' }],
  template: '{{desa}}-{{nomor_urut}}', sequence: { digits: 3, start: 1, prefix: '', groupBy: ['desa'] }
};

function world() {
  const gas = createGas();
  const tokens = {};
  const as = (who, action, data) => {
    if (!tokens[who]) {
      const r = gas.call('login', { idToken: gas.googleToken(who + '@suster.test') });
      assert.ok(r.ok, r.error);
      tokens[who] = r.data.token;
    }
    return gas.call(action, data, tokens[who]);
  };
  const ok = (who, action, data) => {
    const r = as(who, action, data);
    assert.ok(r.ok, `${action}: ${r.error}`);
    return r.data;
  };
  const err = (who, action, data, code) => {
    const r = as(who, action, data);
    assert.equal(r.ok, false, action + ' seharusnya ditolak');
    assert.equal(r.code, code, r.error);
    return r;
  };
  const project = (name, book, { sync, drive, photos } = {}) => {
    const projectId = ok('admin', 'projectSave', { name }).id;
    const info = ok('admin', 'sheetInspect', { projectId, url: book.getUrl(), sheetId: 101 });
    ok('admin', 'sourceSave', { projectId, spreadsheetId: info.spreadsheetId, sheetId: 101, headerRow: info.headerRow, mapping: info.suggestion });
    const save = (section, value) => ok('admin', 'projectConfigSave', { projectId, section, value });
    const cfg = save('photos', photos || [{ name: 'Tampak Depan', required: true, min: 1, max: 2 }, { name: 'Detail', min: 0, max: 5, gallery: true }]).config;
    save('tag', TAG);
    if (drive) save('drive', { ...cfg.drive, ...drive });
    if (sync) save('sync', sync);
    if (!sync || sync.mode !== 'row') ok('admin', 'logSheetCreate', { projectId });
    if (sync && sync.mode !== 'log') ok('admin', 'columnsCreate', { projectId });
    ok('admin', 'memberSave', { projectId, emails: ['a@suster.test', 'b@suster.test'], role: 'petugas', scope: { type: 'all' } });
    ok('admin', 'projectStatus', { id: projectId, status: 'aktif' });
    return { id: projectId, photos: cfg.photos };
  };
  const begin = (p, key, over = {}) => ({
    id: crypto.randomUUID(), projectId: p.id, key, requirementId: p.photos[0].id, lat: -7.16, lng: 112.65, accuracy: 8, source: 'camera', ...over
  });
  const upload = (who, p, key) => {
    ok(who, 'tagAssign', { projectId: p.id, key, values: {} });
    const b = begin(p, key);
    ok(who, 'photoBegin', b);
    ok(who, 'photoFile', { id: b.id, kind: 'original', base64: JPEG });
    ok(who, 'photoFile', { id: b.id, kind: 'geotagged', base64: JPEG });
    return b.id;
  };
  return { gas, ok, err, project, begin, upload };
}

test('login: token Google palsu, aplikasi lain, dan akun nonaktif ditolak', () => {
  const { gas, ok, err } = world();
  assert.equal(gas.call('login', { idToken: 'palsu' }).code, 'UNAUTHENTICATED');
  assert.equal(gas.call('login', { idToken: gas.googleToken('x@suster.test', { aud: 'lain' }) }).code, 'UNAUTHENTICATED');
  assert.equal(gas.call('login', { idToken: gas.googleToken('x@suster.test', { email_verified: 'false' }) }).code, 'UNAUTHENTICATED');
  assert.equal(gas.call('login', { idToken: gas.googleToken('x@suster.test', { exp: 1 }) }).code, 'UNAUTHENTICATED');
  assert.equal(gas.call('projectList').code, 'UNAUTHENTICATED');
  assert.equal(gas.call('constructor').code, 'INVALID');
  assert.equal(ok('admin', 'me').role, 'super_admin');
  assert.equal(ok('a', 'me').role, 'petugas');
  err('b', 'userList', {}, 'FORBIDDEN');
  err('b', 'projectSave', { name: 'X' }, 'FORBIDDEN');
  ok('admin', 'userSave', { email: 'a@suster.test', role: 'petugas', active: false });
  err('a', 'me', {}, 'UNAUTHENTICATED');
  ok('b', 'logout');
  err('b', 'me', {}, 'UNAUTHENTICATED');
});

test('dua project dengan struktur spreadsheet berbeda berjalan tanpa saling memengaruhi', () => {
  const { gas, ok, project } = world();
  const a = project('Survei A', gas.book('DB A', 'DATA BANGUNAN', GEDUNG));
  const b = project('Survei B', gas.book('DB B', 'DATA DRAINASE', DRAINASE), { photos: [{ name: 'Hulu', required: true, min: 1, max: 1 }] });
  const get = x => ok('admin', 'projectList').find(p => p.id === x.id).config;
  const before = get(a);
  assert.equal(before.source.headerRow, 3);
  assert.deepEqual(before.source.mapping, { id: ['No'], desa: 'Desa', alamat: 'Alamat', nama: 'Nama Bangunan', extra: ['Catatan'] });
  assert.equal(get(b).source.mapping.nama, 'Nama Saluran');
  assert.deepEqual(ok('a', 'objectList', { projectId: a.id }).objects.map(o => o.key), ['001', '002', '003']);
  assert.deepEqual(ok('a', 'objectList', { projectId: b.id }).objects[0].missing, ['Hulu']);
  const c = gas.book('DB C', 'BARU', DRAINASE);
  ok('admin', 'sourceSave', { projectId: b.id, spreadsheetId: c.getId(), sheetId: 101, headerRow: 1, mapping: { id: ['ID'], nama: 'Nama Saluran' } });
  assert.deepEqual(get(a), before);
});

test('akses project: bukan anggota, cakupan desa, viewer', () => {
  const { gas, ok, err, project, begin } = world();
  const p = project('A', gas.book('DB', 'DATA', GEDUNG));
  const projectId = p.id;
  assert.deepEqual(ok('asing', 'projectList'), []);
  ['objectList', 'dashboard', 'photoList', 'monitoring', 'memberList', 'activityList'].forEach(x => err('asing', x, { projectId }, 'NOT_FOUND'));
  err('a', 'projectConfigSave', { projectId, section: 'gps', value: { maxAccuracy: 1 } }, 'FORBIDDEN');
  ok('admin', 'memberSave', { projectId, emails: ['a@suster.test'], role: 'petugas', scope: { type: 'desa', values: ['Gresik'] } });
  assert.deepEqual(ok('a', 'objectList', { projectId }).objects.map(o => o.key), ['003']);
  err('a', 'tagAssign', { projectId, key: '001' }, 'NOT_FOUND');
  ok('admin', 'memberSave', { projectId, emails: ['v@suster.test'], role: 'viewer', scope: { type: 'all' } });
  assert.equal(ok('v', 'objectList', { projectId }).objects.length, 3);
  err('v', 'photoBegin', begin(p, '001'), 'FORBIDDEN');
  assert.deepEqual(ok('admin', 'monitoring', { projectId }).map(m => m.objects), [1, 3]);
});

test('admin survei tidak bisa menghubungkan file akun SUSTER yang bukan haknya, termasuk database', () => {
  const { gas, ok, err } = world();
  ok('admin', 'userSave', { email: 'adm2@suster.test', role: 'admin' });
  const projectId = ok('adm2', 'projectSave', { name: 'X' }).id;
  const secret = gas.book('Rahasia', 'S', DRAINASE);
  const inspect = b => ({ projectId, url: b.getId() });
  err('adm2', 'sheetInspect', inspect(secret), 'FORBIDDEN');
  secret.shared['adm2@suster.test'] = 'VIEW';
  err('adm2', 'sheetInspect', inspect(secret), 'FORBIDDEN');
  secret.shared['adm2@suster.test'] = 'EDIT';
  ok('adm2', 'sheetInspect', inspect(secret));
  err('admin', 'sheetInspect', inspect([...gas.books.values()].find(b => b.name === 'SUSTER_DB')), 'FORBIDDEN');
  err('adm2', 'sheetInspect', inspect(gas.book('Milik adm2', 'S', DRAINASE, 'adm2@suster.test')), 'NO_ACCESS');
});

test('nomor urut: unik per kelompok, tetap untuk objek yang sama, aman setelah diatur ulang', () => {
  const { gas, ok, project } = world();
  const rows = [['ID', 'Desa', 'Nama'], ...Array.from({ length: 30 }, (_, i) => ['O' + i, i % 3 ? 'Kebomas' : 'Gresik', 'N' + i])];
  const book = gas.book('DB', 'DATA', rows);
  const p = project('A', book);
  const tag = (who, key) => ok(who, 'tagAssign', { projectId: p.id, key }).tag;
  const tags = rows.slice(1).map((r, i) => tag(i % 2 ? 'a' : 'b', r[0]));
  assert.equal(new Set(tags).size, 30);
  assert.deepEqual(tags.slice(0, 4), ['GRESIK-001', 'KEBOMAS-001', 'KEBOMAS-002', 'GRESIK-002']);
  assert.equal(tag('b', 'O0'), 'GRESIK-001');
  ok('admin', 'sequenceReset', { projectId: p.id, group: 'GRESIK', next: 1 });
  book.getSheets()[0].appendRow(['O99', 'Gresik', 'Baru']);
  assert.equal(tag('a', 'O99'), 'GRESIK-011');
});

test('tulis database ditolak selama eksekusi lain memegang lock', () => {
  const { gas, ok, err, project } = world();
  const p = project('A', gas.book('DB', 'DATA', GEDUNG));
  ok('a', 'me');
  gas.state.locked = true;
  err('a', 'tagAssign', { projectId: p.id, key: '001' }, 'BUSY');
  gas.state.locked = false;
  ok('a', 'tagAssign', { projectId: p.id, key: '001' });
});

test('dua petugas tidak bisa mengerjakan objek yang sama, admin dapat melepas kunci', () => {
  const { gas, ok, err, project } = world();
  const d = { projectId: project('A', gas.book('DB', 'DATA', GEDUNG)).id, key: '001' };
  ok('a', 'tagAssign', d);
  err('b', 'tagAssign', d, 'LOCKED');
  err('b', 'objectUnlock', d, 'FORBIDDEN');
  ok('admin', 'objectUnlock', d);
  ok('b', 'tagAssign', d);
});

test('unggah penuh: dua versi di folder yang benar, log tercatat, pengiriman ulang tidak menggandakan', () => {
  const { gas, ok, project, upload } = world();
  const book = gas.book('DB', 'DATA', GEDUNG);
  const p = project('Survei Bangunan', book);
  const id = upload('a', p, '001');
  ok('a', 'photoFile', { id, kind: 'original', base64: JPEG });
  assert.equal(ok('a', 'photoSync', { id }).status, 'completed');
  ok('a', 'photoSync', { id });
  assert.equal(gas.state.uploads, 2);
  const tree = f => Object.fromEntries(f.children.map(c => [c.name.replace(id, 'ID'), c.children ? tree(c) : 1]));
  assert.deepEqual(tree(gas.root), {
    SUSTER: { 'Survei Bangunan': { Kebomas: { 'KEBOMAS-001': {
      ORIGINAL: { 'KEBOMAS-001_Tampak Depan_ID_ORIGINAL.jpg': 1 }, GEOTAGGED: { 'KEBOMAS-001_Tampak Depan_ID_GEOTAGGED.jpg': 1 }
    } } } }
  });
  const log = book.getSheetByName('APP_FOTO_LOG').rows;
  assert.equal(log.length, 2);
  const rec = Object.fromEntries(log[0].map((h, i) => [h, log[1][i]]));
  assert.equal(rec['ID Objek'], '001');
  assert.equal(rec.Tag, 'KEBOMAS-001');
  assert.equal(rec.Latitude, -7.16);
  assert.match(rec.Alamat, /Alamat contoh/);
  assert.ok(ok('a', 'photoImage', { id }).startsWith('data:image/jpeg'));
  assert.equal(ok('a', 'objectComplete', { projectId: p.id, key: '001' }).status, 'selesai');
  assert.equal(ok('admin', 'dashboard', { projectId: p.id }).done, 1);
});

test('folder yang dihapus di Drive dibuat ulang tanpa duplikat', () => {
  const { gas, ok, project, upload } = world();
  const p = project('A', gas.book('DB', 'DATA', GEDUNG));
  upload('a', p, '001');
  gas.root.children[0].trashed = true;
  upload('a', p, '002');
  upload('a', p, '003');
  assert.equal(gas.root.children.filter(f => !f.trashed).length, 1);
});

test('spreadsheet gagal: file tidak diunggah ulang, retry otomatis menyelesaikan', () => {
  const { gas, ok, err, project, upload } = world();
  const book = gas.book('DB', 'DATA', GEDUNG);
  const p = project('A', book);
  const id = upload('a', p, '001');
  const log = book.getSheetByName('APP_FOTO_LOG');
  log.setName('DIPINDAH');
  const r = ok('a', 'photoSync', { id });
  assert.equal(r.status, 'spreadsheet_pending');
  assert.match(r.error, /belum dibuat/);
  err('a', 'objectComplete', { projectId: p.id, key: '001' }, 'INVALID');
  log.setName('APP_FOTO_LOG');
  gas.run('Db.reset(); retryPendingSyncs();');
  assert.equal(gas.db('photos')[0].status, 'completed');
  assert.equal(gas.state.uploads, 2);
  assert.equal(log.rows.length, 2);
});

test('kuota Drive habis dilaporkan dan unggahan bisa dilanjutkan', () => {
  const { gas, ok, err, project, begin } = world();
  const p = project('A', gas.book('DB', 'DATA', GEDUNG));
  ok('a', 'tagAssign', { projectId: p.id, key: '001' });
  const b = begin(p, '001');
  ok('a', 'photoBegin', b);
  gas.state.drive = 'The user has exceeded their Drive storage quota';
  assert.match(err('a', 'photoFile', { id: b.id, kind: 'original', base64: JPEG }, 'DRIVE_ERROR').error, /Kuota/);
  assert.equal(gas.db('photos')[0].status, 'uploading');
  gas.state.drive = null;
  ok('a', 'photoFile', { id: b.id, kind: 'original', base64: JPEG });
});

test('mode baris: kolom bergeser dan baris diurutkan ulang tetap menulis ke objek yang benar', () => {
  const { gas, ok, project, upload } = world();
  const book = gas.book('DB', 'DATA', GEDUNG);
  const rowMap = [{ value: 'tag', header: 'Tag SUSTER' }, { value: 'photo_urls', header: 'Link Foto' }, { value: 'status', header: 'Hasil' }];
  const p = project('A', book, { sync: { mode: 'both', logSheetName: 'LOG', rowMap } });
  const data = book.getSheets()[0].rows;
  const id = upload('a', p, '001');
  [data[3], data[5]] = [data[5], data[3]];
  data.forEach(r => r.unshift('kolom baru'));
  assert.equal(ok('a', 'photoSync', { id }).status, 'completed');
  ok('a', 'objectComplete', { projectId: p.id, key: '001' });
  const col = h => data[2].indexOf(h);
  const row = key => data.find(r => r[col('No')] === key);
  assert.equal(row('001')[col('Tag SUSTER')], 'KEBOMAS-001');
  assert.equal(row('001')[col('Hasil')], 'Selesai');
  assert.equal(row('001')[col('Catatan')], 'penting');
  assert.ok(!row('003')[col('Tag SUSTER')]);
});

test('mode baris: sel yang sudah berisi data lain tidak ditimpa', () => {
  const { gas, ok, project, upload } = world();
  const book = gas.book('DB', 'DATA', GEDUNG);
  const p = project('A', book, { sync: { mode: 'row', rowMap: [{ value: 'tag', header: 'Tag SUSTER' }] } });
  const id = upload('a', p, '001');
  const row = book.getSheets()[0].rows[3];
  row[5] = 'isian manual';
  const r = ok('a', 'photoSync', { id });
  assert.equal(r.status, 'spreadsheet_pending');
  assert.match(r.error, /tidak ditimpa/);
  assert.equal(row[5], 'isian manual');
});

test('perubahan struktur: aman diperbarui, berisiko dihentikan sampai divalidasi', () => {
  const { gas, ok, err, project } = world();
  const book = gas.book('DB', 'DATA', GEDUNG);
  const projectId = project('A', book).id;
  const sheet = book.getSheets()[0];
  sheet.setName('NAMA BARU');
  sheet.rows[2].push('Kolom Tambahan');
  let r = ok('admin', 'sourceCheck', { projectId });
  assert.deepEqual(r.diff.added, ['Kolom Tambahan']);
  assert.equal(r.source.sheetName, 'NAMA BARU');
  sheet.rows[2][2] = 'Judul Lain';
  r = ok('admin', 'sourceCheck', { projectId });
  assert.equal(r.ok, false);
  assert.match(r.source.warning, /Nama Bangunan/);
  err('a', 'objectList', { projectId }, 'SCHEMA_CHANGED');
});

test('ID kosong atau kembar dilaporkan dan tidak bisa disurvei', () => {
  const { gas, ok, project } = world();
  const p = project('A', gas.book('DB', 'DATA', [['ID', 'Desa', 'Nama'], ['1', 'X', 'a'], ['1', 'X', 'b'], ['', 'X', 'c'], ['2', 'X', 'd']]));
  const r = ok('admin', 'objectList', { projectId: p.id });
  assert.deepEqual(r.objects.map(o => o.key), ['2']);
  assert.deepEqual(r.issues, { blank: 1, duplicates: ['1'] });
});

test('backend menolak foto yang melanggar aturan', () => {
  const { gas, ok, err, project, begin, upload } = world();
  const p = project('A', gas.book('DB', 'DATA', GEDUNG));
  const bad = over => err('a', 'photoBegin', begin(p, '001', over), 'INVALID');
  bad({});
  ok('a', 'tagAssign', { projectId: p.id, key: '001' });
  [{ source: 'gallery' }, { accuracy: 900 }, { lat: null, lng: null }, { lat: 200 }, { id: 'x' }].forEach(bad);
  err('a', 'objectComplete', { projectId: p.id, key: '001' }, 'INVALID');
  const b = begin(p, '001');
  ok('a', 'photoBegin', b);
  err('a', 'photoFile', { id: b.id, kind: 'original', base64: Buffer.from('<script>').toString('base64') }, 'INVALID');
  err('b', 'photoFile', { id: b.id, kind: 'original', base64: JPEG }, 'NOT_FOUND');
  upload('a', p, '001');
  bad({});
  ok('a', 'photoVoid', { id: b.id });
  ok('a', 'photoBegin', begin(p, '001'));
});

test('membatalkan foto membuka lagi objek yang selesai dan menandai log', () => {
  const { gas, ok, project, upload } = world();
  const book = gas.book('DB', 'DATA', GEDUNG);
  const d = { projectId: project('A', book).id, key: '001' };
  const p = ok('admin', 'projectList')[0];
  const id = upload('a', { id: p.id, photos: p.config.photos }, '001');
  ok('a', 'photoSync', { id });
  ok('a', 'objectComplete', d);
  ok('a', 'photoVoid', { id });
  assert.equal(ok('a', 'objectGet', d).status, 'proses');
  assert.equal(book.getSheetByName('APP_FOTO_LOG').rows[1].at(-1), 'Dibatalkan');
});

test('mode Drive petugas: hanya file milik petugas yang sudah dibagikan yang diterima', () => {
  const { gas, ok, err, project, begin } = world();
  const p = project('A', gas.book('DB', 'DATA', GEDUNG), { drive: { mode: 'petugas' } });
  ok('a', 'tagAssign', { projectId: p.id, key: '001' });
  const b = begin(p, '001');
  ok('a', 'photoBegin', b);
  err('a', 'photoFile', { id: b.id, kind: 'original', base64: JPEG }, 'INVALID');
  const file = o => new gas.File(gas.blobOf([], 'image/jpeg', 'f.jpg'), o);
  const [f1, f2, foreign] = [file('a@suster.test'), file('a@suster.test'), file(gas.owner)];
  const send = (x, y) => ({ id: b.id, originalFileId: x.getId(), geotaggedFileId: y.getId() });
  err('a', 'photoExternal', send(f1, f2), 'NO_ACCESS');
  [f1, f2].forEach(f => { f.shared[gas.owner] = 'VIEW'; });
  err('a', 'photoExternal', send(foreign, f2), 'FORBIDDEN');
  assert.equal(ok('a', 'photoExternal', send(f1, f2)).status, 'drive_uploaded');
});

test('teks yang mirip formula tidak dijalankan di spreadsheet', () => {
  const { gas, ok, project, upload } = world();
  const book = gas.book('DB', 'DATA', [['ID', 'Desa', 'Nama'], ['7', '=HYPERLINK("x")', '=1+1']]);
  const p = project('A', book);
  ok('a', 'photoSync', { id: upload('a', p, '7') });
  const row = book.getSheetByName('APP_FOTO_LOG').rows[1];
  assert.deepEqual(row.slice(1, 4), ['7', '=1+1', '=HYPERLINK("x")']);
  assert.ok(!row.includes('#FORMULA!'));
});

test('tag: semua jenis field dan template yang salah', () => {
  const { gas, ok, err, project } = world();
  const projectId = project('A', gas.book('DB', 'DATA', GEDUNG)).id;
  const save = value => ({ projectId, section: 'tag', value });
  err('admin', 'projectConfigSave', save({ ...TAG, template: '{{tidak_ada}}' }), 'INVALID');
  ok('admin', 'projectConfigSave', save({
    fields: [
      { key: 'jenis', label: 'Jenis', type: 'multiselect', options: ['Atap', 'Dinding'], required: true }, { key: 'lantai', label: 'Lantai', type: 'number', required: true },
      { key: 'rusak', label: 'Rusak', type: 'checkbox' }, { key: 'no', label: 'No', type: 'sequence' }
    ],
    template: '{{jenis}}/L{{lantai}}/{{rusak}}/{{no}}', sequence: { digits: 2, start: 5, prefix: 'S', groupBy: ['lantai'] }
  }));
  const assign = values => ({ projectId, key: '002', values });
  err('a', 'tagAssign', assign({ jenis: ['Lain'], lantai: 1 }), 'INVALID');
  err('a', 'tagAssign', assign({ jenis: ['Atap'], lantai: 'dua' }), 'INVALID');
  assert.equal(ok('a', 'tagAssign', assign({ jenis: ['Atap', 'Dinding'], lantai: 2, rusak: true })).tag, 'ATAP-DINDING/L2/YA/S05');
});
