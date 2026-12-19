const MAX_IMAGE_MB = 15;

function openFolder_(id) {
  try {
    const f = DriveApp.getFolderById(id);
    if (f.isTrashed()) throw new Error('trashed');
    return f;
  } catch (e) {
    fail_('NO_ACCESS', 'Folder Drive tidak ditemukan atau tidak dapat dibuka oleh ' + Session.getEffectiveUser().getEmail() + '.');
  }
}

/** Tipe file ditentukan dari isi, bukan dari klaim pengirim. */
function imageBlob_(base64, name, maxMb) {
  let bytes;
  try { bytes = Utilities.base64Decode(String(base64)); } catch (e) { fail_('INVALID', 'Data gambar rusak.'); }
  if (bytes.length > maxMb * 1048576) fail_('INVALID', 'Ukuran gambar melebihi ' + maxMb + ' MB.');
  const head = bytes.slice(0, 12).map(x => x & 255);
  const ascii = (i, n) => String.fromCharCode.apply(null, head.slice(i, i + n));
  let type;
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) type = ['image/jpeg', '.jpg'];
  else if (head[0] === 0x89 && ascii(1, 3) === 'PNG') type = ['image/png', '.png'];
  else if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') type = ['image/webp', '.webp'];
  else fail_('INVALID', 'File harus berupa gambar JPEG, PNG, atau WebP.');
  return Utilities.newBlob(bytes, type[0], name + type[1]);
}

function dataUrl_(blob) {
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

function cleanName_(s) {
  return String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Folder anak dicari dulu dari catatan, lalu dari Drive, baru dibuat. Pembuatan memakai lock supaya tidak kembar. */
function childFolder_(parent, name) {
  const id = parent.getId() + '/' + name;
  const known = () => {
    const rec = Db.get('folders', id);
    if (!rec) return null;
    try {
      const f = DriveApp.getFolderById(rec.folder_id);
      return f.isTrashed() ? null : f;
    } catch (e) {
      return null;
    }
  };
  return known() || withLock_(() => {
    const raced = known();
    if (raced) return raced;
    const it = parent.getFoldersByName(name);
    const f = it.hasNext() ? it.next() : parent.createFolder(name);
    if (Db.get('folders', id)) Db.update('folders', id, { folder_id: f.getId() });
    else Db.insert('folders', { id, folder_id: f.getId() });
    return f;
  });
}

function rootFolder_(project) {
  const id = project.config.drive.rootFolderId;
  return id ? openFolder_(id) : childFolder_(DriveApp.getRootFolder(), 'SUSTER');
}

function folderPath_(project, object, state) {
  const s = state || {};
  const values = Object.assign({}, object, s.tag_values, { project: project.name, id: object.key, tag: s.tag || object.key });
  return project.config.drive.folderTemplate.split('/').map(part => {
    templateTokens_(part).forEach(t => {
      const v = values[t];
      if (v === '' || v === undefined || v === null || (Array.isArray(v) && !v.length)) values[t] = 'TANPA ' + t.toUpperCase();
    });
    return cleanName_(renderTemplate_(part, values));
  }).filter(Boolean);
}

/** Nama file memakai ID foto, jadi pengiriman ulang menemukan file yang sama dan tidak menggandakannya. */
function storeImage_(project, object, state, photo, kind, base64) {
  const name = cleanName_([photo.tag || photo.object_key, photo.requirement_name].join('_')) + '_' + photo.id + '_' + kind;
  const blob = imageBlob_(base64, name, MAX_IMAGE_MB);
  let folder = rootFolder_(project);
  folderPath_(project, object, state).concat(kind).forEach(n => { folder = childFolder_(folder, n); });
  const it = folder.getFilesByName(blob.getName());
  return it.hasNext() ? it.next() : folder.createFile(blob);
}
