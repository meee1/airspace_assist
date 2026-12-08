// "Next" frequencies follow where you're actually flying (5 Dec 2026, Michael's screenshot: heading 275° off Point Nepean with a
// direct-to point 25 NM east, "next 128.0 · YTYA", why not 119.0?). The path ahead was the plan / direct-to line even when you were
// flying away from it; now more than 90° off the bearing to its first point (at 20 kt+) it's your track. node play/nxaway.js (:8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-05T02:30:00Z'));
  await p.goto('http://localhost:8811/index.html?sim=-38.315,144.69&alt=1380&trk=263&gs=90'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  await p.setInputFiles('#fpFile',__dirname+'/fixtures/ybrs.gpx'); await p.waitForFunction(()=>FP&&FP.pts.length>5);
  const steer=t=>p.evaluate(t=>{ $('simTrk').value=t; simApply(); render(); render(); return {trk:Math.round(st.trk), nx:$('sCtafNx').textContent}; },t);
  const toward=()=>p.evaluate(()=>{ const t=nxTgt(); return Math.round(distBrg(st.pos[0],st.pos[1],t[0],t[1])[1]-variation(st.pos[0],st.pos[1])); });
  // direct-to a point 25 NM east (as in the screenshot)
  await p.evaluate(()=>{ setGo({k:'USR',c:"38°14.83'S 145°15.05'E",n:'',la:-38.2472,lo:145.2508}); });
  let r=await steer(263); ok(/119\.0 in [\d.]+ NM · YBRS/.test(r.nx),`direct-to east, heading west (${r.trk}°T): "${r.nx}"`);
  r=await steer(await toward()); ok(/128\.0 (in [\d.]+ NM · YTYA|YTYA in [\d.]+)/.test(r.nx),`turned towards the point (${r.trk}°T): "${r.nx}"`);
  r=await steer(await toward()+80); ok(/128\.0 (in [\d.]+ NM · YTYA|YTYA in [\d.]+)/.test(r.nx),`80° off the point still follows it: "${r.nx}"`);
  // the plan itself (no direct-to): active point east of you, flying west -> your track
  await p.evaluate(()=>{ fpResume(); const k=FP.pts.findIndex(q=>q.c==='YTYA'); fpPick(k); });
  r=await steer(263); ok(/119\.0 in [\d.]+ NM · YBRS/.test(r.nx),`plan, active YTYA behind you, heading west: "${r.nx}"`);
  r=await steer(await toward()); ok(/128\.0|YTYA/.test(r.nx),`plan, heading to YTYA: "${r.nx}"`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
