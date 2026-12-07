// Flight and engine timers from the map (7 Dec 2026, Michael: "add a timer that can be manually started and stopped. There should
// be 2 timers, one for flight time, one for engine time. Accessed from the map via a pop over box like the layers selection").
// node play/timers.js (app on :8811). Phone full screen, phone classic, tablet; screenshots play/timers_*.png.
const {chromium}=require('playwright'); const {PX9,TAB}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  for(const [name,dev,fs] of [['phone',PX9,true],['phone_classic',PX9,false],['tablet',TAB,true]]){
    const ctx=await b.newContext({...dev,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:String(fs)}]}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.install({time:new Date('2026-12-07T02:00:00Z')});
    await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    const S=()=>p.evaluate(()=>{ const pop=$('timPop'), r=pop.getBoundingClientRect(), row=k=>pop.querySelector(`.tim[data-k="${k}"]`);
      return {open:!pop.hidden, inView:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight, f:row('f').querySelector('.tim-v').textContent, e:row('e').querySelector('.tim-v').textContent,
        fGo:row('f').querySelector('.tim-go').textContent, fRun:row('f').classList.contains('run'), fS:row('f').querySelector('.tim-s').textContent, lbl:$('mapTimers').innerText.trim()}; });
    const btn=p.locator('#mapTimers'); await btn.scrollIntoViewIfNeeded(); ok(await btn.isVisible(),`${name}: Timers button visible`);
    await btn.click(); let r=await S(); ok(r.open&&r.inView&&r.f==='0:00:00'&&r.fGo==='Start',`${name}: pop-over open on screen, flight ${r.f}, "${r.fGo}"`);
    await p.locator('#timPop .tim[data-k="f"] .tim-go').click(); await p.clock.fastForward(83*60e3+7e3); await p.waitForTimeout(100);
    await p.evaluate(()=>timUI()); r=await S(); ok(r.fRun&&r.f==='1:23:07'&&r.fGo==='Stop'&&/started 0200Z/.test(r.fS),`${name}: started, 1 h 23 min 7 s later: ${r.f} (${r.fS}), button "${r.fGo}"`);
    await p.locator('#timPop .tim[data-k="e"] .tim-go').click(); await p.clock.fastForward(5*60e3); r=await S(); ok(r.e==='0:05:00'&&r.f==='1:28:07',`${name}: engine started too: engine ${r.e}, flight ${r.f}`);
    await p.screenshot({path:__dirname+`/timers_${name}.png`});
    // closes on a tap elsewhere; the button shows the running flight time
    { const pt=await p.evaluate(()=>{ const r=$('timPop').getBoundingClientRect(), m=$('map').getBoundingClientRect(); for(const [x,y] of [[m.left+20,m.top+20],[m.left+20,m.bottom-20],[m.right-120,m.top+20]]) if(!(x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom)&&y>=0&&y<innerHeight) return [x,y]; return [5,5]; }); await p.mouse.click(pt[0],pt[1]); }   // a point on the map outside the pop-over r=await S(); ok(!r.open&&/1:28/.test(r.lbl),`${name}: tap on the map closes it; button "${r.lbl}"`);
    // stop, resume carries on
    const sec=t=>{ const [h,m,s]=t.split(':').map(Number); return h*3600+m*60+s; };
    await btn.click(); await p.locator('#timPop .tim[data-k="f"] .tim-go').click(); const at=(await S()).f; await p.clock.fastForward(10*60e3); r=await S();
    ok(!r.fRun&&r.f===at&&r.fGo==='Resume'&&Math.abs(sec(at)-sec('1:28:07'))<=3,`${name}: stopped at ${at}: 10 min later still ${r.f}, "${r.fGo}"`);
    await p.locator('#timPop .tim[data-k="f"] .tim-go').click(); await p.clock.fastForward(60e3); r=await S(); const d=sec(r.f)-sec(at); ok(r.fRun&&d>=60&&d<=63,`${name}: resumed and 1 min on: ${r.f} (+${d} s)`);
    const before=sec(r.f);
    // kept across a reload while running
    await p.reload(); await p.waitForFunction(()=>typeof render==='function'&&st.pos); await p.clock.fastForward(2e3);
    r=await p.evaluate(()=>({f:timTxt(timMs('f')), e:timTxt(timMs('e')), run:!!TIM.f.t0})); const d2=sec(r.f)-before; ok(r.run&&d2>=2&&d2<=8&&/^0:1[5-7]:/.test(r.e),`${name}: after a reload still running: flight ${r.f} (+${d2} s), engine ${r.e}`);
    // reset needs a second tap
    await p.locator('#mapTimers').click(); const rs=p.locator('#timPop .tim[data-k="e"] .tim-rs'); await rs.click(); r=await S();
    ok(/^0:1[67]:/.test(r.e)&&(await rs.textContent())==='Sure?',`${name}: one tap on Reset only asks: "${await rs.textContent()}"`);
    await rs.click(); r=await S(); ok(r.e==='0:00:00',`${name}: second tap resets the engine timer (${r.e}); flight still ${r.f}`);
    await ctx.close(); }
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
