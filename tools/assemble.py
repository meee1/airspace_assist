import json, os, sys, hashlib
# assemble.py        the Australian app: tools/data.json (+ data-next.json) -> tools/dist, then copy to app/
# assemble.py --nz   the New Zealand app: nz/data.json + nz/urban.json (tools/nzdata.py) -> straight into nz/ (29 Dec 2026).
#                    Same template and service worker, NZ wording from tools/nz_text.py, its own storage names, lib/ shared with app/
NZB='--nz' in sys.argv
from PIL import Image, ImageDraw, ImageFont
# Service worker: everything the app needs offline.
#  - app shell (index.html with all AIP data inlined, manifest, icons): cache per build, network first with a
#    3 s timeout so a weak signal in flight doesn't stall start-up
#  - SRTM terrain tiles: all precached at install into a cache that survives app updates, then cache first
#  - Google Fonts: cached on first use (system fonts are used until then)
SW=r"""const C='radio-au-__VER__', T='radio-au-terrain', F='radio-au-fonts', X='radio-au-charts', S='radio-au-share', SAT='radio-au-sat', E='radio-au-ersa', PLW='radio-au-wires', SAT_MAX=6000;
const CORE=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png',__BUILDFILES__];   // build files with the ?v= the page asks for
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
"""
here=os.path.dirname(os.path.abspath(__file__)); out=os.path.join(here,'..','nz') if NZB else os.path.join(here,'dist'); os.makedirs(out,exist_ok=True)
if NZB:
    sys.path.insert(0,here); import nz_text; SW=nz_text.names(SW)
# Output: index.html (page + small loader), app.js (the app code) and the data:
#   data.json       current AIRAC (tools/data.json)
#   data-next.json  next AIRAC, if tools/data-next.json exists; the app switches to it by itself at its effective time
#   urban.json      ABS urban areas and suburbs {urb, sal}, shared by both
# The loader picks the dataset in force now (AIRAC data takes effect at 1600 UTC the day before the nominated date,
# AIP GEN 3.1 4.3), fetches it and urban.json, then starts app.js. The service worker stores everything for offline use.
import datetime
def eff_ms(meta):
    if NZB: return int(datetime.datetime.strptime(meta['nz'],'%d %b %Y').replace(tzinfo=datetime.timezone.utc).timestamp()*1000)-13*3600*1000   # 0000 NZDT
    ds=[datetime.datetime.strptime(meta[k],'%d %b %Y') for k in ('ersa','dah') if meta.get(k)]
    if not ds: return 0
    d=max(ds).replace(tzinfo=datetime.timezone.utc)-datetime.timedelta(hours=8)    # 1600 UTC the day before
    return int(d.timestamp()*1000)
h=lambda t: hashlib.sha1(t.encode()).hexdigest()[:10]
sets=[]; urb=None; sal=None
# charted CTAFs (tools/chartctaf.py → tools/chart_ctaf.json): discrete CTAFs printed on the VTC/VNC for aerodromes that ERSA
# gives no CTAF. Added as ap.cc = [freq, 'VTC'|'VNC'|'VTC/VNC', 'Melbourne VNC, Melbourne VTC']; ERSA and tower aerodromes are left alone.
CC=json.load(open(os.path.join(here,'chart_ctaf.json')))['ctaf'] if os.path.exists(os.path.join(here,'chart_ctaf.json')) else {}
def add_cc(d):
    n=0
    for a in d['ap']:
        c=CC.get(a['i'])
        if not c or a.get('cS')=='E' or (a.get('s')=='E' and any(x[0]=='TWR' for x in a.get('x') or [])): continue
        kinds=sorted({k.split()[-1] for k in c['sheets']}, key=lambda k:k!='VTC')
        a['cc']=[c['f'], '/'.join(kinds), ', '.join(c['sheets'])]; n+=1
    return n
for name in (('data.json',) if NZB else ('data.json','data-next.json')):
    p=os.path.join(out if NZB else here,name)
    if not os.path.exists(p): continue
    if NZB:   # already in the app's format, and stays as it is
        txt=open(p,encoding='utf-8').read(); d=json.loads(txt); sets.append([eff_ms(d['meta']), name+'?v='+h(txt), d['meta']['nz']]); continue
    d=json.load(open(p)); print(name,'charted CTAFs added:',add_cc(d)); u=d.pop('urb',None)
    if u is not None: urb=u
    s_=d.pop('sal',None)
    if s_ is not None: sal=s_
    txt=json.dumps(d,separators=(',',':')); open(os.path.join(out,name),'w').write(txt)
    sets.append([eff_ms(d['meta']), name+'?v='+h(txt), d['meta'].get('ersa','')])
