// node test_server.mjs : server.mjs (worker.js as a plain Node server, the Docker image's command) against a fake ADS-B feed on
// this machine (no network). Checks /healthz, /traffic with CORS for the app's origin and none for another, the shared cache
// (X-Cache HIT, no second feed call), the feed's 429 passed on as 429 + Retry-After, and a POST reaching the Worker.
import http from 'node:http'; import { spawn } from 'node:child_process';
const fail = []; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail.push(m); };
let calls = 0, mode = 'ok';
const feed = http.createServer((q, s) => { calls++;
  if (mode === '429') { s.writeHead(429, { 'Retry-After': '45' }); return s.end('slow down'); }
  s.writeHead(200, { 'Content-Type': 'application/json' });
  s.end(JSON.stringify({ ac: [{ hex: '7c1234', flight: 'VOZ123 ', r: 'VH-VOZ', t: 'C172', lat: -38.2, lon: 144.4, alt_baro: 1700, alt_geom: 1820, gs: 90, track: 180, seen_pos: 1 }] })); });
await new Promise(r => feed.listen(18811, r));
const P = 18787, srv = spawn(process.execPath, ['server.mjs'], { cwd: new URL('.', import.meta.url), env: { ...process.env, PORT: String(P),
  ALLOW_ORIGIN: 'https://meee1.github.io', ADSB_URL: 'http://127.0.0.1:18811/v2/point/{lat}/{lon}/{nm}' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
for (let i = 0; i < 50 && !/proxy on/.test(log); i++) await new Promise(r => setTimeout(r, 100));
ok(/proxy on :18787/.test(log) && /adsb\.lol key not set/.test(log), 'starts: ' + log.trim().split('\n')[0]);
const get = async (path, origin = 'https://meee1.github.io', opt = {}) => { const r = await fetch(`http://127.0.0.1:${P}${path}`, { headers: origin ? { Origin: origin } : {}, ...opt });
  return { s: r.status, h: Object.fromEntries(r.headers), b: await r.text() }; };
try {
  let r = await get('/healthz', null); ok(r.s === 200 && r.b === 'ok', '/healthz 200 ok');
  r = await get('/traffic?lat=-38.25&lon=144.43&nm=25'); let j = JSON.parse(r.b);
  ok(r.s === 200 && j.n === 1 && j.ac[0].reg === 'VH-VOZ' && r.h['access-control-allow-origin'] === 'https://meee1.github.io' && r.h['x-cache'] === 'MISS', `/traffic: ${r.s}, ${j.n} aircraft (${j.ac[0] && j.ac[0].reg}), CORS ${r.h['access-control-allow-origin']}, X-Cache ${r.h['x-cache']}`);
  const c0 = calls; r = await get('/traffic?lat=-38.26&lon=144.44&nm=25');
  ok(r.s === 200 && r.h['x-cache'] === 'HIT' && calls === c0, `same cell again: X-Cache ${r.h['x-cache']}, feed calls ${calls - c0}`);
  r = await get('/traffic?lat=-38.25&lon=144.43&nm=25', 'https://evil.example');
  ok(r.h['access-control-allow-origin'] !== 'https://evil.example', `other origin: CORS header names only the app (${r.h['access-control-allow-origin']}), so a browser on another site can't read it`);
  mode = '429'; r = await get('/traffic?lat=-33.9&lon=151.2&nm=25'); j = JSON.parse(r.b);
  ok(r.s === 429 && r.h['retry-after'] === '45' && j.retryAfter === 45, `feed 429 -> app ${r.s}, Retry-After ${r.h['retry-after']}`);
  r = await get('/gauth', 'https://meee1.github.io', { method: 'POST', headers: { Origin: 'https://meee1.github.io', 'Content-Type': 'application/json' }, body: '{"code":"x"}' });
  ok(r.s >= 400 && r.s <= 501 && /google|client|config|not set/i.test(r.b), `POST /gauth reaches the Worker: ${r.s} ${r.b.slice(0, 80)}`);
} finally { srv.kill('SIGTERM'); feed.close(); }
console.log(fail.length ? fail.length + ' FAILED' : 'all passed'); process.exit(fail.length ? 1 : 0);
