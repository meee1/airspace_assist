// node test_mirror.mjs : the Cloudflare Worker falling back to a mirror (7 Dec 2026, Michael: "leave cloudflare as the first
// contact point, and fallback to my cloud mirrors"). A real mirror (server.mjs, fake feed on this machine, MIRROR_KEY) and the
// Cloudflare side in-process with adsb.lol 429 / adsb.fi 403 as on 7 Dec. No network.
import http from 'node:http'; import { spawn } from 'node:child_process';
const fail = []; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail.push(m); };
let feedMode = 'ok';
const feed = http.createServer((q, s) => { if (feedMode === '429') { s.writeHead(429, { 'Retry-After': '40' }); return s.end(); }
  s.writeHead(200, { 'Content-Type': 'application/json' });
  s.end(JSON.stringify({ ac: [{ hex: '7c1234', flight: 'VOZ123', r: 'VH-VOZ', t: 'C172', lat: -38.2, lon: 144.4, alt_baro: 1700, alt_geom: 1820, gs: 90, track: 180, seen_pos: 2 }] })); });
await new Promise(r => feed.listen(18812, r));
// the mirror; MIRRORS points at itself to show a forwarded request is never passed on again
const MP = 18788, MIR = `http://127.0.0.1:${MP}`;
const mir = spawn(process.execPath, ['server.mjs'], { cwd: new URL('.', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORT: String(MP),
  ADSB_URL: 'http://127.0.0.1:18812/v2/point/{lat}/{lon}/{nm}', MIRROR_KEY: 'k123', MIRRORS: MIR } });
let log = ''; mir.stdout.on('data', d => log += d); mir.stderr.on('data', d => log += d);
for (let i = 0; i < 50 && !/proxy on/.test(log); i++) await new Promise(r => setTimeout(r, 100));
// the Cloudflare side: its own feeds fail as on 7 Dec; anything else (the mirror) goes out for real
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const s = String(u);
  if (s.includes('api.adsb.lol')) return new Response('', { status: 429, headers: { 'Retry-After': '60' } });
  if (s.includes('adsb.fi')) return new Response('<!DOCTYPE html> challenge', { status: 403 });
  return realFetch(u, o); };
const store = new Map(); globalThis.caches = { default: { match: async k => store.get(k.url)?.clone(), put: async (k, r) => { store.set(k.url, r); } } };
const W = (await import('./worker.js?cf')).default, ctx = { waitUntil: p => p };
const cf = async (qs, env) => { const r = await W.fetch(new Request('https://cf.dev' + qs, { headers: { Origin: 'https://meee1.github.io' } }), { ALLOW_ORIGIN: 'https://meee1.github.io', ...env }, ctx);
  return { s: r.status, h: Object.fromEntries(r.headers), j: await r.json() }; };
try {
  ok(/proxy on/.test(log), 'mirror started');
  let r = await cf('/traffic?lat=-38.25&lon=144.43&nm=25', { MIRRORS: MIR, MIRRORS_KEY: 'k123' });
  ok(r.s === 200 && r.j.n === 1 && r.j.ac[0].reg === 'VH-VOZ' && /127\.0\.0\.1:18788/.test(r.j.src) && r.j.skipped.some(e => /adsb\.lol 429/.test(e)),
    `adsb.lol 429 / adsb.fi 403 -> mirror: ${r.s}, ${r.j.n} aircraft, src "${r.j.src}", skipped ${r.j.skipped.length}`);
  ok(r.j.ac[0].seen >= 1.5 && r.j.ac[0].seen < 10, `position age carried through: seen ${r.j.ac[0].seen} s (feed said 2 s)`);
  r = await cf('/traffic?lat=-38.26&lon=144.44&nm=25', { MIRRORS: MIR, MIRRORS_KEY: 'k123' });
  ok(r.s === 200 && r.h['x-cache'] === 'HIT', `second caller in the cell: X-Cache ${r.h['x-cache']} (the mirror isn't asked again)`);
  // the mirror on its own: no key -> 403; with the key but marked as forwarded, its own feed failing -> no loop back to itself
  let d = await realFetch(`${MIR}/traffic?lat=-38.25&lon=144.43&nm=25`, { headers: { Origin: 'https://meee1.github.io' } });
  ok(d.status === 403, `mirror called directly without the key: ${d.status}`);
  feedMode = '429'; d = await realFetch(`${MIR}/traffic?lat=-33.9&lon=151.2&nm=25&debug=1`, { headers: { 'X-Mirror-Key': 'k123', 'X-Radio-Mirror': '1' } });
  const dj = await d.json(); ok(d.status === 429 && !dj.errors.some(e => /mirror/.test(e)), `forwarded request, mirror's feed 429: ${d.status}, errors ${JSON.stringify(dj.errors)} (not passed on to itself)`);
  // Cloudflare side: the mirror rate limited too -> 429 + Retry-After (everything is limited); the mirror down -> 502 naming it
  r = await cf('/traffic?lat=-33.95&lon=151.18&nm=25', { MIRRORS: MIR, MIRRORS_KEY: 'k123' });
  ok(r.s === 429 && r.h['retry-after'], `feeds and mirror all rate limited: ${r.s}, Retry-After ${r.h['retry-after']}`);
  r = await cf('/traffic?lat=-27.4&lon=153.0&nm=25', { MIRRORS: 'http://127.0.0.1:18799', MIRRORS_KEY: 'k123' });
  ok(r.s === 429 && r.h['retry-after'] && r.j.errors.some(e => /mirror 127\.0\.0\.1:18799/.test(e)), `mirror down, adsb.lol still blocked: ${r.s} (back off), Retry-After ${r.h['retry-after']}, "${r.j.errors.find(e => /mirror/.test(e))}"`);
  r = await cf('/traffic?lat=-31.9&lon=115.9&nm=25', {});
  ok(r.s === 429 && !r.j.errors.some(e => /mirror/.test(e)), `no MIRRORS set: no mirror tried; adsb.lol blocked -> ${r.s} (was 502, so the app kept polling)`);
} finally { mir.kill('SIGTERM'); feed.close(); }
console.log(fail.length ? fail.length + ' FAILED' : 'all passed'); process.exit(fail.length ? 1 : 0);
