import { call, cached, session, loadGoogle } from './api.js';
import { h, toast, act, button, dialog, empty, field, note } from './ui.js';
import { setQueueContext, startQueue, myDrafts } from './queue.js';
import * as fieldViews from './field.js';
import * as admin from './admin.js';

const ADMIN = ['admin'], STAFF = ['admin', 'petugas'], WATCH = ['admin', 'viewer'], ALL = ['admin', 'petugas', 'viewer'];
// [rute, judul, tampilan, peran di project, grup]
const ROUTES = [
  ['dashboard', 'Dashboard', admin.dashboard, WATCH, 'Pantau'],
  ['monitoring', 'Monitoring petugas', admin.monitoring, WATCH, 'Pantau'],
  ['galeri', 'Galeri dokumentasi', admin.gallery, WATCH, 'Pantau'],
  ['peta', 'Peta persebaran', admin.map, WATCH, 'Pantau'],
  ['beranda', 'Beranda', fieldViews.home, ['petugas'], 'Lapangan'],
  ['survei', 'Kegiatan survei', fieldViews.surveys, ['petugas', 'none'], 'Lapangan'],
  ['objek', 'Daftar objek', fieldViews.objects, ALL, 'Lapangan'],
  ['unggahan', 'Unggahan', fieldViews.uploads, STAFF, 'Lapangan'],
  ['riwayat', 'Riwayat', fieldViews.history, ['petugas'], 'Lapangan'],
  ['manajemen', 'Manajemen survei', admin.projects, [...ADMIN, 'creator'], 'Atur kegiatan'],
  ['spreadsheet', 'Spreadsheet', admin.spreadsheet, ADMIN, 'Atur kegiatan'],
  ['foto', 'Kategori foto', admin.photoRules, ADMIN, 'Atur kegiatan'],
  ['tag', 'Tag dan nomor urut', admin.tagRules, ADMIN, 'Atur kegiatan'],
  ['watermark', 'Watermark dan GPS', admin.watermark, ADMIN, 'Atur kegiatan'],
  ['drive', 'Google Drive', admin.drive, ADMIN, 'Atur kegiatan'],
  ['pengguna', 'Pengguna dan tugas', admin.people, [...ADMIN, 'super'], 'Atur kegiatan'],
  ['sinkron', 'Sinkronisasi', admin.sync, ADMIN, 'Sistem'],
  ['log', 'Log aktivitas', admin.activity, ADMIN, 'Sistem'],
  ['pengaturan', 'Pengaturan', admin.settings, [...ADMIN, 'creator'], 'Sistem'],
  ['profil', 'Profil', fieldViews.profile, [...ALL, 'none'], 'Akun']
];
const TABS = [['beranda', 'Beranda'], ['survei', 'Kegiatan'], ['objek', 'Objek'], ['unggahan', 'Unggahan'], ['riwayat', 'Riwayat'], ['profil', 'Profil']];

const root = document.getElementById('app');
const app = {
  user: null, projects: [], project: null, clientId: '',
  choose(id, hash) {
    localStorage.setItem('suster.project', id);
    app.project = app.projects.find(p => p.id === id) || null;
    if (hash && location.hash !== hash) location.hash = hash; else render();
  },
  async reload(id) {
    app.projects = await cached('projectList');
    const want = id || localStorage.getItem('suster.project');
    app.project = app.projects.find(p => p.id === want) || app.projects.find(p => p.status === 'aktif') || app.projects[0] || null;
    setQueueContext(app);
  },
  /** Menyimpan project hasil server tanpa memuat ulang semuanya. */
  accept(project) {
    app.projects = app.projects.map(p => (p.id === project.id ? project : p));
    if (app.project?.id === project.id) app.project = project;
    setQueueContext(app);
    render();
  },
  refresh: () => render(),
  async logout() {
    await call('logout').catch(() => {});
    await session.clear();
    location.hash = '';
    location.reload();
  }
};

function access() {
  const set = new Set([app.project?.role || 'none']);
  if (['admin', 'super_admin'].includes(app.user.role)) set.add('creator');
  if (app.user.role === 'super_admin') set.add('super');
  return set;
}
const allowed = () => { const set = access(); return ROUTES.filter(r => r[3].some(x => set.has(x))); };

