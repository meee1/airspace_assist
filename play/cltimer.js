// Timers from a checklist (12 Dec 2026, Michael: "I want to be able to start a timer from the checklist. Ie at engine start").
// node play/cltimer.js (app on :8811). Screenshot play/cltimer.png
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.install({time:new Date('2026-12-12T02:00:00Z')});
  await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  const T=()=>p.evaluate(()=>({e:!!TIM.e.t0, f:!!TIM.f.t0, em:timMs('e'), fm:timMs('f')}));
  // a checklist typed in Edit, with timer tags on three items
  await p.locator('#mapCl').click(); await p.locator('#clBody [data-a="new"]').click();
  await p.fill('#clName','Test start'); await p.fill('#clText',['# Start','Area .... Clear','Starter Button .... Press [start engine timer]','Lift off [Start Flight Timer]','Landed [stop flight timer]','Rotor .... Stopped [stop engine timer]'].join('\n'));
  ok(await p.locator('#clBody .vnote',{hasText:'[start engine timer]'}).count()===1,'Edit explains the timer tags');
  await p.locator('#clBody [data-a="save"]').click();
  await p.locator('#clBody li[data-id]',{hasText:'Test start'}).locator('[data-a="run"]').last().click();
  let r=await p.evaluate(()=>({strip:[...document.querySelectorAll('#clBody .cl-tim [data-tk]')].map(b=>b.textContent), items:[...document.querySelectorAll('#clBody li.i')].map(li=>li.textContent)}));
  ok(r.strip.length===2&&/Engine/.test(r.strip[0])&&/Flight/.test(r.strip[1]),`timer buttons in the run view: ${r.strip.join(' | ')}`);
  ok(!r.items.some(t=>/\[/.test(t))&&/starts the engine timer/.test(r.items[1])&&/stops the engine timer/.test(r.items[4]),`tags hidden, shown as notes: ${r.items[1]} / ${r.items[4]}`);
  // tick Area: nothing; tick Starter: engine timer starts
  await p.locator('#clBody li.i').nth(0).click(); r=await T(); ok(!r.e&&!r.f,'Area ticked: no timer');
  await p.locator('#clBody li.i').nth(1).click(); r=await T(); ok(r.e&&!r.f,'Starter Button ticked: engine timer running');
  for(let i=0;i<5;i++) await p.clock.fastForward(1000);
  r=await p.evaluate(()=>document.querySelector('#clBody .cl-tim [data-tk="e"]').textContent); ok(/0:00:0[45]/.test(r)&&/Stop/.test(r),`the button counts while open: "${r}"`);
  // unticking leaves it running
  await p.locator('#clBody li.i').nth(1).click(); r=await T(); ok(r.e,'Starter unticked: engine timer still running');
  await p.locator('#clBody li.i').nth(1).click();
  await p.locator('#clBody li.i').nth(2).click(); r=await T(); ok(r.e&&r.f,'Lift off ticked (tag in other case): flight timer running too');
  await p.screenshot({path:__dirname+'/cltimer.png'});
  await p.locator('#clBody li.i').nth(3).click(); r=await T(); ok(r.e&&!r.f,'Landed ticked: flight timer stopped');
  await p.locator('#clBody li.i').nth(4).click(); r=await T(); ok(!r.e&&r.em>=5000,`Rotor stopped ticked: engine timer stopped at ${Math.round(r.em/1000)} s`);
  // the buttons themselves
  await p.locator('#clBody .cl-tim [data-tk="f"]').click(); r=await T(); ok(r.f,'Flight button: starts');
  await p.locator('#clBody .cl-tim [data-tk="f"]').click(); r=await T(); ok(!r.f,'Flight button again: stops');
  // the map's Timers pop-over agrees
  await p.locator('#clClose').click(); await p.locator('#mapTimers').click();
  r=await p.evaluate(()=>[...document.querySelectorAll('#timPop .tim .tim-go')].map(b=>b.textContent)); ok(r.join()==='Resume,Resume',`Timers pop-over shows both stopped with time: ${r.join(', ')}`);
  // a built-in list: the buttons, no notes
  await p.mouse.click(60,400); await p.locator('#mapCl').click();
  await p.locator('#clBody li[data-id="b206b3-start"] [data-a="run"]').last().click();
  r=await p.evaluate(()=>({strip:document.querySelectorAll('#clBody .cl-tim [data-tk]').length, tm:document.querySelectorAll('#clBody small.tm').length}));
  ok(r.strip===2&&r.tm===0,'built-in Start list: timer buttons, no tags');
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
