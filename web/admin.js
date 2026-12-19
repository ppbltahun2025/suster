import { call, cached, toBase64, dataUrlToBlob } from './api.js';
import { h, fill, toast, act, button, field, check, select, dialog, confirmBox, empty, head, note, state, figure, table, progress, badge, OBJECT_STATUS, PHOTO_STATUS, distinct, time, coords, csv } from './ui.js';
import { drawWatermark, watermarkLines } from './watermark.js';
import { projectLogo } from './queue.js';
import { photoCard, photoDetail } from './field.js';

const noProject = app => empty('Belum ada kegiatan survei', ['admin', 'super_admin'].includes(app.user.role) ? 'Buat kegiatan pertama, lalu hubungkan spreadsheet-nya.' : 'Anda belum ditambahkan ke kegiatan mana pun.',
  ['admin', 'super_admin'].includes(app.user.role) ? h('a', { class: 'button', href: '#/manajemen' }, 'Buka manajemen survei') : null);
const saver = (app, section) => async value => { const p = await call('projectConfigSave', { projectId: app.project.id, section, value }); toast('Perubahan disimpan.'); app.accept(p); };
const input = (value, props = {}) => h('input', { type: 'text', value: value ?? '', ...props });
const lines = text => text.split(/[\n,;]+/).map(s => s.trim()).filter(Boolean);

/* ---------- Dashboard ---------- */
export async function dashboard(app) {
  if (!app.project) return noProject(app);
  const p = app.project;
  const d = await cached('dashboard', { projectId: p.id });
  const ready = d.connection === 'ok';
  const setup = p.role === 'admin' ? [
    [!!p.config.source, 'Hubungkan spreadsheet', 'spreadsheet'], [!!p.config.photos.length, 'Atur kategori foto', 'foto'],
    [p.status === 'aktif', 'Aktifkan kegiatan', 'manajemen']
  ].filter(x => !x[0]) : [];
  return h('div', null, head('Dashboard', p.name),
    setup.length ? h('section', { class: 'panel' }, h('h2', null, 'Langkah yang belum selesai'), h('ul', null, setup.map(([, t, r]) => h('li', null, h('a', { href: '#/' + r }, t))))) : null,
    !ready && p.config.source ? note(d.connection, 'bad') : null,
    d.failed ? note([`${d.failed} foto gagal atau tertahan. `, p.role === 'admin' ? h('a', { href: '#/sinkron' }, 'Periksa sinkronisasi') : null], 'bad') : null,
    ready ? h('section', { class: 'panel' }, h('h2', null, `${d.done} dari ${d.objects} objek selesai`), progress(d.done, d.process, d.objects),
      h('div', { class: 'figures', style: 'margin-top:16px' }, figure(d.process, 'objek dalam proses'), figure(d.objects - d.done - d.process, 'objek belum dimulai'), figure(d.incomplete, 'objek dengan foto wajib kurang'))) : null,
    h('section', { class: 'panel' }, h('h2', null, 'Dokumentasi'), h('div', { class: 'figures' }, figure(d.photos, 'foto tercatat'), figure(d.completed, 'tersinkron'), figure(d.pending, 'sedang diproses'), figure(d.failed, 'gagal atau tertahan'))),
    h('p', { class: 'muted' }, `Anda dapat melihat ${d.projects} kegiatan, ${d.active} di antaranya aktif.`));
}

/* ---------- Manajemen survei ---------- */
export async function projects(app) {
  const edit = p => {
    const name = input(p?.name, { required: true, maxlength: '100' });
    const desc = h('textarea', { rows: '3', maxlength: '500', value: p?.description || '' });
    const d = dialog('', h('form', { class: 'in', onsubmit: act(async () => {
      const saved = await call('projectSave', { id: p?.id, name: name.value, description: desc.value });
      d.close();
      await app.reload(saved.id);
      if (p) app.refresh(); else app.choose(saved.id, '#/spreadsheet');
    }) }, h('h2', null, p ? 'Edit kegiatan' : 'Kegiatan baru'), field('Nama kegiatan', name), field('Keterangan', desc),
    h('div', { class: 'row end' }, button('Batal', () => d.close()), h('button', { class: 'primary' }, 'Simpan'))));
  };
  const status = (p, s) => async () => {
    if (s === 'arsip' && !await confirmBox('Arsipkan kegiatan?', `Petugas tidak lagi melihat "${p.name}". Data, foto, dan spreadsheet tidak dihapus, dan kegiatan bisa diaktifkan lagi.`, 'Arsipkan', true)) return;
    app.accept(await call('projectStatus', { id: p.id, status: s }));
  };
  const create = ['admin', 'super_admin'].includes(app.user.role) ? button('Buat kegiatan', () => edit(), 'primary') : null;
  const list = app.projects.filter(p => p.role === 'admin');
  return h('div', null, head('Manajemen survei', 'Tiap kegiatan punya spreadsheet, kategori foto, tag, dan folder Drive sendiri.', create),
    !list.length ? empty('Belum ada kegiatan', 'Buat kegiatan pertama untuk mulai menghubungkan spreadsheet.') :
      h('ul', { class: 'list' }, list.map(p => h('li', null, h('div', { class: 'item', style: 'flex-wrap:wrap' },
        h('div', null, h('h3', null, p.name), h('div', { class: 'small muted' }, p.config.source ? `${p.config.source.spreadsheetName}, ${p.config.source.sheetName}` : 'Spreadsheet belum dihubungkan', h('br'),
          p.config.drive.mode === 'admin' ? 'Drive admin' : 'Drive petugas'), state({ aktif: 'Aktif', nonaktif: 'Nonaktif', arsip: 'Arsip' }[p.status], p.status === 'aktif' ? 'good' : '')),
        h('div', { class: 'row' }, p.id === app.project?.id ? null : button('Pilih', () => app.choose(p.id)), button('Edit', () => edit(p)),
          p.status === 'aktif' ? button('Nonaktifkan', status(p, 'nonaktif')) : button('Aktifkan', status(p, 'aktif')),
          p.status === 'arsip' ? null : button('Arsipkan', status(p, 'arsip'), 'danger')))))));
}

