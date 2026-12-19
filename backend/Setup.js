/** Jalankan sekali dari editor Apps Script. Aman dijalankan ulang, misalnya setelah ada tabel atau kolom baru. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('DB_ID')) props.setProperty('DB_ID', SpreadsheetApp.create('SUSTER_DB').getId());
  const ss = Db.open();
  Object.keys(TABLES).forEach(name => {
    const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    const have = sheet.getLastColumn() ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] : [];
    const missing = TABLES[name].filter(c => have.indexOf(c) < 0);
    if (missing.length) sheet.getRange(1, have.length + 1, 1, missing.length).setValues([missing]);
    sheet.setFrozenRows(1);
  });
  const email = Session.getEffectiveUser().getEmail().toLowerCase();
  if (!Db.all('users').some(u => u.role === 'super_admin')) {
    Db.insert('users', { id: uuid_(), email, name: email, picture: '', role: 'super_admin', active: true, created_at: now_() });
  }
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'retryPendingSyncs')) {
    ScriptApp.newTrigger('retryPendingSyncs').timeBased().everyMinutes(10).create();
  }
  console.log('SUSTER siap. Super Admin: ' + email);
}
