// Flight timer air switch (8 Dec 2026, Michael: "Add optional air-switch mode for the flight timer"). node play/airsw.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.install({time:new Date('2026-12-08T02:00:00Z')});
  await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  const secs=async n=>{ for(let i=0;i<n;i++) await p.clock.fastForward(1000); };   // one second at a time, so the 1 s tick runs each second
  const S=()=>p.evaluate(()=>({run:!!TIM.f.t0, ms:timMs('f'), auto:TIM.auto, spd:TIM.spd, go:document.querySelector('#timPop .tim[data-k="f"] .tim-go').textContent}));
  const gs=v=>p.evaluate(v=>{ $('simGs').value=v; simApply(); },v);
  await p.locator('#mapTimers').click(); await p.locator('#timAuto').check(); let r=await S();
  ok(r.auto&&r.spd===30&&!r.run,`air switch on, 30 kt; not running at 0 kt`);
  await secs(10); r=await S(); ok(!r.run&&r.ms===0,`10 s at 0 kt: still off (${r.ms} ms)`);
  await gs(90); await secs(2); r=await S(); ok(!r.run,'90 kt for 2 s: not yet (needs 3 s)');
  await secs(2); r=await S(); ok(r.run,`90 kt for 4 s: running (button "${r.go}")`);
  await secs(60); await gs(0); await secs(15); r=await S(); ok(r.run,`slowed to 0 kt, 15 s later: still running (20 s grace)`);
  await secs(7); r=await S(); const paused=r.ms; ok(!r.run&&paused>=75e3&&paused<=85e3,`22 s below: paused at ${Math.round(paused/1000)} s`);
  await secs(30); r=await S(); ok(!r.run&&r.ms===paused,`stays paused while stopped (${Math.round(r.ms/1000)} s)`);
  // a hand Start while slow holds until the next crossing (it isn't paused again by the air switch while still slow)
  await p.locator('#timPop .tim[data-k="f"] .tim-go').click(); await secs(30); r=await S(); ok(r.run,'hand Start at 0 kt: still running 30 s later');
  await gs(90); await secs(5); await gs(0); await secs(22); r=await S(); ok(!r.run,'after the next crossing (up and down again) the air switch pauses it');
  // the speed setting and the switch are kept
  await p.fill('#timSpd','45'); await p.locator('#timSpd').dispatchEvent('change'); await p.reload(); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  r=await S(); ok(r.auto&&r.spd===45,`kept after a reload: air switch ${r.auto}, ${r.spd} kt`);
  await p.locator('#mapTimers').click(); await p.screenshot({path:__dirname+'/airsw.png'});
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