/* ---------- Spreadsheet ---------- */
const MAP_FIELDS = [['nama', 'Nama objek'], ['kecamatan', 'Kecamatan'], ['desa', 'Desa'], ['alamat', 'Alamat'], ['kategori', 'Kategori'], ['status', 'Status']];
export async function spreadsheet(app) {
  if (!app.project) return noProject(app);
  const projectId = app.project.id;
  const source = app.project.config.source;
  const out = h('div');
  const url = input(source?.url, { required: true, placeholder: 'https://docs.google.com/spreadsheets/d/...' });

  const result = r => {
    if (!r.ok) return note(r.error, 'bad');
    const { added, removed, moved } = r.diff;
    const changes = [added.length && 'Kolom baru: ' + added.join(', '), removed.length && 'Kolom dihapus: ' + removed.join(', '), moved && 'Urutan kolom berubah'].filter(Boolean);
    return [note(`Terbaca ${r.total} objek. ${changes.length ? changes.join('. ') + '. Pemetaan tetap aman.' : 'Struktur sesuai.'}`),
      r.issues.blank || r.issues.duplicates.length ? note(`${r.issues.blank} baris tanpa ID dan ${r.issues.duplicates.length} ID kembar tidak bisa disurvei.${r.issues.duplicates.length ? ' ID kembar: ' + r.issues.duplicates.slice(0, 10).join(', ') : ''}`, 'warn') : null,
      table(['ID', 'Nama', 'Kecamatan', 'Desa', 'Alamat'], r.sample.map(o => [o.key, o.nama, o.kecamatan, o.desa, o.alamat]))];
  };

  const mapping = info => {
    const keep = source && source.spreadsheetId === info.spreadsheetId && source.sheetId === info.sheetId ? source.mapping : info.suggestion;
    const headers = info.headers.filter(Boolean);
    const has = x => (headers.includes(x) ? x : '');
    const opts = [['', 'Tidak dipakai'], ...headers];
    const id1 = select([['', 'Pilih kolom'], ...headers], has(keep.id[0]));
    const id2 = select([['', 'Tidak perlu'], ...headers], has(keep.id[1]));
    const fields = MAP_FIELDS.map(([k, label]) => [k, label, select(opts, has(keep[k]))]);
    const extra = headers.map(x => check(x, (keep.extra || []).includes(x)));
    const headerRow = input(info.headerRow, { type: 'number', min: '1', max: '40' });
    out.replaceChildren(h('section', { class: 'panel' }, h('h2', null, 'Pemetaan kolom'),
      h('p', { class: 'muted' }, 'SUSTER mengisi saran dari nama header. Periksa dan ubah bila perlu.'),
      h('div', { class: 'row', style: 'align-items:end;margin-bottom:14px' }, h('div', { style: 'width:150px' }, field('Baris header', headerRow)), button('Baca ulang header', () => inspect(info.sheetId, Number(headerRow.value)))),
      h('p', { class: 'muted small' }, 'Pratinjau data'), table(headers, info.preview.map(r => info.headers.flatMap((x, i) => (x ? [r[i]] : [])))),
      h('div', { class: 'grid2', style: 'margin-top:20px' }, field('ID objek (wajib)', id1, 'Harus unik dan tidak berubah. Nomor baris tidak dipakai sebagai identitas.'), field('ID objek tambahan', id2, 'Pakai bila satu kolom belum cukup unik.'),
        fields.map(([, label, el]) => field(label, el))),
      h('fieldset', null, h('legend', null, 'Data pendukung yang dilihat petugas'), h('div', { class: 'grid2' }, extra)),
      button('Simpan pemetaan', async () => {
        const m = { id: [id1.value, id2.value].filter(Boolean), extra: headers.filter((_, i) => extra[i].input.checked) };
        fields.forEach(([k, , el]) => { if (el.value) m[k] = el.value; });
        const r = await call('sourceSave', { projectId, spreadsheetId: info.spreadsheetId, sheetId: info.sheetId, headerRow: info.headerRow, mapping: m });
        app.project.config.source = r.source;
        toast('Spreadsheet terhubung.');
        out.replaceChildren(h('section', { class: 'panel' }, result(r), h('p', { style: 'margin-top:16px' }, h('a', { href: '#/foto' }, 'Lanjut mengatur kategori foto'))));
      }, 'primary')));
  };

  const inspect = async (sheetId, headerRow) => {
    const info = await call('sheetInspect', { projectId, url: url.value, sheetId, headerRow });
    if (sheetId !== undefined) return mapping(info);
    const sheet = select(info.sheets.map(s => [s.sheetId, `${s.name} (${s.rows} baris, ${s.columns} kolom)`]), source?.spreadsheetId === info.spreadsheetId ? source.sheetId : info.sheets[0].sheetId);
    out.replaceChildren(h('section', { class: 'panel' }, h('h2', null, info.spreadsheetName), field('Worksheet', sheet), button('Baca worksheet', () => inspect(Number(sheet.value)), 'primary')));
  };

  return h('div', null, head('Spreadsheet', 'Sumber daftar objek untuk ' + app.project.name + '.'),
    source?.warning ? note(source.warning, 'bad') : null,
    source ? h('section', { class: 'panel' }, h('h2', null, source.spreadsheetName), h('p', null, `Worksheet ${source.sheetName}, header di baris ${source.headerRow}. ID objek dari ${source.mapping.id.join(' + ')}.`, h('br'), h('span', { class: 'muted small' }, 'Diperiksa ' + time(source.checkedAt))),
      h('div', { class: 'row' }, button('Periksa struktur', async () => { const r = await call('sourceCheck', { projectId }); app.project.config.source = r.source; out.replaceChildren(h('section', { class: 'panel' }, result(r))); }),
        h('a', { class: 'button', href: source.url, target: '_blank', rel: 'noopener' }, 'Buka spreadsheet'),
        button('Putuskan', async () => { if (await confirmBox('Putuskan spreadsheet?', 'Kegiatan tidak bisa dipakai petugas sampai spreadsheet dihubungkan lagi. Isi spreadsheet tidak diubah.', 'Putuskan', true)) { await call('sourceDisconnect', { projectId }); await app.reload(); app.refresh(); } }, 'danger'))) : null,
    h('form', { class: 'panel', onsubmit: act(() => inspect()) }, h('h2', null, source ? 'Ubah sumber atau pemetaan' : 'Hubungkan spreadsheet'),
      h('p', null, 'Bagikan spreadsheet sebagai Editor ke ', h('strong', null, app.user.account), '. Spreadsheet tidak perlu dibuka untuk umum.'),
      field('URL atau ID Google Spreadsheet', url), h('button', { class: 'primary' }, 'Periksa akses')), out);
}

