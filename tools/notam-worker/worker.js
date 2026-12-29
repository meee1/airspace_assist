/* ADS-B traffic proxy for Radio Calls AU (Cloudflare Worker).
   The app (a static page on GitHub Pages) can't call the ADS-B feeds itself: they send no CORS headers. This Worker
   asks the feed and returns a small JSON list with CORS for the app's origin. (It used to proxy FAA NOTAMs too; those
   were removed 29 Oct 2026: NOTAMs now come only from a NAIPS briefing the pilot loads into the app.)

   GET /traffic?lat=-38.25&lon=144.43&nm=25
     ADS-B traffic within nm (max 200) of you, from one shared fetch per 0.5-degree cell (200 NM round the cell's centre, fresh
     8 s, kept as a fallback 60 s; positions older than 60 s dropped; see traffic()), from adsb.lol (ODbL; with the ADSBLOL_KEY secret its keyed re-api first),
     falling back to adsb.fi, or, with ADSB_URL/ADSB_KEY set, another readsb-style feed. (airplanes.live's API now answers 403 "please contact us"
     unless they have approved the project.)
   -> {src, t, n, ac:[{hex, flt, reg, type, la, lo, ab, gnd, ag, gs, trk, vs, cat, seen}]}  ab = baro alt ft (null on the
      ground, gnd:true), ag = geometric (GNSS, WGS84 ellipsoid) alt ft, seen = age of the position in s (now); also cell, fetchNm, age (s since the
      feed was asked) and X-Cache HIT / MISS / STALE.
   On failure -> 502 {error, errors:[per-feed status]}.

   Vars (wrangler.toml or the dashboard): ALLOW_ORIGIN = "https://meee1.github.io,http://localhost:8811",
   optional secret ADSBLOL_KEY (adsb.lol API key: npx wrangler secret put ADSBLOL_KEY, or the dashboard → Settings →
   Variables and Secrets, type Secret); optional ADSB_URL with optional secret ADSB_KEY (sent as the api-auth header).

   GET /tile/{src}/{z}/{y}/{x}   Esri satellite imagery for the app's Sat layer, with the key kept here (secret ESRI_KEY)
     src wi: World Imagery raster tiles (256 px, z 3-19); st: static basemap tiles arcgis/imagery/labels (512 px, z 2-20).
     Only for the app (Origin or Referer in ALLOW_ORIGIN) and only tiles touching Australia (lat -46..-8, lon 108..160),
     so the proxy can't be used to spend the Esri allowance elsewhere. Cached at Cloudflare's edge for 90 days (the key
     isn't part of the cache key), and sent with Cache-Control so the app's service worker keeps it for offline use.

   POST /naips  {u, p, areas:['9300',...], met:true, validity:12}   (JSON; only from ALLOW_ORIGIN)
     The pilot's own NAIPS area briefing: logs into the NAIPS website with the username and password the app sends
     (kept encrypted on the pilot's device; nothing is stored or logged here), posts the area briefing form the app's
     "Brief in NAIPS" button uses (BriefingArea1-5, Notam, Met, Validity), logs off, and returns {text, t} with the
     briefing as plain text. On failure {error, stage, detail} with the page title / form field names found (never
     values) so a change to the NAIPS site can be diagnosed. Unofficial: NAIPS's own machine access is Airservices'
     Dynamic Data service; the website can change, and its bot protection may refuse requests from here.

   GET  /gauth                       -> {client_id}   the Google OAuth client ID the app signs in with (not a secret)
   POST /gauth {code}                -> {access_token, expires_in, refresh_token}   after the app's Google sign-in pop-up
   POST /gauth {refresh_token}       -> {access_token, expires_in}                  a fresh 1-hour token, no pop-up
   POST /gauth {revoke}              -> {ok}   withdraw the app's Google access (Disconnect in the app)
     Google Drive for the app's flight logs (scope drive.file: only files the app made). The client secret stays here
     (secrets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, a "Web application" OAuth client with https://meee1.github.io as
     an authorised JavaScript origin); the refresh token is kept encrypted on the pilot's device and sent only to swap it
     for an access token. Nothing is stored or logged here. Only from ALLOW_ORIGIN. */
const cors = (req, env) => {
  const o = req.headers.get('Origin') || '', ok = (env.ALLOW_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
  return { 'Access-Control-Allow-Origin': ok.includes(o) ? o : ok[0] || '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
};
const json = (o, status, h) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...h } });

