// Compact top bar on the phone's full-screen map (8 Dec 2026, Michael chose mock-up 1D: tape inside the bar, theme colours, cells
// selectable, full screen only). node play/cbar.js (app on :8811). Screenshots play/cbar_{light,dark,night}.png
const {chromium}=require('playwright'); const {PX9,TAB}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const mk=async(dev,fs,extra=[])=>{ const ctx=await b.newContext({...dev,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:String(fs)},{name:'rc_cbar',value:'{"on":true}'},...extra]}]}});
    const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); await p.clock.setFixedTime(new Date('2026-12-08T03:00:00Z')); return [ctx,p]; };
  // north-west at 2,000 ft over the eastern suburbs: class C ahead (NEXT CLASS), Lilydale 6 NM
  let [ctx,p]=await mk(PX9,true);
  await p.goto('http://localhost:8811/index.html?sim=-37.92,145.15&alt=2000&trk=330&gs=90'); await p.waitForFunction(()=>typeof render==='function'&&st.pos); await p.waitForFunction(()=>{ render(); return /LSALT\s*[\d,]+/.test($('sAhead').textContent); },null,{timeout:20000,polling:500}).catch(()=>{}); await p.waitForTimeout(300);
  const S=()=>p.evaluate(()=>{ render(); const cells=[...document.querySelectorAll('#cbar .cbc:not(.hid)')].map(c=>[c.dataset.cb,c.children[0].textContent,c.children[1].textContent,c.children[2].textContent]);
    const vis=id=>{ const e=$(id); return !!e&&e.offsetParent!==null&&getComputedStyle(e).display!=='none'; };
    const bar=$('cbar').getBoundingClientRect(), al=[...$('hudA').children].filter(e=>!e.hidden&&getComputedStyle(e).display!=='none').map(e=>[e.id,Math.round(e.getBoundingClientRect().top)]);
    return {on:!$('cbar').hidden, cells, tape:!$('cbTapeRow').hidden&&$('cbTape').width>0, hudL:vis('hudL'), hudR:vis('hudR'), hudT:vis('hudT'), barBottom:Math.round(bar.bottom), alerts:al,
      gs:$('sGs').textContent, alt:$('sAlt').textContent, cls:$('sCls').textContent, ctaf:$('sCtaf').textContent, area:$('sArea').textContent, bg:getComputedStyle($('cbar')).backgroundColor}; });
  let r=await S(); const c=Object.fromEntries(r.cells.map(x=>[x[0],x]));
  ok(r.on&&!r.hudL&&!r.hudR&&!r.hudT,`bar on, floating tiles and the separate tape hidden`);
  ok(r.tape,'heading tape in the bar\'s top row');
  ok(/^[\d,]+$/.test(c.lsalt&&c.lsalt[2]),`LSALT cell: ${c.lsalt&&c.lsalt[2]}`);
  ok(!r.alerts.some(a=>a[0]==='sAhead'),'the LSALT row under the bar is hidden (the cell has it)');
  ok(['gs','trk','alt','lsalt','cls','ctaf','area'].every(k=>c[k])&&c.gs[2]===r.gs&&c.alt[2]===r.alt&&c.cls[2]===r.cls&&c.ctaf[2]===r.ctaf&&c.area[2]===r.area,`default cells copy the tiles: ${r.cells.map(x=>x[0]+' '+x[2]).join(' · ')}`);
  ok(/next/.test(c.ctaf[3])&&/next/.test(c.area[3]),`frequency cells carry next: "${c.ctaf[3]}" / "${c.area[3]}"`);
  ok(r.alerts.length>0&&r.alerts.every(a=>a[1]>=r.barBottom),`alert rows under the bar (bar bottom ${r.barBottom}): ${JSON.stringify(r.alerts)}`);
  await p.screenshot({path:__dirname+'/cbar_light.png'});
  // theme: the bar's background is the theme panel colour (light / dark / night)
  for(const th of ['dark','night']){ await p.evaluate(t=>{ document.documentElement.setAttribute('data-theme',t); render(); },th); await p.waitForTimeout(200);
    const t=await p.evaluate(()=>({bg:getComputedStyle($('cbar')).backgroundColor, panel:getComputedStyle(document.documentElement).getPropertyValue('--panel').trim(), ink:getComputedStyle($('cbar').querySelector('.cbc b')).color}));
    ok(t.bg!==r.bg,`${th}: bar background follows the theme (${t.bg}, panel ${t.panel})`); await p.screenshot({path:__dirname+`/cbar_${th}.png`}); }
  await p.evaluate(()=>{ document.documentElement.removeAttribute('data-theme'); render(); });
  // Options: tick PLAN and TOT, untick LSALT, move TRK to the front; kept after a reload
  await p.evaluate(()=>$('bOpts').click()); await p.waitForTimeout(300);
  await p.locator('#cbOpts [data-cbk="plan"]').check(); await p.locator('#cbOpts [data-cbk="lsalt"]').uncheck(); await p.locator('#cbOpts [data-cbk="ctl"]').check();
  await p.locator('#cbOpts [data-cbm="trk"][data-d="-1"]').click();
  r=await p.evaluate(()=>({i:CB.i, f:CB.f})); ok(r.i.join()==='trk,gs,alt,cls,plan'&&r.f.join()==='ctaf,area,ctl',`cells chosen in Options: ${r.i.join(',')} | ${r.f.join(',')}`);
  await p.evaluate(()=>$('optsDlg').close()); await p.reload(); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  r=await S(); ok(r.cells.map(x=>x[0]).slice(0,5).join()==='trk,gs,alt,cls,plan',`kept after a reload: ${r.cells.map(x=>x[0]).join(',')}`);
  // a tap on a cell does what its tile does: CTAF -> the inbound/transit call for the field (here, within 15 NM)
  await p.evaluate(()=>{ INB.on=null; }); await p.locator('#cbar [data-cb="ctaf"]').click(); await p.waitForTimeout(200);
  r=await p.evaluate(()=>({inb:INB.on, row:!$('sInbound').hidden}));
  ok(r.inb&&r.row,`tap on the CTAF cell: the call row for ${r.inb}`);
  await ctx.close();
  // not on the classic page or the tablet column
  for(const [n,dev,fs] of [['classic',PX9,false],['tablet',TAB,true]]){ [ctx,p]=await mk(dev,fs); await p.goto('http://localhost:8811/index.html?sim=YMMB&alt=1500&trk=000&gs=0'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
    r=await p.evaluate(()=>({on:!$('cbar').hidden, body:document.body.classList.contains('cbar')})); ok(!r.on&&!r.body,`${n}: no compact bar (tiles as before)`); await ctx.close(); }
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
