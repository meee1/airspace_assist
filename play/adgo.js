// Go to button on the aerodrome card (5 Dec 2026, Michael: "Also add a Go to button to the aerodrome card"). node play/adgo.js (:8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  for(const fs of [false,true]){
    const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:String(fs)}]}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8811/index.html?sim=-38.15,145.05&alt=1500&trk=090&gs=90'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    const L=fs?'full screen':'classic';
    // a tapped aerodrome is only SELECTED: the button makes it the Go to
    let r=await p.evaluate(()=>{ st.pin='YLIL'; render(); return {btn:$('adGo').textContent, vis:!$('adGo').closest('[hidden]'), go:GO&&GO.c}; });
    ok(r.btn==='Go to'&&!r.go,`${L}: Lilydale selected, no Go to yet, button "${r.btn}"`);
    await p.evaluate(()=>{ fsShow&&FS.on&&fsShow($('adCard')); });
    await p.locator('#adGo').click();
    r=await p.evaluate(()=>({go:GO&&GO.c, btn:$('adGo').textContent, on:$('adGo').classList.contains('on'), plan:$('sPlanLbl').textContent}));
    ok(r.go==='YLIL'&&r.btn==='Going ✓'&&r.on,`${L}: tap Go to -> Go to ${r.go}, button "${r.btn}", PLAN tile label ${r.plan}`);
    // with a flight plan: an aerodrome in the plan is picked as the active point; one not in it becomes a direct-to
    await p.evaluate(()=>setGo(null)); await p.setInputFiles('#fpFile',__dirname+'/fixtures/ybrs.gpx'); await p.waitForFunction(()=>FP&&FP.pts.length>5);
    r=await p.evaluate(()=>{ st.pin='YLIL'; render(); $('adGo').click(); return {dct:!!FP.dct, act:FP.pts[FP.i].c, go:GO.c}; });
    ok(!r.dct&&r.act==='YLIL',`${L}: plan, Lilydale is in it: active point ${r.act}, no direct-to`);
    r=await p.evaluate(()=>{ st.pin='YCEM'; render(); $('adGo').click(); return {dct:!!FP.dct, go:GO.c, resume:!$('goResume').hidden||!$('fpResume').hidden}; });
    ok(r.dct&&r.go==='YCEM'&&r.resume,`${L}: plan, Coldstream not in it: direct-to ${r.go}, Resume plan shown`);
    await ctx.close(); }
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