export default {
  async fetch(req, env, ctx) {
    const H = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { headers: { ...H, 'Access-Control-Max-Age': '86400' } });
    const u = new URL(req.url);
    if (u.pathname === '/traffic') {
      // a mirror with MIRROR_KEY set serves only callers that send it (the Cloudflare Worker that falls back to it), so its keyed
      // adsb.lol allowance isn't used by anyone who finds its address
      if (env.MIRROR_KEY && req.headers.get('X-Mirror-Key') !== env.MIRROR_KEY) return json({ error: 'this proxy is a mirror: use the main one' }, 403, H);
      return traffic(req, u, env, ctx, H); }
    if (u.pathname.startsWith('/tile/')) return tile(req, u, env, ctx, H);
    if (u.pathname === '/naips') return naips(req, env, ctx, H);
    if (u.pathname === '/gauth') return gauth(req, env, H);
    return json({ error: 'use /traffic?lat=&lon=&nm=, /tile/{wi|st}/{z}/{y}/{x}, POST /naips or /gauth' }, 404, H);
  }
};
async function traffic(req, u, env, ctx, H) {
  /* Shared by every caller (25 Nov 2026, Michael: "request 100nm and cache per aircraft with appropriate timeouts so multiple
     clients can use the same data"). Callers are grouped by 0.5-degree cell (~30 x 24 NM); the feed is asked for FETCH_NM
     (200 NM) round the cell's centre, which covers any caller in the cell out to ~180 NM. The cell's snapshot (each aircraft
     with the time of its position, pt) is kept in the edge cache: fresh for FRESH_S (8 s: everyone in the cell inside 8 s
     shares one feed call), then only a fallback, up to KEEP_S (60 s), when the feeds fail or are rate limited. Aircraft from
     other cells' fetches seen by this isolate are merged in (the newer position wins), and an aircraft whose position is over
     KEEP_S old is dropped. Each caller gets the aircraft within its own nm, with seen = the age of the position now. */
  const lat = parseFloat(u.searchParams.get('lat')), lon = parseFloat(u.searchParams.get('lon')), nm = Math.min(MAX_NM, Math.max(1, Math.round(parseFloat(u.searchParams.get('nm')) || 25)));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return json({ error: 'give lat/lon' }, 400, H);
  const cla = (Math.floor(lat / CELL) + 0.5) * CELL, clo = (Math.floor(lon / CELL) + 0.5) * CELL, cell = cla.toFixed(2) + ',' + clo.toFixed(2);
  const dbg = u.searchParams.has('debug');   // ?debug=1: skip the cache, so every feed is asked now
  const key = new Request(`https://adsb.cache/v2/${cell}`), cache = caches.default, now = Date.now();
  let snap = null, how = 'MISS';
  if (!dbg) { const hit = await cache.match(key); if (hit) { try { snap = await hit.json(); } catch (e) { snap = null; } } }
  if (snap && now - snap.t < FRESH_S * 1000) how = 'HIT';
  else {
    const got = await feedFetch(cla.toFixed(4), clo.toFixed(4), FETCH_NM, env, ctx, req.headers.get('X-Radio-Mirror') === '1');
    if (got.ac) { snap = { t: now, src: got.src, cell, ac: got.ac, skipped: got.errs };
      ctx.waitUntil(cache.put(key, new Response(JSON.stringify(snap), { headers: { 'Cache-Control': `public, max-age=${KEEP_S}`, 'Content-Type': 'application/json' } }))); }
    else if (snap && now - snap.t < KEEP_S * 1000) how = 'STALE';   // the feeds failed: the last snapshot, while its positions are still usable
    else if (got.wait) return json({ error: 'rate limited', retryAfter: got.wait, keyed: !!env.ADSBLOL_KEY, errors: got.errs }, 429, { ...H, 'Retry-After': String(got.wait), 'Access-Control-Expose-Headers': 'Retry-After' });
    else return json({ error: 'ADS-B feed unavailable', keyed: !!env.ADSBLOL_KEY, errors: got.errs }, 502, H);
  }
  // per aircraft: this isolate's latest position of each (from any cell), newer wins; positions older than KEEP_S are dropped
  const id = a => a.hex || a.la + ',' + a.lo;
  for (const a of snap.ac) { const o = SEEN.get(id(a)); if (!o || o.pt < a.pt) SEEN.set(id(a), a); }
  if (SEEN.size > 20000 || now - SEEN_T > 30000) { SEEN_T = now; for (const [k, a] of SEEN) if (now - a.pt > KEEP_S * 1000) SEEN.delete(k); }
  const R = Math.PI / 180, dist = (a, b, c, d) => { const x = (d - b) * R * Math.cos((a + c) / 2 * R), y = (c - a) * R; return Math.hypot(x, y) * 3440.065; };
  const byId = new Map(); for (const a of snap.ac) byId.set(id(a), a);
  for (const [k, a] of SEEN) { const o = byId.get(k); if ((!o || o.pt < a.pt) && Math.abs(a.la - lat) < nm / 60 + 0.1) byId.set(k, a); }
  const out = [];
  for (const a of byId.values()) { const age = (now - a.pt) / 1000; if (age > KEEP_S || dist(lat, lon, a.la, a.lo) > nm) continue; const { pt, ...r } = a; r.seen = Math.max(0, Math.round(age * 10) / 10); out.push(r); }
  // keyed: the ADSBLOL_KEY secret is set; skipped: why earlier feeds were passed over (e.g. re-api 401 invalid api key)
  return json({ src: snap.src, keyed: !!env.ADSBLOL_KEY, skipped: snap.skipped || [], t: new Date(snap.t).toISOString(), age: Math.round((now - snap.t) / 100) / 10, cell, fetchNm: FETCH_NM, nm, n: out.length, ac: out },
    200, { ...H, 'Cache-Control': 'public, max-age=3', 'X-Cache': how }); }
