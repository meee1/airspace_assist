// Map labels don't overlap: aerodrome codes / the selected aerodrome's name / CTAF boxes and the airspace class labels (7 Dec 2026,
// Michael: "Use anticollision on airport and class notifications. Eg YMMB. On the main map"). node play/maplab.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  for(const [name,pos,rng,ctaf,pin] of [['ymmb5_ctaf','-37.976,145.102',5,true,null],['ymmb10','-37.98,145.10',10,false,'YMMB'],['ymmb20_ctaf','-38.05,145.10',20,true,'YMMB'],['ymmb20','-38.05,145.10',20,false,null],['sydney20','-33.90,151.05',20,true,'YSBK']]){
    const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'},{name:'rc_mapRange',value:String(rng)},{name:'rc_mapCtaf',value:String(ctaf)},{name:'rc_mapUp',value:'"north"'}]}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-07T03:00:00Z'));
    await p.goto(`http://localhost:8811/index.html?sim=${pos}&alt=1500&trk=000&gs=0`); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    const r=await p.evaluate(pin=>{ st.pin=pin; render(); render(); const L=MAP.labs||[], ov=[];
      for(let i=2;i<L.length;i++) for(let j=i+1;j<L.length;j++){ const a=L[i], c=L[j]; if(a[4]&&c[4]) continue; /* two fixed boxes (symbols / CTAF boxes) can't move; 'f' = the selected aerodrome's label with no free spot, placed where it overlaps least */ if(!(a[0]+a[2]<=c[0]||c[0]+c[2]<=a[0]||a[1]+a[3]<=c[1]||c[1]+c[3]<=a[1])) ov.push([i,j]); }
      const inView=DATA.ap.filter(a=>{ if(a.t==='H'&&!st.heli) return false; const [x,y]=MAP.last? [0,0]:[0,0]; return true; });
      return {n:L.length, ov:ov.length, ovT:ov.map(([i,j])=>L[i][4]==='f'||L[j][4]==='f'?'f':''), ovEx:ov.slice(0,3).map(([i,j])=>[L[i].map(Math.round),L[j].map(Math.round)]), adl:[...MAP.adl.keys()].map(a=>a.i), pin, wp:(()=>{ let n=0, lab=0; for(const q of VW){ const d=distBrg(st.pos[0],st.pos[1],q.la,q.lo)[0]; if(d<MAP.range*0.6){ n++; if(MAP.wpl&&MAP.wpl.has(q)) lab++; } } return [lab,n]; })()}; },pin);
    const forced=r.ovT.filter(t=>t==='f').length; ok(r.ov-forced===0,`${name}: ${r.n} label boxes, ${r.ov-forced} overlapping${forced?` (+${forced} with the selected aerodrome's label, placed where it overlaps least)`:''}${r.ov?' e.g. '+JSON.stringify(r.ovEx):''}; ${r.adl.length} aerodrome labels`);
    ok(r.wp[1]===0||r.wp[0]/r.wp[1]>=(name==='sydney20'?0.35:0.6), /* Sydney basin at 20 NM: ~50 VFR points within 12 NM, they can't all have room */ `${name}: VFR waypoints near you labelled: ${r.wp[0]} of ${r.wp[1]}`);
    if(pin) ok(r.adl.includes(pin),`${name}: the selected ${pin} has its label`);
    const m=await p.$('#map'); await m.scrollIntoViewIfNeeded(); await m.screenshot({path:__dirname+`/maplab_${name}.png`});
    await ctx.close(); }
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
