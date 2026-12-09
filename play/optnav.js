// Options: icon rail on the left to jump to each section, the current one highlighted; sections reordered, Satellite in Map and
// the Compact bar in Top bar (9 Dec 2026, Michael chose A). node play/optnav.js (app on :8811). Screenshots play/optnav_{phone,tab,dark}.png
const {chromium}=require('playwright'); const {PX9,TAB}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  for(const [dn,dev] of [['phone',PX9],['tab',TAB],['se',{viewport:{width:375,height:667},deviceScaleFactor:2,isMobile:true,hasTouch:true}]]){
    const ctx=await b.newContext({...dev}); const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(dn+': '+e.message));
    await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    await p.evaluate(()=>$('bOpts').click()); await p.waitForTimeout(400);
    const S=()=>p.evaluate(()=>{ const d=$('optsDlg').getBoundingClientRect(), n=$('optsNav'), on=n.querySelector('.on');
      return {dlg:[Math.round(d.width),Math.round(d.height)], vw:innerWidth, vh:innerHeight, nav:[...n.children].map(b=>b.textContent), navW:Math.round(n.getBoundingClientRect().width), on:on&&on.textContent,
        navFit:n.scrollHeight<=n.clientHeight+1, docW:document.documentElement.scrollWidth, bodyW:$('optsBody').scrollWidth<=$('optsBody').clientWidth+1}; });
    let r=await S();
    ok(r.nav.join()==='Map,Top bar,Traffic,Voice,Radio,Charts,Logbook,Drive,Backup',`${dn}: rail ${r.nav.join(', ')}`);
    ok(r.on==='Map'&&r.dlg[1]>=r.vh-20&&r.dlg[0]<=r.vw,`${dn}: opens at Map, dialog ${r.dlg.join('×')} in ${r.vw}×${r.vh}`);
    ok(r.navFit&&r.bodyW&&r.docW<=r.vw,`${dn}: the rail fits without scrolling (${r.navW} px wide), no sideways scroll ${JSON.stringify([r.navFit,r.bodyW,r.docW])}`);
    if(dn==='phone') await p.screenshot({path:__dirname+'/optnav_phone.png'});
    // each section: tap it -> its heading at the top of the list, its button lit
    for(const [n,id] of [['Charts','os-chart'],['Backup','os-file'],['Traffic','os-trf'],['Top bar','os-tiles'],['Map','os-map']]){
      await p.locator('#optsNav button',{hasText:n}).click(); await p.waitForTimeout(150);
      const q=await p.evaluate(id=>{ const b=$('optsBody').getBoundingClientRect().top, t=$(id).getBoundingClientRect().top; const B=$('optsBody'); return {dy:Math.round(t-b), end:B.scrollTop+B.clientHeight>=B.scrollHeight-2, on:$('optsNav').querySelector('.on').textContent}; },id);
      ok((Math.abs(q.dy)<=2||q.end)&&q.on===n,`${dn}: ${n} -> section at the top (${q.dy} px), "${q.on}" lit`); }
    // scrolling by hand moves the highlight
    await p.evaluate(()=>{ $('optsBody').scrollTop=$('os-radio').offsetTop-$('optsBody').offsetTop+60; }); await p.waitForTimeout(200);
    r=await S(); ok(r.on==='Radio',`${dn}: scrolled into Radio by hand: "${r.on}" lit`);
    // merged: Satellite inside Map, the Compact bar inside Top bar
    const m=await p.evaluate(()=>({sat:!!$('os-map').querySelector('#satKey'), cb:!!$('os-tiles').querySelector('#cbOn'), tiles:!!$('os-tiles').querySelector('#optsTiles'), logs:!!$('os-log').querySelector('#optsLogs')}));
    ok(m.sat&&m.cb&&m.tiles&&m.logs,`${dn}: Satellite in Map, Compact bar in Top bar`);
    if(dn==='tab') await p.screenshot({path:__dirname+'/optnav_tab.png'});
    // links into Options still land on their part: More -> Logbook
    await p.evaluate(()=>$('optsDlg').close()); await p.evaluate(()=>$('bLog').click()); await p.waitForTimeout(500);
    r=await S(); ok(r.on==='Logbook',`${dn}: More -> Logbook opens at Logbook ("${r.on}" lit)`);
    if(dn==='phone'){ await p.evaluate(()=>{ document.documentElement.setAttribute('data-theme','dark'); }); await p.waitForTimeout(100); await p.screenshot({path:__dirname+'/optnav_dark.png'}); }
    await ctx.close(); }
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