const CELL = 0.5, FETCH_NM = 200, MAX_NM = 200,   // 200 NM: 7 Dec 2026, Michael "update the worker to use a base of 200nm" (feeds allow 250); MAX_NM too, so a mirror answers the Worker's 200 NM ask in full
      FRESH_S = 8, KEEP_S = 60, SEEN = new Map(); let SEEN_T = 0;
// one feed call: the feeds in order (adsb.lol keyed re-api, its public v2 API, adsb.fi; or ADSB_URL), skipping ones over quota.
// -> {ac: [{hex, flt, reg, type, la, lo, ab, gnd, ag, gs, trk, vs, cat, pt (ms: when the position was)}], src, errs} or {errs, wait}
async function feedFetch(la, lo, nm, env, ctx, viaMirror) {
  // feeds in order, each [url template, extra headers]. With the ADSBLOL_KEY secret: adsb.lol's keyed re-api first
  // (x-api-key header), then its public v2 API WITHOUT the key (a key bound to another address makes it answer 401
  // "api key bound to a different address" even though the public API needs none), then adsb.fi.
  // ADSB_URL (+ ADSB_KEY as api-auth) replaces the list.
  const UA = { Accept: 'application/json', 'User-Agent': 'radio-au-proxy (personal VFR app)' }, LK = env.ADSBLOL_KEY ? { 'x-api-key': env.ADSBLOL_KEY } : {};
  const feeds = env.ADSB_URL ? [[env.ADSB_URL, env.ADSB_KEY ? { 'api-auth': env.ADSB_KEY } : {}]] : [
    ...(env.ADSBLOL_KEY ? [['https://re-api.adsb.lol/?circle={lat},{lon},{nm}', LK]] : []),
    ['https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}', {}],
    ['https://opendata.adsb.fi/api/v2/lat/{lat}/lon/{lon}/dist/{nm}', {}]];
  let j = null, url = '', errs = [], wait = [];
  for (const [tpl, hd] of feeds) {
    url = tpl.replace('{lat}', la).replace('{lon}', lo).replace('{nm}', nm); const host = new URL(url).host;
    // a feed that answered 429 is left alone until its Retry-After has passed (adsb.lol: "Retry after the number of seconds in
    // `Retry-After`"; unkeyed it allows 500 requests a day per IP, and this Worker is one IP for everyone)
    const until = await blockedUntil(host);
    if (until) { const s = Math.ceil((until - Date.now()) / 1000); errs.push(`${host} 429: rate limited, next try in ${s} s`); wait.push(s); continue; }
    try {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 5000);
      const r = await fetch(url, { signal: ac.signal, headers: { ...UA, ...hd } }).finally(() => clearTimeout(tm));
      if (r.status === 429) { const s = Math.max(1, Math.min(86400, parseInt(r.headers.get('Retry-After'), 10) || 60)); await block(host, s, ctx);
        errs.push(`${host} 429: ${(await r.text()).slice(0, 80)} (Retry-After ${s} s)`); wait.push(s); continue; }
      if (!r.ok) { errs.push(`${host} ${r.status}: ${(await r.text()).slice(0, 120)}`); continue; }
      j = await r.json(); break;
    }
    catch (e) { errs.push(`${host}: ${e.name === 'AbortError' ? 'timeout' : e.message}`); }
  }
  // the feeds failed (on Cloudflare: adsb.lol 429 from its shared addresses, adsb.fi 403): ask the mirrors, servers of your own
  // running this same worker.js under server.mjs, with an adsb.lol key bound to their fixed address (MIRRORS = comma-separated
  // base URLs, 7 Dec 2026, Michael: "leave cloudflare as the first contact point, and fallback to my cloud mirrors"). A request
  // from here carries X-Radio-Mirror: 1, and a request carrying it is never passed on again (no loops). MIRRORS_KEY (set here)
  // is sent as X-Mirror-Key; a mirror with MIRROR_KEY (set there, the same value) serves only callers that send it.
  let mirrors = 0;
  if (!j && !viaMirror && env.MIRRORS) for (const base of env.MIRRORS.split(',').map(x => x.trim().replace(/\/+$/, '')).filter(Boolean)) {
    mirrors++; let host = base; try { host = new URL(base).host; } catch (e) { errs.push(`mirror ${base}: bad URL`); continue; }
    const until = await blockedUntil(host);
    if (until) { const s = Math.ceil((until - Date.now()) / 1000); errs.push(`mirror ${host} 429: next try in ${s} s`); wait.push(s); continue; }
    try {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 8000);
      const r = await fetch(`${base}/traffic?lat=${la}&lon=${lo}&nm=${nm}`, { signal: ac.signal, headers: { Accept: 'application/json', 'X-Radio-Mirror': '1', ...(env.MIRRORS_KEY ? { 'X-Mirror-Key': env.MIRRORS_KEY } : {}) } }).finally(() => clearTimeout(tm));
      if (r.status === 429) { const s = Math.max(1, Math.min(86400, parseInt(r.headers.get('Retry-After'), 10) || 60)); await block(host, s, ctx); errs.push(`mirror ${host} 429 (Retry-After ${s} s)`); wait.push(s); continue; }
      if (!r.ok) { errs.push(`mirror ${host} ${r.status}: ${(await r.text()).slice(0, 120)}`); continue; }
      const m = await r.json(), t0 = Date.now();
      if (!Array.isArray(m.ac)) { errs.push(`mirror ${host}: no aircraft list`); continue; }
      const list = m.ac.map(({ seen, ...a }) => ({ ...a, pt: t0 - 1000 * (typeof seen === "number" ? seen : 0) }));   // back to a position time, as feedFetch keeps it
      return { ac: list, src: `${host} (${m.src || "mirror"})`, errs };
    } catch (e) { errs.push(`mirror ${host}: ${e.name === 'AbortError' ? 'timeout' : e.message}`); }
  }
  // nothing answered and something is rate limited: tell the app when to ask again (429 + Retry-After), so it backs off. The rest
  // failed some other way (adsb.fi's 403 on Cloudflare is permanent, so waiting for it alone would never come)
  if (!j) return { errs, wait: wait.length ? Math.min(...wait) : 0 };
  const num = v => typeof v === 'number' && isFinite(v) ? v : null, t0 = Date.now();
  const ac = (j.ac || j.aircraft || []).filter(a => num(a.lat) != null && num(a.lon) != null).map(a => ({
    hex: a.hex || '', flt: (a.flight || '').replace(/@/g, '').trim(), reg: a.r || '', type: a.t || '',
    la: a.lat, lo: a.lon, ab: num(a.alt_baro), gnd: a.alt_baro === 'ground' || undefined, ag: num(a.alt_geom), gs: num(a.gs), trk: num(a.track) ?? num(a.true_heading),
    vs: num(a.baro_rate) ?? num(a.geom_rate), cat: a.category || '', pt: t0 - 1000 * (num(a.seen_pos) ?? num(a.seen) ?? 0)
  }));
  return { ac, src: new URL(url).host, errs };
}
// feeds over their quota (429): kept in this isolate's memory and in the edge cache (other isolates), keyed by host
const BLOCK = new Map();
async function block(host, s, ctx) { const until = Date.now() + s * 1000; BLOCK.set(host, until);
  ctx.waitUntil(caches.default.put(new Request(`https://adsb.cache/block/${host}`), new Response(String(until), { headers: { 'Cache-Control': `public, max-age=${s}` } }))); }
