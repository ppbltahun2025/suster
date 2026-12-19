import { call, drafts, toBase64, dataUrlToBlob, loadGoogle, ApiError } from './api.js';
import { renderGeotag, watermarkLines } from './watermark.js';

const changed = () => window.dispatchEvent(new Event('suster:queue'));
let context = { user: null, projects: [], clientId: '' };
export const setQueueContext = c => { context = c; };

const logos = new Map();
export async function projectLogo(project) {
  const id = project.config.watermark.logoFileId;
  if (!id) return null;
  if (!logos.has(id)) logos.set(id, dataUrlToBlob(await call('logoGet', { projectId: project.id })));
  return logos.get(id);
}

/** d: { category, tag, nama, desa, kecamatan, address, lat, lng, accuracy, gpsValid, petugas, source } */
export async function geotag(project, blob, d) {
  const cfg = project.config.watermark;
  const lines = watermarkLines(cfg.items, { ...d, project: project.name, custom: cfg.custom });
  return renderGeotag(blob, cfg, lines, await projectLogo(project));
}

export const myDrafts = async () => (await drafts.all()).filter(d => d.userId === context.user?.id).sort((a, b) => a.createdAt - b.createdAt);

export async function enqueue(draft) {
  await drafts.put({ ...draft, id: crypto.randomUUID(), userId: context.user.id, status: 'queued', createdAt: Date.now() });
  changed();
  runQueue();
}

/* ---------- Drive petugas ---------- */
let drive = null;
export const driveConnected = () => !!drive && drive.until > Date.now();

/** Harus dipanggil dari klik pengguna karena Google membuka jendela persetujuan. Token hanya hidup di memori. */
export async function connectDrive() {
  if (!context.clientId) throw new Error('Login Google belum dikonfigurasi.');
  const accounts = await loadGoogle();
  const r = await new Promise((resolve, reject) => accounts.oauth2.initTokenClient({
    client_id: context.clientId, scope: 'https://www.googleapis.com/auth/drive.file', login_hint: context.user.email,
    callback: resolve, error_callback: () => reject(new Error('Koneksi Google Drive dibatalkan.'))
  }).requestAccessToken());
  if (r.error) throw new Error('Google Drive menolak koneksi: ' + r.error);
  drive = { token: r.access_token, until: Date.now() + (r.expires_in - 60) * 1000 };
  changed();
  runQueue();
}

