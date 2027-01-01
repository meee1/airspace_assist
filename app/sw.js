const C='radio-au-f64af40c4d', T='radio-au-terrain', F='radio-au-fonts', X='radio-au-charts', S='radio-au-share', SAT='radio-au-sat', E='radio-au-ersa', PLW='radio-au-wires', SAT_MAX=6000;
const CORE=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png','./app.js?v=86946eb94b','./urban.json?v=b7ee073b12','./data.json?v=f125575d9a','./data-next.json?v=c985d9bfed','./docs/aerodrome.html','./docs/alerts-sartime.html','./docs/checklists.html','./docs/data-sources.html','./docs/docs.css','./docs/flight-computer.html','./docs/flight-plan.html','./docs/fuel-wb.html','./docs/getting-started.html','./docs/index.html','./docs/logbook-drive.html','./docs/map.html','./docs/options.html','./docs/preflight.html','./docs/radio-calls.html','./docs/search.js','./docs/search.json','./docs/top-bar.html','./docs/traffic.html','./docs/transcription.html','./docs/weather-notams.html'];   // build files with the ?v= the page asks for
// files that belong to this build: served from this build's cache first (the ?v= in the URL is only a network cache-buster),
// so app code and AIP data can never come from two different builds
const BUILD=/\/(app\.js|data\.json|data-next\.json|urban\.json)$/;
const timed=(req,ms)=>{ const ac=new AbortController(); const t=setTimeout(()=>ac.abort(),ms);
  return fetch(req instanceof Request? new Request(req,{signal:ac.signal}) : req,{signal:ac.signal}).finally(()=>clearTimeout(t)); };