async function blockedUntil(host) { let until = BLOCK.get(host) || 0;
  if (until <= Date.now()) { const r = await caches.default.match(new Request(`https://adsb.cache/block/${host}`)); until = r ? +(await r.text()) || 0 : 0; if (until > Date.now()) BLOCK.set(host, until); }
  return until > Date.now() ? until : 0; }
const TILE = {
  wi: { min: 3, max: 19, url: (z, y, x) => `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}` },
  st: { min: 2, max: 20, url: (z, y, x) => `https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/imagery/labels/static/tile/${z}/${y}/${x}` }
};
const AU = { la0: -48, la1: -8, lo0: 108, lo1: 180 };   // Australia and New Zealand
const tileLL = (z, y, x) => { const n = 2 ** z, lo = v => v / n * 360 - 180, la = v => Math.atan(Math.sinh(Math.PI * (1 - 2 * v / n))) * 180 / Math.PI; return { la0: la(y + 1), la1: la(y), lo0: lo(x), lo1: lo(x + 1) }; };
async function tile(req, u, env, ctx, H) {
  const m = /^\/tile\/(wi|st)\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})$/.exec(u.pathname);
  if (!m) return json({ error: 'use /tile/{wi|st}/{z}/{y}/{x}' }, 400, H);
  const [, src, zs, ys, xs] = m, z = +zs, y = +ys, x = +xs, S = TILE[src], n = 2 ** z;
  // only the app may use it: Origin (images loaded with crossorigin) or Referer must be one of ALLOW_ORIGIN
  const ok = (env.ALLOW_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean), org = req.headers.get('Origin') || '', ref = req.headers.get('Referer') || '';
  if (ok.length && !ok.includes(org) && !ok.some(o => ref.startsWith(o + '/') || ref === o)) return json({ error: 'not allowed' }, 403, H);
  if (z < S.min || z > S.max || y >= n || x >= n) return json({ error: 'zoom or tile out of range' }, 400, H);
  const b = tileLL(z, y, x);   // a 512-px static tile at level z covers the same box as a 256-px tile at z
  if (b.la1 < AU.la0 || b.la0 > AU.la1 || b.lo1 < AU.lo0 || b.lo0 > AU.lo1) return json({ error: 'outside Australia' }, 400, H);
  if (!env.ESRI_KEY) return json({ error: 'proxy has no ESRI_KEY secret' }, 503, H);
  const key = new Request(`https://esri.cache/${src}/${z}/${y}/${x}`), cache = caches.default, hit = await cache.match(key);
  const out = (r, xc) => { const o = new Response(r.body, r); for (const [k, v] of Object.entries(H)) o.headers.set(k, v); o.headers.set('X-Cache', xc); return o; };
  if (hit) return out(hit, 'HIT');
  let r; try {
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 8000);
    r = await fetch(S.url(z, y, x) + '?token=' + encodeURIComponent(env.ESRI_KEY), { signal: ac.signal, headers: { 'User-Agent': 'radio-au-proxy (personal VFR app)' } }).finally(() => clearTimeout(tm));
  }
  catch (e) { return json({ error: 'Esri ' + (e.name === 'AbortError' ? 'timeout' : e.message) }, 502, H); }
  const ct = r.headers.get('content-type') || '';
  if (!r.ok || !/^image\//.test(ct)) { const t = (await r.text()).slice(0, 160); return json({ error: `Esri ${r.status}`, detail: t }, r.ok ? 502 : r.status, H); }   // Esri errors come back as JSON with 200 sometimes
  const res = new Response(r.body, { status: 200, headers: { 'Content-Type': ct, 'Cache-Control': 'public, max-age=7776000, immutable' } });
  ctx.waitUntil(cache.put(key, res.clone()));
  return out(res, 'MISS');
}


