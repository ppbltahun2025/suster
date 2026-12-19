// Tiruan layanan Apps Script di memori. Dipakai tes dan server lokal, tidak ikut di-deploy.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const BACKEND = path.join(import.meta.dirname, '..', 'backend');

/** Meniru Google Sheets yang mengubah teks menjadi angka, boolean, tanggal, atau formula. */
function coerce(v) {
  if (v === null || v === undefined) return '';
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  if (/^[=+]/.test(v)) return '#FORMULA!';
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  if (/^\d{1,4}[-/]\d{1,2}([-/]\d{1,4})?$/.test(v)) return '#DATE!';
  return v;
}

class Sheet {
  constructor(name, id, rows = []) { this.name = name; this.id = id; this.rows = rows; }
  getName() { return this.name; }
  setName(n) { this.name = n; }
  getSheetId() { return this.id; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => r.length)); }
  getMaxColumns() { return Math.max(26, this.getLastColumn()); }
  insertColumnsAfter() {}
  setFrozenRows() {}
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(cells) { this.rows.push(cells.map(coerce)); }
  deleteRow(n) { this.rows.splice(n - 1, 1); }
  getRange(r, c, h = 1, w = 1) {
    const read = f => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => f((this.rows[r - 1 + i] || [])[c - 1 + j] ?? '')));
    const range = {
      getValues: () => read(v => v),
      getDisplayValues: () => read(v => (typeof v === 'boolean' ? String(v).toUpperCase() : String(v))),
      getValue: () => read(v => v)[0][0],
      setValues: vals => {
        vals.forEach((row, i) => {
          while (this.rows.length < r + i) this.rows.push([]);
          const target = this.rows[r - 1 + i];
          row.forEach((v, j) => {
            while (target.length < c + j) target.push('');
            target[c - 1 + j] = coerce(v);
          });
        });
        return range;
      },
      setValue: v => range.setValues([[v]]),
      setFontWeight: () => range
    };
    return range;
  }
}

const newId = () => crypto.randomBytes(22).toString('base64url').slice(0, 28);
const iter = list => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };

