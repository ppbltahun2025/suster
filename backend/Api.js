const PUBLIC_ACTIONS = {
  config: () => ({ clientId: CONFIG.GOOGLE_CLIENT_ID, ready: !!PropertiesService.getScriptProperties().getProperty('DB_ID') }),
  login: d => login_(d)
};

// Dibungkus fungsi panah karena file dimuat berurutan dan fungsi di file lain belum tentu ada saat objek ini dibuat.
const ACTIONS = {
  me: u => Object.assign(publicUser_(u), { account: Session.getEffectiveUser().getEmail() }),
  logout: (u, d, t) => logout_(u, d, t),
  userList: u => userList_(u),
  userSave: (u, d) => userSave_(u, d),
  projectList: u => projectList_(u),
  projectSave: (u, d) => projectSave_(u, d),
  projectStatus: (u, d) => projectStatus_(u, d),
  projectConfigSave: (u, d) => projectConfigSave_(u, d),
  logoSave: (u, d) => logoSave_(u, d),
  logoGet: (u, d) => logoGet_(u, d),
  memberList: (u, d) => memberList_(u, d),
  memberSave: (u, d) => memberSave_(u, d),
  memberRemove: (u, d) => memberRemove_(u, d),
  sheetInspect: (u, d) => sheetInspect_(u, d),
  sourceSave: (u, d) => sourceSave_(u, d),
  sourceCheck: (u, d) => sourceCheck_(u, d),
  sourceDisconnect: (u, d) => sourceDisconnect_(u, d),
  sequenceList: (u, d) => sequenceList_(u, d),
  sequenceReset: (u, d) => sequenceReset_(u, d),
  objectList: (u, d) => objectList_(u, d),
  objectGet: (u, d) => objectGet_(u, d),
  objectUnlock: (u, d) => objectUnlock_(u, d),
  objectComplete: (u, d) => objectComplete_(u, d),
  tagAssign: (u, d) => tagAssign_(u, d),
  geocode: (u, d) => geocode_(u, d),
  photoBegin: (u, d) => photoBegin_(u, d),
  photoFile: (u, d) => photoFile_(u, d),
  photoExternal: (u, d) => photoExternal_(u, d),
  drivePlan: (u, d) => drivePlan_(u, d),
  photoSync: (u, d) => photoSync_(u, d),
  photoVoid: (u, d) => photoVoid_(u, d),
  photoImage: (u, d) => photoImage_(u, d),
  photoList: (u, d) => photoList_(u, d),
  logSheetCreate: (u, d) => logSheetCreate_(u, d),
  columnsCreate: (u, d) => columnsCreate_(u, d),
  syncStatus: (u, d) => syncStatus_(u, d),
  dashboard: (u, d) => dashboard_(u, d),
  monitoring: (u, d) => monitoring_(u, d),
  activityList: (u, d) => activityList_(u, d),
  integrationStatus: u => integrationStatus_(u)
};

function has_(o, k) {
  return Object.prototype.hasOwnProperty.call(o, k);
}

function handle_(body) {
  try {
    const req = JSON.parse(body);
    const d = req.data || {};
    if (has_(PUBLIC_ACTIONS, req.action)) return { ok: true, data: PUBLIC_ACTIONS[req.action](d) };
    if (!has_(ACTIONS, req.action)) fail_('INVALID', 'Aksi tidak dikenal.');
    return { ok: true, data: ACTIONS[req.action](requireUser_(req.token), d, req.token) };
  } catch (e) {
    if (e.code) return { ok: false, code: e.code, error: e.message };
    console.error(e.stack || e);
    return { ok: false, code: 'INTERNAL', error: 'Terjadi kesalahan di server. Coba lagi.' };
  }
}

function doPost(e) {
  return ContentService.createTextOutput(JSON.stringify(handle_(e.postData.contents))).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('SUSTER API');
}