// ---------- NAIPS area briefing with the pilot's own login ----------

const NB = 'https://www.airservicesaustralia.com/naips';

const NB_UA =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';

const decodeHtml = t => t
  .replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&#x27;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&amp;/g, '&');

const pageTitle = h => decodeHtml(
  ((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h) || [])[1] || '').trim()
);

// Parse HTML forms, including hidden inputs.
function pageForms(h) {
  const out = [];

  const attr = (s, name) => {
    const re = new RegExp(
      '\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))',
      'i'
    );
    const m = re.exec(s);
    return m ? decodeHtml(m[1] ?? m[2] ?? m[3] ?? '') : '';
  };

  for (const m of h.matchAll(
    /<form\b([^>]*)>([\s\S]*?)<\/form>/gi
  )) {
    const attrs = m[1];
    const body = m[2];

    const inputs = [...body.matchAll(
      /<(input|select|textarea)\b([^>]*)>/gi
    )].map(x => ({
      tag: x[1].toLowerCase(),
      type: attr(x[2], 'type').toLowerCase(),
      name: attr(x[2], 'name'),
      value: attr(x[2], 'value')
    })).filter(x => x.name);

    out.push({
      id: attr(attrs, 'id'),
      action: attr(attrs, 'action'),
      method: attr(attrs, 'method') || 'GET',
      inputs
    });
  }

  return out;
}

