// ERSA / DAH data audit fixes (5 Dec 2026, Michael: "Scan for missing data in all airport entries that might have been missed due
// to formatting. DAH and ERSA"). Checks the deployed 26 NOV 2026 set and what the app shows. node play/datafix.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'false'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await p.goto('http://localhost:8811/index.html?sim=YSSY&alt=1000&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  const card=i=>p.evaluate(i=>{ st.pin=i; render(); return ($('ctafRow').innerText+' '+$('stack').innerText).replace(/\s+/g,' '); },i);
  const ap=i=>p.evaluate(i=>DATA.ap.find(x=>x.i===i),i);
  let r=await p.evaluate(()=>META.ersa); ok(r==='26 NOV 2026',`data set ERSA ${r}`);
  // services ersa.py dropped (ACC, TFC, PRM, BMN, COORD, APRON, RANGE, BASE)
  let t=await card('YSSY'); ok(/PRM [^0-9]*133\.95/.test(t)&&/PRM [^0-9]*119\.45/.test(t)&&/COORD [^0-9]*127\.6/.test(t)&&/TFC [^0-9]*135\.1/.test(t),'Sydney card: PRM 133.95 / 119.45, COORD 127.6, TFC 135.1');
  t=await card('YSNW'); ok(/ACC [^0-9]*132\.3/.test(t)&&/Nowra Centre/i.test(t),'Nowra card: ACC 132.3 Nowra Centre');
  t=await card('YBBN'); ok(/FINAL [^0-9]*119\.25/.test(t),'Brisbane card: FINAL 119.25 (Brisbane Finals)');
  t=await card('YEVD'); ok(/RANGE [^0-9]*123\.3/.test(t)&&/RANGE [^0-9]*133\.9/.test(t),'Evans Head card: RANGE 123.3 and 133.9 (under the "AIR WEAPONS RANGE CONTROL" heading)');
  t=await card('YOOM'); ok(/BASE [^0-9]*126\.4/.test(t),'Moomba card: BASE 126.4');
  r=await ap('YSSY'); ok((r.cnotes||[]).some(n=>/PRM FREQ is to be pilot monitored/.test(n)),'Sydney: the "PRM FREQ is to be pilot monitored" note is kept');
  // AWIS on a navaid
  t=await card('YMAV'); ok(/also on the VOR 116\.1|on the VOR 116\.1/.test(t),'Avalon card: AWIS also on the VOR 116.1');
  // Rose Bay: an ERSA entry the parser skipped (after the 13-line Romsey entry)
  r=await ap('YRAY'); ok(r.s==='E'&&r.c==='120.8'&&r.cS==='E'&&r.fia&&r.fia[0][1]==='124.55'&&!r.cc,`Rose Bay from ERSA: CTAF ${r.c} (${r.cS}), FIA ${r.fia&&r.fia[0][1]}`);
  // runways: lengths from other table layouts
  r=await p.evaluate(()=>['YCGO','YMBU','YAYR','YTAM','YPUG','YSCO'].map(i=>i+' '+DATA.ap.find(x=>x.i===i).rw.map(x=>x[0]+'/'+x[1]+' '+x[6]+(x[7]||'')).join(' ')));
  ok(/YCGO 17\/35 975a/.test(r[0])&&/YMBU 06\/24 640c 17\/35 1036a/.test(r[1])&&/YAYR 01\/19 1462a 11\/29 1127c/.test(r[2])&&/YTAM 08\/26 1097c/.test(r[3])&&/YPUG 09\/27 1300c/.test(r[4])&&/YSCO 11\/29 1402$/.test(r[5]),r.join(' · '));
  // circuits
  r=await p.evaluate(()=>['YBTL','YBWW','YPKA','YMEL'].map(i=>i+' '+Object.entries(DATA.ap.find(x=>x.i===i).cct||{}).map(([d,v])=>d+v[0]).sort().join(' ')));
  ok(/YBTL 01L 07L 19R 25R/.test(r[0])&&/YBWW 12R 30L/.test(r[1])&&/YPKA 08R 26L/.test(r[2])&&/YMEL 04R 10R/.test(r[3]),r.join(' · '));
  // DAH navaid with the type in the name
  r=await p.evaluate(()=>DATA.na.filter(x=>x[0]==='GTE').map(x=>x[1]+' '+x[2]+(x[5]?' '+x[5]:'')));
  ok(r.length===2&&r.some(x=>/^DME GROOTE/.test(x))&&r.some(x=>/^NDB GROOTE/.test(x)),'Groote Eylandt navaids: '+r.join(', '));
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
