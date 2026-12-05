// Runways ERSA writes as a sentence (5 Dec 2026, Michael: "YTYA doesn't show the runway map"): "RWY 17/35 1,000M. Unrated Sealed
// with grass shoulders." was skipped by ersa.py, so Tyabb and 27 others had no runways. node play/rwsent.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8811/index.html?sim=YTYA&alt=500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  let r=await p.evaluate(()=>{ st.pin='YTYA'; render(); const a=DATA.ap.find(x=>x.i==='YTYA'), cv=$('adMap');
    return {set:META.ersa, rw:(a.rw||[]).map(x=>x[0]+'/'+x[1]+' '+x[6]+' '+x[7]), list:$('rwList').innerText.replace(/\s+/g,' '), cv:!!cv&&!cv.closest('[hidden]')&&cv.width>0}; });
  ok(r.rw.join()==='17/35 1000 a,08/26 600 c'&&/17\/35 1,000 m sealed 35 RH/.test(r.list)&&/08\/26 600 m gravel\/grass 08 RH/.test(r.list)&&r.cv,`Tyabb (ERSA ${r.set}): ${r.rw.join(', ')}; card "${r.list.slice(0,70)}"`);
  // the arrival card now has its joining diagram
  r=await p.evaluate(()=>{ st.pos=[-38.20,145.18]; arrOpen(DATA.ap.find(x=>x.i==='YTYA')); const s=!!$('arrBody').querySelector('svg.arrjoin'); $('arrDlg').close(); return s; });
  ok(r,'Tyabb arrival card: joining diagram');
  // a few others from the same fix: a length-less runway (drawn 600 m), parallel runways
  r=await p.evaluate(()=>['YADY','YOAS','YGIL','YDOR'].map(i=>i+' '+(DATA.ap.find(x=>x.i===i).rw||[]).map(x=>x[0]+'/'+x[1]+(x[6]?' '+x[6]:'')).join(' ')));
  ok(/YADY 09\/27$/.test(r[0])&&/YOAS 18R\/36L 900 18L\/36R 800/.test(r[1])&&/YGIL 15\/33 1275 08\/26 575/.test(r[2])&&/YDOR 13\/31 1600/.test(r[3]),r.join(' · '));
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