async function precacheTerrain(){   // all SRTM tiles, a few at a time; safe to call again (skips what's stored)
  const c=await caches.open(T);
  try{ const r=await fetch('terrain/index.json',{cache:'no-cache'}); if(!r.ok) return;
    const idx=await r.clone().json(), tk=(await c.keys()).filter(k=>/\/terrain\/[^/]+\.bin\.z$/.test(new URL(k.url).pathname));
    // new post spacing (30" -> 15", 1 Dec 2026): if a stored tile isn't idx.n posts a side, the stored set is the old one: fetch
    // every tile again. Judged from a tile, not the cached index.json: the previous build's worker stores the new index too.
    if(tk.length&&idx.n&&typeof DecompressionStream!=='undefined'){ try{ const t=await c.match(tk[0]), b=await new Response(t.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
      if(Math.round(Math.sqrt(b.byteLength/2))!==idx.n) for(const k of tk) await c.delete(k); }catch(e){} }
    await c.put('terrain/index.json',r);
    const have=new Set((await c.keys()).map(k=>new URL(k.url).pathname.split('/').pop()));
    const todo=(idx.tiles||[]).filter(n=>!have.has(n+'.bin.z'));
    // GitHub Pages answers 503 now and then when many files are asked for at once (Michael's console, 1 Dec 2026): each tile is
    // tried up to 4 times with a growing pause, and tiles still missing get a second pass a minute later
    const sl=ms=>new Promise(r=>setTimeout(r,ms)), miss=[];
    const one=async n=>{ for(let a=0;a<4;a++){ try{ await c.add('terrain/'+n+'.bin.z'); return; }catch(e){ await sl([1500,4000,10000,0][a]); } } miss.push(n); };
    await Promise.all(Array.from({length:4},async()=>{ let n; while((n=todo.shift())!==undefined) await one(n); }));
    if(miss.length){ await sl(60000); const m2=miss.splice(0); await Promise.all(Array.from({length:2},async()=>{ let n; while((n=m2.shift())!==undefined) await one(n); })); }
  }catch(e){}
}
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith('radio-au-')&&![C,T,F,X,S,SAT,E,PLW].includes(k)).map(k=>caches.delete(k)))).then(()=>self.clients.claim()).then(()=>{ precacheTerrain(); }))});
self.addEventListener('message',e=>{ if(e.data==='precache') e.waitUntil(precacheTerrain()); });
self.addEventListener('fetch',e=>{
  const req=e.request, u=new URL(req.url);
  if(req.method==='POST'&&u.origin===location.origin&&/\/share$/.test(u.pathname)){   // Android share target: park the shared file/text, then open the app
    e.respondWith((async()=>{ try{ const fd=await req.formData(), c=await caches.open(S), f=fd.get('file'), t=[fd.get('title'),fd.get('text')].filter(x=>typeof x==='string'&&x).join('\n');
        if(f&&f.size) await c.put('share/file',new Response(f,{headers:{'content-type':f.type||'application/octet-stream','x-name':encodeURIComponent(f.name||'shared')}}));
        else if(t) await c.put('share/text',new Response(t,{headers:{'content-type':'text/plain'}}));
      }catch(err){}
      return Response.redirect(new URL('./?shared=1',self.registration.scope).href,303); })());
    return; }
  if(req.method!=='GET') return;
  if(u.origin!==location.origin){
    if(/fonts\.(googleapis|gstatic)\.com/.test(u.host)) e.respondWith(caches.open(F).then(c=>c.match(req).then(r=>r||fetch(req).then(n=>{ c.put(req,n.clone()); return n; }))));
    // satellite tiles through the app's proxy (/tile/wi|st/z/y/x): cache first, stored as you view them (kept across builds,
    // the oldest dropped past SAT_MAX); a tile fetched straight from Esri with a key is left to the browser
    else if(/\/tile\/(wi|st)\/\d+\/\d+\/\d+$/.test(u.pathname)) e.respondWith(caches.open(SAT).then(c=>c.match(req,{ignoreVary:true}).then(r=>r||fetch(req).then(n=>{
      if(n.ok&&n.type!=='opaque'){ c.put(req,n.clone()).then(()=>{ if(Math.random()<0.02) c.keys().then(k=>{ if(k.length>SAT_MAX) for(const q of k.slice(0,k.length-SAT_MAX)) c.delete(q); }); }); }
      return n; }))));
    return; }
  if(/\/charts\/.+\.jpg$/.test(u.pathname) || /\/lib\//.test(u.pathname)){        // chart tiles (stored by the page) and pdf.js: cache first, kept across builds
    e.respondWith(caches.open(X).then(c=>c.match(req,{ignoreSearch:true}).then(r=>r||fetch(req).then(n=>{ if(n.ok&&/\/lib\//.test(u.pathname)) c.put(req,n.clone()); return n; }))));
  } else if(/\/ersa\/[^/]+\/[A-Z0-9]+\.pdf$/.test(u.pathname)){   // ERSA FAC sheets: cache first, kept across builds (the page drops expired cycles)
    e.respondWith(caches.open(E).then(c=>c.match(req,{ignoreSearch:true}).then(r=>r||fetch(req).then(n=>{ if(n.ok) c.put(req,n.clone()); return n; }))));
  } else if(/\/powerlines\.json$/.test(u.pathname)){   // power lines (tools/powerlines.py): network first (3 s), kept across builds for offline use
    e.respondWith(caches.open(PLW).then(c=>timed(req,3000).then(n=>{ if(n.ok) c.put('powerlines.json',n.clone()); return n; }).catch(()=>c.match('powerlines.json').then(r=>r||Response.error()))));
  } else if(/\/ersa\/[^/]+\/index\.json$/.test(u.pathname)){
    e.respondWith(caches.open(E).then(c=>timed(req,3000).then(n=>{ if(n.ok) c.put(req,n.clone()); return n; }).catch(()=>c.match(req,{ignoreSearch:true}).then(r=>r||Response.error()))));
  } else if(/\/charts\/index\.json$/.test(u.pathname)){
    e.respondWith(timed(req,3000).catch(()=>null).then(r=>r&&r.ok? r : caches.open(X).then(c=>c.match('charts/index.json').then(x=>x||r||Response.error()))));
  } else if(/\/terrain\/[^/]+\.bin\.z$/.test(u.pathname)){
    e.respondWith(caches.open(T).then(c=>c.match(req).then(r=>r||fetch(req).then(n=>{ if(n.ok) c.put(req,n.clone()); return n; }))));
  } else if(/\/coast\/[SN]\d\d[EW]\d{3}\.json$/.test(u.pathname)){   // coastline tiles (tools/coast.py): cache first, kept across builds
    e.respondWith(caches.open(T).then(c=>c.match(req).then(r=>r||fetch(req).then(n=>{ if(n.ok) c.put(req,n.clone()); return n; }))));   // ?v= (the build) is part of the key: a rebuild fetches fresh
  } else if(/\/coast\/index\.json$/.test(u.pathname)){   // network first: a rebuilt coastline replaces the tiles (the page asks with ?v=)
    e.respondWith(caches.open(T).then(c=>timed(req,3000).then(n=>{ if(n.ok) c.put('coast/index.json',n.clone()); return n; }).catch(()=>c.match('coast/index.json').then(r=>r||Response.error()))));
  } else if(/\/terrain\/index\.json$/.test(u.pathname)){
    e.respondWith(caches.open(T).then(c=>timed(req,3000).then(n=>{ if(n.ok) c.put('terrain/index.json',n.clone()); return n; }).catch(()=>c.match('terrain/index.json'))));
  } else if(BUILD.test(u.pathname)){
    // the exact version first (app.js?v=...): an older worker still in charge right after an update must not hand the new
    // page its old app.js (a new page with old code: missing features). Not in this cache: the network, then (offline) any version
    e.respondWith(caches.open(C).then(c=>c.match(req).then(r=>r||(u.search? timed(req,10000).then(n=>{ if(n.ok) c.put(req,n.clone()); return n; }).catch(()=>c.match(req,{ignoreSearch:true}).then(x=>x||Response.error()))
      : c.match(req,{ignoreSearch:true}).then(x=>x||fetch(req))))));
  } else {   // the page and everything else: network first (3 s), then this build's cache; the page itself is the only fallback for a navigation
    e.respondWith(timed(req,3000).then(r=>{ if(r.ok){ const cp=r.clone(); caches.open(C).then(c=>c.put(req,cp)); return r; } return caches.match(req,{ignoreSearch:true}).then(x=>x||r); })
      .catch(()=>caches.match(req,{ignoreSearch:true}).then(r=>r||(req.mode==='navigate'? caches.match('./index.html') : Response.error()))));
  }
});
