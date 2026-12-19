import { call, cached, drafts } from './api.js';
import { h, fill, toast, act, button, field, check, select, dialog, confirmBox, empty, head, note, state, figure, progress, badge, OBJECT_STATUS, PHOTO_STATUS, distinct, time, coords } from './ui.js';
import { openCamera, pickImage, getFix } from './capture.js';
import { enqueue, geotag, myDrafts, retryDraft, removeDraft, driveConnected, connectDrive } from './queue.js';

const needProject = () => empty('Belum ada kegiatan survei', 'Admin perlu menambahkan email Anda ke sebuah kegiatan yang aktif. Setelah itu, buka lagi halaman ini.');
const objectUrl = key => '#/objek/' + encodeURIComponent(key);

/** Gambar dari server dimuat saat terlihat, lalu disimpan di memori selama aplikasi terbuka. */
const images = new Map();
export function loadImage(id, kind, thumb) {
  const key = id + kind + !!thumb;
  if (!images.has(key)) images.set(key, call('photoImage', { id, kind, thumb }).catch(e => { images.delete(key); throw e; }));
  return images.get(key);
}
const watcher = new IntersectionObserver(entries => entries.filter(e => e.isIntersecting).forEach(e => { watcher.unobserve(e.target); e.target.load(); }), { rootMargin: '200px' });
export function lazyPhoto(photo) {
  const box = h('span', { class: 'pic' }, photo.geotagged_file_id ? 'Memuat foto' : 'Belum terunggah');
  if (photo.geotagged_file_id) {
    box.load = () => loadImage(photo.id, 'geotagged', true).then(src => box.replaceChildren(h('img', { src, alt: `${photo.requirement_name}, ${photo.tag || photo.object_key}` })), () => { box.textContent = 'Foto gagal dimuat'; });
    watcher.observe(box);
  }
  return box;
}

export async function home(app) {
  const p = app.project;
  if (!p) return needProject();
  const [{ objects }, photos, queue] = await Promise.all([cached('objectList', { projectId: p.id }), cached('photoList', { projectId: p.id }), myDrafts()]);
  const done = objects.filter(o => o.status === 'selesai').length;
  const mid = objects.filter(o => o.status === 'proses').length;
  const next = objects.filter(o => o.status !== 'selesai' && (!o.locked_by || o.locked_by.id === app.user.id)).sort((a, b) => (b.status === 'proses') - (a.status === 'proses')).slice(0, 5);
  return h('div', null,
    head(app.user.name, p.name),
    queue.length ? note([`${queue.length} foto menunggu diunggah. `, h('a', { href: '#/unggahan' }, 'Lihat unggahan')], 'warn') : null,
    h('section', { class: 'panel' }, h('h2', null, `${done} dari ${objects.length} objek selesai`), progress(done, mid, objects.length),
      h('div', { class: 'figures', style: 'margin-top:16px' }, figure(objects.length - done, 'objek belum selesai'), figure(objects.filter(o => o.missing.length).length, 'objek dengan foto belum lengkap'),
        figure(photos.filter(x => x.status === 'completed').length, 'foto berhasil'), figure(queue.length, 'foto menunggu unggah'))),
    h('h2', null, 'Kerjakan berikutnya'),
    next.length ? objectItems(next) : empty('Semua objek selesai', 'Tidak ada objek tersisa di daftar tugas Anda.'));
}

export function surveys(app) {
  if (!app.projects.length) return needProject();
  return h('div', null, head('Kegiatan survei', 'Pilih kegiatan yang akan dikerjakan.'),
    h('ul', { class: 'list' }, app.projects.map(p => h('li', null, h('div', { class: 'item' },
      h('div', null, h('h3', null, p.name), h('span', { class: 'muted small' }, p.description || 'Tanpa keterangan')),
      p.id === app.project?.id ? state('Dipilih', 'good') : button('Pilih', () => app.choose(p.id, '#/objek')))))));
}