/* ---------- Kategori foto ---------- */
export function photoRules(app) {
  if (!app.project) return noProject(app);
  const save = saver(app, 'photos');
  const rows = structuredClone(app.project.config.photos);
  const box = h('div');
  const draw = () => box.replaceChildren(...(rows.length ? rows.map((r, i) => h('fieldset', null, h('legend', null, `Kategori ${i + 1}`),
    h('div', { class: 'grid2' }, field('Nama', input(r.name, { maxlength: '60', oninput: e => { r.name = e.target.value; } })), field('Petunjuk pengambilan', input(r.hint, { maxlength: '300', oninput: e => { r.hint = e.target.value; } })),
      field('Jumlah minimal', input(r.min, { type: 'number', min: '0', max: '50', oninput: e => { r.min = e.target.value; } })), field('Jumlah maksimal', input(r.max, { type: 'number', min: '1', max: '50', oninput: e => { r.max = e.target.value; } }))),
    h('div', { class: 'row' }, check('Wajib', r.required, v => { r.required = v; }), check('Boleh dari galeri', r.gallery, v => { r.gallery = v; }), h('span', { style: 'flex:1' }),
      i ? button('Naik', () => { rows.splice(i - 1, 0, rows.splice(i, 1)[0]); draw(); }) : null, i < rows.length - 1 ? button('Turun', () => { rows.splice(i + 1, 0, rows.splice(i, 1)[0]); draw(); }) : null,
      button('Hapus', () => { rows.splice(i, 1); draw(); }, 'danger')))) : [empty('Belum ada kategori foto', 'Tambahkan foto yang harus diambil petugas, misalnya tampak depan atau kondisi hulu.')]));
  draw();
  return h('div', null, head('Kategori foto', 'Tanpa izin galeri, petugas harus memotret langsung dengan kamera.'), box,
    h('div', { class: 'row' }, button('Tambah kategori', () => { rows.push({ name: '', hint: '', required: true, min: 1, max: 3, gallery: false }); draw(); box.lastChild.querySelector('input').focus(); }), button('Simpan', () => save(rows), 'primary')));
}

