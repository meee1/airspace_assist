// Next CTAF when leaving every aerodrome's 10 NM, and the frequency flash in the compact bar (8 Dec 2026, Michael's screenshot:
// 9 NM south-west of Modewarre heading 200° at 1,200 ft, "no change ahead" though the tile will go to AREA; "the flashing on
// frequency change doesn't work" with the compact bar on). node play/nxfar.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'},{name:'rc_cbar',value:'{"on":true}'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-08T03:00:00Z'));
  await p.goto('http://localhost:8811/index.html?sim=YMOD&alt=1200&trk=200&gs=100'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  const at=(brg,nm,trk)=>p.evaluate(([brg,nm,trk])=>{ const a=DATA.ap.find(x=>x.i==='YMOD'), q=gcDest(a.la,a.lo,brg,nm);
    $('simPos').value=q[0].toFixed(5)+','+q[1].toFixed(5); $('simTrk').value=trk; simApply(); render(); render();
    return {ctaf:$('sCtafLbl').textContent+' '+$('sCtaf').textContent, nx:$('sCtafNx').textContent, area:$('sArea').textContent, cell:document.querySelector('#cbar .cbc[data-cb="ctaf"]').textContent}; },[brg,nm,trk]);
  let r=await at(209,9,200); console.log(JSON.stringify(r));
  ok(/^CTAF /.test(r.ctaf),`9 NM SW of YMOD, heading 200: tile ${r.ctaf}`);
  ok(/^next (AREA )?(\d{3}\.\d+) in [\d.]+ NM/.test(r.nx)&&!/no change/.test(r.nx),`next: "${r.nx}"`);
  const m=/next (?:AREA )?(\d{3}\.\d+)/.exec(r.nx);
  // fly on past 10 NM: the tile reads what "next" said, and the compact bar's CTAF cell flashes
  r=await at(209,11.5,200); console.log(JSON.stringify(r)); await p.waitForTimeout(100);
  ok(m&&r.ctaf.includes(m[1]),`past 10 NM the tile reads ${r.ctaf} (next said ${m&&m[1]})`);
  const fl=await p.evaluate(()=>({cell:document.querySelector('#cbar .cbc[data-cb="ctaf"]').classList.contains('fqflash'), anim:getComputedStyle(document.querySelector('#cbar .cbc[data-cb="ctaf"]')).animationName}));
  ok(fl.cell&&fl.anim==='fqflash',`compact bar CTAF cell flashes (${JSON.stringify(fl)})`);
  // heading back towards YMOD: next is Modewarre's 119.0 again
  r=await at(209,11.5,29); ok(/119\.0/.test(r.nx),`heading back: "${r.nx}"`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