sets.sort()
if NZB: urbt=open(os.path.join(out,'urban.json'),encoding='utf-8').read()
else: urbt=json.dumps({'urb':urb or [],'sal':sal or []},separators=(',',':')); open(os.path.join(out,'urban.json'),'w').write(urbt)
sizes={n:os.path.getsize(os.path.join(out,n)) for n in ('data.json','data-next.json','urban.json') if os.path.exists(os.path.join(out,n))}
# the terrain tiles' total size, for the loading screen's download speed (the terrain index has no sizes)
_td=os.path.join(here,'..','nz' if NZB else 'app','terrain')
if os.path.isdir(_td): sizes['terrain']=sum(os.path.getsize(os.path.join(_td,f)) for f in os.listdir(_td) if f.endswith('.bin.z'))
data=''.join(s_[1] for s_ in sets)+h(urbt)          # for the build version hash
tpl=open(os.path.join(here,'template.html'),encoding='utf-8').read()
if NZB: tpl=nz_text.names(nz_text.apply(tpl))
# stop on code swallowed by a // comment (cmtcheck.py; 26 Nov 2026: the flight computer's close button was lost that way)
sys.path.insert(0,here); import cmtcheck
_cm=cmtcheck.check(os.path.join(here,'template.html'))
if _cm:
    for _n,_t in _cm: print('ERROR template.html line',_n,': code after a // comment:',_t)
    sys.exit('assemble: fix the // comments above (use /* */ before code on the same line)')