/* ---------- Tag ---------- */
const TYPES = [['dropdown', 'Dropdown'], ['multiselect', 'Pilihan ganda'], ['text', 'Teks'], ['number', 'Angka'], ['checkbox', 'Centang'], ['sequence', 'Nomor urut otomatis']];
const toKey = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, '').slice(0, 40);
export async function tagRules(app) {
  if (!app.project) return noProject(app);
  const projectId = app.project.id;
  const counters = await call('sequenceList', { projectId });
  const save = saver(app, 'tag');
  const t = structuredClone(app.project.config.tag);
  const box = h('div'), groups = h('div', { class: 'row' }), tokens = h('div', { class: 'row', style: 'margin-bottom:14px' });
  const preview = h('span', { class: 'plate' });
  const template = input(t.template, { maxlength: '200', oninput: () => { t.template = template.value; show(); } });

  const show = () => {
    const sample = f => f.type === 'sequence' ? t.sequence.prefix + String(t.sequence.start).padStart(Number(t.sequence.digits) || 1, '0') : f.options[0] || f.label || f.key;
    const text = t.template.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (m, k) => { const f = t.fields.find(x => x.key === k); return f ? sample(f) : m; });
    preview.textContent = (t.uppercase ? text.toUpperCase() : text) || 'Format masih kosong';
    tokens.replaceChildren(...t.fields.filter(f => f.key).map(f => button('Sisipkan ' + f.label, () => { template.value += `${template.value ? '-' : ''}{{${f.key}}}`; t.template = template.value; show(); })));
    groups.replaceChildren(...t.fields.filter(f => f.key && f.type !== 'sequence').map(f => check(f.label, t.sequence.groupBy.includes(f.key), v => { t.sequence.groupBy = t.sequence.groupBy.filter(k => k !== f.key).concat(v ? f.key : []); })));
  };
  const draw = () => {
    box.replaceChildren(...t.fields.map((f, i) => h('fieldset', null, h('legend', null, f.label || 'Field baru'),
      h('div', { class: 'grid2' },
        field('Label', input(f.label, { maxlength: '60', onchange: e => {
          f.label = e.target.value;
          if (!f.key) f.key = toKey(f.label);
          draw();
        } })),
        field('Jenis', select(TYPES, f.type, v => { f.type = v; if (v === 'sequence') { f.source = ''; t.sequence.groupBy = t.sequence.groupBy.filter(k => k !== f.key); } draw(); })),
        f.type === 'sequence' ? null : field('Isi dari kolom spreadsheet', select([['', 'Diisi petugas'], ...MAP_FIELDS], f.source || '', v => { f.source = v; }), 'Bila kolomnya kosong, petugas mengisi sendiri.')),
      ['dropdown', 'multiselect'].includes(f.type) ? field('Pilihan, satu per baris', h('textarea', { rows: '4', value: f.options.join('\n'), onchange: e => { f.options = lines(e.target.value); show(); } })) : null,
      h('div', { class: 'row' }, f.type === 'sequence' ? null : check('Wajib diisi', f.required, v => { f.required = v; }), f.key && h('span', { class: 'muted small' }, `Kode {{${f.key}}}`), h('span', { style: 'flex:1' }),
        button('Hapus field', () => { t.fields.splice(i, 1); t.sequence.groupBy = t.sequence.groupBy.filter(k => k !== f.key); draw(); }, 'danger')))));
    show();
  };
  draw();
  const s = t.sequence;
  const seq = (k, props) => input(s[k], { ...props, oninput: e => { s[k] = e.target.value; show(); } });
  return h('div', null, head('Tag dan nomor urut', 'Tag menjadi nama folder objek, tercetak di foto, dan tercatat di spreadsheet.'), box,
    button('Tambah field', () => { t.fields.push({ key: '', label: '', type: 'dropdown', options: [], required: true, source: '' }); draw(); box.lastChild.querySelector('input').focus(); }),
    h('section', { class: 'panel', style: 'margin-top:16px' }, h('h2', null, 'Format tag'), field('Format', template, 'Contoh: {{desa}}-{{nomor_urut}}'), tokens, check('Ubah menjadi huruf besar', t.uppercase, v => { t.uppercase = v; show(); }), h('p', { class: 'muted small' }, 'Contoh hasil'), preview),
    h('section', { class: 'panel' }, h('h2', null, 'Nomor urut'), h('div', { class: 'grid2' }, field('Jumlah digit', seq('digits', { type: 'number', min: '1', max: '10' })), field('Mulai dari', seq('start', { type: 'number', min: '0' })), field('Prefix', seq('prefix', { maxlength: '20' }))),
      h('p', null, 'Nomor dihitung terpisah untuk tiap gabungan:'), groups),
    button('Simpan', () => save(t), 'primary'),
    counters.length ? h('section', { class: 'panel', style: 'margin-top:16px' }, h('h2', null, 'Penghitung nomor urut'), table(['Kelompok', 'Nomor terakhir', ''], counters.map(c => [c.group || 'Semua objek', c.value, button('Atur ulang', () => {
      const next = input(c.value + 1, { type: 'number', min: '0', required: true });
      const d = dialog('', h('form', { class: 'in', onsubmit: act(async () => { await call('sequenceReset', { projectId, group: c.group, next: Number(next.value) }); d.close(); app.refresh(); }) },
        h('h2', null, 'Atur ulang nomor urut'), field('Nomor berikutnya', next, 'Nomor yang sudah dipakai objek tetap dilewati.'), h('div', { class: 'row end' }, button('Batal', () => d.close()), h('button', { class: 'primary' }, 'Simpan'))));
    })]))) : null);
}

/* ---------- Watermark dan GPS ---------- */
const ITEMS = { app: 'SUSTER', project: 'Nama kegiatan', category: 'Kategori foto', tag: 'Tag', nama: 'Nama objek', desa: 'Desa', kecamatan: 'Kecamatan', address: 'Alamat', coords: 'Koordinat', accuracy: 'Akurasi GPS', petugas: 'Nama petugas', custom: 'Teks tambahan' };
export async function watermark(app) {
  if (!app.project) return noProject(app);
  const p = app.project;
  const w = structuredClone(p.config.watermark);
  const gps = structuredClone(p.config.gps);
  const order = [...w.items, ...Object.keys(ITEMS).filter(i => !w.items.includes(i))];
  const on = new Set(w.items);
  let logo = null, logoError = '';
  try { const blob = await projectLogo(p); logo = blob && await createImageBitmap(blob); } catch (e) { logoError = e.message; }
  const canvas = h('canvas', { width: 1200, height: 900, role: 'img', 'aria-label': 'Contoh watermark pada foto', style: 'width:100%;border-radius:6px;display:block' });
  const draw = () => {
    w.items = order.filter(i => on.has(i));
    const c = canvas.getContext('2d');
    c.fillStyle = '#b9c7d3'; c.fillRect(0, 0, 1200, 520);
    c.fillStyle = '#8d9a86'; c.fillRect(0, 520, 1200, 380);
    c.fillStyle = '#e8e2d4'; c.fillRect(340, 220, 520, 340);
    c.fillStyle = '#6f4a3a'; c.beginPath(); c.moveTo(300, 230); c.lineTo(600, 90); c.lineTo(900, 230); c.fill();
    c.fillStyle = '#4f6475'; c.fillRect(560, 400, 80, 160); c.fillRect(400, 300, 90, 80); c.fillRect(710, 300, 90, 80);
    drawWatermark(c, 1200, 900, w, watermarkLines(w.items, { project: p.name, category: 'Contoh', tag: 'CONTOH-001', nama: 'Nama objek', desa: 'Nama desa', kecamatan: 'Nama kecamatan', address: 'Alamat dari lokasi GPS', lat: 0, lng: 0, accuracy: 8, gpsValid: true, petugas: app.user.name, custom: w.custom }), logo);
  };
  const list = h('div');
  const drawList = () => list.replaceChildren(...order.map((i, n) => h('div', { class: 'row', style: 'justify-content:space-between' }, check(ITEMS[i], on.has(i), v => { v ? on.add(i) : on.delete(i); draw(); }),
    n ? h('button', { type: 'button', 'aria-label': `Naikkan ${ITEMS[i]}`, onclick: () => { order.splice(n - 1, 0, order.splice(n, 1)[0]); drawList(); draw(); } }, 'Naik') : null)));
  const set = (k, num) => v => { w[k] = num ? Number(v) : v; draw(); };
  const range = (k, min, max) => h('input', { type: 'range', min, max, step: '0.05', value: w[k], oninput: e => set(k, true)(e.target.value) });
  const color = k => h('input', { type: 'color', value: w[k], oninput: e => set(k)(e.target.value) });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', onchange: act(async () => {
    if (!file.files[0]) return;
    app.accept(await call('logoSave', { projectId: p.id, base64: await toBase64(file.files[0]) }));
    toast('Logo disimpan.');
  }) });
  drawList();
  draw();
  const acc = input(gps.maxAccuracy, { type: 'number', min: '1', max: '5000' });
  const need = check('Tolak foto tanpa lokasi yang memenuhi batas ini', gps.required);
  return h('div', null, head('Watermark dan GPS', 'Tanggal dan jam tidak pernah dicetak pada foto.'),
    h('div', { class: 'split' }, h('section', { class: 'panel' }, h('h2', null, 'Contoh hasil'), canvas, logoError ? note('Logo tidak dapat dimuat: ' + logoError, 'bad') : null),
      h('section', { class: 'panel' }, h('h2', null, 'Isi dan susunan'), list, field('Teks tambahan', input(w.custom, { maxlength: '120', oninput: e => set('custom')(e.target.value) })))),
    h('section', { class: 'panel' }, h('h2', null, 'Tampilan'), h('div', { class: 'grid2' },
      field('Posisi', select([['bottom-left', 'Kiri bawah'], ['bottom-right', 'Kanan bawah'], ['top-left', 'Kiri atas'], ['top-right', 'Kanan atas'], ['bottom', 'Selebar foto di bawah']], w.position, set('position'))),
      field('Font', select([['sans', 'Sans'], ['condensed', 'Ramping'], ['serif', 'Serif'], ['mono', 'Mono']], w.font, set('font'))), field('Ukuran', range('scale', '0.6', '2')), field('Kepekatan latar', range('opacity', '0', '1')), field('Warna tulisan', color('textColor')), field('Warna latar', color('background'))),
    button('Simpan watermark', () => saver(app, 'watermark')(w), 'primary')),
    h('section', { class: 'panel' }, h('h2', null, 'Logo instansi'), h('p', { class: 'muted' }, 'Opsional. Unggah hanya logo yang berhak Anda gunakan, maksimal 1 MB.'), field('File logo', file),
      w.logoFileId ? button('Hapus logo dari watermark', async () => app.accept(await call('logoSave', { projectId: p.id })), 'danger') : null),
    h('section', { class: 'panel' }, h('h2', null, 'Lokasi GPS'), h('div', { style: 'max-width:260px' }, field('Batas akurasi (meter)', acc)), need, button('Simpan GPS', () => saver(app, 'gps')({ maxAccuracy: acc.value, required: need.input.checked }), 'primary')));
}