const formShape = h => pageForms(h).map(f =>
  `${f.id || 'form'} -> ${f.action}: ` +
  f.inputs.map(i => i.name + (i.type ? ':' + i.type : '')).join(', ')
).join(' | ').slice(0, 600);

// Extract readable briefing text.
function briefText(html) {
  const blocks = [...html.matchAll(
    /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi
  )];

  function decode(text) {
    return text
      .replace(/&nbsp;|&#160;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/\r\n?/g, '\n');
  }

  return blocks
    .map(m => decode(m[1].replace(/<[^>]*>/g, '')).trim())
    .filter(Boolean)
    .join('\n\n');
}

// Extract validation messages without logging page contents.
function validationDetails(h) {
  const summary = [];
  const fields = [];

  for (const m of h.matchAll(
    /<[^>]+class=["'][^"']*validation-summary-errors[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|ul)>/gi
  )) {
    for (const x of m[1].matchAll(
      /<li[^>]*>([\s\S]*?)<\/li>/gi
    )) {
      const message = decodeHtml(
        x[1].replace(/<[^>]+>/g, '')
      ).trim();
      if (message) summary.push(message);
    }
  }

  for (const m of h.matchAll(
    /<span\b([^>]*)>([\s\S]*?)<\/span>/gi
  )) {
    if (!/field-validation-error/i.test(m[1])) continue;

    const field =
      /data-valmsg-for=["']([^"']+)["']/i.exec(m[1])?.[1] || '';

    const message = decodeHtml(
      m[2].replace(/<[^>]+>/g, '')
    ).trim();

    if (message) fields.push({ field, message });
  }

  return { summary, fields };
}

// Preserve hidden fields, except those explicitly overridden.
// This prevents checkbox hidden values from overwriting selections.
function naipsForm(f, extra) {
  const q = new URLSearchParams();
  const overrides = new Set(extra.map(([name]) => name));

  for (const i of f?.inputs || []) {
    if (i.type === 'hidden' && !overrides.has(i.name)) {
      q.append(i.name, i.value);
    }
  }

  for (const [name, value] of extra) {
    q.append(name, value);
  }

  return q;
}

async function naips(req, env, ctx, H) {
  const allowed = (env.ALLOW_ORIGIN || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  const origin = req.headers.get('Origin') || '';

  if (req.method !== 'POST') {
    return json({ error: 'POST {u, p, areas}' }, 405, H);
  }

  if (allowed.length && !allowed.includes(origin)) {
    return json({ error: 'not allowed' }, 403, H);
  }

  let b;
  try {
    b = await req.json();
  } catch {
    return json({ error: 'bad JSON' }, 400, H);
  }

  const user = String(b.u || '');
  const pass = String(b.p || '');

  const areas = (Array.isArray(b.areas) ? b.areas : [])
    .map(String)
    .filter(a => /^\d{3,4}$/.test(a))
    .slice(0, 5);

  if (
    !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,19}$/.test(user) ||
    pass.length < 4 ||
    pass.length > 64
  ) {
    return json({
      error: 'NAIPS username or password missing or not valid'
    }, 400, H);
  }

  if (!areas.length) {
    return json({
      error: 'give 1-5 NAIPS area numbers, e.g. 9300'
    }, 400, H);
  }

  // Per-request cookie jar.
  const jar = new Map();

  const cookie = () =>
    [...jar].map(([k, v]) => k + '=' + v).join('; ');

  const take = r => {
    const sc = r.headers.getSetCookie
      ? r.headers.getSetCookie()
      : (r.headers.get('set-cookie') || '')
          .split(/,(?=\s*[A-Za-z0-9_.-]+=)/);

    for (const c of sc) {
      const m = /^\s*([^=;\s]+)=([^;]*)/.exec(c || '');
      if (m) jar.set(m[1], m[2]);
    }
  };

  // HTTP helper with cookies and redirect diagnostics.
  const go = async (url, opt = {}, hops = 0) => {
    const ac = new AbortController();
    const tm = setTimeout(() => ac.abort(), 15000);

    let r;

    try {
      r = await fetch(url, {
        ...opt,
        redirect: 'manual',
        signal: ac.signal,
        headers: {
          'User-Agent': NB_UA,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-AU,en;q=0.9',
          ...(jar.size ? { Cookie: cookie() } : {}),
          ...(opt.headers || {})
        }
      });
    } finally {
      clearTimeout(tm);
    }

    take(r);

    if (url.includes('/Briefing/Area')) {
      console.log('NAIPS HTTP', JSON.stringify({
        method: opt.method || 'GET',
        status: r.status,
        location: r.headers.get('location')
      }));
    }

    const location = r.headers.get('location');

    if (
      r.status >= 300 &&
      r.status < 400 &&
      location &&
      hops < 6
    ) {
      const next = new URL(location, url);

      if (next.origin !== new URL(NB).origin) {
        throw new Error('Unexpected cross-origin redirect');
      }

      const preserveMethod = r.status === 307 || r.status === 308;

      return go(next.toString(), preserveMethod
        ? {
            ...opt,
            headers: {
              ...(opt.headers || {}),
              Referer: url
            }
          }
        : {
            method: 'GET',
            headers: { Referer: url }
          }, hops + 1);
    }

    return {
      status: r.status,
      url,
      html: await r.text()
    };
  };

  const blocked = h =>
    /Request Rejected|support ID is|TSPD|bobcmn|window\["bobcmn"\]/i.test(h);

  const fail = (stage, p, msg) => json({
    error: msg || `NAIPS ${stage} didn't work`,
    stage,
    detail: p ? {
      status: p.status,
      title: pageTitle(p.html),
      forms: formShape(p.html),
      validation: validationDetails(p.html)
    } : null
  }, 502, H);

  try {
    // 1. Load the login form.
    const lp = await go(NB + '/Account/LogOn');

    if (blocked(lp.html)) {
      return fail(
        'login page',
        lp,
        "NAIPS bot protection refused the request"
      );
    }

    const lf = pageForms(lp.html).find(f =>
      /LogOn/i.test(f.action) || f.id === 'frmLogon'
    );

    if (!lf) {
      return fail('login page', lp, 'NAIPS login form not found');
    }

    // 2. Submit login.
    const loginUrl = new URL(
      lf.action || '/naips/Account/LogOn',
      NB + '/'
    ).toString();

    const li = await go(loginUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: new URL(NB).origin,
        Referer: NB + '/Account/LogOn'
      },
      body: naipsForm(lf, [
        ['UserName', user],
        ['Password', pass]
      ]).toString()
    });

    if (blocked(li.html)) {
      return fail(
        'login',
        li,
        'NAIPS bot protection refused the login'
      );
    }

    if (/id=["']frmLogon["']/i.test(li.html)) {
      return json({
        error: 'NAIPS login failed',
        stage: 'login',
        validation: validationDetails(li.html)
      }, 401, H);
    }

    // 3. Load the Area Briefing form.
    const ap = await go(NB + '/Briefing/Area');

    if (blocked(ap.html)) {
      return fail('area page', ap, 'NAIPS refused the area page');
    }

    const af = pageForms(ap.html).find(f =>
      /Briefing\/Area/i.test(f.action) ||
      f.inputs.some(i => /^BriefingArea1$/i.test(i.name))
    );

    if (!af) {
      return fail(
        'area page',
        ap,
        'NAIPS area briefing form not found'
      );
    }

    // 4. Build briefing request.
    const met = b.met !== false;

    const val = [6, 12, 18, 24].includes(+b.validity)
      ? String(+b.validity)
      : '12';

const payload = new URLSearchParams();

for (let i = 1; i <= 5; i++) {
  payload.append(`BriefingArea${i}`, areas[i - 1] || '');
}

payload.append('Met', 'true');
payload.append('Met', 'false');

payload.append('Notam', 'true');
payload.append('Notam', 'false');

payload.append('HeadOfficeNotam', 'false');
payload.append('Charts', 'false');
payload.append('MidSigwxGpwt', 'false');
payload.append('GPWTRegionalCharts', 'false');
payload.append('ChartVariant', 'HI');
payload.append('GPWTNationalCharts', 'false');
payload.append('Validity', String(val || 12));

    // Log only selected options, never credentials or tokens.
    console.log('NAIPS final payload', JSON.stringify({
      met: payload.getAll('Met'),
      notam: payload.getAll('Notam'),
      headOfficeNotam: payload.getAll('HeadOfficeNotam'),
      validity: payload.getAll('Validity')
    }));

    // 5. Submit the Area Briefing form.
    const briefingUrl = new URL(
      af.action || '/naips/Briefing/Area',
      NB + '/'
    ).toString();

    const br = await go(briefingUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: new URL(NB).origin,
        Referer: NB + '/Briefing/Area'
      },
      body: payload.toString()
    });

    // Best-effort logout.
    ctx.waitUntil(
      go(NB + '/Account/LogOff').catch(() => {})
    );

    if (blocked(br.html)) {
      return fail(
        'briefing',
        br,
        'NAIPS bot protection refused the briefing request'
      );
    }

    // 6. Parse briefing response.
    const text = briefText(br.html);
    const validation = validationDetails(br.html);

    const diagnostics = {
      status: br.status,
      title: pageTitle(br.html),
      formPresent: /id=["']frmAreaBriefing["']/i.test(br.html),
      responseLength: text.length,
      hasExpectedDate:
        /\d{4} UTC \d{2}\/\d{2}\/\d{2}/.test(text),
      validation
    };

    console.log(
      'NAIPS briefing diagnostic',
      JSON.stringify(diagnostics)
    );

// Check that NAIPS returned a results page with substantial content.
const isBriefing =
  /Area Briefing Results/i.test(pageTitle(br.html)) &&
  !diagnostics.formPresent &&
  validation.summary.length === 0 &&
  validation.fields.length === 0 &&
  text.length > 500;

if (!isBriefing) {
  return json({
    error: 'NAIPS briefing response was not recognised',
    stage: 'briefing',
    detail: diagnostics
  }, 502, H);
}

    return json({
      text,
      t: new Date().toISOString(),
      areas
    }, 200, {
      ...H,
      'Cache-Control': 'no-store'
    });

  } catch (e) {
    return json({
      error: 'NAIPS ' + (
        e.name === 'AbortError'
          ? 'timed out'
          : 'unreachable: ' + e.message
      )
    }, 502, H);
  }
}