function objectItems(list) {
  return h('ul', { class: 'list' }, list.map(o => h('li', null, h('a', { class: 'item', href: objectUrl(o.key) },
    h('div', null, h('h3', null, o.nama || o.key), h('span', { class: 'muted small' }, [o.key, o.desa, o.tag].filter(Boolean).join(', ')),
      o.locked_by && h('div', { class: 'small' }, 'Dikerjakan ' + o.locked_by.name)),
    h('div', { class: 'side' }, badge(OBJECT_STATUS, o.status), o.missing.length ? h('div', { class: 'small muted' }, o.missing.length + ' foto wajib kurang') : null)))));
}

const filter = { q: '', desa: '', status: '' };
export async function objects(app) {
  if (!app.project) return needProject();
  const { objects: all, issues } = await cached('objectList', { projectId: app.project.id });
  const out = h('div');
  const SHOW = 100;
  const draw = () => {
    const words = filter.q.toLowerCase();
    const list = all.filter(o => (!filter.desa || o.desa === filter.desa) && (!filter.status || o.status === filter.status) && (!words || [o.key, o.nama, o.alamat, o.tag].join(' ').toLowerCase().includes(words)));
    out.replaceChildren(h('p', { class: 'muted', role: 'status' }, `${list.length} objek` + (list.length > SHOW ? `, ditampilkan ${SHOW} pertama. Persempit dengan pencarian.` : '')),
      list.length ? objectItems(list.slice(0, SHOW)) : empty('Tidak ada objek yang cocok', 'Ubah kata pencarian atau filter.'));
  };
  const on = key => v => { filter[key] = v; draw(); };
  const desa = distinct(all, 'desa');
  if (!desa.includes(filter.desa)) filter.desa = '';
  draw();
  return h('div', null, head('Daftar objek', app.project.name),
    issues && (issues.blank || issues.duplicates.length) ? note(`Tidak bisa disurvei: ${issues.blank} baris tanpa ID dan ${issues.duplicates.length} ID kembar${issues.duplicates.length ? ' (' + issues.duplicates.slice(0, 5).join(', ') + ')' : ''}. Perbaiki di spreadsheet.`, 'warn') : null,
    h('div', { class: 'filters' },
      h('input', { type: 'search', placeholder: 'Cari ID, nama, alamat, atau tag', 'aria-label': 'Cari objek', value: filter.q, oninput: e => on('q')(e.target.value) }),
      desa.length ? Object.assign(select([['', 'Semua desa'], ...desa], filter.desa, on('desa')), { ariaLabel: 'Filter desa' }) : null,
      Object.assign(select([['', 'Semua status'], ['belum', 'Belum'], ['proses', 'Proses'], ['selesai', 'Selesai']], filter.status, on('status')), { ariaLabel: 'Filter status' })), out);
}

