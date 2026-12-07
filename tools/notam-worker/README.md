# Traffic proxy (Cloudflare Worker)

Radio Calls AU is a static page, and the free ADS-B feeds send no CORS headers, so the app can't read them directly.
This Worker sits in between: it asks the feed for aircraft around you and returns a small JSON list the app can read.
(It also proxied FAA NOTAMs until 29 Oct 2026; NOTAMs now come only from a NAIPS briefing loaded into the app. The
folder keeps its old name.)

## Set up (once)
1. **Cloudflare account** (the free plan is enough: 100,000 requests a day): https://dash.cloudflare.com/sign-up
2. **Deploy**, either:
   - from this folder (needs Node.js): `npx wrangler login`, then `npx wrangler deploy`; or
   - in the dashboard: Workers & Pages → Create → Worker, paste `worker.js` into the editor, Deploy, then under
     Settings → Variables add `ALLOW_ORIGIN` = `https://meee1.github.io`.
   The address looks like `https://radio-au-notam.<your-subdomain>.workers.dev`.
3. **In the app:** the default is `https://test.mission.workers.dev`; to use another, put its address in
   **NOTAMs (NAIPS) and traffic → Traffic proxy** at the bottom of the page, then turn on **Traffic** above the map.
4. **Check:** open `https://<your worker>/traffic?lat=-38.04&lon=144.47&nm=25` in a browser: it should list aircraft.

## What it does
- `GET /traffic?lat=&lon=&nm=` (nm max 200; the response says the nm used): aircraft from **adsb.lol** (free, ODbL, no key), falling back to
  **adsb.fi** if adsb.lol fails, cached 3 s per ~0.6 NM position. The app asks every 10 s while the map's **Traffic**
  button is on and there's signal. (airplanes.live was the first choice but its API now answers 403 "please contact
  us" until they approve a project.) If both fail the answer is 502 with `errors` naming each feed's status, which the
  app shows under the map and in Settings.
- **Rate limits (19 Nov 2026):** adsb.lol allows 500 requests a day per IP without a key (https://api.adsb.lol/api/openapi.json), and over quota it answers 429 with `Retry-After` in seconds. The Worker remembers that per feed (in memory and the edge cache) and doesn't ask that feed again until then, trying the next one; when every feed is over quota it answers the app 429 with `Retry-After` and `retryAfter` in the body, and the app holds its polls until then and says so. All the app's users share the Worker's IP, so a key (ADSBLOL_KEY, x-api-key) or fewer polls matter. Test: `node test_429.mjs`. **Redeploy the Worker** for this.
- Returns `{src, t, n, ac:[{hex, flt, reg, type, la, lo, ab, gnd, ag, gs, trk, vs, cat, seen}]}`: `ab` pressure
  altitude, `ag` GNSS altitude (WGS84 ellipsoid; the app converts it to MSL with the geoid), `seen` position age in s.
- **adsb.lol API key:** add it as the secret `ADSBLOL_KEY` (Cloudflare dashboard → the Worker → Settings → Variables and
  Secrets → Add → type **Secret**, or `npx wrangler secret put ADSBLOL_KEY`). Never put it in wrangler.toml or the repo. With it
  set, the Worker asks adsb.lol's keyed feed `https://re-api.adsb.lol/?circle=lat,lon,nm` first (key in the `x-api-key`
  header), then the public `api.adsb.lol` v2 API (without the key), then adsb.fi. adsb.lol binds a key to an IP address
  (your feeder's); a request from anywhere else gets 401 "api key bound to a different address". Cloudflare Workers
  don't have a fixed address, so the keyed feed only works from a proxy running at that address. Without it, nothing changes. The
  answer's `src` says which feed answered (`re-api.adsb.lol` when the key works). `keyed` says whether the secret is set, and `skipped` lists why earlier feeds were passed over (e.g. `re-api.adsb.lol 401: invalid api key`); the app shows it in Settings. Add `&debug=1` to bypass the 3 s cache when testing. re-api answers `api key required` (no/unknown header), `invalid api key` (the `x-api-key` header was read but the key isn't accepted: get a new key), or `api key bound to a different address`.