// ---------- Google sign-in for Drive: the code / refresh-token swap needs the client secret, so it happens here ----------
// The Origin check only keeps browsers on other sites out; it isn't a security barrier (any script can send any Origin).
// What protects this: a code or refresh token from this app's own Google client is needed to get anything back.
async function gauth(req, env, H) {
  const ok = (env.ALLOW_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean), org = req.headers.get('Origin') || '';
  if (ok.length && !ok.includes(org)) return json({ error: 'not allowed' }, 403, H);
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: "Google Drive isn't set up on the proxy (secrets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)" }, 501, H);
  if (req.method === 'GET') return json({ client_id: env.GOOGLE_CLIENT_ID }, 200, H);
  if (req.method !== 'POST') return json({ error: 'GET, or POST {code} / {refresh_token}' }, 405, H);
  let b; try { b = await req.json(); } catch (e) { return json({ error: 'bad JSON' }, 400, H); }
  if (b.revoke) {
    try {
      const r = await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: String(b.revoke) }) });
      return json({ ok: r.ok }, 200, H);
    } catch (e) { return json({ error: 'Google revoke: ' + e.message }, 502, H); }
  }
  const base = { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET };
  const body = b.code ? { ...base, code: String(b.code), redirect_uri: 'postmessage', grant_type: 'authorization_code' }
    : b.refresh_token ? { ...base, refresh_token: String(b.refresh_token), grant_type: 'refresh_token' } : null;
  if (!body) return json({ error: 'give code or refresh_token' }, 400, H);
  let r, j;
  try { r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) }); j = await r.json(); }
  catch (e) { return json({ error: 'Google token service: ' + e.message }, 502, H); }
  if (!r.ok || !j.access_token) return json({ error: j.error_description || j.error || ('Google token service ' + r.status), reauth: j.error === 'invalid_grant' }, r.status >= 400 && r.status < 500 ? 400 : 502, H);
  return json({ access_token: j.access_token, expires_in: j.expires_in || 3600, ...(j.refresh_token ? { refresh_token: j.refresh_token } : {}) }, 200, { ...H, 'Cache-Control': 'no-store' });
}
