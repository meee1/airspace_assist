// Newcastle-Williamtown VTC inset (the Taree coast, bottom right of the sheet) was fitted 21 NM south, at Forster (14 Dec 2026,
// Michael's screenshot: "These maps don't line up"). node play/nclinset.js (app on :8811). Screenshot play/nclinset.png
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'},{name:'rc_mapCharts',value:'true'},{name:'rc_chartSel',value:JSON.stringify(['NEWCASTLE-VNC','NEWCASTLE-WILLIAMTOWN-VTC'])},{name:'rc_chartKnown',value:'[]'},{name:'rc_mapTer',value:'false'},{name:'rc_mapCtaf',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8811/index.html?sim=-31.93,152.62&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos&&CH.idx.length);
  // the panel puts Camden Haven and Old Bar on their printed aerodrome symbols (PDF pt, read from the sheet)
  const r=await p.evaluate(()=>{ const pan=CHART_SHEETS.find(s=>s.sheet==='NEWCASTLE-WILLIAMTOWN-VTC').panels.find(q=>q.id==='NEWCASTLE-WILLIAMTOWN-VTC-1');
    const ad=i=>DATA.ap.find(a=>a.i===i); return {ycmh:chartPt(pan,ad('YCMH').la,ad('YCMH').lo), yobr:chartPt(pan,ad('YOBR').la,ad('YOBR').lo), yfst:chartPt(pan,ad('YFST').la,ad('YFST').lo), has:sheetHas('NEWCASTLE-WILLIAMTOWN-VTC',-31.87,152.69)}; });
  const d=(q,s)=>Math.hypot(q[0]-s[0],q[1]-s[1]);
  ok(d(r.ycmh,[1101.1,2291.2])<1,`Camden Haven on its symbol (${d(r.ycmh,[1101.1,2291.2]).toFixed(1)} pt, 1 pt = 88 m)`);
  ok(d(r.yobr,[937.5,2668.5])<1,`Old Bar on its symbol (${d(r.yobr,[937.5,2668.5]).toFixed(1)} pt)`);
  ok(r.yfst[1]>2712+150,`Forster is well outside the inset now (y ${Math.round(r.yfst[1])}; the inset ends at 2712)`);
  ok(r.has,'the VTC (inset) covers Harrington');
  await p.evaluate(()=>{ MAP.range=10; render(); }); for(let i=0;i<30;i++){ await p.waitForTimeout(400); const busy=await p.evaluate(()=>{ render(); return [...CH.imgs.values()].includes('loading'); }); if(!busy&&i>3) break; }
  await p.waitForTimeout(800); await p.evaluate(()=>render()); await p.screenshot({path:__dirname+'/nclinset.png'});
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