/* ---------- Satu objek ---------- */
export async function object(app, key) {
  const project = app.project;
  if (!project) return needProject();
  const params = { projectId: project.id, key };
  let o;
  try {
    o = await call('objectGet', params);
  } catch (e) {
    if (e.code !== 'NETWORK') throw e;
    // Offline: pakai daftar objek terakhir supaya petugas tetap bisa memotret.
    o = (await cached('objectList', { projectId: project.id })).objects.find(x => x.key === key);
    if (!o) throw e;
    o.photos = (await cached('photoList', { projectId: project.id })).filter(p => p.object_key === key);
  }
  const queue = (await myDrafts()).filter(d => d.projectId === project.id && d.key === key);
  const locked = o.locked_by && o.locked_by.id !== app.user.id;
  const canWork = project.role !== 'viewer' && project.status === 'aktif' && !locked;
  const tag = tagForm(app, project, o, queue, canWork);
  const facts = [['Desa', o.desa], ['Kecamatan', o.kecamatan], ['Alamat', o.alamat], ['Kategori', o.kategori], ...Object.entries(o.extra)].filter(x => x[1]);

  return h('div', null,
    h('p', null, h('a', { href: '#/objek' }, 'Kembali ke daftar objek')),
    head(o.nama || o.key, 'ID ' + o.key, badge(OBJECT_STATUS, o.status)),
    locked ? note(['Objek ini sedang dikerjakan ' + o.locked_by.name + '. ', project.role === 'admin' ? button('Lepas kunci', async () => {
      if (await confirmBox('Lepas kunci objek?', 'Petugas lain dapat mengerjakan objek ini. Foto yang belum diunggah ' + o.locked_by.name + ' bisa ditolak.', 'Lepas kunci')) { await call('objectUnlock', params); app.refresh(); }
    }) : null], 'warn') : null,
    project.status !== 'aktif' ? note('Kegiatan ini tidak aktif, jadi foto baru tidak dapat ditambahkan.', 'warn') : null,
    facts.length ? h('section', { class: 'panel' }, h('div', { class: 'grid2' }, facts.map(([k, v]) => h('div', { style: 'margin-bottom:10px' }, h('div', { class: 'muted small' }, k), h('div', null, v))))) : null,
    tag.el,
    h('h2', null, 'Dokumentasi'),
    project.config.photos.map(r => requirement(app, project, o, r, queue, tag, canWork)),
    canWork && o.status !== 'selesai' ? h('div', null,
      o.missing.length ? h('p', { class: 'muted' }, 'Belum lengkap: ' + o.missing.join(', ')) : null,
      button('Selesaikan objek', async () => { await call('objectComplete', params); toast('Objek selesai.'); app.refresh(); }, 'primary big')) : null);
}

function tagForm(app, project, o, queue, canWork) {
  const cfg = project.config.tag;
  if (!cfg.template) return { el: null, tag: null, values: () => ({}) };
  const fixed = o.photos.length > 0;
  const old = o.tag_values || queue.at(-1)?.tagValues || {};
  const inputs = cfg.fields.filter(f => f.type !== 'sequence').map(f => {
    const label = f.label + (f.required ? ' (wajib)' : '');
    if (f.source && o[f.source]) return { f, el: h('p', null, h('strong', null, f.label + ': '), o[f.source]), get: () => o[f.source] };
    const lock = !canWork || fixed;
    if (f.type === 'checkbox') { const c = check(f.label, old[f.key]); c.input.disabled = lock; return { f, el: c, get: () => c.input.checked }; }
    if (f.type === 'multiselect') {
      const list = f.options.map(x => { const c = check(x, (old[f.key] || []).includes(x)); c.input.disabled = lock; c.option = x; return c; });
      return { f, el: h('fieldset', null, h('legend', null, label), list), get: () => list.filter(c => c.input.checked).map(c => c.option) };
    }
    const el = f.type === 'dropdown' ? select([['', 'Pilih ' + f.label], ...f.options], old[f.key] || '') : h('input', { type: f.type === 'number' ? 'number' : 'text', step: 'any', maxlength: '100', value: old[f.key] ?? '' });
    el.disabled = lock;
    return { f, el: field(label, el), get: () => el.value.trim() };
  });
  const values = () => {
    const v = {};
    inputs.forEach(({ f, get }) => {
      v[f.key] = get();
      if (f.required && (v[f.key] === '' || (Array.isArray(v[f.key]) && !v[f.key].length))) throw new Error(`Isi "${f.label}" dulu sebelum mengambil foto.`);
    });
    return v;
  };
  const self = { tag: o.tag, values };
  const plate = h('span', { class: 'plate' + (o.tag ? '' : ' wait') }, o.tag || 'Tag dibuat otomatis');
  /** Mengambil tag resmi bila online. Saat offline tag ditetapkan ketika foto diunggah. */
  self.ensure = async () => {
    const v = values();
    try {
      self.tag = (await call('tagAssign', { projectId: project.id, key: o.key, values: v })).tag;
      plate.textContent = self.tag;
      plate.className = 'plate';
    } catch (e) {
      if (e.code !== 'NETWORK') throw e;
    }
    return v;
  };
  self.el = h('section', { class: 'panel' }, h('h2', null, 'Tag'), inputs.map(i => i.el), h('div', { class: 'row' }, plate,
    canWork && !fixed ? button(o.tag ? 'Perbarui tag' : 'Buat tag', async () => { await self.ensure(); toast(self.tag ? 'Tag ' + self.tag + ' tersimpan.' : 'Sedang offline. Tag dibuat saat foto diunggah.'); }) : null));
  return self;
}