/* ---------- Google Drive ---------- */
export function drive(app) {
  if (!app.project) return noProject(app);
  const d = app.project.config.drive;
  const mode = select([['admin', 'Drive admin (disarankan)'], ['petugas', 'Drive petugas']], d.mode);
  const folder = input(d.rootFolderId && 'https://drive.google.com/drive/folders/' + d.rootFolderId, { placeholder: 'Kosongkan untuk memakai folder SUSTER' });
  const template = input(d.folderTemplate, { maxlength: '200' });
  const share = h('textarea', { rows: '3', value: d.shareWith.join('\n') });
  return h('div', null, head('Google Drive', 'Foto original dan geotagged disimpan di folder terpisah. SUSTER tidak pernah membuat file menjadi publik.'),
    h('section', { class: 'panel' }, field('Tempat penyimpanan', mode),
      h('p', { class: 'muted' }, `Drive admin: semua foto masuk ke Drive ${app.user.account} dan petugas tidak perlu menghubungkan apa pun. Drive petugas: foto masuk ke Drive masing-masing petugas, lalu dibagikan ke ${app.user.account}.`),
      field('Folder induk (Drive admin)', folder, d.rootFolderName ? 'Sekarang: ' + d.rootFolderName : `URL folder yang dapat diedit ${app.user.account}.`),
      field('Struktur folder', template, 'Pisahkan tingkat dengan garis miring. Kode yang tersedia: {{project}}, {{id}}, {{tag}}, {{nama}}, {{desa}}, {{kecamatan}}, {{alamat}}, {{kategori}}, {{status}}, dan field tag.'),
      field('Email tambahan yang boleh melihat (Drive petugas)', share, 'Satu email per baris.'),
      button('Simpan', () => saver(app, 'drive')({ mode: mode.value, rootFolderId: folder.value.trim(), folderTemplate: template.value, shareWith: lines(share.value) }), 'primary')));
}

