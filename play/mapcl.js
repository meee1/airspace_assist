// Checklists button on the map (7 Dec 2026, Michael: "Add a checklists button"). node play/mapcl.js (app on :8811)
const {chromium}=require('playwright'); const {PX9,TAB}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  for(const [name,dev,fs] of [['phone',PX9,true],['phone_classic',PX9,false],['tablet',TAB,true],['phone360',{...PX9,viewport:{width:360,height:740}},true]]){
    const ctx=await b.newContext({...dev,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:String(fs)}]}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
    await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    // the map buttons all on screen (full screen: the column on the right must still fit with one more button)
    const fit=await p.evaluate(()=>[...document.querySelectorAll('#mapSec .mapctl > .btn')].filter(e=>e.offsetParent).map(e=>{ const r=e.getBoundingClientRect(); return [e.id, r.top>=0&&r.bottom<=innerHeight+ (document.body.classList.contains('fsm')?0:99999) && r.left>=0&&r.right<=innerWidth]; }).filter(x=>!x[1]).map(x=>x[0]));
    const btn=p.locator('#mapCl'); await btn.scrollIntoViewIfNeeded();
    ok(await btn.isVisible()&&!fit.length,`${name}: Checklists button visible${fit.length?'; off screen: '+fit.join(','):'; all map buttons on screen'}`);
    await btn.click();
    const r=await p.evaluate(()=>({open:$('clDlg').open, txt:$('clDlg').innerText.replace(/\s+/g,' ')}));
    ok(r.open&&/Pre start/i.test(r.txt)&&/Shutdown/i.test(r.txt),`${name}: opens the checklist list (${(r.txt.match(/Pre start|Start|Pre lift off checks|Shutdown/gi)||[]).length} Bell 206B3 names seen)`);
    if(name==='phone'){ await p.evaluate(()=>$('clDlg').close()); await p.screenshot({path:__dirname+'/mapcl_phone.png'}); }
    await ctx.close(); }
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
