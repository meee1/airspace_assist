// Elevation map layer (9 Dec 2026, Michael: "Add a terrain mode that just shows elevation, no altitude filtering, as a map layer").
// node play/elev.js (app on :8811). Screenshots play/elev_{on,both}.png
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'},{name:'rc_mapTer',value:'false'},{name:'rc_mapCtaf',value:'false'},{name:'rc_mapCharts',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
  // the Victorian Alps (Mt Buller), 20 NM
  await p.goto('http://localhost:8811/index.html?sim=-37.15,146.44&alt=3000&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos&&TER.ok);
  await p.evaluate(()=>{ MAP.range=20; render(); });
  const pix=()=>p.evaluate(()=>{ const c=$('map'), g=c.getContext('2d'), d=g.getImageData(0,Math.round(c.height*0.35),c.width,Math.round(c.height*0.3)).data; let h=0, col=0; for(let i=0;i<d.length;i+=16){ h=(h*31+d[i]+d[i+1]*7+d[i+2]*13)>>>0; if(Math.abs(d[i]-d[i+1])>25||Math.abs(d[i+1]-d[i+2])>25) col++; } return {h,col}; });
  const settle=async()=>{ for(let i=0;i<40;i++){ const n=await p.evaluate(()=>{ render(); return TER.busy.size; }); if(!n) break; await p.waitForTimeout(250); } await p.evaluate(()=>render()); };
  await settle(); const off=await pix();
  // the Elev button in the Layers grid
  await p.locator('#mapLayers').click(); await p.locator('#mapElev').click(); await p.mouse.click(60,500); await settle();
  let r=await p.evaluate(()=>({on:MAP.elev, pressed:$('mapElev').getAttribute('aria-pressed'), np:ELC.np, leg:!$('terRbLeg').hidden}));
  ok(r.on&&r.pressed==='true'&&r.leg,`Elev on (button pressed, height legend shown)`);
  const on=await pix(); ok(on.col>off.col+1000,`coloured terrain drawn (${off.col} -> ${on.col} coloured samples)`);
  await p.screenshot({path:__dirname+'/elev_on.png'});
  // altitude makes no difference: same picture, no repaint
  const np0=await p.evaluate(()=>ELC.np);
  for(const a of [500,9000]){ await p.evaluate(a=>{ $('simAlt').value=a; simApply(); render(); },a); await p.waitForTimeout(400); }
  const cvh=c=>p.evaluate(c=>{ const v=(c==='TRC'?TRC:ELC).cv, d=v.getContext('2d').getImageData(0,0,v.width,v.height).data; let h=0, n=0; for(let i=0;i<d.length;i+=4){ h=(h*31+d[i]+d[i+1]*7+d[i+2]*13+d[i+3]*3)>>>0; if(d[i+3]) n++; } return {h,n}; },c);
  const np1=await p.evaluate(()=>ELC.np);
  ok(np1===np0,`altitude 500 then 9,000 ft: the elevation picture isn't redrawn (repaints ${np1-np0})`);
  // with Terrain on as well: Terrain only adds its warnings (red/orange hatches) on top; at 9,000 ft there are none
  await p.evaluate(()=>{ $('mapTer').click(); }); await settle();
  const tr=await cvh('TRC'); ok(tr.n===0,`Terrain on too at 9,000 ft: Terrain draws nothing over the elevation (${tr.n} px; it draws only warnings)`);
  await p.evaluate(()=>{ $('simAlt').value=4000; simApply(); render(); }); await settle();
  const tw=await cvh('TRC'); ok(tw.n>0,`at 4,000 ft Terrain's warnings appear over the elevation (${tw.n} px)`);
  await p.screenshot({path:__dirname+'/elev_both.png'});
  // kept after a reload
  await p.reload(); await p.waitForFunction(()=>typeof render==='function'&&st.pos); r=await p.evaluate(()=>MAP.elev); ok(r===true,'kept after a reload');
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
