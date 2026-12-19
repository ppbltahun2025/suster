// Menulis nilai dari .env ke konfigurasi backend, web, dan Android.
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const file = path.join(root, '.env');
if (!fs.existsSync(file)) { console.error('File .env belum ada. Salin dari .env.example.'); process.exit(1); }
process.loadEnvFile(file);

const read = (name, pattern) => {
  const v = (process.env[name] || '').trim().replace(/\/$/, '');
  if (v && !pattern.test(v)) { console.error(`${name} tidak sesuai format.`); process.exit(1); }
  if (!v) console.warn(`${name} masih kosong.`);
  return v;
};
const clientId = read('GOOGLE_CLIENT_ID', /^[\w-]+\.apps\.googleusercontent\.com$/);
const api = read('SUSTER_API_URL', /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/);
const web = read('SUSTER_WEB_URL', /^https:\/\/[\w.-]+(\/[\w.-]+)*$/);

const write = (name, text) => fs.writeFileSync(path.join(root, name), text);
write('backend/Config.js', `// Dibuat oleh scripts/configure.mjs dari .env. Client ID bersifat publik, bukan rahasia.\nconst CONFIG = {\n  GOOGLE_CLIENT_ID: '${clientId}'\n};\n`);
write('web/config.js', `// Dibuat oleh scripts/configure.mjs dari .env.\nexport const API_URL = '${api}';\n`);
write('android/gradle.properties', `android.useAndroidX=true\nsusterWebUrl=${web}\n`);
console.log('Konfigurasi backend, web, dan Android diperbarui.');
