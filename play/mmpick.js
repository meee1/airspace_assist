// Press and hold when zoomed out: what's under the finger by screen distance, a pick list when several; the scale bar; narrower
// right-hand map buttons (9 Dec 2026, Michael). node play/mmpick.js (app on :8811). Screenshots play/mmpick_{list,one,scale}.png
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-09T03:00:00Z'));
  await p.goto('http://localhost:8811/index.html?sim=-37.95,145.10&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  const range=n=>p.evaluate(n=>{ MAP.range=n; render(); },n);
  const menu=()=>p.evaluate(()=>({open:!$('mapMenu').hidden, name:$('mmName').textContent, sub:$('mmSub').textContent, pick:$('mmBtns').classList.contains('mm-pick'),
    btns:[...$('mmBtns').children].map(x=>x.textContent), primary:($('mmBtns').querySelector('.primary')||{}).textContent||'', fq:$('mmFq').textContent}));
  // 80 NM: a spot with two or more aerodromes within the finger's reach
  await range(80);
  const spot=await p.evaluate(()=>{ const H=MAP.hits.filter(h=>h.p.k==='AD'&&h.x>40&&h.x<MAP.W-90&&h.y>260&&h.y<MAP.H-80);
    for(const h of H){ const n=H.filter(o=>Math.hypot(o.x-h.x,o.y-h.y)<=18); if(n.length>=3) return {x:h.x,y:h.y,codes:n.map(o=>o.p.c)}; } return null; });
  ok(!!spot,`a crowded spot at 80 NM: ${spot&&spot.codes.join(', ')}`);
  await p.evaluate(s=>mapMenu(s.x,s.y),spot); let m=await menu();
  ok(m.open&&m.pick&&/places here/.test(m.name)&&m.btns.length>=3&&/This map point/.test(m.btns[m.btns.length-1]),`pick list: ${m.name} · ${m.btns.join(' | ')}`);
  ok(spot.codes.every(c=>m.btns.some(t=>t.startsWith(c))),`every aerodrome under the finger is listed`);
  await p.screenshot({path:__dirname+'/mmpick_list.png'});
  // choose the second: the menu is about it (name, frequencies, Go to as the main button)
  const c2=m.btns[1].split(' ')[0]; await p.locator('#mmBtns .btn').nth(1).click(); m=await menu();
  ok(!m.pick&&m.name.startsWith(c2)&&m.primary==='Go to '+c2&&m.fq.includes(c2),`picked ${c2}: "${m.name}", main button "${m.primary}", frequencies for ${c2}`);
  await p.screenshot({path:__dirname+'/mmpick_one.png'});
  await p.locator('#mmBtns .btn.primary').click(); r=await p.evaluate(()=>({go:GO&&GO.c, pin:st.pin})); ok(r.go===c2,`Go to ${r.go}`);
  // This map point: the plain point menu
  await p.evaluate(s=>mapMenu(s.x,s.y),spot); await p.locator('#mmBtns .btn',{hasText:'This map point'}).click(); m=await menu();
  ok(!m.pick&&m.primary==='Go to this point',`This map point -> "${m.primary}"`);
  await p.evaluate(()=>mapMenuClose());
  // 10 NM on Moorabbin: one thing under the finger -> straight to its menu
  await range(10); const one=await p.evaluate(()=>{ const h=MAP.hits.find(h=>h.p.c==='YMMB'); mapMenu(h.x+6,h.y+5); return true; }); m=await menu();
  ok(!m.pick&&m.name.startsWith('YMMB')&&m.primary==='Go to YMMB',`10 NM, 8 px off YMMB: "${m.name}" (${m.primary})`);
  await p.evaluate(()=>mapMenuClose());
  // empty map: the point menu as before
  const empty=await p.evaluate(()=>{ for(let y=300;y<MAP.H-100;y+=20) for(let x=40;x<MAP.W-90;x+=20) if(!MAP.hits.some(h=>Math.hypot(h.x-x,h.y-y)<40)){ mapMenu(x,y); return [x,y]; } return null; }); m=await menu();
  ok(empty&&!m.pick&&m.primary==='Go to this point',`empty spot: "${m.primary}"`); await p.evaluate(()=>mapMenuClose());
  // scale bar at each range: a round number of NM, its length = NM x the map scale, 12-130 px
  for(const n of [2.5,10,40,80,320]){ await range(n); const s=await p.evaluate(()=>({...MAP.scale, sc:MAP.sc}));
    ok(s.nm&&Math.abs(s.px-s.nm*s.sc)<0.01&&s.px>=12&&s.px<=130,`${n} NM range: scale bar ${s.nm} NM = ${s.px.toFixed(0)} px`); }
  await range(10); await p.screenshot({path:__dirname+'/mmpick_scale.png'});
  const px=await p.evaluate(()=>{ const sb=MAP.scale, r=$('map').getBoundingClientRect(); return {nm:sb.nm, px:sb.px, y:Math.round(r.bottom-24)}; });
  // the right-hand buttons: 52 px wide, labels inside
  const w=await p.evaluate(()=>[...document.querySelectorAll('#mapSec .mapctl .btn, #mapRng')].filter(e=>e.offsetParent).map(e=>[e.id,Math.round(e.getBoundingClientRect().width),e.querySelector('.il')? e.querySelector('.il').scrollWidth<=e.querySelector('.il').clientWidth+1 : true]));
  ok(w.length>5&&w.every(x=>x[1]<=52),`right-hand buttons ${w.map(x=>x[0]+' '+x[1]).join(', ')}`);
  ok(w.every(x=>x[2]),`labels fit: ${w.filter(x=>!x[2]).map(x=>x[0]).join(', ')||'all'}`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
