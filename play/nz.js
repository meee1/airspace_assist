// New Zealand app (nz/, built by tools/assemble.py --nz): the frequency for where you are, zones, levels, storage kept apart
// from the Australian app, and each app saying so outside its own data. Serves the repo root itself on :8815 (both apps, one origin).
const {chromium}=require('playwright'), {PX9}=require('./px9.js'), http=require('http'), fs=require('fs'), path=require('path');
const ROOT=path.join(__dirname,'..'), T={html:'text/html',js:'text/javascript',mjs:'text/javascript',json:'application/json',css:'text/css',png:'image/png',webmanifest:'application/manifest+json'};
const srv=http.createServer((q,r)=>{ let f=path.join(ROOT,decodeURIComponent(q.url.split('?')[0])); if(f.endsWith(path.sep)) f+='index.html';
  fs.readFile(f,(e,b)=>{ if(e||!f.startsWith(ROOT)){ r.writeHead(404); r.end(); return; } r.writeHead(200,{'content-type':T[f.split('.').pop()]||'application/octet-stream'}); r.end(b); }); }).listen(8815);
const U='http://localhost:8815/', errs=[], fails=[]; const ok=(c,t)=>{ console.log((c?'ok   ':'FAIL ')+t); if(!c) fails.push(t); };
(async()=>{ const b=await chromium.launch();
  const page=async(app,o={})=>{ const c=o.ctx||await b.newContext({...PX9,storageState:undefined,serviceWorkers:o.sw?'allow':'block'}); await c.route(u=>u.hostname!=='localhost',r=>r.abort());
    const p=await c.newPage(); p.on('pageerror',e=>errs.push(app+': '+e.message)); return p; };
  const go=async(p,app,q)=>{ await p.goto(U+app+'/index.html'+q); await p.waitForFunction(()=>typeof render==='function'&&!document.getElementById('boot'),null,{timeout:30000}); await p.waitForTimeout(1200); await p.evaluate(()=>render()); };
  const read=p=>p.evaluate(()=>{ const t=i=>{ const e=document.getElementById(i); return e.hidden?null:e.innerText.replace(/\s+/g,' ').trim(); }, x=i=>document.getElementById(i).textContent.trim();
    return {lab:x('sCtafLbl'),f:x('sCtaf'),who:x('sCtafAd'),cn:x('sCtafCn'),nx:x('sCtafNx'),area:x('sAreaLbl')+' '+x('sArea')+' '+x('sAreaWho'),cls:x('sCls'),cap:x('sCap'),ll:x('sLL'),nxcls:t('sNxCls'),mbz:t('sMbz'),inb:t('sInbound'),out:t('sOut'),ad:x('adId')}; });
  // four independent parts, side by side
  const partNZ=async()=>{
  const n=await page('nz');
  const at=async(q)=>{ await go(n,'nz',q); const r=await read(n); console.log(q,JSON.stringify(r)); return r; };
  let r=await at('?sim=NZAP&alt=2500&trk=0&gs=100'); ok(r.lab==='MBZ'&&r.f==='118.4'&&r.cls==='G','Taupo: MBZ 118.4, class G'); ok(/transponder mandatory/.test(r.mbz||'')&&/report every \d+ min/.test(r.mbz),'Taupo MBZ row: transponder mandatory, reporting interval'); ok(r.area.includes('129.8')||r.area.includes('121.25'),'Taupo: the FIS area on the AREA tile: '+r.area);
  await n.screenshot({path:'play/nz_taupo.png'});
  await n.evaluate(()=>{ document.getElementById('sMbz').click(); }); ok(/last call under a minute/.test((await read(n)).mbz||''),'a tap marks the call as made');
  r=await at('?sim=-38.95,175.80&alt=3500&trk=40&gs=100'); 
  r=await at('?sim=-41.20,174.75&alt=1500&trk=170&gs=100'); await n.screenshot({path:'play/nz_wgtn.png'});
  r=await at('?sim=NZWN&alt=1000&trk=0&gs=80'); ok(r.lab==='TWR'&&r.f==='118.8'&&r.cls==='C'&&/also 125\.25/.test(r.cn)&&!/unofficial/.test(r.cn),'Wellington: tower 118.8 (GEN 3.7), class C, also 125.25');
  await n.evaluate(()=>document.querySelector('[data-twoff]').click()); r=await read(n); ok(r.lab!=='TWR'&&r.cls!=='C','tower marked off watch: no control zone'); await n.evaluate(()=>document.querySelector('[data-twoff]').click());
  r=await at('?sim=-41.0,176.0&alt=1500&trk=0&gs=100'); r=await at('?sim=-43.6,170.1&alt=4000&trk=0&gs=100'); r=await at('?sim=-46.2,169.2&alt=3000&trk=90&gs=100');
  ok(!(await n.evaluate(()=>JSON.stringify(DATA.ap.map(a=>ctafInfo(a).f)))).includes('126.7'),'126.7 is never the default');
  ok(await n.evaluate(()=>ASP.filter(z=>z.k==='CTR').every(z=>!!ctrApp({...z}).ad)),'every control zone sector finds its tower aerodrome');
  // flight information areas (AIP NZ GEN 3.4 charts): places read off the chart; class G at 1,000 ft above ground, clear of everything
  { const T=[['Kaitaia',-35.07,173.29,'127.1'],['Whangarei',-35.77,174.36,'124.9'],['Whakatane',-37.92,176.91,'121.25'],['Hawera',-39.55,174.27,'129.8'],['Masterton',-40.97,175.63,'124.2'],['Paraparaumu',-40.9,174.99,'121.3'],['Hastings',-39.65,176.77,'124.8'],['Gisborne',-38.66,177.98,'127.3'],['Westport',-41.74,171.58,'118.7'],['Hokitika',-42.71,170.98,'118.5'],['Ashburton',-43.9,171.8,'124.45'],['Pukaki',-44.23,170.12,'123.5'],['Wanaka',-44.72,169.25,'122.2'],['Oamaru',-44.97,171.08,'120.7'],['Invercargill',-46.41,168.32,'118.5']];
    const g=await n.evaluate(T=>T.map(t=>(nzFis(t[1],t[2])||{}).f||null),T); T.forEach((t,i)=>ok(g[i]===t[3]||false,'FIS '+t[0]+' '+t[3]+(g[i]===t[3]?'':' got '+g[i])));
    const m=await n.evaluate(()=>{ let miss=0, two=0; for(const a of DATA.ap){ const k=ASP.filter(z=>z.k==='FIA'&&inAsp(z,a.la,a.lo)).length; if(!k&&a.la<-34.2&&a.la>-47.2) miss++; if(k>1) two++; } return [miss,two]; }); ok(m[0]===0&&m[1]<=5,'every aerodrome is in a FIS area (Napier 124.8 lies inside 125.6) '+m); }
  // the published data: Hamilton's primary tower frequency (OurAirports had 122.9), Tauranga's approach, right-hand circuits, MBZ intervals
  { const d=await n.evaluate(()=>{ const A=i=>DATA.ap.find(a=>a.i===i), t=(i,k)=>A(i).x.filter(x=>x[0]===k).map(x=>x[2]).join(); return {hn:t('NZHN','TWR'),tg:t('NZTG','APP'),mf:ctafInfo(A('NZMF')),pp:ctafInfo(A('NZPP')),ap:A('NZAP').cct,mbz:ASP.filter(z=>z.k==='BA'&&z.x.z==='MBZ'&&!z.x.int).length,aa:twrStatus(A('NZAA')),hnS:twrStatus(A('NZHN'))}; }); console.log(JSON.stringify(d));
    ok(d.hn.startsWith('126.8')&&d.tg.startsWith('123.8')&&d.mf.f==='118.2'&&d.pp.f==='118.3'&&d.ap&&d.ap['17'],'GEN 3.7 and Part 93 values'); ok(d.mbz===0,'every MBZ has its reporting interval'); ok(d.aa&&d.aa.on&&d.hnS===null,'Auckland tower H24, Hamilton part-time'); }
  // every aerodrome: no errors, and the tile never shows a CTAF inside a control zone
  const all=await n.evaluate(()=>{ const c={}; for(const a of DATA.ap){ const q=nzAt(a.la,a.lo,(a.e||0)+800); c[q.lab]=(c[q.lab]||0)+1; } return c; }); console.log('800 ft over each aerodrome:',JSON.stringify(all));
  // levels: 270-089 odd + 500, 090-269 even + 500
  const lv=await n.evaluate(()=>{ const mk=(a,b)=>{ FP={name:'t',i:0,pts:[{la:a[0],lo:a[1],n:'A'},{la:b[0],lo:b[1],n:'B'}]}; profEnsure(); const l=PROF.legs[1]; return [Math.round(l.trk),l.east,l.alt,l.kind]; }; const o=[mk([-44,172],[-43.8,172.05]),mk([-43.8,172.05],[-44,172]),mk([-44,171.8],[-44,172.2]),mk([-44,172.2],[-44,171.8])]; FP=null; return o; });
  console.log('levels',JSON.stringify(lv)); for(const [t,e,a] of lv){ const north=t>=270||t<90; ok(e===north&&(a==null||a%2000===(north?1500:500)),`track ${t}: ${a}`); }
  // plan check, map menu
  await n.evaluate(()=>{ FP={name:'Taupo to Rotorua',i:1,rev:1,pts:[{c:'NZAP',n:'TAUPO AIRPORT',la:-38.7397,lo:176.084},{c:'NZRO',n:'ROTORUA',la:-38.1092,lo:176.317}]}; const r=planCheck(2500,100,Date.now()); window._pc=r.ev.map(e=>e.txt); pcRun(); }); await n.waitForTimeout(500);
  const pc=await n.evaluate(()=>_pc.join('\n')+'\n'+document.getElementById('pcOut').innerText); console.log(pc.slice(0,1500)); ok(/MBZ 118\.4/.test(pc)&&/TWR/.test(pc),'plan check: MBZ and Rotorua tower'); ok(!/ERSA|NAIPS|CASA|\b3000\b/.test(pc),'plan check names no Australian source or code');
  console.log(await n.evaluate(()=>{ const d=document.createElement('div'); d.innerHTML=pointFreqs(-38.74,176.08); return d.innerText; }));
  { const t=await n.evaluate(()=>{ const R=ASP.filter(x=>'RQP'.includes(x.k)), v=R.find(x=>x.k==='R').p[0]; const a=DATA.ap.find(x=>x.i==='NZWF'); let o=arrHtml(a); for(const x of R){ let la=0,lo=0; for(const q of x.p){ la+=q[0]/x.p.length; lo+=q[1]/x.p.length; } o+=suaHere(la,lo); } const d=document.createElement('div'); d.innerHTML=o; return d.innerText; });
    ok(t.length>2000&&!/\b(ERSA|DAH|CASA|NAIPS)\b/.test(t),'arrival card and restricted/danger areas name no Australian source'); }
  // no Australian source named anywhere on the page
  await n.evaluate(()=>{ FP=null; for(const d of document.querySelectorAll('details')) d.open=true; render(); });
  const au=await n.evaluate(()=>{ const o=[]; const HID=[...document.styleSheets].flatMap(q=>{ try{ return [...q.cssRules]; }catch(e){ return []; } }).find(r=>r.selectorText&&r.selectorText.startsWith('#adFac')).selectorText; const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); let t; const vis=e=>{ if(e.closest(HID)) return false; for(let x=e;x&&x!==document.body;x=x.parentElement){ if(getComputedStyle(x).display==='none'&&!x.matches('dialog,[hidden],.fs-sheet')) return false; } return true; };
    while(t=w.nextNode()){ const s=t.textContent.trim(); if(/\bERSA\b|\bDAH\b|NAIPS|\bCASA\b|Airservices|126\.7|\bVTC\b|Moorabbin|Avalon|Geoscience/.test(s)&&!/^(SCRIPT|STYLE)$/.test(t.parentElement.tagName)&&vis(t.parentElement)) o.push((t.parentElement.closest('[id]')||{}).id+': '+s.slice(0,110)); } return o; }); console.log(au.join('\n')); ok(!au.length,'no Australian source or example in the visible text');
  r=await at('?sim=-33.9,151.2&alt=2000&trk=0&gs=100'); ok(/Outside New Zealand/.test(r.out||'')&&r.cls==='—','NZ app over Sydney: no data here'); 
  };
  // rescue helicopter routes (ENR 3.4): off by default, drawn in their own colour, listed in the map menu, never offered as waypoints; the 124.1 note
  const partHems=async()=>{ for(const [nm,vp] of [['phone',null],['tablet',{width:1470,height:970}]]){ const c4=await b.newContext(vp?{viewport:vp,screen:vp,hasTouch:true,serviceWorkers:'block'}:{...PX9,storageState:undefined,serviceWorkers:'block'}); await c4.route(u=>u.hostname!=='localhost',r=>r.abort()); const q=await c4.newPage(); q.on('pageerror',e=>errs.push(e.message));
    await q.goto(U+'nz/index.html?sim=-37.0,175.85&alt=1500&trk=0&gs=0'); await q.waitForFunction(()=>typeof render==='function'&&document.getElementById('boot')===null||typeof bootOffline==='function',null,{timeout:30000}); await q.waitForTimeout(1200);
    const px=()=>q.evaluate(()=>{ render(); const c=$('map'), d=c.getContext('2d').getImageData(0,0,c.width,c.height).data, h=cssv('--hems').match(/\w\w/g).map(x=>parseInt(x,16)); let n=0; for(let i=0;i<d.length;i+=4) if(Math.abs(d[i]-h[0])+Math.abs(d[i+1]-h[1])+Math.abs(d[i+2]-h[2])<24) n++; return n; });
    await q.evaluate(()=>{ MAP.range=20; }); const off=await px(); await q.evaluate(()=>$('mapHems').click()); const on=await px(); ok(off<40&&on>400,nm+`: rescue routes off by default (${off} px), drawn when on (${on} px)`); await q.screenshot({path:'play/nz_rescue_'+nm+'.png'});
    if(!vp){ const t=await q.evaluate(()=>{ const H=DATA.hr, a=H.w.APORO, b=H.w.REVMU; mmShow((a[0]+b[0])/2,(a[1]+b[1])/2,null,true); const t=$('mmFq').innerText; mapMenuClose(); return t; }); ok(/KQ440/.test(t)&&/1,300 ft/.test(t)&&/awareness only/i.test(t),'map menu lists KQ440 APORO–REVMU, 1,300 ft');
      const h=await q.evaluate(()=>{ const H=DATA.hr; return {n:H.l.length,bad:H.l.filter(l=>!H.w[l[0]]||!H.w[l[1]]||Math.abs(distBrg(...H.w[l[0]],...H.w[l[1]])[0]-l[4])>.3).length,out:Object.values(H.w).filter(p=>p[0]>-34||p[0]<-47.5||p[1]<166||p[1]>179).length,find:searchPoints('KIMAN').some(r=>(r.p||r.it&&r.it.p||{}).c==='KIMAN'),fis:pointFreqs(-35.2628,173.912),kk:!!DATA.ap.find(a=>a.i==='NZKK').x.find(x=>x[0]==='FIS'&&x[2]==='124.1'),two:hemsAlt(H.l.find(l=>Array.isArray(l[3])))}; }); console.log(h.n,'legs',h.two);
      ok(h.n>180&&!h.bad&&!h.out,'every leg joins known points at its own length'); ok(!h.find,'route points are not in the search'); ok(h.kk&&/FIS<\/small> <b>124\.1/.test(h.fis),'Kerikeri: Christchurch Information 124.1'); ok(h.two==='min 1,500 / 1,800 ft','two charts, two altitudes: both shown');
      const z=await q.evaluate(()=>{ const L=ASP.filter(x=>x.x.z==='LFZ'), A=i=>{ const x=L.find(x=>x.x.id===i); let la=0,lo=0; for(const p of x.p){ la+=p[0]/x.p.length; lo+=p[1]/x.p.length; } return pointFreqs(la,lo); }, C=ASP.filter(x=>/^NEW ZEALAND/.test(x.n)).map(x=>Math.round((x.bb[1]-x.bb[0])*60)); return {n:L.length,eyre:A('NZL860'),maur:A('NZL468'),pla:pointFreqs(-38.74,176.08),far:pointFreqs(-39.9,176.0),C,cta:airStack(-36.9,174.5,0).bands.map(b=>b.k+b.L).join()}; }); console.log(z.C,z.cta);
      ok(z.n===49&&/500 ft AGL/.test(z.eyre)&&/Garden City Helicopters \(03\) 358 4360 or /.test(z.eyre)&&!/approximate/.test(z.eyre)&&/approximate/.test(z.maur),'low flying zones: limit, every organisation, approximate outlines marked'); ok(/Parachute landing area/.test(z.pla)&&/Taupo Tandem/.test(z.pla)&&!/Parachute/.test(z.far),'parachute landing area at Taupo'); ok(z.C.length===3&&z.C.every(v=>v>200),'the three joined high-level control areas keep their whole outline');
      { await q.evaluate(()=>{ HEMS.on=false; $('simPos').value='-43.45,172.5'; simApply(); MAP.range=20; }); await q.waitForTimeout(1500); await q.screenshot({path:'play/nz_lfz.png'});
        const d=await q.evaluate(()=>{ const px=()=>{ render(); const c=$('map'); return c.getContext('2d').getImageData(0,0,c.width,c.height).data; }, df=(a,b)=>{ let n=0; for(let i=0;i<a.length;i+=4) if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>30) n++; return n; }; px(); const a=px(), a2=px(); MAP.hide.add('LFZ'); const b=px(); MAP.hide.add('PLA'); const c=px(); MAP.hide.delete('LFZ'); MAP.hide.delete('PLA'); HEMS.on=true; return [df(a,a2),df(a,b),df(b,c)]; });
        ok(d[0]<50&&d[1]>500&&d[2]>500,`low flying zones and parachute areas drawn, each hidden from the legend (${d})`); }
      await q.reload(); await q.waitForFunction(()=>typeof HEMS!=='undefined'&&typeof render==='function'); ok(await q.evaluate(()=>HEMS.on),'the setting is kept'); await q.goto(U+'nz/docs/index.html'); ok(await q.evaluate(()=>/Special VFR/.test(document.body.innerText)&&document.documentElement.scrollWidth<=innerWidth+1),'help: minima page fits the phone'); await q.evaluate(()=>document.getElementById('minima').scrollIntoView()); await q.screenshot({path:'play/nz_minima.png'}); }
    await c4.close(); } };
  // the Australian app in New Zealand
  const partAU=async()=>{ let r;
  const a=await page('app'); await go(a,'app','?sim=-41.3,174.8&alt=2000&trk=0&gs=100'); r=await read(a); console.log('AU app at Wellington',JSON.stringify(r)); ok(/Outside Australia/.test(r.out||'')&&r.cls==='—'&&r.f==='—','AU app at Wellington: no data, no class');
  ok(await a.evaluate(()=>document.querySelector('#sOut a').getAttribute('href'))==='../nz/','and a link to the NZ app'); await a.screenshot({path:'play/nz_auapp.png'});
  for(const q of ['YMMB','-39.8,145.8','YPPH','YLHI','-36,153.5']){ await go(a,'app','?sim='+q+'&alt=1500&trk=0&gs=100'); r=await read(a); ok(!r.out,'AU app at '+q+': no warning'); }
  };
  const partSizes=async()=>{
  for(const [nm,vp] of [['tablet',{width:1470,height:970}],['small phone',{width:360,height:740}]]){ const c3=await b.newContext({viewport:vp,screen:vp,hasTouch:true,serviceWorkers:'block'}); await c3.route(u=>u.hostname!=='localhost',r=>r.abort()); const q=await c3.newPage(); q.on('pageerror',e=>errs.push(nm+': '+e.message)); await go(q,'nz','?sim=NZAP&alt=2500&trk=0&gs=100');
    ok(await q.evaluate(()=>{ const r=document.getElementById('sMbz').getBoundingClientRect(); return r.width>50&&r.left>=0&&r.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth+1; }),nm+': MBZ row on screen, no sideways scroll'); await q.screenshot({path:'play/nz_'+nm.replace(' ','_')+'.png'}); await c3.close(); }
  };
  const partStore=async()=>{
  // storage and offline caches kept apart: both apps, one origin, service workers on
  const c=await b.newContext({...PX9,storageState:undefined}); const p1=await page('app',{ctx:c}); await go(p1,'app','?sim=YMMB&alt=1000&trk=0&gs=0'); await p1.evaluate(()=>{ ls.set('goto',{k:'AD',c:'YMMB',n:'X',la:-38,lo:145}); }); await p1.evaluate(()=>navigator.serviceWorker.ready); await p1.waitForTimeout(1500);
  const k1=await p1.evaluate(()=>caches.keys()); const p2=await page('nz',{ctx:c}); await go(p2,'nz','?sim=NZAP&alt=2500&trk=0&gs=0'); await p2.evaluate(()=>navigator.serviceWorker.ready); await p2.waitForTimeout(2500);
  const k2=await p2.evaluate(()=>caches.keys()); console.log(k1,k2); ok(k1.filter(k=>/^radio-au-/.test(k)).every(k=>k2.includes(k)),"the NZ worker keeps the AU app's caches"); ok(k2.some(k=>/^radio-nz-[0-9a-f]{10}$/.test(k)),'and has its own'); ok(await p2.evaluate(()=>GO===null),"the AU app's Go to isn't in the NZ app");
  await c.setOffline(true); await p2.reload(); await p2.waitForFunction(()=>typeof render==='function',null,{timeout:20000}); ok(true,'NZ app starts offline');
  };
  await Promise.all([partNZ().then(partHems),partAU().then(partSizes),partStore()]);
  console.log(errs.concat(fails)); await b.close(); srv.close(); process.exit(errs.length||fails.length?1:0); })().catch(e=>{ console.log('FAILED',e.message,errs); process.exit(1); });