async function driveFetch(url, options = {}) {
  let res;
  try {
    res = await fetch('https://www.googleapis.com/' + url, { ...options, headers: { Authorization: 'Bearer ' + drive.token, ...options.headers } });
  } catch {
    throw new ApiError('Google Drive tidak dapat dihubungi.', 'NETWORK');
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body;
  if (res.status === 401) { drive = null; throw new ApiError('Koneksi Google Drive berakhir. Hubungkan lagi.', 'DRIVE'); }
  const reason = body.error?.errors?.[0]?.reason;
  throw new ApiError(reason === 'storageQuotaExceeded' ? 'Kuota Google Drive Anda habis.' : 'Google Drive: ' + (body.error?.message || res.status), 'DRIVE');
}
const jsonPost = (url, body) => driveFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const q = s => "'" + s.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";

async function driveFolder(path) {
  let parent = 'root';
  for (const name of path) {
    const query = `name=${q(name)} and ${q(parent)} in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const found = await driveFetch('drive/v3/files?fields=files(id)&q=' + encodeURIComponent(query));
    parent = found.files[0]?.id || (await jsonPost('drive/v3/files?fields=id', { name, parents: [parent], mimeType: 'application/vnd.google-apps.folder' })).id;
  }
  return parent;
}

async function driveUpload(draft, kind, blob, plan) {
  const key = kind + 'FileId';
  if (!draft[key]) {
    const parent = await driveFolder(['SUSTER', ...plan.path, kind.toUpperCase()]);
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify({ name: `${plan.name}_${draft.id}_${kind.toUpperCase()}`, parents: [parent] })], { type: 'application/json' }));
    form.append('file', blob);
    draft[key] = (await driveFetch('upload/drive/v3/files?uploadType=multipart&fields=id', { method: 'POST', body: form })).id;
    await drafts.put(draft);
  }
  draft.shared ||= {};
  for (const email of plan.shareWith) {
    const mark = kind + email;
    if (draft.shared[mark]) continue;
    await jsonPost(`drive/v3/files/${draft[key]}/permissions?sendNotificationEmail=false`, { role: 'reader', type: 'user', emailAddress: email });
    draft.shared[mark] = true;
    await drafts.put(draft);
  }
}

/* ---------- Antrean ---------- */
async function send(draft) {
  const project = context.projects.find(p => p.id === draft.projectId);
  if (!project) throw new Error('Project ini sudah tidak tersedia untuk akun Anda.');
  if (project.config.drive.mode === 'petugas' && !driveConnected()) throw new ApiError('Hubungkan Google Drive Anda untuk melanjutkan.', 'DRIVE');
  await call('tagAssign', { projectId: draft.projectId, key: draft.key, values: draft.tagValues });
  const fix = draft.fix || { lat: null, lng: null, accuracy: null };
  let photo = await call('photoBegin', { id: draft.id, projectId: draft.projectId, key: draft.key, requirementId: draft.requirementId, source: draft.source, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy });
  if (photo.status === 'uploading') {
    // Dibuat di sini, bukan saat memotret, supaya tag dan alamat resmi dari server pasti tercetak.
    const marked = await geotag(project, draft.original, {
      category: photo.requirement_name, tag: photo.tag, nama: photo.object_name, desa: photo.desa, kecamatan: photo.kecamatan, address: photo.address,
      lat: photo.lat, lng: photo.lng, accuracy: photo.accuracy, gpsValid: photo.gps_valid, petugas: photo.user_name, source: photo.source
    });
    if (photo.drive_mode === 'petugas') {
      const plan = await call('drivePlan', { id: draft.id });
      await driveUpload(draft, 'original', draft.original, plan);
      await driveUpload(draft, 'geotagged', marked, plan);
      photo = await call('photoExternal', { id: draft.id, originalFileId: draft.originalFileId, geotaggedFileId: draft.geotaggedFileId });
    } else {
      if (!photo.original_file_id) photo = await call('photoFile', { id: draft.id, kind: 'original', base64: await toBase64(draft.original) });
      if (!photo.geotagged_file_id) photo = await call('photoFile', { id: draft.id, kind: 'geotagged', base64: await toBase64(marked) });
    }
  }
  await call('photoSync', { id: draft.id });
  // Kedua file sudah aman di Drive. Bila spreadsheet gagal, server yang melanjutkan.
  await drafts.remove(draft.id);
}

let again = false;
/** Satu antrean untuk semua tab. Gangguan jaringan menghentikan antrean, error lain hanya menggagalkan satu foto. */
export function runQueue() {
  again = true;
  return navigator.locks.request('suster-queue', { ifAvailable: true }, async lock => {
    if (!lock) return;
    while (again) {
      again = false;
      for (const draft of await myDrafts()) {
        if (draft.status === 'failed' || !navigator.onLine) continue;
        draft.status = 'uploading';
        delete draft.error;
        await drafts.put(draft);
        changed();
        try {
          await send(draft);
        } catch (e) {
          const retry = ['NETWORK', 'BUSY', 'RATE_LIMIT', 'UNAUTHENTICATED'].includes(e.code);
          await drafts.put({ ...draft, status: retry ? 'queued' : 'failed', error: e.message, needDrive: e.code === 'DRIVE' });
          if (retry) { changed(); return; }
        }
        changed();
      }
    }
  });
}

export async function retryDraft(id) {
  const list = (await myDrafts()).filter(d => d.status === 'failed' && (!id || d.id === id));
  for (const d of list) await drafts.put({ ...d, status: 'queued', error: undefined });
  changed();
  return runQueue();
}
export async function removeDraft(id) {
  await drafts.remove(id);
  changed();
}

export function startQueue() {
  window.addEventListener('online', runQueue);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) runQueue(); });
  setInterval(runQueue, 60000);
  navigator.storage?.persist?.();
  runQueue();
}