/* ---------- Masuk ---------- */
async function login(message) {
  const slot = h('div', { id: 'gbtn' }, h('p', { class: 'muted' }, 'Menyiapkan login Google'));
  const enter = act(async token => {
    const r = await call('login', { idToken: token });
    session.set(r.token);
    await start();
  });
  root.replaceChildren(h('main', { class: 'login', style: 'padding:0;max-width:none' },
    h('div', { class: 'side' },
      h('div', { class: 'brand' }, h('img', { src: 'icons/icon.svg', width: 48, height: 48, alt: '' }), h('div', null, h('b', null, 'SUSTER'), h('small', null, 'Survei Sistematis Terintegrasi'))),
      h('h1', null, 'Satu Platform, Berbagai Kegiatan Survei.'),
      h('p', null, 'Foto lapangan dengan lokasi dan tag, tersimpan di Google Drive dan tercatat di spreadsheet kegiatan Anda.')),
    h('div', { class: 'form' }, h('h2', null, 'Masuk'), message ? note(message, 'warn') : null,
      h('p', null, 'Gunakan akun Google yang didaftarkan admin kegiatan.'), slot,
      h('ul', { class: 'small' }, h('li', null, 'Login hanya membaca nama, email, dan foto profil.'), h('li', null, 'Login tidak memberi SUSTER akses ke Drive atau spreadsheet Anda.'), h('li', null, h('a', { href: 'privasi.html' }, 'Kebijakan privasi'))))));

  if (location.hostname === 'localhost') {
    const email = h('input', { type: 'email', required: true, value: 'admin@suster.test' });
    slot.after(h('form', { class: 'panel', onsubmit: act(async () => enter((await (await fetch('/dev/token?email=' + encodeURIComponent(email.value))).json()).token)) },
      h('h3', null, 'Login simulasi (hanya di localhost)'), field('Email', email), h('button', { class: 'primary' }, 'Masuk simulasi')));
  }
  try {
    const cfg = await call('config');
    if (!cfg.ready) throw new Error('Backend belum disiapkan. Administrator perlu menjalankan fungsi setup di Apps Script.');
    if (!cfg.clientId) throw new Error('Login Google belum dikonfigurasi. Administrator perlu mengisi GOOGLE_CLIENT_ID sesuai docs/GOOGLE_INTEGRATION.md.');
    const google = await loadGoogle();
    google.id.initialize({ client_id: cfg.clientId, callback: r => enter(r.credential), ux_mode: 'popup' });
    slot.replaceChildren();
    google.id.renderButton(slot, { theme: 'filled_blue', size: 'large', text: 'signin_with', locale: 'id', width: 300 });
  } catch (e) {
    slot.replaceChildren(note(e.message, 'bad'), button('Coba lagi', () => login(message)));
  }
}

/* ---------- Kerangka ---------- */
let current = '';
let main, navs, tabs, picker;

function navContent(close) {
  const groups = {};
  allowed().forEach(r => (groups[r[4]] ||= []).push(r));
  return h('nav', { class: 'side-nav', 'aria-label': 'Menu utama' },
    h('div', { class: 'brand' }, h('img', { src: 'icons/icon.svg', width: 36, height: 36, alt: '' }), h('div', null, h('b', null, 'SUSTER'), h('small', null, 'Survei Sistematis Terintegrasi'))),
    Object.entries(groups).map(([name, list]) => [h('div', { class: 'nav-group' }, name), list.map(([id, title]) =>
      h('a', { class: 'nav-link', href: '#/' + id, 'aria-current': id === current ? 'page' : null, onclick: close }, title, id === 'unggahan' ? h('span', { class: 'count', hidden: true }) : null))]),
    close ? button('Tutup menu', close) : null);
}