i=tpl.index('<script>\n'); j=tpl.rindex('</script>')
app=tpl[i+len('<script>\n'):j]
assert 'const DATA = /*__DATA__*/null;' in app
import time
gp=os.path.join(here,'egm96_nz.json' if NZB else 'egm96_au.json')
app=app.replace('/*__GEOID__*/null', open(gp).read().strip() if os.path.exists(gp) else 'null')   # EGM96 grid for Australia (tools/geoid.py)
app=app.replace('/*__BUILT__*/0', str(int(time.time()*1000)))   # app build time, shown as 'App updated' in the footer
_no=os.path.join(here,'(none)')   # Australian extras left out of the NZ build: locator map, fuel, SUPs, chart calibrations
ap_=_no if NZB else os.path.join(here,'aus_mask.json')
app=app.replace('/*__AUS__*/null', open(ap_,encoding='utf-8').read().strip() if os.path.exists(ap_) else 'null')   # Australia land grid for the chart locator maps (tools/ausmask.py)
# AIP SUP/AIC summary (tools/supsum.py -> tools/sups.json, 25 Nov 2026): titles, numbers and dates, placed by the app
_fp=_no if NZB else os.path.join(here,'fuel.json')   # fuel by aerodrome from the ERSA (tools/ersafuel.py, 30 Nov 2026)
app=app.replace('/*__FUEL__*/null', json.dumps(json.load(open(_fp,encoding='utf-8')),ensure_ascii=False,separators=(',',':')) if os.path.exists(_fp) else 'null')
_sp=_no if NZB else os.path.join(here,'sups.json')
app=app.replace('/*__SUPS__*/null', json.dumps(json.load(open(_sp,encoding='utf-8')),ensure_ascii=False,separators=(',',':')) if os.path.exists(_sp) else 'null')
app=app.replace('/*__CHARTS__*/[]', json.dumps(json.load(open(os.path.join(here,'charts.json'))),separators=(',',':')) if not NZB and os.path.exists(os.path.join(here,'charts.json')) else '[]')
app=app.replace('const DATA = /*__DATA__*/null;','const DATA = window.__DATA;   // loaded from data.json / data-next.json by the loader in index.html')
av=h(app)
LOADER=f"""<script>
// Loader: pick the AIP dataset in force now, fetch it and the urban areas, then start the app (all cached for offline).
// Shows a loading screen (#boot) with each step, MB received and errors, until app.js has run.
if('serviceWorker' in navigator && (location.protocol==='https:'||location.hostname==='localhost')) navigator.serviceWorker.register('sw.js').catch(()=>{{}});
window.__SETS={json.dumps(sets)};   // [effective ms (1600 UTC day before), file, ERSA date]
window.__SIZES={json.dumps(sizes)};  // uncompressed bytes per file, for the progress bar (Content-Length is the gzip size)
(()=>{{
  const ul=document.getElementById('bootSteps'), fill=document.getElementById('bootFill'), msg=document.getElementById('bootMsg'), L={{}}, prog={{}};
  const mb=n=>(n/1048576).toFixed(1);
  const step=(k,t)=>{{ const li=document.createElement('li'); li.className='on'; li.innerHTML='<i>…</i><span></span><small></small>'; li.children[1].textContent=t; ul.appendChild(li); L[k]=li; }};
  const done=(k,d)=>{{ const li=L[k]; li.className='ok'; li.children[0].textContent='✓'; if(d!=null) li.children[2].textContent=d; }};
  const bar=()=>{{ let a=0,b=0; for(const k in prog){{ a+=prog[k][0]; b+=prog[k][1]; }} fill.style.width=(b?Math.min(100,a/b*90):0)+'%'; }};
  const fail=(k,t)=>{{ if(k&&L[k]){{ L[k].className='err'; L[k].children[0].textContent='✕'; }} msg.className='msg err'; msg.textContent=t; }};
  window.__boot={{ step, done, fail, ready(){{ fill.style.width='100%'; msg.textContent='Ready'; setTimeout(()=>{{ const b=document.getElementById('boot'); b.classList.add('gone'); setTimeout(()=>b.remove(),400); }},250); }} }};
  window.addEventListener('error',e=>{{ if(document.getElementById('boot')) fail(null,'Error starting the app: '+(e.message||e)); }});
  async function get(k,url){{   // fetch with a byte count on the step
    const r=await fetch(url); if(!r.ok) throw new Error('HTTP '+r.status);
    const tot=window.__SIZES[url.split('?')[0]]||+r.headers.get('content-length')||0; prog[k]=[0,tot||1];
    if(!r.body||!r.body.getReader) {{ const t=await r.text(); prog[k]=[1,1]; bar(); return [r,t]; }}
    const rd=r.body.getReader(), parts=[]; let n=0;
    for(;;){{ const {{done:d,value}}=await rd.read(); if(d) break; parts.push(value); n+=value.length; prog[k][0]=n; bar();
      L[k].children[2].textContent=tot? mb(n)+' / '+mb(tot)+' MB' : mb(n)+' MB'; }}
    prog[k]=[tot||n,tot||n]; bar();
    return [r,new TextDecoder().decode(await new Blob(parts).arrayBuffer())];
  }}
  (async()=>{{
    const now=Date.now(), S=window.__SETS, pick=[...S].reverse().find(s=>s[0]<=now)||S[0];
    msg.textContent= navigator.serviceWorker&&navigator.serviceWorker.controller ? 'Loading from offline storage…' : 'Downloading…';
    step('d','Aerodromes and airspace'+(pick[2]?' ({'CAA NZ ' if NZB else 'ERSA '}'+pick[2]+')':'')); step('u','Towns and suburbs');
    let urb=null; const pu=get('u','urban.json?v={h(urbt)}').then(([r,t])=>{{ urb=t; done('u',mb(t.length)+' MB'); }}, e=>{{ done('u','skipped'); L.u.className='err'; }});
    try{{ const [r,t]=await get('d',pick[1]);
      if(!/json/i.test(r.headers.get('content-type')||'')) throw new Error('not JSON (a sign-in page or captive portal?)');
      window.__DATA=JSON.parse(t); done('d',mb(t.length)+' MB'); }}
    catch(e){{ fail('d','Could not load the aerodrome and airspace data ('+pick[1].split('?')[0]+': '+String(e.message||e)+'). Open the app once with signal so it can be stored for offline use.'); return; }}
    await pu;
    try{{ const x = urb ? JSON.parse(urb) : []; window.__DATA.urb = Array.isArray(x) ? x : x.urb||[]; window.__DATA.sal = Array.isArray(x) ? [] : x.sal||[]; }}catch(e){{ window.__DATA.urb=[]; window.__DATA.sal=[]; }}
    window.__DATA.meta.eff=pick[0]; window.__DATA.meta.next=S.find(s=>s[0]>pick[0])||null;
    step('a','App code'); msg.textContent='Starting…';
    const s=document.createElement('script'); s.src='app.js?v={av}';
    s.onload=()=>done('a');
    s.onerror=()=>fail('a','Could not load the app code (app.js). Open the app once with signal so it can be stored for offline use.');
    document.body.appendChild(s);
  }})();
}})();
</script>
"""
if NZB: LOADER=nz_text.names(LOADER)
html=tpl[:i]+LOADER+tpl[j+len('</script>'):]
open(os.path.join(out,'index.html'),'w').write(html)
open(os.path.join(out,'app.js'),'w').write(app)
nx=os.path.join(out,'data-next.json')
if not any(s_[1].startswith('data-next.json') for s_ in sets) and os.path.exists(nx): os.remove(nx)
ver=h(html+app+data+SW)
# power lines (tools/powerlines.py -> tools/powerlines.json): copied next to the app when there
if not NZB and os.path.exists(os.path.join(here,'powerlines.json')):   # (nz/powerlines.json is written by nzdata.py)
    import shutil as _sh; _sh.copy(os.path.join(here,'powerlines.json'),os.path.join(out,'powerlines.json'))
