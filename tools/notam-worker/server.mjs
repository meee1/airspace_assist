// The traffic proxy (worker.js, the same file Cloudflare runs) as a plain Node server, for a cloud server of your own in Docker
// (7 Dec 2026, Michael: "i want to add another cloud server, ideally in docker"). Why: adsb.lol allows 500 unkeyed requests a day
// per IP and binds an API key to one IP; a Cloudflare Worker sends from shared addresses (always rate limited, 429) and adsb.fi
// refuses Cloudflare (403). A server of your own has one fixed address that the key can be bound to.
//
//   node server.mjs                 (PORT, default 8787; settings from environment variables, as the Worker's vars and secrets)
//   docker compose up -d            (see docker-compose.yml and README.md: the proxy behind Caddy for HTTPS)
//
// What Cloudflare normally provides, here:
//   caches.default  an in-memory cache keyed by URL that honours each response's Cache-Control max-age (ADS-B cell snapshots
//                   60 s, rate-limit blocks, satellite tiles 30 days), at most CACHE_MB megabytes (default 200), oldest first out
//   ctx.waitUntil   the promise runs on; errors are logged
//   env             ALLOW_ORIGIN, ADSBLOL_KEY, ADSB_URL, ADSB_KEY, ESRI_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET from the environment
// Extra: GET /healthz -> 200 "ok" (Docker's health check). Behind a reverse proxy only: bind it to localhost or a private network.
import http from 'node:http';

const PORT = +process.env.PORT || 8787, MAX = (+process.env.CACHE_MB || 200) * 1048576;
const ENV_KEYS = ['ALLOW_ORIGIN', 'ADSBLOL_KEY', 'ADSB_URL', 'ADSB_KEY', 'ESRI_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'MIRRORS', 'MIRRORS_KEY', 'MIRROR_KEY'];
const env = Object.fromEntries(ENV_KEYS.filter(k => process.env[k]).map(k => [k, process.env[k]]));
if (!env.ALLOW_ORIGIN) env.ALLOW_ORIGIN = 'https://meee1.github.io';

// ---- caches.default
const store = new Map(); let bytes = 0;   // url -> {exp, status, headers, body}; Map order = insertion order (oldest first)
const drop = u => { const e = store.get(u); if (e) { bytes -= e.body.byteLength; store.delete(u); } };
globalThis.caches = { default: {
  async match(req) { const u = typeof req === 'string' ? req : req.url, e = store.get(u); if (!e) return undefined;
    if (Date.now() > e.exp) { drop(u); return undefined; }
    return new Response(e.body, { status: e.status, headers: e.headers }); },
  async put(req, res) { const u = typeof req === 'string' ? req : req.url, cc = res.headers.get('Cache-Control') || '';
    if (/no-store/.test(cc)) return; const m = /max-age=(\d+)/.exec(cc), age = m ? +m[1] : 60;
    const body = new Uint8Array(await res.arrayBuffer()); if (body.byteLength > MAX / 4) return;
    drop(u); store.set(u, { exp: Date.now() + age * 1000, status: res.status, headers: [...res.headers], body }); bytes += body.byteLength;
    for (const k of store.keys()) { if (bytes <= MAX) break; drop(k); } },
  async delete(req) { const u = typeof req === 'string' ? req : req.url, had = store.has(u); drop(u); return had; } } };
setInterval(() => { const now = Date.now(); for (const [u, e] of store) if (now > e.exp) drop(u); }, 60e3).unref();

const W = (await import('./worker.js')).default;
const ctx = { waitUntil: p => { Promise.resolve(p).catch(e => console.error('waitUntil:', e && e.message)); }, passThroughOnException() {} };

const srv = http.createServer(async (req, res) => {
  try {
    if (req.url === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
    const chunks = []; for await (const c of req) chunks.push(c);
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost', proto = req.headers['x-forwarded-proto'] || 'http';
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const r = await W.fetch(new Request(`${proto}://${host}${req.url}`, { method: req.method, headers,
      body: chunks.length && !/^(GET|HEAD)$/.test(req.method) ? Buffer.concat(chunks) : undefined }), env, ctx);
    const out = {}; for (const [k, v] of r.headers) out[k] = v;
    res.writeHead(r.status, out); res.end(Buffer.from(await r.arrayBuffer()));
    if (process.env.LOG) console.log(new Date().toISOString(), req.method, req.url.replace(/([?&](?:code|refresh_token|token|p)=)[^&]*/g, '$1…'), r.status, r.headers.get('X-Cache') || '');
  } catch (e) { console.error(req.method, req.url && req.url.split('?')[0], e && e.stack || e); if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('proxy error'); }
});
srv.listen(PORT, () => console.log(`radio-au proxy on :${PORT} · origins ${env.ALLOW_ORIGIN} · adsb.lol key ${env.ADSBLOL_KEY ? 'set' : 'not set'} · cache ${MAX / 1048576} MB`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { srv.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