- Another readsb-style feed: set `ADSB_URL` (wrangler.toml or the dashboard's Variables), e.g.
  `https://api.airplanes.live/v2/point/{lat}/{lon}/{nm}` once they've approved you, and `npx wrangler secret put ADSB_KEY` if it
  needs a key (sent as the `api-auth` header).
- `GET /tile/{wi|st}/{z}/{y}/{x}`: **Esri satellite imagery** for the app's **Sat** layer.
  - **Setup:** add your Esri API key as the secret `ESRI_KEY` (dashboard → the Worker → Settings → Variables and Secrets → Add → type **Secret**, or `npx wrangler secret put ESRI_KEY`), then redeploy `worker.js`. Get the key from a free ArcGIS Location Platform account at developers.arcgis.com, with the basemap privileges. Esri keys aren't tied to an IP address, so it works from Cloudflare.
  - **Sources:** `wi` is World Imagery (256 px tiles, z 3–19). `st` is Esri's static basemap tiles, imagery with labels (512 px, z 2–20).
  - **Who can use it:** only requests from the app (Origin or Referer in `ALLOW_ORIGIN`), and only tiles that touch Australia. Anything else gets 403 or 400, so nobody else can spend your Esri allowance through it.
  - **Caching:** a tile is fetched from Esri once, then kept in Cloudflare's edge cache for 90 days. The key isn't part of the cache key, and repeat requests answer with `X-Cache: HIT`. Responses carry `Cache-Control: public, max-age=7776000, immutable` and CORS headers, so the app's service worker stores every tile you view (up to 6,000) and shows them again offline.
  - **Errors:** without `ESRI_KEY` the answer is 503. If Esri refuses, its status and message come back as JSON.
  - **Check:** `https://<your worker>/tile/wi/10/631/924` opened in a browser gets 403 (no Origin). That's expected: the route is working and only answers the app.
- `POST /naips` `{u, p, areas, met, validity}`: **your NAIPS area briefing, downloaded with your own login.** The app keeps your NAIPS username and password encrypted on the phone (Settings → NOTAMs (NAIPS) → Download with your NAIPS login) and sends them here only when downloading. The Worker logs into the NAIPS website, posts the same area briefing form as the app's "Brief in NAIPS" button (NOTAMs, plus TAF/METAR when `met`), logs off and returns `{text}`; nothing is stored or logged. Only the app's origins (`ALLOW_ORIGIN`) may call it, so it isn't an open relay.
  - Errors: wrong login → 401 with NAIPS's message; bot protection or a changed site → 502 with `stage` and `detail` (page title and form field names, never values) to diagnose.
  - **Not for use until authorised:** NAIPS's Acceptable Use terms prohibit automated tools and scripts accessing or downloading NAIPS data without Airservices Australia's prior written authorisation. Authorisation for this personal, user-initiated use was requested in Nov 2026 and is pending; see the NOTAMs section of the main README.
  - Unofficial: it uses the NAIPS website the way a browser does. Airservices' supported machine access is their Dynamic Data service. If NAIPS's F5 bot protection refuses Cloudflare's servers, this won't work from a Worker.
  - Tests (no network): `node test_naips.mjs` against a fake NAIPS (`fake_naips.mjs`); `node mockserver.mjs` serves it too (login pilot1 / secret99) for `play/nbdl.js`.
- It's internet ADS-B: only aircraft transmitting ADS-B that a ground receiver hears, 5–10 s late, patchy at low
  level. Not TCAS.

## Your own server in Docker (7 Dec 2026)
Tested 7 Dec 2026, the Cloudflare Worker (test.mission.workers.dev, current code) got no traffic: adsb.lol answered **429** (its
free allowance is 500 requests a day per IP, and a Worker sends from addresses Cloudflare shares with everyone, so it is used up
all the time) and adsb.fi **403** (it blocks Cloudflare). An adsb.lol key can't fix that on Cloudflare either: adsb.lol binds a key
to one IP. A small server of your own has one fixed address, so the key can be bound to it.

The same `worker.js` runs there under `server.mjs` (Node 22; it supplies what Cloudflare would: an in-memory cache that honours
each entry's max-age, up to `CACHE_MB`, `ctx.waitUntil`, and the vars/secrets from environment variables), behind Caddy for HTTPS.
The app is served over https, so phones only call an **https** proxy: you need a domain name pointing at the server.

1. **A server** with Docker (any small Linux VM, e.g. 1 vCPU / 512 MB) and a fixed public IP. Point a DNS name at it (A record,
   e.g. `adsb.yourdomain`), open ports 80 and 443.
2. **An adsb.lol API key bound to that IP** (ask adsb.lol). Without one the server gets the same 500 requests a day: one phone
   polling every 10 s uses that up in under 1.5 hours.
3. Copy this folder to the server, then:
   ```
   cp .env.example .env      # set DOMAIN, ADSBLOL_KEY (and ESRI_KEY / GOOGLE_* if you use them); never commit .env
   docker compose up -d --build
   curl https://adsb.yourdomain/healthz                                  # ok
   curl -H "Origin: https://meee1.github.io" "https://adsb.yourdomain/traffic?lat=-38.04&lon=144.47&nm=25"
   ```
   Caddy gets a Let's Encrypt certificate the first time; `docker compose logs -f` shows it (and each request with `LOG=1`).
4. **In the app:** Options → NOTAMs (NAIPS) and traffic → **Traffic proxy** = `https://adsb.yourdomain`. (To make it the default
   for everyone, change `NT_DEFAULT` in tools/template.html.)
5. **Updating:** copy the new `worker.js` / `server.mjs` and `docker compose up -d --build`. Nothing else to redeploy on Cloudflare.

### Mirrors: Cloudflare first, your server behind it
The app keeps calling the Cloudflare Worker. When its feeds fail (adsb.lol 429, adsb.fi 403), the Worker asks your server(s) for
the same 0.5° cell and caches the answer for everyone, so a mirror is asked at most once per cell every 8 s. On Cloudflare set the
var **`MIRRORS`** (comma-separated `https://` addresses) and the secret **`MIRRORS_KEY`**; on each mirror set **`MIRROR_KEY`** in
`.env` to the same value (`openssl rand -hex 24`). A mirror with MIRROR_KEY answers `/traffic` only to callers that send it (403
otherwise), so its keyed allowance isn't used by anyone who finds the address; leave the app's Traffic proxy setting on the
Cloudflare address. Requests from the Worker carry `X-Radio-Mirror: 1` and a mirror never passes those on (don't set MIRRORS on a
mirror, but it can't loop if you do). A mirror's 429 blocks it until its Retry-After like a feed's. The answer's `src` names
the mirror, e.g. `adsb.yourdomain (re-api.adsb.lol)`. Test: `node test_mirror.mjs`.

**429 when anything is rate limited (7 Dec 2026):** when nothing answered and at least one feed or mirror is rate limited, the
Worker answers 429 with the shortest Retry-After (it used to answer 502 unless every feed was limited, and adsb.fi's 403 on
Cloudflare meant that never happened, so the app kept polling every 10 s).

Without Docker: `node server.mjs` (PORT, default 8787) behind any reverse proxy with TLS. Test: `node test_server.mjs`
(the server against a fake feed on this machine: health check, CORS, the shared cache, 429 passed on, a POST).

## Test locally (no network)
- `node test.mjs`: the Worker against fake feeds (parsing, adsb.lol → adsb.fi fallback, errors, cache, CORS; tiles: key, origin and Australia checks, edge cache MISS → HIT, Esri errors).
- `node mockserver.mjs`: the Worker on http://localhost:8812 with four fake aircraft around the first position asked
  for (one converging, one proximate, one far, and VH-ABC itself); set the app's Traffic proxy to
  `http://localhost:8812` (app served on :8811). It also serves fake Esri tiles on `/tile/…` (green checks) and prints how many came from the edge cache; the app test `play/satproxy.js` uses it to check the Sat layer, service-worker storage and offline display.

## Google Drive sign-in (`/gauth`)
- `GET /gauth` returns `{client_id}`; `POST /gauth {code}` (after the app's Google pop-up) and `POST /gauth {refresh_token}` return Google tokens; `POST /gauth {revoke}` withdraws the app's access (Disconnect). The client secret is needed for both swaps, so it lives here as a secret; nothing is stored or logged. Only the app's origins may call it.
- Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (a "Web application" OAuth client with `https://meee1.github.io` as an authorised JavaScript origin). Without them `/gauth` answers 501 and the app says Drive isn't set up.
- Setup steps: README.md → Google Drive.

## Traffic is shared between callers (25 Nov 2026)

`/traffic` no longer asks the feed for each caller. Callers are grouped by 0.5° cell (about 30 × 24 NM); the feed is asked for
200 NM round the cell's centre (100 NM before 7 Dec 2026), at most once every 8 s per cell (everyone in the cell shares it), and the snapshot is kept for
60 s as a fallback when the feeds fail or are rate limited (`X-Cache: STALE`). Each aircraft carries the time of its position;
positions over 60 s old are dropped, aircraft seen by neighbouring cells' fetches are merged in (newer wins), and each caller
gets the aircraft within its own `nm` (max 200) with `seen` counted to now. The response adds `cell`, `fetchNm`, `age`.
Tests: `node test.mjs`, `node test_429.mjs`, `node test_share.mjs`. Redeploy the Worker for it to take effect.
