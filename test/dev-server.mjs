// Server lokal dengan Google tiruan: npm run dev. Data hilang saat server berhenti.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createGas } from './gas.mjs';

const WEB = path.join(import.meta.dirname, '..', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const gas = createGas();
const a = gas.book('Contoh Bangunan', 'DATA BANGUNAN', [
  ['No', 'Desa', 'Nama Bangunan', 'Alamat'], ['001', 'Kebomas', 'Gedung A', 'Jl. Contoh 1'], ['002', 'Kebomas', 'Gedung B', 'Jl. Contoh 2'], ['003', 'Gresik', 'Gedung C', 'Jl. Contoh 3']]);
const b = gas.book('Contoh Drainase', 'DATA DRAINASE', [['ID', 'Kecamatan', 'Desa', 'Nama Saluran', 'Kondisi'], ['D-1', 'Manyar', 'Sukomulyo', 'Saluran 1', 'Baik'], ['D-2', 'Cerme', 'Betiting', 'Saluran 2', 'Rusak']]);

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = v => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));
  if (url.pathname === '/dev/token') return json({ token: gas.googleToken(url.searchParams.get('email')) });
  if (url.pathname === '/dev/state') return json({ sheets: [a, b].map(x => x.getSheets().map(s => ({ name: s.name, rows: s.rows }))), photos: gas.db('photos') });
  if (url.pathname === '/api') {
    const chunks = [];
    req.on('data', c => chunks.push(c)).on('end', () => {
      const { action, data, token } = JSON.parse(Buffer.concat(chunks));
      json(gas.call(action, data, token));
    });
    return;
  }
  if (url.pathname === '/config.js') return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end("export const API_URL = '/api';");
  const file = path.join(WEB, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname));
  if (!file.startsWith(WEB + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(fs.readFileSync(file));
}).listen(process.env.PORT || 4173, '127.0.0.1', function () {
  console.log(`SUSTER lokal: http://localhost:${this.address().port}`);
  console.log(`Spreadsheet contoh:\n  ${a.getUrl()}\n  ${b.getUrl()}`);
});