function requirement(app, project, o, r, queue, tag, canWork) {
  const sent = o.photos.filter(p => p.requirement_id === r.id);
  // Foto yang sudah terdaftar di server tetapi belum lengkap masih punya draf, jadi jangan dihitung dua kali.
  const waiting = queue.filter(d => d.requirementId === r.id);
  const ids = new Set(waiting.map(d => d.id));
  const shown = sent.filter(p => !ids.has(p.id));
  const total = shown.length + waiting.length;
  const take = async source => {
    const tagValues = tag.ensure ? await tag.ensure() : {};
    const max = project.config.gps.maxAccuracy;
    const shot = source === 'camera' ? await openCamera(r.name, r.hint, max) : { blob: await pickImage(), fix: null };
    if (!shot?.blob) return;
    if (shot.blob.size > 15 * 1048576) throw new Error('Ukuran foto melebihi 15 MB.');
    if (source === 'gallery') shot.fix = await getFix().catch(e => { toast(e.message, true); return null; });
    review(app, project, o, r, tag, tagValues, shot, source, () => take(source));
  };
  const need = r.required ? `Wajib, minimal ${r.min}` : 'Opsional';
  return h('section', { class: 'panel' },
    h('div', { class: 'row', style: 'justify-content:space-between' }, h('div', null, h('h3', null, r.name), h('span', { class: 'muted small' }, `${need}, maksimal ${r.max}`)),
      r.required ? state(total >= r.min ? 'Lengkap' : `${total} dari ${r.min}`, total >= r.min ? 'good' : 'warn') : state(total + ' foto')),
    r.hint && h('p', { class: 'small', style: 'margin-top:8px' }, r.hint),
    total ? h('div', { class: 'thumbs' },
      shown.map(p => h('button', { type: 'button', class: 'shot', onclick: () => photoDetail(app, p, true) }, lazyPhoto(p), h('span', { class: 'cap' }, badge(PHOTO_STATUS, p.status)))),
      waiting.map(d => h('div', null, h('div', { class: 'thumb' }, blobImg(d.original, r.name)), badge(PHOTO_STATUS, d.status)))) : null,
    canWork && total < r.max ? h('div', { class: 'row', style: 'margin-top:12px' }, button('Buka kamera', () => take('camera'), 'primary'), r.gallery ? button('Pilih dari galeri', () => take('gallery')) : null) : null);
}

function blobImg(blob, alt) {
  const src = URL.createObjectURL(blob);
  return h('img', { src, alt, onload: () => URL.revokeObjectURL(src) });
}

