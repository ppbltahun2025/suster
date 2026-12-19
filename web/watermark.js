const FONTS = {
  sans: '"Segoe UI", Roboto, Arial, sans-serif', condensed: 'Bahnschrift, "Roboto Condensed", sans-serif-condensed, Arial, sans-serif',
  serif: 'Georgia, "Noto Serif", serif', mono: 'Consolas, "Roboto Mono", monospace'
};
const MAX_SIDE = 2560;

/** Susunan teks watermark. Tanggal dan jam sengaja tidak tersedia sebagai pilihan. */
export function watermarkLines(items, d) {
  const gallery = d.source === 'gallery';
  const make = {
    app: () => ['SUSTER', 'title'],
    project: () => [d.project.toUpperCase(), 'strong'],
    category: () => ['FOTO ' + d.category.toUpperCase(), 'strong'],
    tag: () => d.tag && [d.tag, 'title'],
    nama: () => d.nama && [d.nama],
    desa: () => d.desa && ['Desa: ' + d.desa],
    kecamatan: () => d.kecamatan && ['Kecamatan: ' + d.kecamatan],
    address: () => d.address && ['Alamat: ' + d.address],
    coords: () => {
      if (d.lat === null || d.lat === undefined) return ['LOKASI BELUM TERVALIDASI', 'strong'];
      const at = `Latitude: ${d.lat.toFixed(6)}  Longitude: ${d.lng.toFixed(6)}`;
      return [(gallery ? 'Lokasi saat unggah. ' : '') + at + (d.gpsValid ? '' : ' (belum tervalidasi)')];
    },
    accuracy: () => d.accuracy !== null && d.accuracy !== undefined && ['Akurasi GPS: ' + Math.round(d.accuracy) + ' m'],
    petugas: () => d.petugas && ['Petugas: ' + d.petugas],
    custom: () => d.custom && [d.custom]
  };
  return items.map(i => make[i]()).filter(Boolean).map(([text, kind = 'normal']) => ({ text, kind }));
}

function wrap(ctx, text, width) {
  const out = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > width) { out.push(line); line = word; } else line = next;
  }
  return out.concat(line);
}

export function drawWatermark(ctx, w, hgt, cfg, lines, logo) {
  const unit = Math.min(w, hgt) / 42 * cfg.scale;
  const size = { title: unit * 1.45, strong: unit * 1.05, normal: unit };
  const weight = { title: 700, strong: 700, normal: 400 };
  const pad = unit * 0.9;
  const full = cfg.position === 'bottom';
  const logoSize = logo ? unit * 4.2 : 0;
  const logoGap = logo ? logoSize + pad : 0;
  const maxText = (full ? w : w * 0.62) - pad * 2 - logoGap;
  const font = k => `${weight[k]} ${size[k]}px ${FONTS[cfg.font]}`;
  const rows = lines.flatMap(l => { ctx.font = font(l.kind); return wrap(ctx, l.text, maxText).map(text => ({ text, kind: l.kind, width: ctx.measureText(text).width })); });
  if (!rows.length && !logo) return;
  const textHeight = rows.reduce((s, r) => s + size[r.kind] * 1.3, 0);
  const boxH = Math.max(textHeight, logoSize) + pad * 2;
  const boxW = full ? w : Math.max(0, ...rows.map(r => r.width)) + pad * 2 + logoGap;
  const margin = full ? 0 : unit;
  const x = cfg.position.endsWith('right') ? w - boxW - margin : margin;
  const y = cfg.position.startsWith('top') ? margin : hgt - boxH - margin;
  ctx.globalAlpha = cfg.opacity;
  ctx.fillStyle = cfg.background;
  ctx.fillRect(x, y, boxW, boxH);
  ctx.globalAlpha = 1;
  if (logo) {
    const r = Math.min(logoSize / logo.width, logoSize / logo.height);
    ctx.drawImage(logo, x + pad + (logoSize - logo.width * r) / 2, y + pad, logo.width * r, logo.height * r);
  }
  ctx.fillStyle = cfg.textColor;
  ctx.textBaseline = 'top';
  let ty = y + pad;
  rows.forEach(r => { ctx.font = font(r.kind); ctx.fillText(r.text, x + pad + logoGap, ty); ty += size[r.kind] * 1.3; });
}

/** Membuat salinan bertanda. Blob asli tidak pernah diubah. */
export async function renderGeotag(original, cfg, lines, logoBlob) {
  const img = await createImageBitmap(original).catch(() => { throw new Error('Foto tidak dapat dibaca. Gunakan JPEG, PNG, atau WebP.'); });
  const logo = logoBlob ? await createImageBitmap(logoBlob) : null;
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * k);
  canvas.height = Math.round(img.height * k);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  drawWatermark(ctx, canvas.width, canvas.height, cfg, lines, logo);
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Watermark gagal dibuat.'))), 'image/jpeg', 0.9));
}
