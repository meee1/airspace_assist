// "next" frequencies while stopped (7 Dec 2026, Michael: "Show it even when stopped. That way I can change the heading and validate
// the next value"): no plan, 0 kt, the path is your heading. node play/nxstop.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-07T02:30:00Z'));
  const go=async(pos,alt,trk,gs)=>{ await p.goto(`http://localhost:8811/index.html?sim=${pos}&alt=${alt}&trk=${trk}&gs=${gs}`); await p.waitForFunction(()=>typeof render==='function'&&st.pos); };
  const steer=(trk,gs)=>p.evaluate(([t,g])=>{ $('simTrk').value=t; if(g!=null) $('simGs').value=g; simApply(); render(); render();
    return {nx:$('sCtafNx').textContent, ax:$('sAreaNx').textContent, cls:!$('sNxCls').hidden&&$('sNxCls').textContent.replace(/\s+/g,' '), gs:st.gs}; },[trk,gs]);
  // off Point Nepean, stopped: west -> Barwon Heads, east -> Tyabb (as in Michael's 5 Dec screenshot, but at 0 kt)
  await go('-38.315,144.69',1380,263,0);
  let r=await steer(263); ok(r.gs===0&&/next 119\.0 in [\d.]+ NM · YBRS/.test(r.nx),`stopped, heading 263°M: "${r.nx}"`);
  r=await steer(69); ok(/next (AREA [\d.]+ in [\d.]+ NM · .* · then )?128\.0 (in [\d.]+ NM · YTYA|YTYA in [\d.]+)/.test(r.nx),`stopped, turned to 069°M: "${r.nx}"`);
  // nothing ahead: the Tasman Sea east of Tasmania, facing east
  await go('-42.0,149.8',1500,90,0); r=await steer(90);
  ok(r.nx==='no change ahead',`Tasman Sea east of Tasmania facing east: CTAF "${r.nx}", AREA "${r.ax}"`);
  // NEXT CLASS only when moving (or on a plan): facing the class C steps north of Moorabbin at 3,000 ft
  await go('-38.05,145.10',3000,0,0); r=await steer(0);
  ok(!r.cls,`stopped facing the class C steps: no NEXT CLASS alert (${r.cls||'none'}); next "${r.nx}"`);
  r=await steer(0,90); ok(!!r.cls,`moving at 90 kt the same way: "${(r.cls||'').slice(0,60)}"`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