/* ---------- Pengguna ---------- */
const ROLES = { super_admin: 'Super Admin', admin: 'Admin Survei', petugas: 'Petugas Survei', viewer: 'Viewer' };
const SCOPE = { all: 'Semua objek', desa: 'Desa', kecamatan: 'Kecamatan', objects: 'Objek tertentu' };
export async function people(app) {
  const isSuper = app.user.role === 'super_admin';
  const inProject = app.project?.role === 'admin';
  const [members, users] = await Promise.all([inProject ? call('memberList', { projectId: app.project.id }) : [], isSuper ? call('userList') : []]);
  const objects = inProject && app.project.config.source ? await call('objectList', { projectId: app.project.id }).then(r => r.objects, () => []) : [];

  const editMember = m => {
    const emails = h('textarea', { rows: '3', required: true, value: m?.user.email || '' });
    const role = select([['petugas', 'Petugas Survei'], ['viewer', 'Viewer'], ['admin', 'Admin Survei']], m?.role || 'petugas');
    const type = select(Object.entries(SCOPE), m?.scope.type || 'all', () => draw());
    const picked = new Set(m?.scope.values || []);
    const box = h('div');
    const draw = () => {
      const values = type.value === 'all' ? [] : type.value === 'objects' ? objects.map(o => [o.key, `${o.key} ${o.nama}`]) : distinct(objects, type.value).map(v => [v, v]);
      for (const v of picked) if (!values.some(x => x[0] === v)) picked.delete(v);
      box.replaceChildren(...(type.value === 'all' ? [] : values.length ? [h('div', { class: 'pick' }, values.map(([v, t]) => check(t, picked.has(v), on => { on ? picked.add(v) : picked.delete(v); })))] : [note('Data ini tidak ada di spreadsheet. Periksa pemetaan kolom.', 'warn')]));
    };
    draw();
    const d = dialog('', h('form', { class: 'in', onsubmit: act(async () => {
      await call('memberSave', { projectId: app.project.id, emails: lines(emails.value), role: role.value, scope: { type: type.value, values: [...picked] } });
      d.close();
      app.refresh();
    }) }, h('h2', null, m ? 'Ubah tugas' : 'Tambah anggota'), field('Email Google', emails, 'Isi beberapa email untuk memberi tugas yang sama kepada satu kelompok.'), field('Peran di kegiatan ini', role), field('Objek yang ditugaskan', type), box,
    h('div', { class: 'row end' }, button('Batal', () => d.close()), h('button', { class: 'primary' }, 'Simpan'))));
  };
  const editUser = u => {
    const email = input(u?.email, { type: 'email', required: true, readonly: !!u });
    const role = select(Object.entries(ROLES), u?.role || 'admin');
    const active = check('Akun aktif', u ? u.active : true);
    const d = dialog('', h('form', { class: 'in', onsubmit: act(async () => { await call('userSave', { email: email.value, role: role.value, active: active.input.checked }); d.close(); app.refresh(); }) },
      h('h2', null, u ? 'Ubah pengguna' : 'Tambah pengguna'), field('Email Google', email), field('Peran', role), active, h('div', { class: 'row end' }, button('Batal', () => d.close()), h('button', { class: 'primary' }, 'Simpan'))));
  };
  return h('div', null, head('Pengguna dan tugas', 'Pengguna baru tidak melihat kegiatan apa pun sampai ditambahkan di sini.'),
    inProject ? h('section', { class: 'panel' }, h('div', { class: 'head' }, h('h2', { style: 'margin:0' }, 'Anggota ' + app.project.name), button('Tambah anggota', () => editMember(), 'primary')),
      table(['Nama', 'Peran', 'Tugas', ''], members.map(m => [[m.user.name, h('br'), h('span', { class: 'muted small' }, m.user.email)], ROLES[m.role], SCOPE[m.scope.type] + (m.scope.values.length ? ': ' + (m.scope.values.length > 4 ? m.scope.values.length + ' dipilih' : m.scope.values.join(', ')) : ''),
        h('div', { class: 'row' }, button('Ubah', () => editMember(m)), m.user.id === app.user.id ? null : button('Keluarkan', async () => { if (await confirmBox('Keluarkan anggota?', `${m.user.email} tidak lagi melihat kegiatan ini. Foto yang sudah masuk tetap ada.`, 'Keluarkan', true)) { await call('memberRemove', { projectId: app.project.id, id: m.id }); app.refresh(); } }, 'danger'))]))) : null,
    isSuper ? h('section', { class: 'panel' }, h('div', { class: 'head' }, h('h2', { style: 'margin:0' }, 'Semua pengguna'), button('Tambah pengguna', () => editUser())),
      table(['Nama', 'Peran', 'Status', 'Login terakhir', ''], users.map(u => [[u.name, h('br'), h('span', { class: 'muted small' }, u.email)], ROLES[u.role], u.active ? state('Aktif', 'good') : state('Nonaktif', 'bad'), time(u.last_login), button('Ubah', () => editUser(u))]))) : null);
}

/* ---------- Monitoring, galeri, peta ---------- */
export async function monitoring(app) {
  if (!app.project) return noProject(app);
  const list = await cached('monitoring', { projectId: app.project.id });
  const pct = m => (m.objects ? Math.round(m.done / m.objects * 100) : 0);
  const detail = m => { const d = dialog('', h('div', { class: 'in' }, h('h2', null, m.user.name), table(['ID', 'Objek', 'Desa', 'Status'], m.list.map(o => [o.key, o.nama, o.desa, badge(OBJECT_STATUS, o.status)])), h('div', { class: 'row end', style: 'margin-top:16px' }, button('Tutup', () => d.close(), 'primary')))); };
  return h('div', null, head('Monitoring petugas', app.project.name, button('Ekspor CSV', () => csv('monitoring.csv', ['Petugas', 'Email', 'Objek', 'Selesai', 'Persen', 'Foto'], list.map(m => [m.user.name, m.user.email, m.objects, m.done, pct(m), m.photos]))), button('Cetak', () => window.print())),
    list.length ? h('section', { class: 'panel' }, table(['Petugas', 'Progres', 'Selesai', 'Foto', ''], list.map(m => [m.user.name, h('div', { style: 'min-width:140px' }, progress(m.done, 0, m.objects), h('span', { class: 'small muted' }, pct(m) + '%')), `${m.done} dari ${m.objects}`, m.photos, button('Lihat objek', () => detail(m))]))) :
      empty('Belum ada petugas', 'Tambahkan petugas ke kegiatan ini untuk melihat progresnya.', app.project.role === 'admin' ? h('a', { class: 'button', href: '#/pengguna' }, 'Tambah petugas') : null));
}

function photoFilters(list, keys, onchange) {
  const f = {};
  const opts = { desa: ['Semua desa', 'desa'], kategori: ['Semua kategori', 'requirement_name'], petugas: ['Semua petugas', 'user_name'], status: ['Semua status', 'status'] };
  const apply = () => onchange(list.filter(p => keys.every(k => !f[k] || p[opts[k][1]] === f[k])));
  const el = h('div', { class: 'filters' }, keys.map(k => {
    const values = distinct(list, opts[k][1]).map(v => [v, k === 'status' ? PHOTO_STATUS[v][0] : v]);
    return Object.assign(select([['', opts[k][0]], ...values], '', v => { f[k] = v; apply(); }), { ariaLabel: 'Filter ' + k });
  }));
  return { el, apply };
}

