const TAG_TYPES = ['dropdown', 'multiselect', 'text', 'number', 'checkbox', 'sequence'];
const TOKEN_RE = /\{\{\s*([a-z0-9_]+)\s*\}\}/g;

function templateTokens_(template) {
  return Array.from(String(template).matchAll(TOKEN_RE)).map(m => m[1]);
}

function renderTemplate_(template, values) {
  return String(template).replace(TOKEN_RE, (_, key) => {
    const v = values[key];
    if (v === undefined || v === null || v === '') fail_('INVALID', 'Nilai untuk {{' + key + '}} belum diisi.');
    return Array.isArray(v) ? v.join('-') : v === true ? 'YA' : v === false ? 'TIDAK' : String(v);
  });
}

/** Memvalidasi isian petugas. Field yang punya sumber kolom selalu diambil dari spreadsheet. */
function tagValues_(tag, input, object) {
  const out = {};
  tag.fields.filter(f => f.type !== 'sequence').forEach(f => {
    const fromSheet = f.source && object[f.source];
    let v = fromSheet ? object[f.source] : (input || {})[f.key];
    if (f.type === 'checkbox') v = v === true;
    else if (f.type === 'multiselect') v = Array.isArray(v) ? v.map(String) : v ? [String(v)] : [];
    else v = v === undefined || v === null ? '' : String(v).trim().slice(0, 100);
    const empty = v === '' || (Array.isArray(v) && !v.length);
    if (empty && f.required) fail_('INVALID', 'Field "' + f.label + '" wajib diisi.');
    if (!empty && f.type === 'number' && !isFinite(Number(v))) fail_('INVALID', 'Field "' + f.label + '" harus berupa angka.');
    if (!empty && !fromSheet && (f.type === 'dropdown' || f.type === 'multiselect')) {
      [].concat(v).forEach(x => {
        if (f.options.indexOf(x) < 0) fail_('INVALID', 'Pilihan "' + x + '" tidak tersedia di field "' + f.label + '".');
      });
    }
    out[f.key] = v;
  });
  return out;
}

function sequenceGroup_(tag, values) {
  return tag.sequence.groupBy.map(k => [].concat(values[k]).join('+').toUpperCase()).join('|');
}

/** Nomor berikutnya yang belum pernah dipakai di kelompok ini. Harus dipanggil di dalam withLock_. */
function nextSequence_(project, group) {
  const used = {};
  Db.all('object_states').forEach(s => {
    if (s.project_id === project.id && s.seq_group === group && s.seq !== null) used[s.seq] = true;
  });
  const id = project.id + '|' + group;
  const counter = Db.get('sequences', id);
  let n = counter ? counter.value + 1 : project.config.tag.sequence.start;
  while (used[n]) n++;
  if (counter) Db.update('sequences', id, { value: n });
  else Db.insert('sequences', { id, project_id: project.id, seq_group: group, value: n });
  return n;
}

function buildTag_(tag, values, seq) {
  const all = Object.assign({}, values);
  tag.fields.filter(f => f.type === 'sequence').forEach(f => {
    all[f.key] = tag.sequence.prefix + String(seq).padStart(tag.sequence.digits, '0');
  });
  const text = renderTemplate_(tag.template, all).trim();
  return tag.uppercase ? text.toUpperCase() : text;
}

function sequenceList_(user, d) {
  requireProject_(user, d.projectId, ['admin']);
  return Db.filter('sequences', s => s.project_id === d.projectId).map(s => ({ group: s.seq_group, value: s.value }));
}

/** Nomor yang sudah dipakai objek tetap dilewati, jadi mengatur ulang tidak pernah membuat nomor ganda. */
function sequenceReset_(user, d) {
  requireProject_(user, d.projectId, ['admin']);
  const next = Number(d.next);
  if (!Number.isInteger(next) || next < 0) fail_('INVALID', 'Nomor berikutnya harus bilangan bulat.');
  Db.update('sequences', d.projectId + '|' + d.group, { value: next - 1 });
  log_(user, d.projectId, 'nomor urut diatur ulang', (d.group || 'semua') + ' mulai ' + next);
  return true;
}
