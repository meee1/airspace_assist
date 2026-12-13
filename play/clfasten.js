// "Fasted" -> "Fastened" in the built-in Bell 206B3 Pre start list, also in a copy already on the phone (13 Dec 2026).
// node play/clfasten.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const run=async ls=>{ const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:ls}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.goto('http://localhost:8811/index.html?sim=YMMB'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    const r=await p.evaluate(()=>{ const c=CL.find(x=>x.id==='b206b3-prestart'); return c&&{i3:c.items[2], t:c.t, n:c.items.length, saved:JSON.parse(localStorage.rc_cl).find(x=>x.id==='b206b3-prestart').items[2]}; }); await ctx.close(); return r; };
  let r=await run([]); ok(r.i3==='3. Seatbelts .... Fastened and Adjusted'&&r.saved===r.i3,`new phone: "${r.i3}"`);
  // a phone that got the list before the fix (old wording, unedited, t 1)
  const old=s=>[{name:'rc_clAdded',value:JSON.stringify({'b206b3-prestart':1,'b206b3-start':1,'b206b3-prelift':1,'b206b3-shutdown':1})},
    {name:'rc_cl',value:JSON.stringify([{id:'b206b3-prestart',name:'Bell 206B3 Pre start',ac:'',t:s.t,items:['1. Maintenance Release and Hour Meter .... Check','2. Rotors .... Untied - Both Ends Visible',s.i3,'4. Flight Controls .... Pedals Adjusted']}])}];
  r=await run(old({t:1,i3:'3. Seatbelts .... Fasted and Adjusted'})); ok(r.i3==='3. Seatbelts .... Fastened and Adjusted'&&r.saved===r.i3&&r.t===2,`old copy fixed and saved, t ${r.t}`);
  r=await run(old({t:5,i3:'3. Seatbelts .... Fasted and Adjusted'})); ok(r.i3==='3. Seatbelts .... Fastened and Adjusted'&&r.t===5,`edited list: the word fixed, its edit time kept (${r.t})`);
  r=await run(old({t:5,i3:'3. Seat belts .... Fasted and checked'})); ok(r.i3==='3. Seat belts .... Fasted and checked',`a line the pilot rewrote is left alone: "${r.i3}"`);
  // item 57: "Hatchess" -> "Hatches", new phone and an old copy
  const run57=async ls=>{ const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:ls}]}});
    const p=await ctx.newPage(); await p.goto('http://localhost:8811/index.html?sim=YMMB'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    const r=await p.evaluate(()=>CL.find(x=>x.id==='b206b3-prelift').items.find(t=>/^57\./.test(t))); await ctx.close(); return r; };
  r=await run57([]); ok(r==='57. Hatches & Harnesses .... Secure',`new phone: "${r}"`);
  r=await run57([{name:'rc_clAdded',value:JSON.stringify({'b206b3-prestart':1,'b206b3-start':1,'b206b3-prelift':1,'b206b3-shutdown':1})},{name:'rc_cl',value:JSON.stringify([{id:'b206b3-prelift',name:'Bell 206B3 Pre lift off checks',ac:'',t:1,items:['56. Throttle .... Fully Open','57. Hatchess & Harnesses .... Secure']}])}]);
  ok(r==='57. Hatches & Harnesses .... Secure',`old copy fixed: "${r}"`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
