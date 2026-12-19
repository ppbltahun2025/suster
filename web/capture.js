import { h, dialog, button, act } from './ui.js';

const GEO_ERRORS = { 1: 'Izin lokasi ditolak. Aktifkan izin lokasi untuk SUSTER di pengaturan browser.', 2: 'Lokasi tidak tersedia. Nyalakan GPS dan pindah ke tempat terbuka.', 3: 'GPS terlalu lama merespons. Pindah ke tempat terbuka lalu coba lagi.' };
const toFix = p => ({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, at: Date.now() });

/** Satu kali ambil lokasi, dipakai untuk mengulang lokasi dan untuk foto galeri. */
export function getFix() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Perangkat ini tidak mendukung GPS.'));
    navigator.geolocation.getCurrentPosition(p => resolve(toFix(p)), e => reject(new Error(GEO_ERRORS[e.code] || 'Lokasi gagal diambil.')), { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 });
  });
}

async function shoot(track, video) {
  if (window.ImageCapture) {
    try {
      const blob = await new ImageCapture(track).takePhoto();
      if (['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) return blob;
    } catch { /* sebagian kamera hanya mendukung pengambilan dari video */ }
  }
  const c = h('canvas', { width: video.videoWidth, height: video.videoHeight });
  c.getContext('2d').drawImage(video, 0, 0);
  return new Promise((resolve, reject) => c.toBlob(b => (b ? resolve(b) : reject(new Error('Foto gagal diambil.'))), 'image/jpeg', 0.95));
}

/** Membuka kamera layar penuh. Hasil: { blob, fix } atau null bila ditutup. */
export function openCamera(title, hint, maxAccuracy) {
  return new Promise(resolve => {
    let fix = null, stream = null, closed = false, result = null;
    const video = h('video', { autoplay: true, muted: true, playsinline: true });
    const message = h('p', null, 'Membuka kamera');
    const gps = h('span', { class: 'gps warn', role: 'status' }, 'Mencari lokasi GPS');
    const shutter = h('button', { type: 'button', class: 'shutter', disabled: true, 'aria-label': 'Ambil foto' });
    const d = dialog('camera',
      h('div', { class: 'cam-top' }, h('strong', null, title), button('Tutup', () => d.close(), 'plain')),
      h('div', { class: 'cam-view' }, video, message),
      h('div', { class: 'cam-bottom' }, hint && h('span', null, hint), gps, shutter));

    const watch = navigator.geolocation?.watchPosition(p => {
      fix = toFix(p);
      const good = fix.accuracy <= maxAccuracy;
      gps.className = 'gps ' + (good ? 'good' : 'warn');
      gps.textContent = `Akurasi GPS ${Math.round(fix.accuracy)} m` + (good ? '' : `, batas ${maxAccuracy} m`);
    }, e => { if (!fix) gps.textContent = GEO_ERRORS[e.code]; }, { enableHighAccuracy: true, maximumAge: 0 });

    shutter.onclick = act(async () => {
      const blob = await shoot(stream.getVideoTracks()[0], video);
      // Lokasi yang lebih tua dari 30 detik bisa berasal dari titik lain.
      result = { blob, fix: fix && Date.now() - fix.at < 30000 ? fix : null };
      d.close();
    });
    d.addEventListener('close', () => {
      closed = true;
      stream?.getTracks().forEach(t => t.stop());
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      resolve(result);
    });

    const open = navigator.mediaDevices?.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 4096 }, height: { ideal: 3072 } } });
    if (!open) { message.textContent = 'Browser ini tidak mendukung kamera. Gunakan Chrome versi terbaru.'; return; }
    open.then(async s => {
      stream = s;
      if (closed) { s.getTracks().forEach(t => t.stop()); return; }
      video.srcObject = s;
      await video.play();
      message.remove();
      shutter.disabled = false;
    }).catch(e => {
      message.textContent = e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Aktifkan izin kamera untuk SUSTER di pengaturan browser.' : 'Kamera tidak dapat dibuka. Tutup aplikasi lain yang memakai kamera.';
    });
  });
}

/** Memilih foto dari galeri. Hasil: Blob atau null. */
export function pickImage() {
  return new Promise(resolve => {
    const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', onchange: () => resolve(input.files[0] || null), oncancel: () => resolve(null) });
    input.click();
  });
}
