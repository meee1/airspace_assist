// Darling Harbour airspace (5 Dec 2026, Michael: "Commit and fix"): SYDNEY CTA C01B (C 500-1000) and R407A SYDNEY (SFC-500,
// helicopters & seaplanes) are two DAH points "then along SY Darling Harbour"; the shoreline is traced from OpenStreetMap
// (tools/shore.py). node play/darling.js (app on :8811). Writes play/darling_map.png (map over the Sydney VTC).
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'},{name:'rc_mapRange',value:'2.5'},{name:'rc_mapUp',value:'"north"'},{name:'rc_mapCharts',value:'true'},{name:'rc_mapTer',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  const at=async(pos,alt)=>{ await p.goto(`http://localhost:8811/index.html?sim=${pos}&alt=${alt}&trk=000&gs=0`); await p.waitForFunction(()=>typeof render==='function'&&st.pos); await p.waitForTimeout(400);
    return p.evaluate(()=>{ render(); return {cls:$('sCls').textContent, sua:$('sInSua').hidden?'':$('sInSua').innerText.replace(/\s+/g,' '), stack:$('stack').innerText.replace(/\s+/g,' ')}; }); };
  // Cockle Bay (inside), Johnstons Bay (inside), Pyrmont (land between them: outside), the harbour east of Millers Point (outside)
  const inside=[['-33.8700,151.2005','Cockle Bay'],['-33.8640,151.1840','Johnstons Bay']], outside=[['-33.8690,151.1945','Pyrmont (land)'],['-33.8560,151.2080','harbour E of Millers Point']];
  for(const [pos,n] of inside){ let r=await at(pos,300); ok(/R407A/.test(r.sua)&&/shoreline: OpenStreetMap/i.test(r.stack),`${n} 300 ft: IN "${r.sua.slice(0,60)}", source shown`);
    // 700 ft: class C. The Sydney control zone (C, SFC-1,500) covers Darling Harbour too and wins, so the card shows the zone;
    // C01B is there underneath it
    r=await at(pos,700); const c01=await p.evaluate(([la,lo])=>aspAt(la,lo).some(x=>x.n==='SYDNEY CTA C01B'),pos.split(',').map(Number));
    ok(r.cls==='C'&&c01,`${n} 700 ft: class ${r.cls}, SYDNEY CTA C01B contains the point`); }
  for(const [pos,n] of outside){ const r=await at(pos,300); ok(!/R407A/.test(r.sua),`${n} 300 ft: not in R407A ("${r.sua.slice(0,40)}")`); }
  // map menu lists it with the source
  let r=await p.evaluate(()=>{ const inv=MAP.inv; MAP.inv=()=>[-33.8700,151.2005]; try{ mapMenu(100,100); }finally{ MAP.inv=inv; } const t=$('mapMenu').innerText; $('mapMenu').hidden=true; return t; });
  ok(/R407A SYDNEY/.test(r)&&/shoreline: OpenStreetMap/i.test(r),'map menu over Cockle Bay: R407A with "shoreline: OpenStreetMap"');
  await p.goto('http://localhost:8811/index.html?sim=-33.8640,151.1900&alt=300&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos); await p.waitForTimeout(3000);
  await p.evaluate(()=>render()); await p.waitForTimeout(800); const m=await p.$('#map'); await m.scrollIntoViewIfNeeded(); await m.screenshot({path:__dirname+'/darling_map.png'});
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