async function review(app, project, o, r, tag, tagValues, shot, source, again) {
  const { maxAccuracy, required } = project.config.gps;
  const view = h('div', { class: 'empty' }, 'Menyiapkan pratinjau');
  const info = h('div', { class: 'in' });
  const d = dialog('', view, info);
  const draw = async () => {
    const fix = shot.fix;
    const valid = !!fix && fix.accuracy <= maxAccuracy;
    let address = '';
    if (fix) address = await call('geocode', fix).then(x => x.address, () => '');
    const blob = await geotag(project, shot.blob, {
      category: r.name, tag: tag.tag, nama: o.nama, desa: o.desa, kecamatan: o.kecamatan, address, ...(fix || { lat: null, lng: null, accuracy: null }),
      gpsValid: valid, petugas: app.user.name, source
    });
    const src = URL.createObjectURL(blob);
    view.className = '';
    view.replaceChildren(h('img', { class: 'full', src, alt: 'Pratinjau foto bertanda lokasi', onload: () => URL.revokeObjectURL(src) }));
    const blocked = required && !valid;
    fill(info,
      !fix ? note('Lokasi belum didapat, jadi foto ini belum tervalidasi.', 'warn')
        : !valid ? note(`Akurasi GPS ${Math.round(fix.accuracy)} m, melebihi batas ${maxAccuracy} m.`, 'warn')
          : note(`${coords(fix)}, akurasi ${Math.round(fix.accuracy)} m`),
      fix && !address ? h('p', { class: 'muted small' }, 'Alamat belum didapat. SUSTER mencobanya lagi saat foto diunggah.') : null,
      project.config.tag.template && !tag.tag ? h('p', { class: 'muted small' }, 'Tag dibuat saat foto diunggah.') : null,
      h('div', { class: 'row end' },
        button('Ambil ulang', () => { d.close(); return again(); }),
        valid ? null : button('Perbarui lokasi', async () => { shot.fix = await getFix(); await draw(); }),
        h('button', { type: 'button', class: 'primary', disabled: blocked, onclick: act(async () => {
          await enqueue({ projectId: project.id, key: o.key, objectName: o.nama, requirementId: r.id, requirementName: r.name, tagValues, original: shot.blob, fix: shot.fix, source });
          d.close();
          toast('Foto disimpan di HP dan masuk antrean unggah.');
          app.refresh();
        }) }, 'Simpan dan unggah')));
  };
  try { await draw(); } catch (e) { d.close(); toast(e.message, true); }
}

export function photoDetail(app, p, canVoid) {
  const view = h('div', { class: 'empty' }, 'Memuat foto');
  let kind = 'geotagged';
  let src = '';
  const load = async () => {
    view.className = 'empty';
    view.textContent = 'Memuat foto';
    try {
      src = await loadImage(p.id, kind);
      view.className = '';
      view.replaceChildren(h('img', { class: 'full', src, alt: `${p.requirement_name}, versi ${kind}` }));
    } catch (e) { view.textContent = e.message; }
  };
  const d = dialog('', view, h('div', { class: 'in' },
    h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:12px' }, h('h2', { style: 'margin:0' }, p.requirement_name), badge(PHOTO_STATUS, p.status)),
    p.tag && h('p', null, h('span', { class: 'plate' }, p.tag)),
    p.error && note(p.error, 'bad'),
    h('p', null, `${p.object_name || ''} (${p.object_key})`, h('br'), p.address || 'Alamat tidak tersedia', h('br'), coords(p), p.accuracy !== null ? `, akurasi ${Math.round(p.accuracy)} m` : '', p.gps_valid ? '' : ', belum tervalidasi'),
    h('p', { class: 'muted small' }, `${p.user_name}, ${p.source === 'gallery' ? 'dari galeri' : 'dari kamera'}, tercatat ${time(p.created_at)}`),
    field('Versi foto', select([['geotagged', 'Geotagged'], ['original', 'Original']], kind, v => { kind = v; load(); })),
    h('div', { class: 'row end' },
      canVoid && app.project.role !== 'viewer' && (app.project.role === 'admin' || p.user_id === app.user.id) ? button('Batalkan foto', async () => {
        if (!await confirmBox('Batalkan foto ini?', 'Foto tidak lagi dihitung dan baris log ditandai Dibatalkan. File tetap ada di Google Drive.', 'Batalkan foto', true)) return;
        await call('photoVoid', { id: p.id });
        d.close();
        app.refresh();
      }, 'danger') : null,
      p.geotagged_url && h('a', { class: 'button', href: p.geotagged_url, target: '_blank', rel: 'noopener' }, 'Buka di Drive'),
      button('Unduh', () => { if (!src) throw new Error('Foto belum selesai dimuat.'); h('a', { href: src, download: `${p.tag || p.object_key}_${p.requirement_name}_${kind}` }).click(); }),
      button('Tutup', () => d.close(), 'primary'))));
  load();
}

