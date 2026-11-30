// Fuel layer, refuel stops, nav log (PLOG), joining diagram (30 Nov 2026, Michael: "Do 11, 12, 15, also a layer to show fuel
// available, ie jet a1"). node play/fuelplog.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'},{name:'rc_mapRange',value:'40'},{name:'rc_pcFuel',value:'200'},{name:'rc_pcBurn',value:'90'},{name:'rc_pcGs',value:'100'},{name:'rc_pcWsrc',value:'"none"'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  // ---- fuel layer
  let r=await p.evaluate(()=>{ const seen=[]; const orig=window.fuelBadges; window.fuelBadges=(g,F,x,y,rd)=>{ seen.push(Object.keys(FDB.items).find(k=>FDB.items[k]===F)); return orig(g,F,x,y,rd); };
    $('mapFuel').click(); render(); const all=seen.slice(); seen.length=0; $('fuelJetOnly').click(); render(); const jet=seen.slice(); $('fuelJetOnly').click(); window.fuelBadges=orig;
    return {n:FDB.n, cyc:FDB.cycle, all, jet, leg:!$('fuelLeg').hidden&&$('fuelLeg').textContent, saved:ls.get('mapFuel')}; });
  ok(r.n>250&&r.all.includes('YMMB')&&r.all.includes('YLIL')&&r.jet.includes('YMMB')&&!r.jet.includes('YLIL')&&r.saved&&/Jet A1/.test(r.leg),`Fuel layer: ${r.all.length} aerodromes badged in view (ERSA ${r.cyc}, ${r.n} in all); Jet A1 only drops Lilydale (AVGAS only): ${r.jet.length}`);
  r=await p.evaluate(()=>{ st.pin='YMNG'; render(); const e=$('adFuel'); return {s:e.querySelector('summary').textContent, tx:e.textContent}; });
  ok(/AVGAS/.test(r.s)&&/JET A1 not available/.test(r.s)&&!/JJET/.test(r.s),`Mangalore card: "${r.s}"`);
  // Mount Beauty's heading is indented in the ERSA (beside the runway diagram); Arkaroola's fuel is 9 NM away (30 Nov 2026)
  r=await p.evaluate(()=>{ const out={}; for(const c of ['YMBT','YBLC','YBKT','YPLC']){ st.pin=c; render(); out[c]=$('adFuel').querySelector('summary').textContent; } st.pin=null; render(); return out; });
  ok(/JET A1/.test(r.YMBT)&&/AVGAS/.test(r.YMBT)&&/H24/.test(r.YMBT)&&/No fuel at the aerodrome/.test(r.YBLC)&&/JET A1/.test(r.YBKT)&&/JET A1/.test(r.YPLC)&&/AVGAS/.test(r.YPLC),`Mount Beauty "${r.YMBT}" · Arkaroola "${r.YBLC}" · Burketown (fuel not while RPT is on the apron) "${r.YBKT}" · Port Lincoln (heading beside a diagram label) "${r.YPLC}"`);
  await p.evaluate(()=>{ st.pin=null; render(); });
  r=await p.evaluate(()=>{ const a=DATA.ap.find(x=>x.i==='YTYA'); window.__mmLL=[a.la+0.003,a.lo]; const inv=MAP.inv; MAP.inv=()=>window.__mmLL; try{ mapMenu(100,100); }finally{ MAP.inv=inv; } const t=$('mapMenu').textContent; $('mapMenu').hidden=true; return t; });
  ok(/Fuel YTYA\s*JET A1, AVGAS UL91, AVGAS · H24/.test(r),'map menu at Tyabb: '+(/Fuel YTYA[^·]*· H24/.exec(r)||[''])[0]);
  // ---- refuel stop at Lilydale (YLIL, point 6) on the YBRS plan, the weighed Bell (Jet A1) as the W&B profile
  await p.setInputFiles('#fpFile',__dirname+'/fixtures/ybrs.gpx'); await p.waitForFunction(()=>FP&&FP.pts.length>5);
  await p.evaluate(()=>{ WB.profiles=[]; const P=wbFromTpl('b206bw'); WB.profiles.push(P); WB.cur=P.id; WB.load[P.id]=P.st.map(s=>/pilot/i.test(s.n)?85:s.k==='fuel'?200:0); wbSave(); });
  const before=await p.evaluate(()=>{ const P=wbCur(); return wbPlanFuel(P); });
  r=await p.evaluate(()=>{ $('fpEdit').click(); const k=FP.pts.findIndex(q=>q.c==='YLIL'); const b=$('fpLegs').querySelector(`li[data-k="${k}"] [data-a="refuel"]`); if(!b) return {k, btn:false}; b.click();
    const li=$('fpLegs').querySelector(`li[data-k="${k}"]`); $('fpEdit').click(); renderFP(); const li2=$('fpLegs').querySelector(`li[data-k="${k}"]`); return {k, btn:true, refuel:FP.pts[k].refuel, land:FP.pts[k].land, tag:li2&&/REFUEL/.test(li2.textContent)}; });
  ok(r.btn&&r.refuel&&r.land&&r.tag,`Edit → Fuel on YLIL (point ${r.k+1}): refuel stop, landing, REFUEL tag in the list`);
  r=await p.evaluate(()=>{ const g=fpGpx(FP), back=parseGPX(g), k=FP.pts.findIndex(q=>q.c==='YLIL'); const enc=planEncode('t',FP.pts), dec=planDecode(enc); return {gpx:/<cmt>[^<]*REFUEL/.test(g), back:back&&back.pts[k].refuel, link:dec&&dec.pts.find(q=>/YLIL/.test(q.c||q.n)).refuel}; });
  ok(r.gpx&&r.back&&r.link,'kept through Save GPX (<cmt> REFUEL) and a share link');
  r=await p.evaluate(()=>{ const P=wbCur(); return wbPlanFuel(P); });
  ok(r.sectors===2&&r.trip<before.trip*0.8,`W&B plan fuel: ${r.sectors} sectors, longest ${r.trip.toFixed(0)} L (whole plan ${before.trip.toFixed(0)} L)`);
  await p.evaluate(()=>$('fpCheck').onclick()); await p.waitForTimeout(800);
  r=await p.evaluate(()=>{ const out=$('pcOut'), secs=[...out.querySelectorAll('.pc-sec')].map(e=>e.textContent); const rf=[...out.querySelectorAll('.pc-sec')].find(e=>/Refuel stops/.test(e.textContent));
    const ft=[...out.querySelectorAll('.pc-sec')].find(e=>/Time and fuel/.test(e.textContent)).nextElementSibling.textContent;
    return {secs:secs.filter(s=>/Refuel|Hover/.test(s)), refuel:rf&&rf.nextElementSibling.textContent, ft, vnote:[...out.querySelectorAll('.vnote')].map(v=>v.textContent).find(t=>/sectors:/.test(t)), hp:hpRows(PC.plog.dep,100,null).rows.map(x=>[x.name,Math.round(x.w)])}; });
  ok(/refuel to 200 L/.test(r.ft)&&/2 sectors/.test(r.vnote||'')&&/JET A1 not listed in ERSA here/.test(r.refuel||'')&&/your aircraft: JET A1/.test(r.secs.join()),`Plan check: fuel back to 200 L at YLIL, "${(r.vnote||'').slice(0,60)}…", refuel stop flagged: Lilydale lists AVGAS only`);
  const yl=r.hp.find(x=>x[0]==='YLIL'), last=r.hp[r.hp.length-1], first=r.hp[0];
  ok(yl&&last&&last[1]>yl[1]-1&&last[1]<first[1],`hover weights: departure ${first[1]}, YLIL ${yl&&yl[1]} (before refuelling), end ${last[1]} (counted from the refuel)`);
  // ---- nav log
  const [pop]=await Promise.all([ctx.waitForEvent('page'), p.evaluate(()=>$('pcPlog').click())]); await pop.waitForLoadState();
  r=await pop.evaluate(()=>({t:document.title, rows:document.querySelectorAll('tbody tr').length, head:[...document.querySelectorAll('th')].map(t=>t.textContent).join('|'), qr:!!document.querySelector('.qr svg'), refuel:/Refuel\s*YLIL/.test(document.body.textContent), arrow:/→ 200/.test(document.body.textContent), freq:document.querySelector('td.fq')&&document.querySelector('td.fq').textContent}));
  const nl=await p.evaluate(()=>PC.plog.RL.length);
  ok(/^Nav log/.test(r.t)&&r.rows===nl+1&&/Trk °M\|NM\|LSALT\|Alt\|W\/V °T\|Hdg °M\|GS\|Min\|Σ\|ETA\|ATA\|Fuel\|Left\|Frequencies/.test(r.head)&&r.qr&&r.refuel&&r.arrow&&r.freq,`nav log: ${nl} legs + total, QR code, refuel at YLIL (→ 200 L), frequencies e.g. "${r.freq}"`);
  await pop.screenshot({path:__dirname+'/fuelplog_navlog.png',fullPage:true}); await pop.close(); await p.evaluate(()=>$('pcDlg').close());
  // ---- joining diagram: YLIL (Lilydale: 18 RH, 36 LH by day) with a wind (YTYA has no runway data), arriving from either side of the favoured runway
  r=await p.evaluate(()=>{ const a=DATA.ap.find(x=>x.i==='YLIL'); ATIS.YLIL={l:'A',t:Date.now(),heard:Date.now(),f:{info:'A',wind:'170°/12 kt'}}; FP=null; const out=[];
    const ends=(a.rw||[]).flatMap(r=>[r[0],r[1]]);
    for(const off of [90,-90]){ arrOpen(a); const best=$('arrBody').querySelector('tr.best'), rw=best&&best.querySelector('td').textContent.replace(/ ✓/,''); const hd=(+rw.slice(0,2)*10+variation(a.la,a.lo))%360, cc=a.cct&&a.cct[rw], rh=cc&&cc[0]==='R';
      const sideB=(hd+off+360)%360, [la,lo]=gcDest(a.la,a.lo,sideB,8); st.pos=[la,lo]; arrOpen(a); const t=$('arrBody').textContent; const exp=((off>0)===rh)? 'circuit side' : 'dead side';
      out.push({rw, rh, off, svg:!!$('arrBody').querySelector('svg.arrjoin'), exp, got:/circuit side/.test(t)?'circuit side':/dead side/.test(t)?'dead side':'?', ac:/AC 91-10/.test(t)}); }
    return out; });
  ok(r.every(x=>x.svg&&x.got===x.exp&&x.ac),`joining diagram, runway ${r[0].rw} (${r[0].rh?'right':'left'}-hand): from the right of the runway "${r[0].got}", from the left "${r[1].got}"`);
  await p.locator('#arrDlg').screenshot({path:__dirname+'/fuelplog_join.png'}).catch(()=>{});
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
