// Range circle shows when turned on (1 Dec 2026, Michael: "When I turn on range, it doesn't show"): it was drawn at your whole
// range (100+ NM) off a 10-20 NM map. Now turning it on zooms out to fit; with no fuel set, Set fuel now turns it on; when it's
// off the map (zoomed back in) or at the reserve, a note by your aircraft says so. node play/rangeon.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  for(const fs of [false,true]){
    const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:String(fs)},{name:'rc_mapRange',value:'10'}]}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8811/index.html?sim=YBRS&alt=1500&trk=045&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    // the texts drawn on the map (fillText spy)
    await p.evaluate(()=>{ const o=CanvasRenderingContext2D.prototype.fillText; window.__tx=[]; CanvasRenderingContext2D.prototype.fillText=function(t,...a){ if(this.canvas.id==='map') window.__tx.push(String(t)); return o.call(this,t,...a); }; });
    const txt=()=>p.evaluate(()=>{ __tx=[]; render(); return __tx.filter(t=>/RANGE|OUT & BACK/.test(t)); });
    let r=await p.evaluate(()=>{ $('mapRange').click(); return {dlg:$('fuDlg').open, on:ls.get('rangeRing',false)}; });
    ok(r.dlg&&!r.on,`${fs?'full screen':'classic'}: Range with no fuel opens the fuel timer, not on yet`);
    await p.fill('#fuFob','200'); await p.fill('#fuBurn','90'); await p.evaluate(()=>$('fuSet').click()); await p.evaluate(()=>$('fuDlg').close());
    r=await p.evaluate(()=>({on:ls.get('rangeRing',false), pressed:$('mapRange').getAttribute('aria-pressed'), range:MAP.range, nm:fuState().rangeNM}));
    let t=await txt();
    ok(r.on&&r.pressed==='true'&&r.range>=r.nm&&t.some(x=>/^RANGE \d+ NM · .* to reserve/.test(x))&&t.some(x=>/^OUT & BACK/.test(x)),`Set fuel now turns it on and zooms out to ${r.range} NM for a ${Math.round(r.nm)} NM range: ${JSON.stringify(t)}`);
    await p.evaluate(()=>{ MAP.range=10; }); t=await txt();
    ok(t.length===1&&/RANGE \d+ NM · off the map, zoom out/.test(t[0]),`zoomed back to 10 NM: "${t[0]}"`);
    r=await p.evaluate(()=>{ $('mapRange').click(); const off=ls.get('rangeRing'); MAP.range=10; $('mapRange').click(); return {off, on:ls.get('rangeRing'), range:MAP.range, nm:fuState().rangeNM}; });
    ok(r.off===false&&r.on===true&&r.range>=r.nm,`off and on again (fuel set): on straight away, zoomed out to ${r.range} NM`);
    await p.evaluate(()=>{ FUEL.fob=20; fuSave&&fuSave(); }); t=await txt();
    ok(t.length===1&&/at or below your reserve/.test(t[0]),`20 L left: "${t[0]}"`);
    await p.screenshot({path:__dirname+`/rangeon_${fs?'fs':'classic'}.png`}); await ctx.close(); }
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