/* ---------- Unggahan, riwayat, profil ---------- */
export async function uploads(app) {
  const list = await myDrafts();
  const failed = list.filter(d => d.status === 'failed').length;
  const drive = app.projects.some(p => p.config.drive.mode === 'petugas' && p.role !== 'viewer');
  return h('div', null, head('Unggahan', 'Foto tersimpan di HP ini sampai aman di Google Drive. Jangan hapus data aplikasi selama masih ada antrean.',
    failed ? button('Coba lagi semua', () => retryDraft(), 'primary') : null),
  drive ? driveNote() : null,
  !list.length ? empty('Semua foto sudah terunggah', 'Foto baru muncul di sini selama menunggu jaringan.') :
    h('ul', { class: 'list' }, list.map(d => h('li', null, h('div', { class: 'item' },
      h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('div', { class: 'thumb', style: 'width:84px;flex:none' }, blobImg(d.original, d.requirementName)),
        h('div', null, h('h3', null, d.requirementName), h('span', { class: 'muted small' }, d.objectName || d.key), d.error && h('div', { class: 'small', style: 'color:var(--red)' }, d.error))),
      h('div', { class: 'side' }, badge(PHOTO_STATUS, d.status), d.status === 'failed' ? h('div', { class: 'row end', style: 'margin-top:8px' }, button('Coba lagi', () => retryDraft(d.id)), button('Hapus', async () => {
        if (await confirmBox('Hapus foto dari HP?', 'Foto ini belum terunggah lengkap dan tidak bisa dikembalikan.', 'Hapus foto', true)) await removeDraft(d.id);
      }, 'danger')) : null))))));
}

function driveNote() {
  return driveConnected() ? note('Google Drive Anda terhubung untuk sesi ini.') : note([
    'Kegiatan ini menyimpan foto di Google Drive Anda. SUSTER hanya dapat mengakses file yang dibuatnya sendiri. ', button('Hubungkan Google Drive', connectDrive)], 'warn');
}

export async function history(app) {
  if (!app.project) return needProject();
  const list = await cached('photoList', { projectId: app.project.id });
  return h('div', null, head('Riwayat', 'Foto yang sudah tercatat di server untuk ' + app.project.name + '.'),
    list.length ? h('div', { class: 'shots' }, list.map(p => photoCard(app, p))) : empty('Belum ada foto', 'Foto yang Anda unggah untuk kegiatan ini tampil di sini.'));
}
export const photoCard = (app, p) => h('button', { type: 'button', class: 'shot', onclick: () => photoDetail(app, p, true) }, lazyPhoto(p),
  h('span', { class: 'cap' }, h('strong', null, p.tag || p.object_key), h('br'), p.requirement_name, h('br'), h('span', { class: 'muted small' }, p.user_name), h('br'), badge(PHOTO_STATUS, p.status)));

const ROLE = { super_admin: 'Super Admin', admin: 'Admin Survei', petugas: 'Petugas Survei', viewer: 'Viewer' };
export async function profile(app) {
  const waiting = (await drafts.all()).length;
  return h('div', null, head('Profil'),
    h('section', { class: 'panel' }, h('h2', null, app.user.name), h('p', null, app.user.email, h('br'), ROLE[app.user.role]), h('p', { class: 'muted small' }, 'Login terakhir ' + time(app.user.last_login)),
      app.projects.some(p => p.config.drive.mode === 'petugas') ? driveNote() : null,
      button('Keluar', async () => {
        if (waiting && !await confirmBox('Keluar sekarang?', `${waiting} foto belum terunggah. Foto tetap tersimpan di HP ini dan dilanjutkan saat Anda masuk lagi.`, 'Keluar')) return;
        await app.logout();
      }, 'danger')),
    h('p', { class: 'muted small' }, 'SUSTER, Survei Sistematis Terintegrasi. Satu Platform, Berbagai Kegiatan Survei.'));
}
