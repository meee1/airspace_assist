// Next frequencies into a control zone (15 Dec 2026, Michael's screenshot 4 NM NNE of Barwon Heads, facing the Avalon zone:
// "Why is next ctaf not Avalon approach?"). node play/nxzone.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const run=async(time,setup)=>{ const ctx=await b.newContext({...PX9}); const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date(time));
    await p.goto('http://localhost:8811/index.html?sim=-38.194,144.456&alt=170&trk=344&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    if(setup) await p.evaluate(setup);
    const r=await p.evaluate(()=>{ render(); render(); return {ctaf:$('sCtafNx').textContent, area:$('sAreaNx').textContent}; }); await ctx.close(); return r; };
  // 0838Z = 7:38 pm: Avalon tower open (0700-2300 local)
  let r=await run('2026-12-15T08:38:00Z'); console.log('   ',JSON.stringify(r));
  ok(/^next APP 133\.55 in 1\.5 NM · Avalon App/.test(r.ctaf)&&/next ATC 133\.55 in 1\.5 NM · Avalon App/.test(r.area),'tower open, passing through: both lines Avalon App 133.55 where the zone starts');
  // 1230Z = 11:30 pm: tower closed, the zone reverts (Avalon is an ordinary CTAF aerodrome)
  r=await run('2026-12-15T12:30:00Z'); console.log('   ',JSON.stringify(r));
  ok(/next 120\.1 in [\d.]+ NM · YMAV/.test(r.ctaf)&&!/Avalon App|Twr/.test(r.ctaf),'tower closed: next CTAF 120.1 YMAV');
  // landing at Avalon (Go to it): the tower
  r=await run('2026-12-15T08:38:00Z',()=>{ const a=DATA.ap.find(x=>x.i==='YMAV'); setGo({k:'AD',c:'YMAV',n:a.n,la:a.la,lo:a.lo}); }); console.log('   ',JSON.stringify(r));
  ok(/^next TWR 120\.1 in 1\.5 NM · Avalon Twr/.test(r.ctaf),'Go to Avalon (landing): next TWR 120.1');
  // with a plan to Tyabb and stopped: the lines follow the plan, east across the bay, not the way you face
  r=await run('2026-12-15T08:38:00Z',()=>{ const A=c=>{ const a=DATA.ap.find(x=>x.i===c); return {c, n:a.n, la:a.la, lo:a.lo}; }; fpSet({name:'t',i:1,pts:[A('YBRS'),A('YTYA')]}); }); console.log('   ',JSON.stringify(r));
  ok(!/Avalon/.test(r.ctaf+r.area),'plan to Tyabb, stopped: follows the plan (no Avalon)');
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
