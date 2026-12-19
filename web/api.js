import { API_URL } from './config.js';

/* ---------- Penyimpanan lokal ---------- */
let dbPromise;
function db() {
  return dbPromise ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('suster', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('cache');
      r.result.createObjectStore('drafts', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function store(name, mode, fn) {
  const tx = (await db()).transaction(name, mode);
  const req = fn(tx.objectStore(name));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = tx.onerror = () => reject(new Error(tx.error?.name === 'QuotaExceededError' ? 'Penyimpanan HP penuh. Kosongkan ruang lalu coba lagi.' : 'Penyimpanan lokal gagal.'));
  });
}
export const drafts = {
  all: () => store('drafts', 'readonly', s => s.getAll()),
  put: d => store('drafts', 'readwrite', s => s.put(d)),
  remove: id => store('drafts', 'readwrite', s => s.delete(id))
};

/* ---------- Server ---------- */
export const session = {
  get token() { return localStorage.getItem('suster.token'); },
  set(token) { localStorage.setItem('suster.token', token); },
  async clear() {
    localStorage.removeItem('suster.token');
    localStorage.removeItem('suster.project');
    await store('cache', 'readwrite', s => s.clear());
  }
};

export class ApiError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

export async function call(action, data = {}) {
  if (!API_URL) throw new ApiError('Alamat backend belum dikonfigurasi. Isi SUSTER_API_URL lalu jalankan npm run configure.', 'NOT_CONFIGURED');
  let body;
  try {
    // Content-Type bawaan text/plain menghindari preflight CORS, yang tidak didukung Apps Script.
    const res = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, data, token: session.token }), signal: AbortSignal.timeout(180000) });
    body = await res.json();
  } catch {
    throw new ApiError(navigator.onLine ? 'Server tidak dapat dihubungi. Coba lagi.' : 'Tidak ada koneksi internet.', 'NETWORK');
  }
  if (!body.ok) {
    if (body.code === 'UNAUTHENTICATED' && session.token) window.dispatchEvent(new Event('suster:logout'));
    throw new ApiError(body.error, body.code);
  }
  return body.data;
}

/** Data terakhir dipakai saat offline. Error selain jaringan tetap diteruskan. */
export async function cached(action, data = {}) {
  const key = action + JSON.stringify(data);
  try {
    const value = await call(action, data);
    await store('cache', 'readwrite', s => s.put(value, key));
    return value;
  } catch (e) {
    if (e.code !== 'NETWORK') throw e;
    const value = await store('cache', 'readonly', s => s.get(key));
    if (value === undefined) throw e;
    return value;
  }
}

export const toBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => reject(new Error('Foto tidak dapat dibaca dari penyimpanan HP.'));
  r.readAsDataURL(blob);
});
export const dataUrlToBlob = url => {
  const [meta, data] = url.split(',');
  return new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: meta.slice(5, meta.indexOf(';')) });
};

/* ---------- Google Identity ---------- */
let gsi;
export function loadGoogle() {
  return gsi ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => resolve(window.google.accounts);
    s.onerror = () => { gsi = null; reject(new Error('Layanan login Google tidak dapat dimuat. Periksa koneksi internet.')); };
    document.head.append(s);
  });
}
