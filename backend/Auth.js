const ROLES = ['super_admin', 'admin', 'petugas', 'viewer'];
const SESSION_DAYS = 7;

function hash_(text) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
}

function normEmail_(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail_('INVALID', 'Alamat email tidak valid: ' + e);
  return e;
}

// shortcut: verifikasi lewat endpoint tokeninfo Google, ganti ke verifikasi tanda tangan lokal bila login dibatasi kuotanya.
function verifyGoogleToken_(idToken) {
  if (!CONFIG.GOOGLE_CLIENT_ID) fail_('NOT_CONFIGURED', 'Login Google belum dikonfigurasi.');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', {
    method: 'post', payload: { id_token: String(idToken || '') }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) fail_('UNAUTHENTICATED', 'Login Google tidak valid. Silakan masuk lagi.');
  const t = JSON.parse(res.getContentText());
  const ok = t.aud === CONFIG.GOOGLE_CLIENT_ID
    && (t.iss === 'https://accounts.google.com' || t.iss === 'accounts.google.com')
    && String(t.email_verified) === 'true'
    && Number(t.exp) * 1000 > Date.now();
  if (!ok) fail_('UNAUTHENTICATED', 'Login Google tidak valid. Silakan masuk lagi.');
  return t;
}

function login_(d) {
  const g = verifyGoogleToken_(d.idToken);
  const email = normEmail_(g.email);
  const token = uuid_() + uuid_();
  const user = withLock_(() => {
    const profile = { name: g.name || email, picture: g.picture || '', last_login: now_() };
    let u = Db.all('users').find(x => x.email === email);
    if (u && !u.active) fail_('FORBIDDEN', 'Akun ini dinonaktifkan. Hubungi administrator.');
    // Pengguna baru tidak punya akses project apa pun sampai admin menambahkannya.
    u = u ? Db.update('users', u.id, profile)
      : Db.insert('users', Object.assign({ id: uuid_(), email, role: 'petugas', active: true, created_at: now_() }, profile));
    Db.remove('sessions', s => s.expires_at < now_());
    Db.insert('sessions', { id: hash_(token), user_id: u.id, expires_at: new Date(Date.now() + SESSION_DAYS * 864e5).toISOString() });
    return u;
  });
  log_(user, null, 'login', '');
  return { token, user: publicUser_(user) };
}

function logout_(user, d, token) {
  Db.remove('sessions', s => s.id === hash_(token));
  return true;
}

function requireUser_(token) {
  const id = token && hash_(String(token));
  const s = id && Db.get('sessions', id);
  if (!s || s.expires_at < now_()) fail_('UNAUTHENTICATED', 'Sesi berakhir. Silakan masuk lagi.');
  const user = Db.get('users', s.user_id);
  if (!user || !user.active) fail_('UNAUTHENTICATED', 'Akun tidak aktif.');
  const cache = CacheService.getScriptCache();
  const key = 'rate:' + id + ':' + Math.floor(Date.now() / 60000);
  const n = Number(cache.get(key) || 0) + 1;
  if (n > 240) fail_('RATE_LIMIT', 'Terlalu banyak permintaan. Tunggu satu menit.');
  cache.put(key, String(n), 120);
  return user;
}

function publicUser_(u) {
  return { id: u.id, email: u.email, name: u.name, picture: u.picture, role: u.role, active: u.active, last_login: u.last_login };
}

function requireRole_(user, roles) {
  if (roles.indexOf(user.role) < 0) fail_('FORBIDDEN', 'Anda tidak punya izin untuk tindakan ini.');
}

/** Peran efektif pengguna di satu project, atau null bila tidak punya akses. */
function projectRole_(user, projectId) {
  if (user.role === 'super_admin') return 'admin';
  const m = Db.all('members').find(x => x.project_id === projectId && x.user_id === user.id);
  if (!m) return null;
  if (user.role === 'viewer') return 'viewer';
  return m.role === 'admin' && user.role !== 'admin' ? 'petugas' : m.role;
}

/** Project yang tidak boleh dilihat dijawab sama dengan project yang tidak ada. */
function requireProject_(user, projectId, roles) {
  const p = Db.get('projects', projectId);
  const role = p && projectRole_(user, p.id);
  if (!role) fail_('NOT_FOUND', 'Project tidak ditemukan.');
  if (roles && roles.indexOf(role) < 0) fail_('FORBIDDEN', 'Anda tidak punya izin untuk tindakan ini di project ini.');
  return { project: p, role };
}

function userList_(user) {
  requireRole_(user, ['super_admin']);
  return Db.all('users').map(publicUser_);
}

function userSave_(user, d) {
  requireRole_(user, ['super_admin']);
  if (ROLES.indexOf(d.role) < 0) fail_('INVALID', 'Peran tidak dikenal.');
  const email = normEmail_(d.email);
  const saved = withLock_(() => {
    const old = Db.all('users').find(u => u.email === email);
    if (old && old.id === user.id && (d.role !== 'super_admin' || d.active === false)) {
      fail_('INVALID', 'Anda tidak dapat menurunkan peran atau menonaktifkan akun sendiri.');
    }
    return old ? Db.update('users', old.id, { role: d.role, active: d.active !== false })
      : Db.insert('users', { id: uuid_(), email, name: email, picture: '', role: d.role, active: true, created_at: now_() });
  });
  log_(user, null, 'pengguna disimpan', email + ' sebagai ' + d.role + (saved.active ? '' : ' (nonaktif)'));
  return publicUser_(saved);
}
