// The line to the card's aerodrome says what it is (5 Dec 2026, Michael: "Label the selected aerodrome line as Selected to
// prevent confusion", after taking the tapped aerodrome for the Go to): SELECTED (tapped / pinned), PLAN (the flight plan's
// aerodrome), NEAREST (automatic). node play/sellab.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'},{name:'rc_mapRange',value:'20'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8811/index.html?sim=-38.15,145.05&alt=1500&trk=090&gs=90'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  await p.evaluate(()=>{ const o=CanvasRenderingContext2D.prototype.fillText; window.__tx=[]; CanvasRenderingContext2D.prototype.fillText=function(t,...a){ if(this.canvas.id==='map') window.__tx.push(String(t)); return o.call(this,t,...a); }; });
  const box=()=>p.evaluate(()=>{ __tx=[]; render(); return __tx.find(t=>/^(SELECTED|PLAN|NEAREST) \d{3}°\/\d+NM$/.test(t))||''; });
  let t=await box(); ok(/^NEAREST /.test(t),`automatic: "${t}"`);
  await p.evaluate(()=>{ st.pin='YLIL'; }); t=await box(); ok(/^SELECTED /.test(t),`tapped Lilydale: "${t}"`);
  await p.evaluate(()=>{ st.pin=null; }); await p.setInputFiles('#fpFile',__dirname+'/fixtures/ybrs.gpx'); await p.waitForFunction(()=>FP&&FP.pts.length>5);
  await p.evaluate(()=>{ const k=FP.pts.findIndex(q=>q.c==='YTYA'); fpPick(k); }); t=await box(); ok(/^(PLAN|NEAREST) /.test(t),`with the plan: "${t}"`);
  const m=await p.$('#map'); await m.scrollIntoViewIfNeeded(); await p.evaluate(()=>{ st.pin='YLIL'; render(); }); await m.screenshot({path:__dirname+'/sellab.png'});
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
