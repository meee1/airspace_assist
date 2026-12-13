// A timer shown in a checklist (13 Dec 2026, Michael: "34. TOT .... Check Within Limits [start engine timer]" and show the timer at
// "# One Minute After Starter Release"). node play/cltimshow.js (app on :8811). Screenshot play/cltimshow.png
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'}]}]}});
  await ctx.addInitScript(()=>{ window.__vib=[]; navigator.vibrate=p=>{ window.__vib.push(p); return true; }; });
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.install({time:new Date('2026-12-13T02:00:00Z')});
  await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  // Michael's Start list with his two tags (a copy of the built-in one, edited as he would)
  await p.evaluate(()=>{ const c=CL.find(x=>x.id==='b206b3-start'); c.items=c.items.map(t=>t.startsWith('34. ')? t+' [start engine timer]' : t==='# One Minute After Starter Release'? t+' [show engine timer 1:00]' : t); clStore(); });
  await p.locator('#mapCl').click(); await p.locator('#clBody li[data-id="b206b3-start"] [data-a="run"]').last().click();
  const tv=()=>p.evaluate(()=>{ const h=[...document.querySelectorAll('#clBody li.h')].find(l=>/One Minute/.test(l.textContent)); const e=h&&h.querySelector('.cl-tv'); return {head:h&&h.firstChild.textContent, tv:e&&e.textContent, cls:e&&e.className, vib:window.__vib.length}; });
  let r=await tv(); ok(r.head==='One Minute After Starter Release'&&/not started/.test(r.tv)&&/off/.test(r.cls),`heading without the tag, timer not started: "${r.head}" · ${r.tv}`);
  const k34=await p.evaluate(()=>clItems(CL.find(x=>x.id==='b206b3-start')).findIndex(x=>/^34\./.test(x.c||'')));
  await p.locator(`#clBody li.i[data-k="${k34}"]`).click(); ok(await p.evaluate(()=>!!TIM.e.t0),'item 34 ticked: engine timer started');
  for(let i=0;i<20;i++) await p.clock.fastForward(1000);
  r=await tv(); ok(/0:20 of 1:00/.test(r.tv)&&/wait/.test(r.cls)&&r.vib===0,`20 s on: ${r.tv}`);
  await p.evaluate(()=>[...document.querySelectorAll("#clBody li.h")].find(l=>/One Minute/.test(l.textContent)).scrollIntoView({block:"center"})); await p.screenshot({path:__dirname+'/cltimshow.png'});
  for(let i=0;i<41;i++) await p.clock.fastForward(1000);
  r=await tv(); ok(/1:0[0-3] · 1:00 reached ✓/.test(r.tv)&&/due/.test(r.cls)&&r.vib===1,`61 s on: ${r.tv} (buzzed ${r.vib}×)`);
  for(let i=0;i<5;i++) await p.clock.fastForward(1000); r=await tv(); ok(r.vib===1,'buzzes only once');
  // hands-free reads the heading without the tag; an item can show a timer too, without a target
  r=await p.evaluate(()=>{ const c={id:'x',items:['Hover check .... Done [show flight timer]','Lift off [start flight timer] [show flight timer]']}; const it=clItems(c); return {a:it[0], b:it[1]}; });
  ok(r.a.c==='Hover check'&&r.a.tv.k==='f'&&r.a.tv.tg==null&&r.b.c==='Lift off'&&r.b.tm&&r.b.tm.on&&r.b.tv,'item tags: show alone, and start + show together');
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