# ERSA FAC sheets (tools/facsplit.py -> <out>/ersa/<cycle>/): one folder per data set; drop folders of expired cycles
import shutil
fac_keep=set() if NZB else {s_[2].replace(' ','') for s_ in sets if s_[2]}
fac_dir=os.path.join(out,'ersa')
for c in sorted(fac_keep):
    if not os.path.exists(os.path.join(fac_dir,c,'index.json')): print('note: no ERSA FAC sheets for',c,'- run tools/facsplit.py ERSA.pdf',os.path.join(out,'ersa',c))
if os.path.isdir(fac_dir):
    for c in os.listdir(fac_dir):
        if c not in fac_keep:
            try: shutil.rmtree(os.path.join(fac_dir,c)); print('removed expired ERSA FAC sheets',c)
            except OSError as e: print('note: could not remove',c,e)
_bf=["'./app.js?v=%s'"%av,"'./urban.json?v=%s'"%h(urbt)]+["'./%s'"%s_[1] for s_ in sets]
# help pages (app/docs, 25 Nov 2026): precached with the build so Help works offline; the HTML and CSS are kept in the repo, not generated
_dd=os.path.join(here,'..','nz' if NZB else 'app','docs')
if os.path.isdir(_dd):
    if not NZB: sys.path.insert(0,here); import docsindex; _n,_b=docsindex.build(_dd); print('help search index:',_n,'sections,',_b//1024,'KB')
    _bf+=["'./docs/%s'"%f for f in sorted(os.listdir(_dd)) if f.endswith(('.html','.css','.js','.json'))]
open(os.path.join(out,'sw.js'),'w').write(SW.replace('__VER__',ver).replace('__BUILDFILES__',','.join(_bf)))
MAN={"name":"Radio Calls "+("NZ" if NZB else "AU"),"short_name":"Radio "+("NZ" if NZB else "AU"),"start_url":"./","display":"standalone","orientation":"any",
  "background_color":"#0d1417","theme_color":"#0d1417",
  "share_target":{"action":"./share","method":"POST","enctype":"multipart/form-data",   # Android: share a NAIPS briefing (text or PDF) to the installed app
                   "params":{"title":"title","text":"text","files":[{"name":"file","accept":["application/pdf",".pdf","text/plain",".txt"]}]}},
  "icons":[{"src":"icon-192.png","sizes":"192x192","type":"image/png"},{"src":"icon-512.png","sizes":"512x512","type":"image/png","purpose":"any maskable"}]}
if NZB: del MAN['share_target']   # no NZ briefing import yet
json.dump(MAN,open(os.path.join(out,'manifest.webmanifest'),'w'))
for sz in (192,512):
    im=Image.new('RGB',(sz,sz),'#0d1417'); d=ImageDraw.Draw(im); s=sz/512
    d.ellipse([96*s,96*s,416*s,416*s],outline='#5fe0a8',width=int(18*s))
    d.polygon([(256*s,120*s),(330*s,370*s),(256*s,325*s),(182*s,370*s)],fill='#5cc8d6' if NZB else '#ffad4d')
    if NZB: d.text((256*s,452*s),'NZ',fill='#ffffff',anchor='mm',font=ImageFont.load_default(int(72*s)))   # tells it from the Australian icon on the home screen
    im.save(os.path.join(out,f'icon-{sz}.png'))
print('ok',ver,{f:os.path.getsize(os.path.join(out,f)) for f in os.listdir(out) if f.endswith(('.html','.js','.json'))}, [(datetime.datetime.utcfromtimestamp(a/1000).isoformat(),b) for a,b,c in sets])
