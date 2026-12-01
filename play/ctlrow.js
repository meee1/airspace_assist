// Controlled aerodrome row on approach (2 Dec 2026, Michael: "The controlled aerodrome box is not showing on approach to YMMB").
// It followed the nearest aerodrome by score within 10 NM, so from the east (Caribbean Park) and the south (Tyabb) it stayed hidden
// till 4-6 NM. Now: the towered aerodrome you land at (plan / Go to) within 30 NM, else the nearest open tower within 15 NM.
// node play/ctlrow.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-02T03:00:00Z'));   // 2 pm: towers open
  await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=90'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  const row=(brg,d,alt,ad='YMMB')=>p.evaluate(([brg,d,alt,ad])=>{ const a=DATA.ap.find(x=>x.i===ad), [la,lo]=gcDest(a.la,a.lo,brg,d); $('simPos').value=la.toFixed(5)+','+lo.toFixed(5); $('simAlt').value=alt; simApply(); render(); render();
    const c=$('sCtl'); return c.hidden? '' : c.innerText.replace(/\s+/g,' '); },[brg,d,alt,ad]);
  // no plan or Go to: the nearest open tower within 15 NM
  for(const [brg,d,alt] of [[90,8,1500],[90,12,2000],[180,12,1500],[0,8,2000]]){ const t=await row(brg,d,alt); ok(/^YMMB ATIS ?120\.9/.test(t)&&/TWR ?118\.1/.test(t),`${d} NM from YMMB on ${brg}°, no Go to: "${t.slice(0,50)}"`); }
  let t=await row(180,20,2500); ok(t==='',`20 NM south, no Go to: hidden ("${t}")`);
  // Go to YMMB: from 30 NM
  await p.evaluate(()=>setGo(findPoint('YMMB')));
  for(const [brg,d,alt] of [[180,20,2500],[90,25,2500],[300,10,2000]]){ const t=await row(brg,d,alt); ok(/^YMMB ATIS/.test(t),`Go to YMMB, ${d} NM on ${brg}°: "${t.slice(0,40)}"`); }
  t=await row(90,35,2500); ok(!/^YMMB/.test(t),`Go to YMMB, 35 NM: not yet ("${t.slice(0,30)}")`);
  // a plan landing at YMMB (the example YBRS plan lands at YMMB): row for YMMB 20 NM out over the bay
  await p.evaluate(()=>setGo(null)); await p.setInputFiles('#fpFile',__dirname+'/fixtures/ybrs.gpx'); await p.waitForFunction(()=>FP&&FP.pts.length>5);
  t=await row(200,20,2500); ok(/^YMMB ATIS/.test(t),`plan via YMMB, 20 NM: "${t.slice(0,40)}"`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
