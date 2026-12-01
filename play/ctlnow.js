// Top tile inside controlled airspace (1 Dec 2026, Michael: "When in a class C, D, E airspace, the now frequency should show the
// relevant frequency vs CTAF, i.e. Avalon, over Geelong at 2700 ft"), and class G in a gap between controlled bands (6,000 ft
// over Geelong read class A). node play/ctlnow.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const at=async(pos,alt,t='2026-12-01T02:00:00Z')=>{ const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'}]}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date(t));
    await p.goto(`http://localhost:8811/index.html?sim=${pos}&alt=${alt}&trk=090&gs=90`); await p.waitForFunction(()=>typeof render==='function'&&st.pos&&TER.ok);
    await p.waitForFunction(()=>terrainFt(st.pos[0],st.pos[1])!=null,null,{timeout:15000}).catch(()=>{}); await p.evaluate(()=>render());
    const r=await p.evaluate(()=>({lbl:$('sCtafLbl').textContent, f:$('sCtaf').textContent, cn:$('sCtafCn').textContent, cls:$('sCls').textContent, area:$('sArea').textContent, areaHidden:$('sAreaBox').classList.contains('dup'), hereCtaf:st.hereCtaf}));
    await ctx.close(); return r; };
  let r=await at('-38.10,144.38',2700);
  ok(r.lbl==='ATC'&&r.f==='133.55'&&/Avalon Approach · in class E/.test(r.cn)&&r.cls==='E'&&r.areaHidden,`over Geelong 2,700 ft (day): ${r.lbl} ${r.f} "${r.cn}", class ${r.cls}, AREA tile folded in`);
  r=await at('-38.10,144.38',2700,'2026-12-01T12:00:00Z');
  ok(r.lbl==='ATC'&&r.f==='133.55'&&r.cls==='E',`same at night (tower closed): ${r.lbl} ${r.f}`);
  r=await at('-38.0,144.40',6000);
  ok(r.lbl==='ATC'&&r.f==='132.0'&&/Melbourne Approach · in class C \(clearance\)/.test(r.cn)&&r.cls==='C',`near Avalon 6,000 ft: ${r.lbl} ${r.f} "${r.cn}"`);
  r=await at('-38.0,144.40',1000);
  ok(r.lbl==='APP'&&r.f==='133.55'&&r.cls==='D',`in the Avalon zone 1,000 ft: unchanged, ${r.lbl} ${r.f}`);
  r=await at('YMMB',1000);
  ok(/TWR/.test(r.lbl)&&r.f==='118.1'&&r.cls==='D',`Moorabbin 1,000 ft: unchanged, ${r.lbl} ${r.f}`);
  r=await at('YBTH',5000);
  ok(r.lbl==='CTAF'&&r.f==='127.35'&&r.cls==='G',`Bathurst 5,000 ft (class G): unchanged, CTAF ${r.f}`);
  // the gap: 4,500 ft (top of Avalon E) to 12,500 ft over Geelong is class G on the FIA frequency, not the class A on top
  r=await at('-38.10,144.38',6000);
  ok(r.cls==='G'&&r.area==='135.7'&&r.lbl==='CTAF',`over Geelong 6,000 ft: class ${r.cls}, area ${r.area}; tile ${r.lbl} ${r.f}`);
  // under the Avalon class E (base 1,500 ft here), at Lovely Banks: class G, the CTAF. (The class E circuit-area exception, CTAF
  // within 5 NM and 1,500 ft of the field, has no case today: no ERSA CTAF aerodrome has class E at 1,000 ft above it.)
  r=await at('YLVB',1200);
  ok(r.cls==='G'&&r.lbl==='CTAF'&&r.f==='126.7',`Lovely Banks 1,200 ft (class G under the E): ${r.lbl} ${r.f} "${r.cn}"`);
  // Michael's two points south-east of Geelong (1 Dec 2026): inside the Avalon zone, and just outside it under the E (base 1,500 ft)
  const P1='-38.15437,144.43534', P2='-38.19914,144.45409', seen=[];
  for(const [pos,alt,lbl,f,cls] of [[P1,1000,'APP','133.55','D'],[P1,2700,'ATC','133.55','E'],[P1,5000,'CTAF','119.0','G'],
      [P2,1000,'CTAF','119.0','G'],[P2,2700,'ATC','133.55','E'],[P2,3500,'ATC','133.55','E'],[P2,5000,'CTAF','119.0','G']]){
    r=await at(pos,alt); seen.push(`${pos} ${alt}: ${r.lbl} ${r.f} class ${r.cls} area ${r.area}`);
    ok(r.lbl===lbl&&r.f===f&&r.cls===cls,`${pos} ${alt} ft: ${r.lbl} ${r.f} "${r.cn}", class ${r.cls}`); }
  // the gap above the E at P2 takes each FIA's frequency: 4,500-8,500 ft 123.35, above 8,500 ft 135.3 (one FIA for the whole gap gave 135.3 at 5,000 ft)
  r=await at(P2,5000); const r2=await at(P2,9500);
  ok(r.area==='123.35'&&r2.area==='135.3'&&r2.cls==='G',`${P2}: area 5,000 ft ${r.area}, 9,500 ft ${r2.area} (class ${r2.cls})`);
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