export async function gallery(app) {
  if (!app.project) return noProject(app);
  const list = await cached('photoList', { projectId: app.project.id });
  if (!list.length) return h('div', null, head('Galeri dokumentasi', app.project.name), empty('Belum ada foto', 'Foto muncul di sini setelah petugas mengunggahnya.'));
  const STEP = 60;
  let shown = list;
  const out = h('div');
  const draw = (limit = STEP) => fill(out, h('p', { class: 'muted', role: 'status' }, shown.length + ' foto'), h('div', { class: 'shots' }, shown.slice(0, limit).map(p => photoCard(app, p))),
    shown.length > limit ? h('div', { style: 'margin-top:16px' }, button('Tampilkan lebih banyak', () => draw(limit + STEP))) : null);
  const { el, apply } = photoFilters(list, ['desa', 'kategori', 'petugas', 'status'], x => { shown = x; draw(); });
  apply();
  return h('div', null, head('Galeri dokumentasi', app.project.name, button('Ekspor CSV', () => csv('dokumentasi.csv', ['ID Objek', 'Nama', 'Desa', 'Kecamatan', 'Kategori', 'Tag', 'Latitude', 'Longitude', 'Akurasi (m)', 'Alamat', 'Petugas', 'Status', 'URL'],
    shown.map(p => [p.object_key, p.object_name, p.desa, p.kecamatan, p.requirement_name, p.tag, p.lat, p.lng, p.accuracy, p.address, p.user_name, PHOTO_STATUS[p.status][0], p.geotagged_url])))), el, out);
}