export function createGas({ owner = 'admin@suster.test', clientId = 'client-test' } = {}) {
  const items = new Map(), books = new Map(), props = new Map(), cache = new Map(), triggers = [];
  const state = { drive: null, locked: false, uploads: 0, tokens: {} };
  const Permission = { OWNER: 'OWNER', EDIT: 'EDIT', VIEW: 'VIEW', NONE: 'NONE', ORGANIZER: 'ORGANIZER', FILE_ORGANIZER: 'FILE_ORGANIZER' };

  class Item {
    constructor(name, ownerEmail = owner) {
      Object.assign(this, { id: newId(), name, owner: ownerEmail, shared: {}, trashed: false });
      items.set(this.id, this);
    }
    getId() { return this.id; }
    getName() { return this.name; }
    getUrl() { return 'https://drive.google.com/file/d/' + this.id + '/view'; }
    isTrashed() { return this.trashed; }
    getOwner() { return { getEmail: () => this.owner }; }
    getAccess(email) { return email === this.owner ? 'OWNER' : this.shared[email] || 'NONE'; }
  }
  class File extends Item {
    constructor(blob, o) { super(blob.getName(), o); this.blob = blob; }
    getBlob() { return this.blob; }
    getThumbnail() { return null; }
    getMimeType() { return this.blob.getContentType(); }
  }
  class Folder extends Item {
    children = [];
    createFolder(n) { const f = new Folder(n); this.children.push(f); return f; }
    createFile(blob) {
      if (state.drive) throw new Error(state.drive);
      state.uploads++;
      const f = new File(blob);
      this.children.push(f);
      return f;
    }
    getFoldersByName(n) { return iter(this.children.filter(c => c instanceof Folder && c.name === n && !c.trashed)); }
    getFilesByName(n) { return iter(this.children.filter(c => c instanceof File && c.name === n && !c.trashed)); }
  }
  class Book extends Item {
    constructor(name, o) { super(name, o); this.sheets = [new Sheet('Sheet1', 0)]; books.set(this.id, this); }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id + '/edit'; }
    getSheets() { return this.sheets; }
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
    insertSheet(n) { const s = new Sheet(n, crypto.randomInt(1e9) + 1); this.sheets.push(s); return s; }
  }
  const root = new Folder('My Drive');

  // Akun SUSTER hanya dapat membuka file miliknya atau yang dibagikan kepadanya.
  const open = (id, type) => {
    const f = items.get(id);
    if (!(f instanceof type) || f.getAccess(owner) === 'NONE') throw new Error('No item with the given ID could be found.');
    return f;
  };
  const blobOf = (bytes, type, name) => ({ getBytes: () => bytes, getContentType: () => type, getName: () => name });

  const ctx = vm.createContext({
    console: { log() {}, warn: console.warn, error: console.error },
    SpreadsheetApp: { create: n => new Book(n), flush() {}, openById: id => open(id, Book) },
    DriveApp: {
      Permission, getRootFolder: () => root, getFolderById: id => open(id, Folder), getFileById: id => open(id, Item),
      getStorageLimit: () => 15e9, getStorageUsed: () => 1e9
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() { if (state.locked) return false; state.locked = true; return true; },
        releaseLock() { state.locked = false; }
      })
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.get(k) ?? null, put: (k, v) => cache.set(k, v) }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => owner }) },
    ScriptApp: {
      getProjectTriggers: () => triggers,
      newTrigger: fn => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({ getHandlerFunction: () => fn }) }) }) })
    },
    Maps: {
      newGeocoder: () => ({
        setLanguage() { return this; },
        reverseGeocode: (lat, lng) => ({ status: 'OK', results: [{ formatted_address: `Alamat contoh ${lat.toFixed(4)}, ${lng.toFixed(4)}` }] })
      })
    },
    UrlFetchApp: {
      fetch: (url, opt) => {
        const t = state.tokens[opt.payload.id_token];
        return { getResponseCode: () => (t ? 200 : 400), getContentText: () => JSON.stringify(t || { error: 'invalid_token' }) };
      }
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 1 }, Charset: { UTF_8: 1 },
      computeDigest: (_, text) => [...crypto.createHash('sha256').update(text).digest()],
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64url'),
      base64Encode: b => Buffer.from(b).toString('base64'),
      // Apps Script memakai byte bertanda (-128 sampai 127).
      base64Decode: s => Array.from(Buffer.from(s, 'base64'), x => (x > 127 ? x - 256 : x)),
      newBlob: blobOf
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) }
  });
  fs.readdirSync(BACKEND).filter(f => f.endsWith('.js')).sort()
    .forEach(f => vm.runInContext(fs.readFileSync(path.join(BACKEND, f), 'utf8'), ctx, { filename: f }));
  const run = code => vm.runInContext(code, ctx);
  run(`CONFIG.GOOGLE_CLIENT_ID = ${JSON.stringify(clientId)}; setup();`);

  return {
    owner, state, books, root, run, File, blobOf,
    // Tiap panggilan adalah eksekusi baru, jadi cache per request dikosongkan.
    call(action, data = {}, token) {
      run('Db.reset(); Db.book = null;');
      return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, data, token }) } }).text);
    },
    googleToken(email, over = {}) {
      const id = 'tok-' + newId();
      state.tokens[id] = { aud: clientId, iss: 'https://accounts.google.com', email, email_verified: 'true', exp: Date.now() / 1000 + 3600, name: email.split('@')[0], ...over };
      return id;
    },
    book(name, sheetName, rows, ownerEmail) {
      const b = new Book(name, ownerEmail);
      b.sheets = [new Sheet(sheetName, 101, rows.map(r => r.slice()))];
      return b;
    },
    db: table => JSON.parse(run(`Db.reset(); JSON.stringify(Db.all(${JSON.stringify(table)}))`))
  };
}
