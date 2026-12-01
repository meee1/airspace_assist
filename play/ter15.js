// 15" terrain (1 Dec 2026, Michael: "what's the cost of increasing our terrain density?" -> "go"). node play/ter15.js (app on :8811)
// 1. terrainFt reads the 241x241 tiles: Mt Kosciuszko and Mt Buffalo summits, a valley floor near Bright lower than the 30" grid had it
// 2. a 30" tile (an older cached one) still decodes right: posts per side come from the tile's length
// 3. service worker: a phone holding the 30" set (index res 30) swaps every stored tile for the 15" one on the next precache
const {chromium}=require('playwright'); const {PX9}=require('./px9.js'); const {execSync}=require('child_process'); const zlib=require('zlib');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const old=n=>execSync(`git show a487308:app/terrain/${n}`,{maxBuffer:1<<26});   // the 30" set as committed before 1 Dec 2026
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&TER.ok);
  const at=async(la,lo)=>{ await p.evaluate(([la,lo])=>terrainFt(la,lo),[la,lo]); await p.waitForFunction(([la,lo])=>terrainFt(la,lo)!=null,[la,lo]); return p.evaluate(([la,lo])=>terrainFt(la,lo),[la,lo]); };
  let r=await p.evaluate(()=>({res:TER.idx.res, n:TER.idx.n, tiles:TER.idx.tiles.length}));
  ok(r.res===15&&r.n===241&&r.tiles>900,`index: ${r.res}" spacing, ${r.n} posts a side, ${r.tiles} tiles`);
  // summits (SRTM, metres): Kosciuszko 2228, Mt Buffalo (highest 1" post 1690); the max-of-posts rule never reads below them
  const kos=await at(-36.4559,148.2633), buf=await at(-36.7764,146.7669);
  ok(kos>=2190*3.28084&&kos<2300*3.28084&&buf>=1690*3.28084&&buf<1760*3.28084,`summits: Kosciuszko ${Math.round(kos)} ft, Mt Buffalo ${Math.round(buf)} ft`);
  // the Ovens valley floor at Porepunkah (about 300 m) read through the old 30" tile in the page, for comparison
  const val=await at(-36.6950,146.9100);
  const o=zlib.inflateSync(old('S37E146.bin.z')), W=121, N=120, fy=(-36+36.6950-0)*0, i=Math.floor((146.9100-146)*N), j=Math.floor((-36-(-36.6950))*N);
  const p30=Math.max(...[[j,i],[j,i+1],[j+1,i],[j+1,i+1]].map(([y,x])=>o.readInt16LE((y*W+x)*2)))*3.28084;
  ok(val<p30&&val<1400,`Porepunkah valley floor: ${Math.round(val)} ft now, ${Math.round(p30)} ft from the 30" tile`);
  // a 30" tile in the page (as a phone's cache would give it before the swap): same value as the 30" maths above
  r=await p.evaluate(async b64=>{ const raw=Uint8Array.from(atob(b64),c=>c.charCodeAt(0)); const buf=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
    const keep=TER.tiles.get('S37E146'); TER.tiles.set('S37E146',new Int16Array(buf)); const v=terrainFt(-36.6950,146.9100); TER.tiles.set('S37E146',keep); return v; }, old('S37E146.bin.z').toString('base64'));
  ok(Math.abs(r-p30)<0.01,`a 30" tile still reads right: ${Math.round(r)} ft`);
  await ctx.close();
  // 3. service worker swap: install with the 30" index + tiles served, then the real (15") index
  // a small server: app/ as is, except terrain from the 30" set while serveOld (Playwright routes don't see the service worker's fetches)
  let serveOld=true, fail503=0; const n503={}; const http=require('http'), fs=require('fs'), path=require('path'), APP=path.join(__dirname,'..','app');
  const srv=http.createServer((rq,rs)=>{ const u=new URL(rq.url,'http://x'); let f=decodeURIComponent(u.pathname); if(f.endsWith('/')) f+='index.html';
    const m=/^\/terrain\/(index\.json|[^/]+\.bin\.z)$/.exec(f);
    if(m&&serveOld){ let body; try{ body=old(m[1]); }catch(e){ rs.writeHead(404); return rs.end(); }
      if(m[1]==='index.json'){ const j=JSON.parse(body); j.tiles=j.tiles.filter(t=>/^S3[6-8]E14[4-8]$/.test(t)); body=JSON.stringify(j); }   // a few tiles keep the test short
      rs.writeHead(200,{'content-type':m[1]==='index.json'?'application/json':'application/octet-stream'}); return rs.end(body); }
    if(m&&m[1]==='index.json'&&!serveOld){ const j=JSON.parse(fs.readFileSync(path.join(APP,'terrain','index.json'))); j.tiles=j.tiles.filter(t=>/^S3[6-8]E14[4-8]$/.test(t)); rs.writeHead(200,{'content-type':'application/json'}); return rs.end(JSON.stringify(j)); }
    if(m&&!serveOld&&m[1]==='S37E146.bin.z'&&(n503[m[1]]=(n503[m[1]]||0)+1)<=2){ fail503++; rs.writeHead(503); return rs.end(); }   // GitHub Pages' 503s (Michael's console, 1 Dec 2026)
    const fp=path.join(APP,f); if(!fp.startsWith(APP)||!fs.existsSync(fp)||fs.statSync(fp).isDirectory()){ rs.writeHead(404); return rs.end(); }
    const ty={'.html':'text/html','.js':'text/javascript','.json':'application/json','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png'}[path.extname(fp)]||'application/octet-stream';
    rs.writeHead(200,{'content-type':ty}); fs.createReadStream(fp).pipe(rs); }).listen(8814);
  const sw=await b.newContext({...PX9});
  const q=await sw.newPage(); q.on('pageerror',e=>errs.push(e.message));
  await q.goto('http://localhost:8814/index.html?sim=YMMB'); await q.waitForFunction(()=>navigator.serviceWorker&&navigator.serviceWorker.controller,null,{timeout:30000}).catch(()=>{});
  const until=async(f,ms)=>{ const t0=Date.now(); while(Date.now()-t0<ms){ if(await f()) return true; await new Promise(r=>setTimeout(r,500)); } return false; };   // waitForFunction with an async predicate returns at once
  const count=()=>q.evaluate(async()=>(await (await caches.open('radio-au-terrain')).keys()).filter(k=>/\.bin\.z$/.test(k.url)).length);
  await until(async()=>await count()>=11,60000);
  const size=()=>q.evaluate(async()=>{ const c=await caches.open('radio-au-terrain'), r=await c.match('terrain/S37E146.bin.z'); if(!r) return 0; const buf=await new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(); return Math.round(Math.sqrt(buf.byteLength/2)); });
  const before=await size(); serveOld=false;
  // the previous build's worker has already stored the new (15") index without touching the tiles: the swap must still happen
  await q.evaluate(async()=>{ const r=await fetch('terrain/index.json',{cache:'no-store'}); await (await caches.open('radio-au-terrain')).put('terrain/index.json',r); });
  // 4. the loading screen on the next start: the Terrain row says it's updating and counts up (old tiles don't count as stored)
  const q2=await sw.newPage(); q2.on('pageerror',e=>errs.push(e.message)); await q2.addInitScript(()=>{ localStorage.setItem('rc_bootTest','true'); });
  await q2.goto('http://localhost:8814/index.html?sim=YMMB'); const seen=[];
  await until(async()=>{ const t=await q2.evaluate(()=>{ const u=document.getElementById('bootSteps'); return u? [...u.children].map(l=>l.innerText.replace(/\s+/g,' ')).find(x=>/Terrain/.test(x))||'' : 'gone'; }); if(t&&!seen.includes(t)) seen.push(t); return t==='gone'; },60000);
  const tr=seen.filter(x=>/Terrain/.test(x));
  ok(tr.some(x=>/Terrain \((updating to )?15″\)\s*…?\s*\d+ \/ \d+ tiles/.test(x))&&tr.some(x=>/✓/.test(x)),`loading screen terrain row: ${JSON.stringify(tr.slice(0,2))} … ${JSON.stringify(tr[tr.length-1])}`);
  await until(async()=>await size()===241&&await count()>=11,120000);
  const after=await size(), n=await count();
  ok(before===121&&after===241&&fail503>=2,`service worker: the stored S37E146 was ${before} posts a side, after the update ${after} (${n} tiles stored; it got ${fail503} 503s first)`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); srv.close(); await b.close(); process.exit(fail.length?1:0); })();