let leaflet;
const loadLeaflet = () => leaflet ||= new Promise((resolve, reject) => {
  document.head.append(h('link', { rel: 'stylesheet', href: 'vendor/leaflet.css' }), h('script', { src: 'vendor/leaflet.js', onload: () => resolve(window.L), onerror: () => { leaflet = null; reject(new Error('Peta tidak dapat dimuat.')); } }));
});
export async function map(app) {
  if (!app.project) return noProject(app);
  const all = await cached('photoList', { projectId: app.project.id });
  const list = all.filter(p => p.lat !== null && p.gps_valid);
  const top = head('Peta persebaran', 'Lokasi pengambilan foto. Foto tanpa lokasi valid tidak ditampilkan.');
  if (!list.length) return h('div', null, top, empty('Belum ada lokasi', 'Titik muncul setelah ada foto dengan lokasi GPS yang valid.'));
  const L = await loadLeaflet();
  const el = h('div', { id: 'map' });
  let layer, m;
  const draw = shown => {
    if (!m) return;
    layer.clearLayers();
    shown.forEach(p => L.circleMarker([p.lat, p.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#0b7573', fillOpacity: 1 }).addTo(layer)
      .bindPopup(() => h('div', null, h('strong', null, p.tag || p.object_key), h('br'), p.object_name || '', h('br'), p.requirement_name, h('br'), coords(p), h('br'), button('Lihat foto', () => photoDetail(app, p)))));
    if (shown.length) m.fitBounds(L.latLngBounds(shown.map(p => [p.lat, p.lng])).pad(0.2), { maxZoom: 17 });
  };
  const f = photoFilters(list, ['desa', 'petugas', 'kategori'], draw);
  // Leaflet membutuhkan ukuran elemen, jadi peta dibuat setelah halaman terpasang.
  document.querySelector('main').addEventListener('suster:shown', () => {
    if (!el.isConnected) return;
    m = L.map(el);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(m);
    layer = L.layerGroup().addTo(m);
    f.apply();
  }, { once: true });
  return h('div', null, top, f.el, el, all.length > list.length ? h('p', { class: 'muted', style: 'margin-top:10px' }, `${all.length - list.length} foto tanpa lokasi valid tidak ditampilkan.`) : null);
}

/* ---------- Sinkronisasi ---------- */
const VALUES = [['tag', 'Tag'], ['status', 'Status survei'], ['latitude', 'Latitude'], ['longitude', 'Longitude'], ['address', 'Alamat'], ['petugas', 'Petugas'], ['photo_count', 'Jumlah foto'], ['photo_urls', 'Semua link foto']];
export async function sync(app) {
  if (!app.project) return noProject(app);
  const p = app.project, projectId = p.id, c = p.config.sync;
  const photos = await call('photoList', { projectId });
  const stuck = photos.filter(x => x.status !== 'completed');
  let status = null, problem = '';
  if (p.config.source) await call('syncStatus', { projectId }).then(r => { status = r; }, e => { problem = e.message; });
  const values = [...VALUES, ...p.config.photos.map(r => ['url:' + r.id, 'Link ' + r.name])];
  const mode = select([['log', 'Satu baris per foto di worksheet log'], ['row', 'Kolom hasil di baris objek'], ['both', 'Keduanya']], c.mode, () => draw());
  const name = input(c.logSheetName, { maxlength: '90' });
  const map = structuredClone(c.rowMap);
  const rows = h('div');
  const draw = () => rows.replaceChildren(...(mode.value === 'log' ? [] : [h('fieldset', null, h('legend', null, 'Kolom hasil di baris objek'), h('p', { class: 'muted small' }, 'Sel yang sudah berisi data lain tidak akan ditimpa.'),
    map.map((m, i) => h('div', { class: 'row', style: 'margin-bottom:10px' }, h('div', { style: 'flex:1;min-width:150px' }, Object.assign(select(values, m.value, v => { m.value = v; }), { ariaLabel: 'Data hasil' })), h('div', { style: 'flex:1;min-width:150px' }, input(m.header, { placeholder: 'Nama kolom tujuan', 'aria-label': 'Nama kolom tujuan', oninput: e => { m.header = e.target.value; } })), button('Hapus', () => { map.splice(i, 1); draw(); }, 'danger'))),
    button('Tambah kolom', () => { const v = values.find(x => !map.some(m => m.value === x[0])) || values[0]; map.push({ value: v[0], header: v[1] + ' SUSTER' }); draw(); }))]));
  draw();
  const consent = (title, text, action, yes) => button(yes, async () => { if (await confirmBox(title, text, yes)) { await call(action, { projectId }); toast('Spreadsheet diperbarui.'); await app.reload(); app.refresh(); } }, 'primary');
  return h('div', null, head('Sinkronisasi', 'Hasil foto dicatat ke spreadsheet kegiatan. Yang gagal dicoba lagi otomatis tiap 10 menit.'),
    problem ? note(problem, 'bad') : null,
    status && c.mode !== 'row' && !status.logSheetExists ? note([`Worksheet "${c.logSheetName}" belum ada. `, consent('Buat worksheet log?', `SUSTER menambahkan worksheet "${c.logSheetName}" ke ${p.config.source.spreadsheetName}. Data lain tidak diubah.`, 'logSheetCreate', 'Buat worksheet')], 'warn') : null,
    status && c.mode !== 'log' && status.missingColumns.length ? note(['Kolom belum ada: ' + status.missingColumns.join(', ') + '. ', consent('Tambah kolom hasil?', `SUSTER menambahkan ${status.missingColumns.length} kolom di ujung kanan ${p.config.source.sheetName}. Kolom lain tidak diubah.`, 'columnsCreate', 'Tambah kolom')], 'warn') : null,
    h('section', { class: 'panel' }, h('div', { class: 'head' }, h('h2', { style: 'margin:0' }, stuck.length ? `${stuck.length} foto belum selesai` : 'Semua foto tersinkron'),
      stuck.some(x => x.status !== 'uploading') ? button('Coba lagi semua', async () => { for (const x of stuck.filter(y => y.status !== 'uploading')) await call('photoSync', { id: x.id }); app.refresh(); }, 'primary') : null),
    stuck.length ? table(['Objek', 'Kategori', 'Petugas', 'Status', 'Keterangan', ''], stuck.map(x => [x.tag || x.object_key, x.requirement_name, x.user_name, badge(PHOTO_STATUS, x.status), x.error || (x.status === 'uploading' ? 'Menunggu file dari HP petugas' : ''),
      x.status === 'uploading' ? button('Lihat', () => photoDetail(app, x, true)) : button('Coba lagi', async () => { const r = await call('photoSync', { id: x.id }); if (r.error) throw new Error(r.error); app.refresh(); })])) : h('p', { class: 'muted' }, photos.length ? photos.length + ' foto sudah tercatat di spreadsheet.' : 'Belum ada foto untuk disinkronkan.')),
    h('section', { class: 'panel' }, h('h2', null, 'Cara pencatatan'), field('Metode', mode), field('Nama worksheet log', name), rows, button('Simpan', () => saver(app, 'sync')({ mode: mode.value, logSheetName: name.value, rowMap: map }), 'primary')));
}

/* ---------- Log dan pengaturan ---------- */
export async function activity(app) {
  const all = app.user.role === 'super_admin';
  if (!app.project && !all) return noProject(app);
  const box = h('div');
  const load = async projectId => {
    const list = await call('activityList', { projectId: projectId || undefined });
    box.replaceChildren(list.length ? h('section', { class: 'panel' }, table(['Waktu', 'Pengguna', 'Aktivitas', 'Detail'], list.map(a => [time(a.at), a.user_name, a.action, a.detail]))) : empty('Belum ada aktivitas', 'Perubahan konfigurasi dan unggahan foto tercatat di sini.'));
  };
  await load(app.project?.id);
  return h('div', null, head('Log aktivitas', '300 aktivitas terakhir.'), all && app.project ? h('div', { class: 'filters' }, Object.assign(select([[app.project.id, app.project.name], ['', 'Semua kegiatan dan sistem']], app.project.id, v => load(v).catch(e => toast(e.message, true))), { ariaLabel: 'Cakupan log' })) : null, box);
}

export async function settings(app) {
  const s = await call('integrationStatus');
  const list = app.projects.filter(p => p.role === 'admin');
  return h('div', null, head('Pengaturan', 'Status integrasi Google Workspace.'),
    h('section', { class: 'panel' }, h('h2', null, 'Akun Google SUSTER'), h('p', null, 'Semua akses spreadsheet dan Drive admin memakai akun ', h('strong', null, s.account), '. Untuk mencabut akses, hapus izin berbagi file ke akun ini.'),
      table(['Integrasi', 'Status'], [['Google Sheets dan Drive', state('Terhubung', 'good')], ['Login Google', s.clientId ? state('Dikonfigurasi', 'good') : state('Belum dikonfigurasi', 'bad')], ['Sinkron ulang otomatis', s.retryTrigger ? state('Berjalan', 'good') : state('Belum aktif, jalankan setup', 'bad')],
        ...(s.driveFree === null ? [] : [['Sisa ruang Drive', (s.driveFree / 1073741824).toFixed(1) + ' GB']])])),
    list.length ? h('section', { class: 'panel' }, h('h2', null, 'Koneksi tiap kegiatan'), table(['Kegiatan', 'Spreadsheet', 'Drive', 'Pemeriksaan terakhir', 'Status', ''], list.map(p => {
      const x = p.config.source;
      return [p.name, x ? `${x.spreadsheetName}, ${x.sheetName}` : 'Belum dihubungkan', p.config.drive.mode === 'admin' ? 'Admin' : 'Petugas', time(x?.checkedAt), !x ? state('Belum') : x.warning ? state('Perlu diperiksa', 'bad') : state('Terhubung', 'good'), button('Atur', () => app.choose(p.id, '#/spreadsheet'))];
    }))) : null);
}