function shell() {
  main = h('main', { tabindex: '-1' });
  navs = h('div', { style: 'display:contents' });
  tabs = h('nav', { class: 'tabbar', 'aria-label': 'Menu petugas' });
  picker = h('select', { 'aria-label': 'Kegiatan aktif', onchange: e => app.choose(e.target.value) });
  const net = h('span', { class: 'net', role: 'status' });
  const showNet = () => { net.textContent = navigator.onLine ? '' : 'Offline'; net.className = 'net' + (navigator.onLine ? '' : ' off'); };
  window.addEventListener('online', showNet);
  window.addEventListener('offline', showNet);
  showNet();
  const menu = button('Menu', () => { const d = dialog('sheet', navContent(() => d.close())); updateCount(); }, 'menu-btn');
  root.replaceChildren(h('div', { class: 'shell' }, navs, h('div', { class: 'col' }, h('header', { class: 'topbar' }, menu, picker, h('span', { class: 'spacer' }), net), main), tabs));
}

async function updateCount() {
  const n = (await myDrafts()).length;
  document.querySelectorAll('.count').forEach(el => { el.textContent = n; el.hidden = !n; el.setAttribute('aria-label', n + ' foto menunggu'); });
}

let turn = 0;
async function render() {
  const mine = ++turn;
  const list = allowed();
  const [, id = '', arg] = location.hash.split('/');
  const route = list.find(r => r[0] === id) || (!app.project && list.find(r => r[0] === 'manajemen')) || list[0];
  const moved = current !== route[0] + (arg || '');
  current = route[0];
  navs.replaceChildren(navContent());
  tabs.replaceChildren(...(app.user.role === 'petugas' ? TABS.filter(t => list.some(r => r[0] === t[0])) : [['dashboard', 'Dashboard'], ['objek', 'Objek'], ['unggahan', 'Unggahan'], ['galeri', 'Galeri'], ['profil', 'Profil']].filter(t => list.some(r => r[0] === t[0])))
    .map(([t, title]) => h('a', { href: '#/' + t, 'aria-current': t === current ? 'page' : null }, title, t === 'unggahan' ? h('span', { class: 'count', hidden: true }) : null)));
  picker.replaceChildren(...app.projects.map(p => h('option', { value: p.id }, p.name + (p.status === 'aktif' ? '' : ` (${p.status})`))));
  picker.hidden = !app.projects.length;
  if (app.project) picker.value = app.project.id;
  updateCount();
  document.title = route[1] + ', SUSTER';
  if (moved) main.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Memuat ' + route[1].toLowerCase()));
  let view;
  try {
    view = arg && route[0] === 'objek' ? await fieldViews.object(app, decodeURIComponent(arg)) : await route[2](app);
  } catch (e) {
    console.error(e);
    view = empty('Halaman tidak dapat dimuat', e.message, button('Coba lagi', render, 'primary'));
  }
  // Pengguna bisa sudah pindah halaman selama data dimuat.
  if (mine !== turn) return;
  main.replaceChildren(view);
  main.dispatchEvent(new Event('suster:shown'));
  if (moved) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
  current = route[0];
}

async function start() {
  app.user = await cached('me');
  await app.reload();
  app.clientId = (await cached('config')).clientId;
  shell();
  startQueue();
  await render();
}

window.addEventListener('hashchange', () => { if (app.user) render(); });
window.addEventListener('suster:logout', async () => {
  if (!app.user) return;
  app.user = null;
  turn++;
  document.querySelectorAll('dialog').forEach(d => d.close());
  await session.clear();
  login('Sesi berakhir. Masuk lagi untuk melanjutkan. Foto yang belum terunggah tetap tersimpan.');
});
let timer;
window.addEventListener('suster:queue', () => {
  updateCount();
  clearTimeout(timer);
  // Jangan menggambar ulang saat dialog terbuka atau petugas sedang mengetik.
  timer = setTimeout(() => {
    const busy = document.querySelector('dialog[open]') || /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    if (app.user && !busy && ['unggahan', 'objek', 'beranda'].includes(current) && (current !== 'objek' || location.hash.split('/')[2])) render();
  }, 400);
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.search === '?sw')) navigator.serviceWorker.register('sw.js');

if (session.token) {
  start().catch(async e => {
    if (e.code === 'UNAUTHENTICATED') { await session.clear(); login('Sesi berakhir. Silakan masuk lagi.'); } else {
      root.replaceChildren(h('main', null, empty('SUSTER belum dapat dibuka', e.message, button('Coba lagi', () => location.reload(), 'primary'))));
    }
  });
} else {
  login();
}
