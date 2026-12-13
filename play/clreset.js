// Reset the built-in checklists (13 Dec 2026, Michael: "Add reset to default for builtins"). node play/clreset.js (app on :8811)
const {chromium}=require('playwright'); const {PX9}=require('./px9.js');
(async()=>{ const b=await chromium.launch(), errs=[], fail=[]; const ok=(c,m)=>{ console.log((c?'ok   ':'FAIL ')+m); if(!c) fail.push(m); };
  const ctx=await b.newContext({...PX9,storageState:{cookies:[],origins:[{origin:'http://localhost:8811',localStorage:[{name:'rc_fsMap',value:'true'}]}]}});
  const p=await ctx.newPage(); p.on('pageerror',e=>errs.push(e.message)); let answer=true, asked=[]; p.on('dialog',d=>{ asked.push(d.message()); answer? d.accept() : d.dismiss(); });
  await p.goto('http://localhost:8811/index.html?sim=YMMB'); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  const S=()=>p.evaluate(()=>({ids:CL.map(c=>c.id), start:CL.find(c=>c.id==='b206b3-start')?.items.join('\n'), def:CL_DEF.find(d=>d.id==='b206b3-start').items.join('\n'),
    mine:CL.find(c=>c.name==='Mine')?.items.join('|'), del:(JSON.parse(localStorage.rc_clDel||'[]')).map(x=>x.id), btn:!!document.querySelector('#clBody [data-a="restore"]'), tick:CLT['b206b3-start']||''}));
  await p.locator('#mapCl').click();
  let r=await S(); ok(!r.btn,'all as shipped: no Restore button');
  // edit Start (a timer tag), tick something in it, make my own list, delete Shutdown
  await p.evaluate(()=>{ const c=CL.find(x=>x.id==='b206b3-start'); c.items[9]+=' [start engine timer]'; c.t=Date.now(); CL.push({id:'mine1',name:'Mine',ac:'',items:['A .... B'],t:Date.now()}); clStore(); CLT['b206b3-start']='1'+'0'.repeat(c.items.length-1); ls.set('clTick',CLT); clRender(); });
  await p.locator('#clBody li[data-id="b206b3-shutdown"] [data-a="ed"]').click(); await p.locator('#clBody [data-a="del"]').click();
  r=await S(); ok(!r.ids.includes('b206b3-shutdown')&&r.del.includes('b206b3-shutdown')&&r.btn,`Shutdown deleted, Start edited: Restore button shown`);
  // Cancel at the question: nothing changes
  answer=false; await p.locator('#clBody [data-a="restore"]').click(); answer=true; r=await S();
  ok(/Bell 206B3 Start \(edited\)/.test(asked.at(-1))&&/Shutdown \(deleted\)/.test(asked.at(-1))&&r.start!==r.def&&!r.ids.includes('b206b3-shutdown'),'the question lists what changes; Cancel leaves it all');
  await p.locator('#clBody [data-a="restore"]').click(); r=await S();
  ok(r.start===r.def&&r.ids.includes('b206b3-shutdown')&&!r.del.includes('b206b3-shutdown'),'Restore: Start back to the original, Shutdown back, its deletion record gone');
  ok(r.mine==='A .... B'&&r.tick===''&&!r.btn,'own list kept, Start ticks cleared, button gone');
  // one list from its Edit page
  await p.evaluate(()=>{ const c=CL.find(x=>x.id==='b206b3-prelift'); c.items=c.items.slice(0,3); c.name='Pre lift (mine)'; c.t=Date.now(); clStore(); clRender(); });
  await p.locator('#clBody li[data-id="b206b3-prelift"] [data-a="ed"]').click();
  ok(await p.locator('#clBody [data-a="orig"]').count()===1,'a built-in list\'s Edit page has Reset to original');
  await p.locator('#clBody [data-a="orig"]').click();
  r=await p.evaluate(()=>{ const c=CL.find(x=>x.id==='b206b3-prelift'), d=CL_DEF.find(x=>x.id==='b206b3-prelift'); return {same:c.items.join('\n')===d.items.join('\n')&&c.name===d.name, t:c.t>1, view:CLV.v}; });
  ok(r.same&&r.t&&r.view==='list','Reset to original: name and items back, newer time for Drive');
  await p.locator('#clBody li[data-id="mine1"] [data-a="ed"]').click(); ok(await p.locator('#clBody [data-a="orig"]').count()===0,'own list: no Reset to original');
  // kept after a reload
  await p.reload(); await p.waitForFunction(()=>typeof render==='function'&&st.pos);
  r=await p.evaluate(()=>CL_DEF.every(d=>{ const c=CL.find(x=>x.id===d.id); return c&&c.items.join('\n')===d.items.join('\n'); })); ok(r,'all built-in lists as shipped after a reload');
  console.log(fail.length? fail.length+' FAILED':'all passed'); console.log(errs); await b.close(); process.exit(fail.length?1:0); })();
