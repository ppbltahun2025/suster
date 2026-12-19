const clean = children => children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false);
/** Mengganti isi elemen dan melewati nilai kosong, yang oleh replaceChildren akan ditulis sebagai teks "null". */
export const fill = (el, ...children) => el.replaceChildren(...clean(children));

/** Pembuat elemen. Teks selalu masuk sebagai text node, jadi data spreadsheet tidak bisa menjadi HTML. */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...clean(children));
  // Nilai select baru bisa dipasang setelah option-nya ada.
  if (props && 'value' in props && tag !== 'option') el.value = props.value ?? '';
  return el;
}

export function toast(text, bad) {
  const el = h('div', { class: 'toast' + (bad ? ' bad' : '') }, text);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), bad ? 8000 : 4000);
}

/** Menjalankan aksi tombol: cegah klik ganda dan tampilkan error apa adanya. */
export function act(fn) {
  return async e => {
    e?.preventDefault?.();
    const b = e?.submitter || e?.currentTarget;
    const lock = b instanceof HTMLButtonElement;
    if (lock) b.disabled = true;
    try {
      await fn(e);
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (lock) b.disabled = false;
    }
  };
}

export const button = (label, fn, cls = '') => h('button', { type: 'button', class: cls, onclick: act(fn) }, label);

export function field(label, control, hint) {
  return h('label', { class: 'field' }, h('span', null, label), control, hint && h('small', null, hint));
}
export function check(label, checked, onchange) {
  const input = h('input', { type: 'checkbox', checked: !!checked, onchange: e => onchange?.(e.target.checked) });
  return Object.assign(h('label', { class: 'check' }, input, label), { input });
}
/** options: string atau [nilai, teks]. */
export function select(options, value, onchange) {
  return h('select', { value, onchange: e => onchange?.(e.target.value) },
    options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return h('option', { value: String(v) }, t); }));
}

export function dialog(cls, ...content) {
  const d = h('dialog', { class: cls, onclose: () => d.remove() }, content);
  document.body.append(d);
  d.showModal();
  return d;
}
export function confirmBox(title, text, yes, danger) {
  return new Promise(resolve => {
    let answer = false;
    const d = dialog('', h('div', { class: 'in' }, h('h2', null, title), h('p', null, text),
      h('div', { class: 'row end' }, button('Batal', () => d.close()), button(yes, () => { answer = true; d.close(); }, danger ? 'danger' : 'primary'))));
    d.addEventListener('close', () => resolve(answer));
  });
}

export const empty = (title, text, action) => h('div', { class: 'panel empty' }, h('h2', null, title), h('p', null, text), action);
export const head = (title, text, ...actions) => h('div', { class: 'head' }, h('div', null, h('h1', null, title), text && h('p', null, text)), h('div', { class: 'row' }, actions));
export const note = (text, kind = '') => h('div', { class: 'note ' + kind }, text);
export const state = (text, kind = '') => h('span', { class: 'state ' + kind }, text);
export const figure = (value, label) => h('div', { class: 'figure' }, h('b', null, String(value ?? '-')), h('span', null, label));
export function table(headers, rows) {
  return h('div', { class: 'table' }, h('table', null,
    h('thead', null, h('tr', null, headers.map(x => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rows.map(r => h('tr', null, r.map(c => h('td', null, c ?? '')))))));
}
export function progress(done, mid, total) {
  const pct = n => (total ? (n / total) * 100 : 0) + '%';
  return h('div', { class: 'bar', role: 'img', 'aria-label': `${done} dari ${total} selesai` }, h('i', { style: 'width:' + pct(done) }), h('i', { class: 'mid', style: 'width:' + pct(mid) }));
}

export const OBJECT_STATUS = { belum: ['Belum', ''], proses: ['Proses', 'warn'], selesai: ['Selesai', 'good'] };
export const PHOTO_STATUS = {
  draft: ['Draf di HP', ''], queued: ['Antre', ''], uploading: ['Mengunggah', 'warn'], drive_uploaded: ['Sudah di Drive', 'warn'],
  spreadsheet_pending: ['Menunggu spreadsheet', 'warn'], completed: ['Selesai', 'good'], failed: ['Gagal', 'bad']
};
export const badge = (map, key) => state(...(map[key] || [key, '']));

export const distinct = (list, key) => [...new Set(list.map(x => x[key]).filter(Boolean))].sort();
export const time = iso => (iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
export const coords = p => (p.lat === null || p.lat === undefined ? 'Belum ada lokasi' : `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`);

export function download(name, blob) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export function csv(name, headers, rows) {
  // Awalan kutip mencegah teks dijalankan sebagai formula saat file dibuka di Excel.
  const cell = v => { const s = String(v ?? ''); return '"' + (typeof v === 'string' && /^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"'; };
  download(name, new Blob(['\ufeff' + [headers, ...rows].map(r => r.map(cell).join(';')).join('\r\n')], { type: 'text/csv' }));
}
