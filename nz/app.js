// New Zealand build (29 Dec 2026, Michael: "I need to add support but as a side app"): the same template with NZ data and rules,
// built by `assemble.py --nz` into nz/. Everything that differs asks NZ; NZ wording of plain text is in tools/nz_text.py
const NZ = true;
const DATA = window.__DATA;   // loaded from data.json / data-next.json by the loader in index.html
const $ = id => document.getElementById(id);
// Skip DOM writes that change nothing. render() rewrites ~60 texts, hidden flags and HTML blocks every update; even an identical
// value makes the browser redo style and layout of the page (12 ms per update at CPU x4). Same text, same hidden flag, or the same
// HTML string written to an element whose children haven't been replaced since, is now a no-op.
(()=>{ const N=Object.getOwnPropertyDescriptor(Node.prototype,'textContent'), H=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'hidden'),
    I=Object.getOwnPropertyDescriptor(Element.prototype,'innerHTML');
  if(N&&N.set) Object.defineProperty(Node.prototype,'textContent',{configurable:true, enumerable:N.enumerable, get:N.get, set(v){
    const s=v==null?'':String(v), c=this.firstChild;
    if(this.nodeType===1&&(s===''? !c : c&&c===this.lastChild&&c.nodeType===3&&c.data===s)) return; N.set.call(this,v); }});
  if(H&&H.set) Object.defineProperty(HTMLElement.prototype,'hidden',{configurable:true, enumerable:H.enumerable, get:H.get, set(v){ if(H.get.call(this)===!!v&&typeof v==='boolean') return; H.set.call(this,v); }});
  if(I&&I.set) Object.defineProperty(Element.prototype,'innerHTML',{configurable:true, enumerable:I.enumerable, get:I.get, set(v){
    const s=String(v); if(this.__ih===s&&this.__ihF===this.firstChild&&this.__ihL===this.lastChild&&this.__ihN===this.childNodes.length) return;
    I.set.call(this,s); this.__ih=s; this.__ihF=this.firstChild; this.__ihL=this.lastChild; this.__ihN=this.childNodes.length; }});
})();
const R = Math.PI/180, NM = 3440.065;
const ls = {get(k,d){try{const v=localStorage.getItem('rcnz_'+k);return v===null?d:JSON.parse(v)}catch(e){return d}},
            set(k,v){try{localStorage.setItem('rcnz_'+k,JSON.stringify(v))}catch(e){}}};

const st = {pos:null, acc:null, alt:null, gs:null, trk:null, compass:null, compassMag:true,
  ahead:ls.get('ahead',false), heli:ls.get('heli',false), all:NZ||ls.get('all',true), theme:ls.get('theme','auto'),
  pin:null, wake:null};

/* ---------- geometry ---------- */
function distBrg(la1,lo1,la2,lo2){
  const p1=la1*R,p2=la2*R,dl=(lo2-lo1)*R;
  const a=Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;
  const d=2*NM*Math.asin(Math.min(1,Math.sqrt(a)));
  const y=Math.sin(dl)*Math.cos(p2), x=Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(dl);
  return [d,(Math.atan2(y,x)/R+360)%360];
}
function variation(la,lo){ // east positive, bilinear on WMM grid
  const v=DATA.var, g=v.g; let fy=(la-v.la0)/v.st, fx=(lo-v.lo0)/v.st;
  fy=Math.max(0,Math.min(g.length-1.001,fy)); fx=Math.max(0,Math.min(g[0].length-1.001,fx));
  const y=Math.floor(fy), x=Math.floor(fx), ty=fy-y, tx=fx-x;
  return (g[y][x]*(1-tx)+g[y][x+1]*tx)*(1-ty)+(g[y+1][x]*(1-tx)+g[y+1][x+1]*tx)*ty;
}
const norm=a=>((a%360)+360)%360;
const fmt3=a=>String(Math.round(norm(a))%360).padStart(3,'0');

/* boundary bboxes */
const BB={};
for(const [k,p] of Object.entries(DATA.bnd)){
  let a=90,b=-90,c=180,d=-180; for(const q of p){a=Math.min(a,q[0]);b=Math.max(b,q[0]);c=Math.min(c,q[1]);d=Math.max(d,q[1])}
  BB[k]=[a,b,c,d];
}
function inPoly(la,lo,k){
  const bb=BB[k]; if(la<bb[0]||la>bb[1]||lo<bb[2]||lo>bb[3]) return false;
  const p=DATA.bnd[k]; let c=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++){
    const a=p[i],b=p[j];
    if((a[0]>la)!==(b[0]>la) && lo<(b[1]-a[1])*(la-a[0])/(b[0]-a[0])+a[1]) c=!c;
  }
  return c;
}
function sectorsAt(la,lo,altFt){
  const out=[];
  for(const s of DATA.sec){
    for(const [lo_,hi,bl] of s.v){
      if(altFt<lo_-200||altFt>hi) continue;
      if(bl.some(b=>inPoly(la,lo,b))){out.push({...s,lo:lo_,hi});break}
    }
  }
  return out;
}

function altTxt(ft){ if(ft<=0) return 'SFC'; if(ft>=60000) return 'UNL'; return ft>10000? 'FL'+String(Math.round(ft/100)).padStart(3,'0') : 'A'+String(Math.round(ft/100)).padStart(3,'0'); }
function bandTxt(b){ return altTxt(b.lo)+'–'+altTxt(b.hi); }
function areaBands(la,lo){ // one representative frequency per vertical band at this point
  const all=[];
  for(const s of DATA.sec) for(const [l,h,bl] of s.v) if(bl.some(b=>inPoly(la,lo,b))) all.push({...s,lo:l,hi:h});
  const out=[], key=new Set();
  const add=(b,role)=>{ const k=role+b.lo+'-'+b.hi; if(key.has(k)) return; key.add(k); out.push({...b,role}); };
  all.filter(b=>b.k==='TWR').forEach(b=>add(b,'TWR'));
  const tma=all.filter(b=>b.k==='APP'||b.k==='DEP');
  // prefer the "Radar (Centre)" class G/E frequency, then a named approach, per band
  [...tma].sort((x,y)=>(/centre/i.test(y.n)-/centre/i.test(x.n))||((y.k==='APP')-(x.k==='APP'))).forEach(b=>add(b,'TMA'));
  all.filter(b=>b.k==='CTR'||b.k==='FSS').sort((x,y)=>(x.hi-x.lo)-(y.hi-y.lo)).forEach(b=>add(b,'CTR'));
  // drop enroute bands fully covered by a TMA band (vatSys stacks them 0-UNL underneath)
  return out.filter(b=>!(b.role==='CTR' && out.some(o=>o.role==='TMA' && o.lo<=b.lo && o.hi>=b.hi)))
            .map(b=> b.role==='CTR'? (()=>{ const t=out.filter(o=>o.role==='TMA'&&o.lo<=b.lo&&o.hi>b.lo&&o.hi<b.hi).reduce((m,o)=>Math.max(m,o.hi),b.lo); return {...b,lo:t}; })() : b)
            .filter((b,i,arr)=>arr.findIndex(o=>o.f===b.f&&o.lo===b.lo&&o.hi===b.hi)===i);
}

/* ---------- DAH airspace (XC Australia OpenAir) ---------- */
const ASP=(DATA.asp||[]).map(([k,n,lo,lok,hi,hik,f,p,x])=>{
  let a=90,b=-90,c=180,d=-180; for(const q of p){a=Math.min(a,q[0]);b=Math.max(b,q[0]);c=Math.min(c,q[1]);d=Math.max(d,q[1])}
  return {k,n,lo,lok,hi,hik,f,p,x:x||{},bb:[a,b,c,d]};
});
function inRing(la,lo,p){ let c=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++){ const a=p[i],b=p[j];
    if((a[0]>la)!==(b[0]>la) && lo<(b[1]-a[1])*(la-a[0])/(b[0]-a[0])+a[1]) c=!c; }
  return c; }
function inAsp(x,la,lo){ const bb=x.bb; return la>=bb[0]&&la<=bb[1]&&lo>=bb[2]&&lo<=bb[3]&&inRing(la,lo,x.p); }
// airspaces whose box touches the 0.25° cell holding (la,lo), in ASP order; built the first time a cell is asked for.
// airStack tested all ~1,200 boxes every update; a cell holds a few dozen.
const ASPG=new Map();
function aspNear(la,lo){ const i=Math.floor(la*4), j=Math.floor(lo*4), k=i*100000+j; let c=ASPG.get(k);
  if(!c){ const a=i/4, b=a+.25, l=j/4, r=l+.25; c=ASP.filter(x=>x.bb[0]<=b&&x.bb[1]>=a&&x.bb[2]<=r&&x.bb[3]>=l); if(ASPG.size>2000) ASPG.clear(); ASPG.set(k,c); }
  return c; }
function aspAt(la,lo){ return aspNear(la,lo).filter(x=>inAsp(x,la,lo)); }
function limFt(v,kind,gnd,bcta){ if(kind==='AGL') return v+gnd; if(kind==='BCTA') return bcta; if(kind==='NOTAM') return v==null?(bcta==null?99999:0):v; return v==null?0:v; }   // a NOTAM lower limit on R/D areas is treated as SFC (see airStack)
function limTxt(ft){ if(ft<=0) return 'SFC'; if(ft>=60000) return 'UNL'; return ft>=(NZ?15000:11000)? 'FL'+String(Math.round(ft/100)).padStart(3,'0') : 'A'+String(Math.round(ft/100)).padStart(3,'0'); }
const ucfirst=s=>titleCase(s||'');
const APP_BUILT=1798832481454;
/* Geoid: Android (and the W3C spec) give GPS altitude above the WGS84 ellipsoid; SRTM terrain and AIP limits are above
   the EGM96 geoid (~MSL). N = geoid minus ellipsoid, from a 0.25 deg EGM96 grid for 8-46S 104-170E (tools/geoid.py):
   +2 m at YBRS, +62 m at Cairns, -32 m at Perth. iOS reports sea-level altitude already, so it isn't corrected there. */
const GEOID={"src":"EGM96 15' (NGA) via egm96-universal","la0":-33.0,"lo0":164.0,"step":0.25,"rows":65,"cols":65,"cm":"eAt3C4cLrQveC/oL6gvAC64L4QtZDOIMQA1YDUQNMQ06DVYNbQ13DYMNpw3gDRgONw4/DkcOZw6bDs0O6g73DggPKA9WD4MPpQ+7D8IPug+mD5QPjw+bD7EPyA/cD+8PABAQEB8QMBA/EEgQSxBSEGwQmRDLEOsQ6xDTELgQpxCbEE4LRwtQC3MLpgvKC8YLnwt7C40L5wttDOIMGg0WDfwM9AwIDScNQg1fDY0Nzw0ODjEONg43Dk4OfA6pDsEOxw7RDusOEg85D1YPbQ9/D4kPhg93D2oPaQ94D5IPrg/HD9wP8Q8HEBwQJhAkEB8QKhBOEIIQrxC/ELQQmxCGEHUQVRAYCw0LDAsjC00LeAuJC3gLWwtaC5YLCgyGDNcM5wzPDLwMxgzkDAENHQ1GDYYNyg33DQYODA4mDlgOjA6tDrwOyQ7gDvgOBw8NDxYPLQ9LD2MPag9kD18PZA93D5APqQ/DD90P9g8GEAUQ9g/uD/8PLRBhEIEQgxBxEFwQRxAnEOIP3wrVCs8K1QrvChULOAtGCz8LOgtcC7MLJwyEDKkMoAyRDJgMsQzFDNEM5wwXDVYNiw2pDcEN6w0tDnYOsA7ZDvcOEQ8dDxMP+w7rDvUOFQ88D1cPYg9jD2UPbg99D5EPqg/GD94P5w/cD8oPxQ/eDwwQNRBCEDcQIxASEPYPtA87D6UKpQqgCpsKoAq4Ct8KAwsUCxYLJgthC8ALHQxTDGIMZwx5DJQMpAyhDKAMtgzkDBUNPQ1lDaAN9A1TDqoO8Q4pD1APXA9JDyMPAA/zDv4OFg8wD0IPTg9UD1kPYQ9wD4YPnw+yD7YPqw+gD6YPwg/nD/0P+Q/oD9gPxg+SDyAPaQ5rCnQKdgpvCmYKagqHCrIK1QrjCu8KFAtbC60L7AsQDCwMUgx8DJMMkQyDDIIMlgy1DNcMAQ1DDZ0NBA5qDscOFw9SD28PbQ9UDzUPHA8MDwUPCA8RDx0PJw8uDzUPQQ9UD2YPcQ90D3EPdQ+FD6APtg+8D7MPpg+YD3YPGw9xDoINMAo/CksKSwpACjcKQwplCo0KqAq6CtYKCQtIC4ALqgvVCwoMRQxxDIMMfwx3DHUMegyHDKQM2QwmDYIN5Q1JDqgO+A4vD0wPVw9WD0kPMg8WDwAP9g73DvsO/g4DDwwPGA8gDyQPKQ81D0kPYA9xD3cPdQ9wD2oPVQ8SD4YOrQ2dDPcJCgohCjIKMgooCiQKMwpRCm4KhwqkCssK+AogC0ILaAueC+ILJAxXDHQMfgx4DGkMXgxiDH8MsQz0DEUNoQ0EDmIOrw7sDhwPQQ9SD0sPMg8VDwAP8g7oDt8O2w7cDt0O2g7XDuEO/A4cDzMPNg8tDyUPJA8cD/AOgw7NDdwMzAu/CdUJ+AkeCjQKNAopCiIKKQo6ClIKcQqXCrwK2QruCgYLLQtqC7cLBgxJDHQMfwxuDFQMRAxIDGAMhwy/DAsNZg3HDSEOcQ64DvQOHg8vDywPHw8PD/0O5w7QDsAOtg6rDp0OlQ6gDsAO5Q72Du0O1w7HDsAOpg5ZDsgN/gwTDBwLgAmbCccJ/gkqCj0KNQohChAKDQocCjwKZwqQCq4KvwrMCuIKDAtNC58L9Qs4DFkMVwxADCsMJAwuDEQMaAyfDOwMRg2hDfYNQw6EDrcO2w7yDgAPBQ/7DuMOxg6uDpwOig5zDmEOYg56DpcOog6TDnYOWg49DgYOmg34DDQMZAuKCjoJWwmLCckJAwonCi0KGgr/Ce4J8QkNCjkKaAqNCqYKtgrGCt8KCAtDC4kLygv2CwUM/gv0C/QLAAwTDC0MVQyQDNwMMA2BDckNBw48DmwOmg7DDt0O4Q7PDrQOnQ6MDngOWg46DicOKQ42DjoOKQ4HDtkNnA1CDcQMKQyBC9AKCArzCBwJTwmLCcYJ8wkHCgMK7wncCdcJ6AkLCjYKXgqACp0KtwrQCugKBgssC1gLgAuZC6ILpwuxC8QL3Av3CxcMQgx9DMIMCQ1LDYcNwg3/DT8OeA6eDqwOpA6TDoUOeQ5lDkEOEg7pDdINyw3GDbANgg05DdcMYwzlC2YL5ApMCooJqAjdCBYJTwmECa8JywnVCdEJxgnBCckJ3wn9CR4KQQpoCpIKtwrSCuQK9goQCzALTAtcC2QLbQt+C5gLtgvUC/YLIAxUDI4MyQwHDUsNlQ3fDR4OSA5bDl8OXQ5bDlMOPA4RDtgNoA12DVwNRQ0eDdgMbwzxC3ULDAu0ClUKzgkMCVIIlAjUCA4JPQliCX4JkAmaCZ4JoQmqCboJ0AnnCQEKIgpOCnwKowq/CtUK7goOCysLOws7CzcLPAtOC2gLhQujC8UL7QscDFAMjQzWDCgNdg21Dd8N+A0JDhcOHQ4UDvUNwg2EDUYNDw3eDKoMYQz6C3gL8wqJCkYKGArVCVUJlwj5Bz0Iggi+CO0IDwkoCT8JUwllCXYJigmhCboJzQncCewJBgouClkKgQqkCscK7AoLCxwLGQsNCwYLCwscCzILTQttC5MLvgvtCyYMbQy+DAwNTA14DZkNtQ3MDdMNwg2ZDWENJA3kDJ4MTgzsC3YL7QphCu0JqwmXCY4JXAniCDQIsQfuBy0IZwiXCLkI0wjsCAgJJglECWYJiwmuCccJ0QnSCdkJ8AkTCjoKXgqBCqUKxwrfCucK5AreCtwK4QrsCv8KHgtGC3ILnwvSCxIMXgyuDPEMJA1KDWgNfQ1+DWYNOQ0DDcgMhQwsDLYLIgt7CtQJSAnyCN0I9AgGCeAIcwjkB4UHuAfqBxsIRghmCIAImgi5CN8ICQk2CWYJlAm2CccJygnMCdkJ8QkLCiEKNApLCmgKhgqfCrAKuAq6CrgKtwrCCt0KAwstC1ULgAu6CwQMVgyfDNUM+gwTDSANHA0EDdsMqgxyDCkMwAstC3QKqgnvCGUIJQgvCF8IfwhlCA8IrAdmB5YHvAfgB/8HFwgqCD8IXgiICLsI8ggsCWIJjwmtCcAJzwngCfIJ/wkBCgAKAwoSCisKSgpmCnwKiAqKCooKkQqlCsQK5goGCysLYAuqC/wLRgx6DJoMrQy3DLUMogx+DE0MEgzFC1kLwwoGCjYJdgjtB7QHwgf0BxUIBgjOB5oHOQdvB5IHrAfAB80H1gfiB/sHJghfCKAI4wgjCVoJhgmqCckJ5An4Cf8J+AnqCd4J2wniCfIJBwofCjUKRApQClwKbgqECp0KtwraCg8LVwumC+oLGww4DEsMVwxaDEoMIwzpC6ILUQvvCnAK0AkaCWwI6wevB7IH0gfoB90HvweyB+4GLAdUB28HgAeIB4sHkAejB8gHAghJCJUI3wggCVcJhQmtCc8J5gnxCe8J5AnVCcQJtQmrCawJugnRCeoJAQoVCigKPApTCm8KlwrQChQLWwuYC8YL5gv+Cw8MEQz6C8gLgAsuC9oKhAoiCqkJHQmUCCoI8gfnB+8H8QflB9oH5weGBsgG+gYeBzUHQQdFB0sHWgd6B68H9QdGCJkI4wghCVMJfAmeCbkJzAnWCdcJzgm5CZ0JgQlvCW4JegmPCaUJuwnSCewJCgoxCmAKmArTCg4LRAt0C50LvAvLC8QLowtoCxwLxgpwChsKwwljCQAJpAhhCDwIKggdCAoI+wf/ByEIEAZUBpAGvwbeBu8G+AYDBxUHNAdlB6kH/AdTCKMI5AgWCTwJXgl7CZUJqQmyCa8JngmDCWYJTglBCT0JQQlLCV0JeQmgCc0J/gktClkKggqrCtkKDQtAC2YLcwtjCzwLAgu8CmkKDQqsCUwJ9wizCIcIcAhkCFIINAgTCAQIGAhMCKQF6QUvBmgGiwaaBqIGrgbEBugGHQdkB7kHEwhkCKQI0wj4CBkJOAlSCWUJbQlqCV4JTQk7CSkJGQkJCf4I/wgRCTcJagmiCdQJ+QkQCh8KMQpTCokKxQr1CgcL+QrTCpwKVgr9CZMJIwm/CHoIXAhdCGsIbQhXCCwIBQj+ByQIZwhSBZgF5AUkBkkGUwZSBlYGagaSBs0GGgd0B88HHwhcCIoIsQjUCPMICgkUCRIJCgkBCfkI8gjqCN4IzwjECMcI4AgNCUQJeQmgCbQJtQmuCa0Jwwn0CTYKcgqTCpEKbQotCtMJYgnlCHMIJggNCCEISwhqCGgIQggMCOkH8gcpCHQIFgVVBaIF6QUTBhwGEAYHBhEGNgZzBsQGIAd7B8kHBwg4CGQIjAitCMEIxAi7CK4IowidCJoIlwiSCI4IjwieCLwI5ggPCTAJQAlACTQJIwkaCSUJTQmMCc8JAAoLCukJmAkgCZMIDgi1B5wHxAcOCFIIbghWCB0I5AfOB+kHKwhzCNsEDgVWBaEF0wXfBdEFwAXABd4FGAZpBsQGHQdqB6kH3wcRCD4IYQh0CHcIcAhlCFkITghGCEMIRAhMCFsIcwiQCKwIvQi+CLAImgiDCG8IYwhmCH0IqgjlCBoJMQkXCcUIRwi7B00HIQdGB6UHEQhYCGIINAjxB8EHvQfnBygIYgiVBL4E/wRHBXoFiwWABXEFcgWRBcwFHAZ1BssGFQdSB4gHuAfjBwMIGAghCCQIIQgYCAsI/wf6B/8HDQgjCDsIUwhjCGAIRwgbCOoHwAehB4wHfQd4B4QHpAfPB/EH8wfHB3YHHAfjBukGMwejBwkIPQgyCPwHwgenB7cH5gccCEIIRQRtBKYE4gQOBR0FGAUTBSAFSgWNBeEFOgaMBtAGBwc0B1sHfAeWB6oHuwfJB9EH0AfHB74HvQfFB9IH4gf0BwgIFggSCO4HrQdgBxoH4wa2BooGXwY/BjsGWAaLBr4G3AbgBtgG3AYAB0YHmAfYB+0H1geqB4kHiQerB94HCgggCPIDGwRLBHkElwSjBKUErQTIBP0ESgWjBfwFSwaLBrsG4Qb/BhgHLAc/B1IHZQdzB3oHfAd/B4cHkQeWB5kHoQe0B8oHzwetB2MHAQehBlAGBwa7BWkFJQUIBSEFbQXWBT8GlwbWBgEHJAdFB2IHcgdvB1oHQwc+B1cHigfFB/IHBgieA8QD6QMJBCAELQQ3BEoEbgSpBPgEUgWsBfoFNwZmBooGqQbCBtcG6Qb3BgUHEAccByoHPAdOB1cHUwdLB00HYweBB4wHagcZB64GRQboBY4FLAXHBHYEWwSGBO8EfAUOBooG4QYQBxwHEwcDB/MG5wbeBt0G7gYZB1kHngfVB/IHTANqA4YDnwO1A8kD3AP2Ax4EWASmBP8EWQWmBeIFEAY2BlkGeQaSBqIGqgatBrMGvwbVBvAGBgcLBwMH+wYGBygHTAdSByQHyQZcBvcFnwVGBeQEhARKBFEEnwQgBbEFNQabBtsG8QbkBsEGnQaFBn4GhQaVBrMG5QYrB3YHtAfWBwUDIAM3A08DZwOBA5oDtwPeAxgEZQTABBoFZQWdBcUF6AULBi0GSQZZBl0GXAZgBm8GiQakBrMGsQaoBq0G0QYKBzcHNAf0BokGGAa6BW0FIAXOBI0EgAS7BDAFuQUuBn4GqQa4BrEGlQZuBkoGNwY7Bk8GbQaVBssGDQdSB4gHpAfHAuUC/wIYAzMDTwNqA4YDrAPkAzEEjQTmBC8FYQWDBZ4FuwXbBfYFCAYPBhMGGwYvBkoGXwZjBlgGUQZmBqMG8gYpByEH0wZdBugFjAVFBQQFyASrBM0EMgW8BTgGggaVBoYGbgZVBjoGGwYBBvcFBAYmBlQGiAbABvoGLgdTB2IHhQKnAsUC4wIDAyMDPwNZA3sDrQP0A0kEngTkBBYFOAVSBWwFhwWiBbUFwgXMBdwF9AUPBiEGIAYSBg0GKQZtBsEG+QbwBqQGMQa/BWQFHAXdBK4EqATfBE0FzAUpBkoGNgYMBukF0wXFBbgFrQWxBcwF/gU9Bn8GuQbmBgUHFgcZBzoCWgJ6Ap4CxgLtAg4DKgNHA28DpwPtAzYEeASvBNoE/AQbBTYFTgVhBW4FfAWOBagFxgXeBeYF4wXkBfwFMwZ0BqAGmgZeBgEGngVDBfIEqQR1BGoElATlBDsFcQV6BWEFQgUwBS8FOAVCBVEFbgWeBeAFLAZzBqgGxQbPBs0GyAbwAQsCKwJSAn8CrQLVAvYCEwMzA1sDjQPFAwAEOQRuBJsEwATcBPEEAAUNBRsFLgVLBW4FkQWsBb0FywXfBQEGKAZDBkMGIgbkBZIFNAXQBHAEJgQCBAgEKwRRBGkEbwRsBG8EfASUBLME2AQGBUAFhgXSBRwGWQZ/BooGgQZyBmYGtQHQAe0BDgI1AmECjgK4At0C/gIeA0EDaQOXA8sDAAQwBFcEcwSHBJcEpwS6BNME8wQZBUMFagWMBacFvgXUBesF/gUHBv4F2AWQBSgFrAQxBNADlgOBA4MDjgOcA68DygPuAxYEPwRsBKQE5wQzBX8FxAX8BSQGNgYzBiAGCgb6BYgBpgG8Ac4B5QEHAjYCagKdAscC5wICAyADRANvA54DywPvAwsEIgQ4BFEEbgSOBK8E0QT0BBgFPgViBYIFnAWwBcEFzgXOBbIFbAX7BHAE6wOGA1ADPwNEA1IDaAOMA74D9QMoBFUEhAS9BAEFSAWFBbEFzgXfBeMF3AXJBbUFpgVaAXgBgwGFAY0BqAHZARYCUQJ/Ap4CtwLSAvcCIwNQA3gDmQO1A88D6wMLBC4ETwRsBIQEmwS2BNsEBwUzBVYFbAV3BXoFcgVTBRAFpgQpBLcDbQNWA2YDhwOrA9AD/QMxBGgEmQTCBOkEFwVKBXoFmgWqBa4FrwWuBagFnAWMBYEFHAE1ATkBNgE8AVkBjgHMAQECJAI6Ak8CcQKhAtcCCQMxA08DaAOCA6ADwAPfA/wDFAQnBDwEWgSGBL0E9QQeBS8FKgUYBQAF3QSnBFsEBgTBA6QDtgPqAygEXgSHBKsE0gT6BCAFQQVhBYAFngW0BbwFtwWtBaUFoAWaBY8FgQV1BcoA4ADqAPAAAQEmAVsBjwGzAcIBygHbAQICPAJ8ArEC2ALyAgoDJQNDA2EDfgOZA7MD0APyAyAEWwSdBNgE/QQEBfAEzwStBJAEcQRNBCgEEQQZBEYEiwTSBAgFJwU4BUcFWwV0BY4FpgW7BckFzwXLBb8FsQWkBZgFjAV8BWoFWgVtAIkAogC6ANcA/gAqAVIBaAFsAWoBcwGTAccBAQIzAlgCdgKSArMC2AL+AiIDRwNvA50D0wMPBE8EjAS7BNQE0wS/BKMEjQSABHgEcgRrBG4EhQS1BPUEMgVcBW0FbQVpBWwFeAWKBZoFpgWrBasFpQWcBY4FfwVtBVoFRQUwBR4FFwA+AGYAhwClAMQA6AALASMBKgEkARwBIQE4AV8BjQG9AewBGgJJAngCqALbAhIDTgOMA8oDBAQ2BFwEdAR/BIAEfAR6BH4EhQSMBI8EjwSUBKYEygT5BCYFRQVQBUsFQQU8BT4FRgVMBU0FSwVIBUUFQAU3BSgFFQUBBe8E3gTOBNb/AwAuAEwAYAB1AJUAvQDgAO0A3AC3AJMAhwCfANkAKQF8AcUB/wEwAmQCogLpAjMDeAOwA9gD8QP+AwMECAQTBCcEQQRcBHAEeAR2BG8EbAR0BIoEqgTMBOcE9QT2BPAE6QTkBN8E2ATPBMYEwAS9BLsEtASoBJkEjASDBH0EdQSp/9P/9f8HABAAIABAAGoAigCLAGIAHgDd/8P/5/9HAMcAQwGgAdkB/wEqAmkCuQILA04DeAOLA5IDkgOWA6ADtgPWA/sDGgQrBCwEIQQVBBAEEwQhBDcEUgRrBH8EiQSIBIAEcwRjBFEEPwQwBCYEIAQcBBUECgT+A/gD+AP9AwEEh/+l/7b/vf/D/9L/6v///wAA4f+k/1z/Kv8w/3//DACyAEQBogHMAd8B/gE9ApQC6wInA0EDRANAA0EDTANfA3YDkAOnA7YDuAOwA6MDmgOaA6EDrQO9A9AD5gP6AwcECAT8A+gD0QO5A6QDkwOGA3wDcwNnA1gDSgNEA0gDUwNhA2f/c/9z/3P/ev+D/4L/af85///+zf65/tH+H/+i/0cA7wByAbsB0AHUAe8BMgKQAugCHQMoAxsDDAMLAxcDJgMxAzYDNQMvAyQDGAMPAw8DGAMlAzEDPANIA1cDZgNvA2wDXQNHAy8DGgMIA/kC7ALgAtECwAKrApgCiwKJApMCogJB/zj/K/8q/zH/K/8B/7T+X/4r/jf+h/4J/6P/QgDWAFQBrAHXAd8B4gEBAkgCpwL6AiQDIQMEA+UC0wLOAsoCwAKxAqACkQKFAn0CfAKCApECoQKuArcCvgLFAsoCywLCArICngKMAn4CdAJrAmACUwJCAi8CGAIAAuwB4QHgAeYBBP/u/t/+4f7l/sn+fP4R/r79vP0m/uP+u/95AAQBYQGhAc8B6wH5AQgCLAJtAr4CAQMdAwwD3wKsAoICYQJEAicCDQL7AfMB8QHzAfgBAQIPAiACLgI3AjoCOgI1AiwCHgIMAvwB8QHrAecB4AHWAckBuwGqAZYBfwFoAVUBSgFEAbH+nP6W/p7+mf5s/hP+tP2S/eD9of6h/5AANQGFAaEBsgHPAfUBGwI7AmECkgLKAvQC+wLbAp4CWAIYAuABsAGJAW8BZgFqAXUBfgGEAYsBlQGkAbIBvQG/AbsBsAGgAY0BewFsAWQBXwFaAVIBRgE5ASwBHwEQAf0A6QDVAMQAuABi/lz+Yf5l/lT+H/7Y/bH93/19/nD/cgA3AZcBpQGTAZUBuwH4ATMCYAKDAqUCxQLWAscCkwJGAvEBogFhASwBBwHzAPAA+wAIAREBFAEVARsBJwE2AUIBRwFDATgBJwESAf8A8ADmAN8A1wDLAL0ArQCfAJMAhgB3AGYAVABEADUAO/5B/kf+PP4Z/ur9zv3y/XP+Rv86AAkBggGdAYIBZwFzAagB7gEqAlQCcQKMAqECogKAAjkC3AF9ASwB7QDAAKMAlACSAJgAnwCiAKAAngCiAKwAuQDFAMwAzQDGALkApgCTAIMAdwBvAGcAWwBMADoAKQAZAAoA+//s/9v/yf+4/zj+Qv47/hv+7f3R/er9VP4K/+b/rwA1AWgBXgFDAT8BYAGYAc8B8wEKAh4CNgJIAkECFALDAWEBAwG5AIYAZQBPAEMAPQA7ADkANgAyADEANAA9AEcAUABXAFoAWABPAD4AKwAaAA4ACAAEAP3/7//d/8j/tP+i/5H/gf9v/1n/QP8t/jD+Gv7v/cr9z/0a/q7+a/8kAKsA7QD5APAA9gAZAU8BgQGdAaIBoAGmAbUBvQGtAXoBKwHTAIcATgApABAA/v/x/+j/4f/b/9b/1P/W/9z/4//p/+3/7//x/+//5f/U/7//rP+h/57/nv+c/5L/gf9r/1X/Qf8w/x//C//x/tL+9v3r/cz9qP2f/c39O/7W/nf/9v8+AFcAXgBxAKEA5gAoAVIBWwFPAT0BMwEsAR4B+wDDAH8AQAAOAOv/0v++/6z/n/+V/4//iv+I/4j/jf+U/5n/mv+Y/5T/kf+N/4P/cf9b/0f/O/83/zn/Of8y/yT/Ef/9/uv+2v7J/rP+l/52/pz9f/1a/UX9W/2o/SP+rv4m/3T/nP+x/87/AwBPAJ8A3QD9AAAB8QDcAMUApwB+AEkADgDa/7X/nf+N/33/bP9b/1D/Sv9I/0f/Rv9H/0z/Uf9U/1L/S/9D/z7/Of8x/yP/Ef///vL+7f7r/un+5P7b/tD+xP63/qb+kv54/lv+Ov5D/RL95PzW/Pv8U/3I/Tn+kv7O/vr+Kv9q/7j/BgBGAG0AewB4AGsAWAA8ABMA3/+m/3L/T/88/zT/Lv8k/xf/DP8G/wb/CP8J/wj/B/8K/w7/D/8L/wP/+/73/vX+8/7t/uP+1/7N/sb+wf68/rf+tP6z/rL+rf6f/of+af5I/ib+/Py5/H/8cPyY/Oz8Uv2v/fr9PP6C/tb+MP+C/77/3f/k/9v/zP+8/6n/j/9t/0T/G//4/uD+1P7P/sv+xv6//rz+vP7A/sP+xP7D/sL+xP7H/sf+xf6//rr+uf66/r3+vP65/rX+sf6t/qj+of6c/p7+pv6y/rj+sf6b/nv+V/41/rb8Zfwp/CD8Ufym/AP9Vv2f/ez9R/6s/gr/TP9r/2v/Wf9B/yn/Ev/8/uf+0/7A/qz+mf6G/nf+bf5p/mn+av5t/nD+c/52/nf+eP55/nv+ff5//n7+fP56/nr+e/57/nr+ev58/n/+g/6D/n/+e/5//o3+of6z/rf+qf6O/m3+TP5V/P/70/vo+zX8m/z6/Ej9jv3d/Tz+m/7m/gz/D//8/uL+yv6y/pn+gP5t/mH+XP5U/kb+MP4c/hD+EP4X/iD+Jf4m/ib+KP4s/jD+M/41/jf+OP45/jr+Of42/jH+Kv4k/iT+Kv42/kP+Sv5L/kn+TP5b/nT+jf6a/pb+g/5n/kj+3fuQ+4f7zPtB/Lv8G/1e/Zv95P07/oz+vv7H/rP+lv5//m/+YP5J/jD+G/4Q/gz+A/7w/df9w/29/cj92P3l/ef95P3h/eT97f32/fr9+v34/fn9/P3+/f399f3o/dn9z/3N/db95/35/QT+B/4E/gX+Ef4p/kT+Vf5W/kn+M/4W/nH7QPto+9z7bfzn/DP9Xv2K/cv9Hv5n/ov+gf5d/jj+If4X/g3++/3k/dD9xP29/bD9mv2D/Xf9ff2S/aj9sv2v/af9pP2s/bv9x/3K/cf9xP3F/cr9z/3L/b79qv2W/Yj9hv2O/Z79rf20/bL9q/2o/bD9xP3c/e398P3m/dP9uf1A+z77lvsl/K/8Bv0l/Sz9RP2E/dv9Jv5G/jX+CP7c/cL9tv2s/Z39iv17/XT9b/1k/VL9Qv1B/VH9a/1//YT9ev1w/XD9fv2Q/Z39nv2Z/ZX9mf2i/aj9o/2R/Xf9Xv1N/Ub9Sf1R/Vb9Vf1L/T/9OP09/U39Y/1z/Xb9bf1c/UX9XfuT+wj8jPzn/AL96/zS/OP8J/2G/dP97/3Z/av9gP1m/Vn9Tv0//S79Jf0l/Sf9I/0Z/RH9F/0r/UX9V/1Y/U79Rf1J/Vj9av1z/XH9a/1o/W/9ef1//Xf9Yv1D/SX9DP38/PT88Pzt/Of83PzP/Mj8y/zZ/Oz8+vz9/PP84fzI/LT7EvyC/Nb87fzJ/I78cPyM/N78Pv2C/ZL9dv1L/Sj9F/0P/QT98vzh/Nn83Pzi/OT83/zd/Ob8/PwX/Sr9L/0q/Sb9K/03/UL9Rf0//Tf9Nf06/UP9Rf07/ST9BP3g/L78oPyL/ID8e/x5/HX8b/xq/Gz8dfyD/Iz8iPx4/F78P/w="};
const GEO=(()=>{ if(!GEOID) return null; const b=atob(GEOID.cm), a=new Int16Array(b.length>>1); for(let i=0;i<a.length;i++) a[i]=((b.charCodeAt(2*i)|b.charCodeAt(2*i+1)<<8)<<16)>>16; return {...GEOID,a}; })();
function geoidN(la,lo){ const G=GEO; if(!G) return null; const y=(G.la0-la)/G.step, x=(lo-G.lo0)/G.step; if(!(y>=0&&x>=0&&y<=G.rows-1&&x<=G.cols-1)) return null;
  const r=Math.min(G.rows-2,Math.floor(y)), c=Math.min(G.cols-2,Math.floor(x)), fy=y-r, fx=x-c, v=(i,j)=>G.a[(r+i)*G.cols+c+j];
  return ((v(0,0)*(1-fx)+v(0,1)*fx)*(1-fy)+(v(1,0)*(1-fx)+v(1,1)*fx)*fy)/100; }
const GPS_ELLIPSOID=!/iPhone|iPad|iPod/.test(navigator.userAgent) && !(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);   // ms, set by assemble.py
const META=DATA.meta||{}, ASRC=META.airspace==='CAA NZ'?'CAA NZ':META.airspace==='DAH'?'DAH':'XC';
const SRC={Z:'CAA NZ',E:'ERSA',X:'XC Aus',V:'VATPAC',O:'OurAirports'};
function chip(src){ if(!src) return ''; const off=['ERSA','DAH','AIP','CAA NZ','VTC','VNC','VTC/VNC'].includes(src); return `<span class="src ${off?'off':'unv'}">${src}</span>`; }
function baAt(la,lo){ return aspNear(la,lo).find(x=>x.k==='BA'&&inAsp(x,la,lo)); }
/* ---------- New Zealand (NZ build only) ----------
   There is no national default CTAF. The frequency for where you are is, in order: the tower of the control zone you're in; ATC
   in a CTA (the files give no frequency: on the chart); the MBZ or CFZ at your position and level (CAA NZ data); an unattended
   aerodrome within 10 NM and below 3,000 ft above it (AIP NZ flight service, else OurAirports, unofficial, else 119.1); else the
   FIS area's frequency (AIP NZ GEN 3.4 charts), none where they show no reliable coverage.
   nzAt(la,lo,alt) -> {lab TWR|ATC|MBZ|CFZ|CTAF|FIS, f, who (short), cn (spoken name / note), src, z, ad, b, key} */
const nzZones=(la,lo,alt)=>{ const t=terrainFt(la,lo)||0; return aspNear(la,lo).filter(z=>z.k==='BA'&&inAsp(z,la,lo)&&(alt==null||(alt>=limFt(z.lo,z.lok,t,0)-50&&alt<limFt(z.hi,z.hik,t,0)))).sort((a,b)=>(a.x.z==='MBZ'?0:1)-(b.x.z==='MBZ'?0:1)); };
const nzAg=L=>L.map(q=>esc(q[0]+(q[1]?' '+q[1]:''))).join(' or '), nzPla=(la,lo,nm)=>(DATA.pla||[]).map(p=>[p,distBrg(la,lo,p[2],p[3])[0]]).filter(q=>q[1]<=nm).sort((a,b)=>a[1]-b[1]);   /* low flying zones and parachute landing areas: who to ask */
const nzZN=z=>titleCase(z.n)+' '+z.x.z;
const nzTop=x=>x.hik==='AGL'? x.hi+' ft AGL' : x.x.uh? (x.x.ht&&x.x.ht.length<40? x.x.ht : 'top on the chart') : limTxt(x.hi), nzLim=z=>`${z.x.lt||limTxt(z.lo||0)}–${nzTop(z)}`;
// transponder mandatory, with its band where the register gives one that isn't the whole zone
const nzTm=z=>!z.x.tm? '' : Array.isArray(z.x.tm)&&(z.x.tm[0]>(z.lo||0)||z.x.tm[1]<z.hi&&!z.x.uh)? `transponder mandatory ${z.x.tm[0]?limTxt(z.x.tm[0]):'SFC'}–${limTxt(z.x.tm[1])}` : 'transponder mandatory';
const nzCall=z=>(z.x.call||titleCase(z.n)+' traffic').replace(/\s*traffic$/i,'');   // the name said on the radio, as published
const nzOther=(a,k,f)=>{ const o=[...new Set((a.x||[]).filter(x=>x[0]===k&&x[2]!==f).map(x=>x[2]))]; return o.length? ' · also '+o.join(', ') : ''; };   // other published frequencies for the same service
// tower off watch: the hours aren't in this data, so a tower counts as open until you say otherwise (12 h, on the aerodrome card)
const NZOFF=ls.get('twrOff',{}), nzTwOff=a=>!!(NZOFF[a.i]&&Date.now()-NZOFF[a.i]<12*3600e3);
const nzOffBtn=a=>`<button type="button" class="btn" data-twoff="${a.i}" style="padding:4px 8px;font-size:11px;min-height:32px">${nzTwOff(a)?'Tower is back on watch':'Tower is off watch'}</button>`;
document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-twoff]'); if(!b) return; const i=b.dataset.twoff; if(NZOFF[i]&&Date.now()-NZOFF[i]<12*3600e3) delete NZOFF[i]; else NZOFF[i]=Date.now(); ls.set('twrOff',NZOFF); NX.key=''; render(); });
function nzAt(la,lo,alt,AS){ const t=terrainFt(la,lo)||0; alt=alt==null?t:alt; AS=AS||airStack(la,lo,t);
  const b=AS.bands.find(q=>alt>=q.L-50&&alt<q.H), k=b&&(b.k==='CTR'?b.ctrCls:b.k);
  if(b&&b.k==='CTR'){ const ad=ctrApp(b).ad; return {lab:'TWR',f:b.f||null,who:ad?ad.i:'',cn:(ad?callName(ad.n,ad.i):titleCase(b.n))+' Tower'+(ad?nzOther(ad,'TWR',b.f):''),src:ad&&ad.xS==='Z'?'CAA NZ':'OurAirports',ad,b,key:'T'+(b.f||'')+(ad?ad.i:b.n)}; }
  if(b&&/^[ACD]$/.test(k)) return {lab:'ATC',f:null,who:'class '+k,cn:titleCase(b.n)+' · frequency on the chart',src:null,b,key:'A'+b.n};
  const z=nzZones(la,lo,alt)[0]; if(z) return {lab:z.x.z,f:z.f,who:titleCase(z.n)+(z.x.tm?' · TM':''),cn:nzCall(z)+' traffic',src:'CAA NZ',z,b,key:'Z'+z.f+z.n};
  let ad=null,d=0; for(const a of DATA.ap){ if(Math.abs(a.la-la)>0.17||Math.abs(a.lo-lo)>0.25||a.t==='H'||alt>(a.e||0)+3000) continue;
    const q=distBrg(la,lo,a.la,a.lo)[0]; if(q>10||(ad&&q>=d)) continue; if((a.x||[]).some(x=>x[0]==='TWR')&&!nzTwOff(a)) continue; ad=a; d=q; }
  if(ad){ const CI=ctafInfo(ad); if(CI.f) return {lab:CI.lab||'CTAF',f:CI.f,who:ad.i,cn:callName(ad.n,ad.i)+' traffic',src:CI.src,ad,b,key:'C'+CI.f+ad.i}; }
  const fa=nzFis(la,lo); if(fa&&fa.f&&!(b&&b.out)) return {lab:'FIS',f:fa.f,who:unitShort(ucfirst(fa.n)),cn:ucfirst(fa.n),src:'CAA NZ',fis:fa,b,key:'F'+fa.f};
  return {lab:'FIS',f:null,who:fa?'no reliable cover':'on the chart',cn:fa?'No reliable FIS coverage: '+fa.x.fn:'FISCOM frequency on the chart',src:null,b,key:'F'}; }
const nzFis=(la,lo)=>aspNear(la,lo).find(x=>x.k==='FIA'&&inAsp(x,la,lo));
// the FIS chart's notes for a place: a tower giving FIS outside its hours, coverage hatched as unreliable
const NZBAD=(DATA.fisBad||[]);
function nzFisNote(la,lo){ const z=nzFis(la,lo), o=[]; if(z&&z.x.fn) o.push(z.f? z.x.fn : 'no reliable coverage: '+z.x.fn);
  if(!(z&&!z.f)&&NZBAD.some(p=>{ let c=false; for(let i=0,j=p.length-1;i<p.length;j=i++){ const a=p[i],b=p[j]; if((a[0]>la)!==(b[0]>la)&&lo<(b[1]-a[1])*(la-a[0])/(b[0]-a[0])+a[1]) c=!c; } return c; })) o.push('coverage unreliable here (chart)');
  return o.join(' · '); }
function nzCtafInfo(a){ const z=nzZones(a.la,a.lo,(a.e||0)+1000)[0]||nzZones(a.la,a.lo,(a.e||0)+100)[0], oa=a.c? {f:a.c,src:'OurAirports'} : null, fs=(a.x||[]).find(x=>x[0]==='AFIS'), tw=(a.x||[]).some(x=>x[0]==='TWR');
  if(z) return {f:z.f, src:'CAA NZ', lab:z.x.z, z, note:nzZN(z)+' '+nzLim(z)+(z.x.tm?' · '+nzTm(z):'')+(z.x.int?` · report every ${z.x.int} min`:'')+(z.x.hr?' · hours: '+z.x.hr:''), other:oa&&oa.f!==z.f?oa:null};
  if(fs) return {f:fs[2], src:'CAA NZ', note:titleCase(fs[1])+' · outside its hours: check AIP NZ Vol 4', other:oa&&oa.f!==fs[2]?oa:null};
  if(oa) return {f:oa.f, src:oa.src, note:'Unofficial: check the AIP NZ Vol 4 page or the chart'+(tw?' (tower off watch)':'')};
  if(tw) return {f:null, src:'OurAirports', note:'Tower aerodrome: the off-watch frequency is in AIP NZ Vol 4'};
  return {f:'119.1', src:'AIP', note:'Unattended aerodrome default, only where AIP NZ Vol 4 lists no other frequency: this app doesn\'t have Vol 4, so check it'}; }
/* MBZ row (#sMbz): an MBZ within 5 NM ahead or the one you're in: frequency, transponder, the call, and the time since you last
   called (a tap marks a call as made). Reminder after the zone's own reporting interval (CAA register), or a time you set. */
const MBZ={n:null,t:0,call:0,min:ls.get('mbzMin',-1),said:0};   // min: -1 = the zone's published interval, 0 = off
function nzMbzUI(){ const box=$('sMbz'); if(!NZ||!st.pos){ if(!box.hidden) box.hidden=true; return; }
  const alt=st.alt!=null?st.alt:0, now=Date.now(), q=st.nzNow, inz=q&&q.z&&q.z.x.z==='MBZ'? q.z : null, nx=NX.mbz&&NX.mbz.d<=5? NX.mbz : null;
  if(inz){ if(MBZ.n!==inz.n+inz.f){ MBZ.n=inz.n+inz.f; MBZ.t=now; if(!(now-MBZ.call<120e3&&MBZ.cn===MBZ.n)) MBZ.call=0; } } else MBZ.n=null;
  const z=inz||(nx&&nx.z); if(!z||st.out){ box.hidden=true; return; }
  const cs=sayCallsign($('cSign').value)||'[callsign]', ty=$('cType').value.trim()||'[type]', nm=nzCall(z), every=MBZ.min<0? z.x.int||0 : MBZ.min, p=nzPosTxt(st.pos[0],st.pos[1]);
  const call=`${nm} traffic, ${ty} ${cs}, ${p}, ${sayLevel(st.alt).replace(/<[^>]+>/g,'')}, ${inz?'':'entering the MBZ, '}[intentions], ${nm}.`;
  const since=t=>{ const m=Math.floor((now-t)/60e3); return m<1?'under a minute':m+' min'; };
  const due=inz&&every>0&&now-(MBZ.call||MBZ.t)>=every*60e3;
  box.className='st nxcls mbz'+(due||!inz||!MBZ.call?' amber':''); box.hidden=false; box.dataset.z=z.n+z.f;
  box.innerHTML=`<small>${inz?'IN MBZ':'MBZ AHEAD'}</small><b>${esc(z.f)}</b><small class="x">called ✓</small><span>${esc(nm)} ${inz?'':(nx.d<10?nx.d.toFixed(1):Math.round(nx.d))+' NM · '}${esc(nzLim(z))}${z.x.tm?` · <b class="stt">${nzTm(z)}</b>`:''}${z.x.int?` · report every ${z.x.int} min`:''} · ${inz? (MBZ.call? 'last call '+since(MBZ.call)+' ago' : 'no call marked · in '+since(MBZ.t)) : 'call before you enter'}${due?' · <b class="stt">call again</b>':''}<br>${esc(call)}</span>`;
  if(SAY.cls){ if(!inz) say('mbz|'+z.n, `M B Z ahead, ${Math.max(1,Math.round(nx.d))} mile${Math.round(nx.d)>1?'s':''}, ${nm}, ${sayFreq(z.f)}${z.x.tm&&(!Array.isArray(z.x.tm)||alt>=z.x.tm[0]-50&&alt<=z.x.tm[1])?', transponder mandatory':''}`, 10*60e3);
    else if(due) say('mbzr|'+z.n, `Position report, ${nm}, ${sayFreq(z.f)}`, 60e3); } }
// "5 miles north-east of Taupo": from the nearest aerodrome within 25 NM, else the nearest town
function nzPosTxt(la,lo){ return sosPlace(la,lo)||'[position]'; }
function ctafInfo(a){
  if(NZ) return nzCtafInfo(a);
  const other = a.c && a.cS!=='E' ? {f:a.c, src:SRC[a.cS]||a.cS} : null;
  if(a.cS==='E') return {f:a.c, src:'ERSA', note:a.ct?'When tower not active':'Common traffic advisory', afru:a.afru};
  if(a.s==='E' && a.x && a.x.some(x=>x[0]==='TWR')) return {f:null, src:'ERSA', note:'No CTAF published: tower aerodrome'};
  const ba=baAt(a.la,a.lo);
  // a discrete CTAF printed on the VTC/VNC for an aerodrome ERSA has no CTAF for (AIP ENR 1.1 9.1.6: "the CTAF (126.7MHz or the
  // discrete frequency as published)" for aerodromes on aeronautical charts); a.cc = [freq, 'VTC'|'VNC'|'VTC/VNC', sheets] from tools/chart_ctaf.json
  if(a.cc) return {f:a.cc[0], src:a.cc[1], note:'Charted on the '+a.cc[2]+' (not in ERSA)', other: ba&&ba.f!==a.cc[0]? {f:ba.f, src:titleCase(ba.n)+' broadcast area'} : other&&other.f!==a.cc[0]?other:null};
  if(ba) return {f:ba.f, src:ASRC, note:titleCase(ba.n)+' broadcast area', other: other&&other.f!==ba.f?other:null};
  return {f:'126.7', src:'AIP', note: a.s==='E'?'ERSA lists no CTAF: AIP default':'Not listed in ERSA: AIP default CTAF', other: other&&other.f!=='126.7'?other:null};
}
function unitFor(kind,name,mid,la,lo){ // controlling unit from the ATC sector data
  const secs=sectorsAt(la,lo,mid), w=(name||'').split(/[ /]/)[0].toLowerCase();
  const m=s=>s.n.toLowerCase().startsWith(w);
  let s=null;
  if(kind==='A') s=secs.filter(x=>x.k==='CTR'||x.k==='FSS').sort((a,b)=>(a.hi-a.lo)-(b.hi-b.lo))[0];
  if(kind==='CTR'||kind==='D') s=secs.find(x=>x.k==='TWR'&&m(x))||secs.find(x=>x.k==='TWR')||secs.find(x=>x.k==='APP'&&m(x));
  if(!s) s=secs.find(x=>x.k==='APP'&&m(x)&&!/centre/i.test(x.n))||secs.find(x=>x.k==='APP'&&!/centre/i.test(x.n))||secs.find(x=>x.k==='CTR'||x.k==='FSS');
  return s? {f:s.f, unit: s.k==='CTR'? s.cs+' ('+s.n+')' : s.n} : {};
}
// Class D that ERSA says becomes Class G outside tower hours ("Outside TWR HR airspace becomes Class G").
// Only the plain statement is used; anything more complex (Avalon E, Alice Springs, Albury...) is left as published.
const REV=DATA.ap.filter(a=>a.x&&a.x.some(x=>x[0]==='TWR')).map(a=>{
  const t=(a.cnotes||[]).concat(...Object.values(a.proc||{})).join(' ');
  const m=t.match(/Outside TWR HRS?,?\s*(?:[A-Z][A-Za-z ]+ Class D airspace|airspace) becomes Class G\b(?! and)[^.]*\./);
  return m? {a, w:callName(a.n).split(' ')[0].toUpperCase()+' ', ev:m[0]} : null; }).filter(Boolean);
// owner's choice (1 Nov 2026): Avalon's zone is treated as Class G outside tower hours too (its ERSA reversion has conditions)
for(const c of ['YMAV']){ const a=DATA.ap.find(x=>x.i===c); if(a&&!REV.some(r=>r.a===a)) REV.push({a, w:callName(a.n).split(' ')[0].toUpperCase()+' ', ev:'Outside tower hours the Avalon CTR is not active: Class G below the Avalon CTA E1 (700 ft AGL), Class E above (app setting; check ERSA and the ATIS)'}); }
function revAd(x){ if(x.k!=='CTR'&&x.k!=='D') return null;
  if(NZ){ const ad=x.k==='CTR'&&Object.keys(NZOFF).length? ctrApp(x).ad : null; return ad&&nzTwOff(ad)? {a:ad,ev:'Tower off watch (set by you): see AIP NZ for what the zone becomes'} : null; }
  const r=REV.find(r=>x.n.startsWith(r.w)); if(!r) return null;
  const ts=twrStatus(r.a); return ts&&!ts.on? r : null; }
const nzCovers=(la,lo)=>la<-33.5&&la>-48.2&&lo>165.5&&lo<180;
function airStack(la,lo,gnd){
  const hit=aspAt(la,lo), rev=[];
  const ctl=hit.filter(x=>'A C D E CTR'.split(' ').includes(x.k)).filter(x=>{ const r=revAd(x); if(r){ rev.push({x,...r}); return false; } return true; });
  const bcta=ctl.length? Math.min(...ctl.map(x=>limFt(x.lo,x.lok,gnd,0))) : 99999;
  const L=x=>limFt(x.lo,x.lok,gnd,bcta), H=x=>limFt(x.hi,x.hik,gnd,bcta);
  const bands=[];
  for(const x of ctl){
    const b={...x,L:L(x),H:H(x)}; if(b.H<=b.L) continue;
    const mid=(b.L+Math.min(b.H,b.L+3000))/2;
    if(x.k==='CTR'){ const m=x.n.match(/\(([A-Z])\)/); b.ctrCls=x.x.cc||(m?m[1]:'D'); }
    if(x.k==='E'){ const ef=hit.find(e=>e.k==='EF' && L(e)<=mid && H(e)>mid);
      if(ef){ b.f=ef.f; b.unit=ucfirst(ef.n)+' (E frequency)'; b.us=ASRC; } }
    if(!b.f && x.x.u && x.x.u.length){
      let u=x.x.u[0];
      if(x.x.u.length>1){ const vs=sectorsAt(la,lo,mid).map(s=>s.f); u=x.x.u.find(e=>vs.includes(e[1]))||u;
        b.alt=x.x.u.filter(e=>e!==u).map(e=>e[0]+' '+e[1]); }
      b.f=u[1]; b.unit=u[0]; b.us=NZ?'CAA NZ':'ERSA'; }
    if(!b.f){ const u=unitFor(x.k==='CTR'?'CTR':x.k,x.n,mid,la,lo); b.f=u.f; b.unit=u.unit; b.us=u.f?'VATPAC':null; }
    bands.push(b);
  }
  if(bcta>0){
    const fias=hit.filter(x=>x.k==='FIA');
    for(const f of fias){ const fl=L(f), fh=Math.min(H(f),bcta); if(fh>fl) bands.push({k:'G',n:ucfirst(f.n),L:fl,H:fh,f:f.f,unit:ucfirst(f.n),us:ASRC}); }
    /* no FIA and no controlled airspace here: Australia's data doesn't reach this point (New Zealand, Norfolk Island), so not class G
       but "no data" (29 Dec 2026: at Wellington the app said class G) */
    if(!fias.length) bands.push({k:'G',n:'Class G',L:0,H:bcta,f:null,unit:null,out:NZ? !nzCovers(la,lo) : !ctl.length});
  }
  const ba=hit.filter(x=>x.k==='BA').map(x=>({...x,L:L(x),H:H(x)}));
  // R/D areas with 'NOTAM' limits (activated by NOTAM, extent set by NOTAM): keep them, from SFC and to UNL as a worst case, flagged
  const prd=hit.filter(x=>x.k==='R'||x.k==='Q').map(x=>{ const st=suaStatus(x.n.split(' ')[0]), b={...x,L:x.lok==='NOTAM'?0:L(x),H:x.hik==='NOTAM'?99999:H(x),ntm:x.lok==='NOTAM'||x.hik==='NOTAM',st};
    if(st&&st.s==='act'&&st.lo!=null&&st.hi!=null){ b.L=st.agl?st.lo+gnd:st.lo; b.H=st.agl?st.hi+gnd:st.hi; b.ntm=false; b.nl=true; }   // limits from the activating NOTAM ("PARTIAL ACT ... SFC TO 2500FT AMSL")
    return b; }).filter(x=>x.L<20000);
  // resolve vertical overlaps: CTR > D > C > A > E > G, then merge
  const PR={CTR:6,D:5,C:4,A:3,E:2,G:1};
  // FIA limits cut too, so a gap between controlled bands takes each FIA's own frequency (over Barwon Heads: 4,500-8,500 ft 123.35,
  // above that 135.3); within a controlled band they change nothing (the band wins, and equal neighbours merge again)
  const top_=bands.length? Math.max(...bands.map(b=>b.H)) : 0;
  const fcut=hit.filter(x=>x.k==='FIA').flatMap(x=>[L(x),x.hik==='BCTA'?null:H(x)]).filter(v=>v!=null&&v>0&&v<top_);
  const cuts=[...new Set(bands.flatMap(b=>[b.L,b.H]).concat(fcut))].sort((a,b)=>a-b), segs=[];
  for(let i=0;i<cuts.length-1;i++){
    const lo_=cuts[i], hi_=cuts[i+1], m=(lo_+hi_)/2;
    let top=bands.filter(b=>b.L<=m&&b.H>m).sort((a,b)=>PR[b.k]-PR[a.k])[0];
    // a gap between controlled bands (over Geelong: Avalon E to A045, then nothing to the E at 12,500): class G, on the FIA
    // frequency there (1 Dec 2026: 6,000 ft there read class A, the top band, as no band held it)
    if(!top){ const fi=hit.find(x=>x.k==='FIA'&&L(x)<=m&&(H(x)>m||x.hik==='BCTA'));   /* an FIA 'to the base of CTA' covers a gap between controlled bands too */ top=fi? {k:'G',n:ucfirst(fi.n),L:lo_,H:hi_,f:fi.f,unit:ucfirst(fi.n),us:ASRC} : {k:'G',n:'Class G',L:lo_,H:hi_,f:null,unit:null}; }
    const last=segs[segs.length-1];
    if(last && last.H===lo_ && (last.src===top || (last.k===top.k && last.f===top.f))) last.H=hi_;
    else segs.push({...top,src:top,L:lo_,H:hi_});
  }
  return {bands:segs,prd,bcta,ba,rev};
}

/* ---------- SRTM terrain (app/terrain/*.bin.z, built by tools/fetch_srtm.py) ---------- */
// rainbow topographic ramp (Options): elevation ft -> colour, sea level teal to purple on the highest ranges (Kosciuszko 7,310 ft)
const TER_RB=[[0,[38,150,160]],[300,[60,170,110]],[1000,[120,190,80]],[2000,[200,210,80]],[3000,[245,200,70]],[4000,[240,150,60]],[5000,[220,90,60]],[6000,[180,60,120]],[7300,[130,60,170]]];
function terRainbow(t){ let i=1; while(i<TER_RB.length-1&&t>TER_RB[i][0]) i++; const [a,ca]=TER_RB[i-1], [b,cb]=TER_RB[i], f=Math.max(0,Math.min(1,(t-a)/(b-a)));
  return `rgb(${ca.map((v,k)=>Math.round(v+(cb[k]-v)*f)).join(',')})`; }
const TER={idx:null,have:new Set(),sea:new Set(),tiles:new Map(),busy:new Set(),ok:false};
async function terInit(){
  try{ const r=await fetch('terrain/index.json',{cache:'no-cache'}); if(!r.ok) return; TER.idx=await r.json();
    TER.have=new Set(TER.idx.tiles||[]); TER.sea=new Set(TER.idx.sea||[]); TER.ok=TER.have.size>0 && typeof DecompressionStream!=='undefined'; setFoot(); render(); }catch(e){}
}
function tName(la0,lo0){ return (la0<0?'S':'N')+String(Math.abs(la0)).padStart(2,'0')+(lo0<0?'W':'E')+String(Math.abs(lo0)).padStart(3,'0'); }
async function terLoad(n){
  if(TER.busy.has(n)) return; TER.busy.add(n);
  try{ const r=await fetch('terrain/'+n+'.bin.z'); if(!r.ok) throw 0;
    const buf=await new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
    TER.tiles.set(n,new Int16Array(buf)); TER.ver=(TER.ver||0)+1; render(); }catch(e){ TER.tiles.set(n,null); setTimeout(()=>{ if(TER.tiles.get(n)===null){ TER.tiles.delete(n); TER.busy.delete(n); } },30000); }   // failed (no signal yet?): try again in 30 s
}
function terrainFt(la,lo){ // max of the 4 surrounding posts (15" since 1 Dec 2026, 30" before), feet; null = unknown
  if(!TER.ok) return null;
  const la0=Math.floor(la), lo0=Math.floor(lo), n=tName(la0,lo0);
  if(TER.sea.has(n)) return 0;
  if(!TER.have.has(n)) return null;
  const t=TER.tiles.get(n); if(t===undefined){ terLoad(n); return null; } if(t===null) return null;
  const N=Math.round(Math.sqrt(t.length))-1, fy=(la0+1-la)*N, fx=(lo-lo0)*N;   // posts per side from the tile itself: an older cached tile still reads right
  const y=Math.min(N-1,Math.floor(fy)), x=Math.min(N-1,Math.floor(fx)), W=N+1;
  const m=Math.max(t[y*W+x],t[y*W+x+1],t[(y+1)*W+x],t[(y+1)*W+x+1]);
  return m*3.28084;
}
// terrain tiles stored for offline use (1 Dec 2026, Michael: "add terrain download status/progress to the start screen"): the
// count of tiles in the cache, and whether they are an older spacing than the index (30" tiles after the 15" update: one stored
// tile is unpacked and its posts per side compared with the index's n). Old tiles count as not stored, so the loading screen
// and the Offline line show the new set downloading. {n, want, old, res}
const TERS={t:0,r:null};
async function terStored(){ if(TERS.r&&Date.now()-TERS.t<2500) return TERS.r;
  const c=await caches.open('radio-nz-terrain'), ks=(await c.keys()).filter(k=>/\.bin\.z$/.test(k.url)), want=TER.have.size, n0=(TER.idx&&TER.idx.n)||0;
  let old=false;
  if(ks.length&&n0&&typeof DecompressionStream!=='undefined'){ try{ const r=await c.match(ks[0]); const b=await new Response(r.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer(); old=Math.round(Math.sqrt(b.byteLength/2))!==n0; }catch(e){} }
  TERS.t=Date.now(); return TERS.r={n: old? 0 : Math.min(ks.length,want), want, old, res:(TER.idx&&TER.idx.res)||30}; }
function terPrefetch(la,lo){ if(!TER.ok) return; for(let a=-2;a<=2;a++) for(let b=-2;b<=2;b++){ const n=tName(Math.floor(la)+a,Math.floor(lo)+b); if(TER.have.has(n)&&!TER.tiles.has(n)) terLoad(n); } }

/* ---------- navigation points: VFR waypoints (ERSA), navaids (DAH + ERSA freq), IFR waypoints (DAH) ---------- */
const VW=(DATA.vw||[]).map(([c,n,la,lo])=>({k:'VFR',c,n,la,lo}));
const NA=(DATA.na||[]).map(([c,t,n,la,lo,f])=>({k:'NAV',c,t,n,la,lo,f}));
const VWby=new Map(VW.map(p=>[p.c,p]));
function findPoint(q){
  q=decodeSpoken(q); if(!q) return null;
  const a=DATA.ap.find(x=>x.i===q); if(a) return {k:'AD',c:a.i,n:a.n,la:a.la,lo:a.lo};
  { const uw=WPTS.find(w=>w.n===q); if(uw) return wpPt(uw); }   // one of your own waypoints, by its exact name
  if(VWby.has(q)) return VWby.get(q);
  const nv=NA.filter(p=>p.c===q); if(nv.length){ const ref=st.pos||[-30,135]; return nv.sort((x,y)=>distBrg(ref[0],ref[1],x.la,x.lo)[0]-distBrg(ref[0],ref[1],y.la,y.lo)[0])[0]; }
  const iw=(DATA.iw||[]).find(w=>w[0]===q); if(iw) return {k:'IFR',c:iw[0],n:'IFR waypoint',la:iw[1],lo:iw[2]};
  const ref=st.pos||(GO?[GO.la,GO.lo]:[-37.8,145]), near=L=>L.length? L.map(p=>[distBrg(ref[0],ref[1],p.la,p.lo)[0],p]).sort((x,y)=>x[0]-y[0])[0][1] : null;
  const exact=[...VW.filter(p=>p.n===q), ...DATA.ap.filter(x=>x.n.toUpperCase()===q).map(x=>({k:'AD',c:x.i,n:x.n,la:x.la,lo:x.lo})), ...TOWNS.filter(t=>t.c===q)];
  const byName=near(exact)||near(VW.filter(p=>p.n.startsWith(q)&&q.length>=4));   // 'LILYDALE' is a Tasmanian VFR waypoint as well as the town: the nearest wins
  if(byName) return byName;
  const f=searchPoints(q,1)[0]; return f&&f.sc>=60? f.p : null;
}
function ptDesc(p){ if(p.k==='FP'||p.k==='USR') return p.n; if(p.k==='TOWN') return (p.t==='S'?'Suburb · ':'Town · ')+p.n+(p.ste?', '+p.ste:'')+(p.t==='M'?' (major urban)':p.t==='L'?' (locality)':''); return p.k==='VFR'?'VFR waypoint · '+titleCase(p.n) : p.k==='NAV'?`${p.t} · ${titleCase(p.n)}${p.f?' · '+p.f:''}` : p.k==='AD'?'Aerodrome · '+titleCase(p.n) : 'IFR waypoint'; }
function nearestVFR(la,lo,maxNm){ let best=null,bd=maxNm; for(const p of VW){ if(Math.abs(p.la-la)>maxNm/60+.02) continue; const d=distBrg(la,lo,p.la,p.lo)[0]; if(d<bd){bd=d;best=p;} } return best?{p:best,d:bd}:null; }
let GO=ls.get('goto',null);
/* ---------- flight plan (GPX) ---------- */
let FP=ls.get('fp',null);   // {name, pts:[{n,la,lo,desc}], i:active index}
function parseGPX(xml){
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw new Error('That file is not valid GPX/XML.');
  const pick=tag=>[...doc.getElementsByTagName(tag)];
  let nodes=pick('rtept'), kind='route'; if(!nodes.length){ nodes=pick('wpt'); kind='waypoints'; } if(!nodes.length){ nodes=pick('trkpt'); kind='track'; }
  if(!nodes.length) throw new Error('No route, waypoints or track found in that GPX file.');
  let pts=nodes.map((n,k)=>{ const la=parseFloat(n.getAttribute('lat')), lo=parseFloat(n.getAttribute('lon'));
    const nm=(n.getElementsByTagName('name')[0]?.textContent||'').trim(), ds=(n.getElementsByTagName('desc')[0]?.textContent||'').trim();
    const cm=(n.getElementsByTagName('cmt')[0]?.textContent||'').trim(), al=/^(?:ALT (\d{1,5}))?\s*(LAND|NOLAND)?\s*(REFUEL)?$/.exec(cm);   // leg altitude and Land mark saved by this app
    return {n:nm||('WP'+(k+1)), la, lo, gd:ds, ...(al&&al[1]&&k?{alt:+al[1]}:{}), ...(al&&al[2]?{land:al[2]==='LAND'}:{}), ...(al&&al[3]?{refuel:true,land:true}:{})}; }).filter(p=>isFinite(p.la)&&isFinite(p.lo));
  if(!pts.length) throw new Error('No usable coordinates in that GPX file.');
  if(kind==='track' && pts.length>60){ const step=Math.ceil(pts.length/60); pts=pts.filter((p,k)=>k%step===0||k===pts.length-1); }
  // label from the AIP where the name or position matches
  for(const p of pts){ const m=findPoint(p.n.split(/[\s(]/)[0]);
    if(m && distBrg(p.la,p.lo,m.la,m.lo)[0]<2){ p.desc=ptDesc(m); p.c=m.c; }
    else if(p.gd) p.desc=p.gd+' (from GPX)';
    else { const nv=nearestVFR(p.la,p.lo,1); p.desc= nv? `user point, ${nv.d.toFixed(1)} NM from ${titleCase(nv.p.n)}` : 'user point'; } }
  const own=el=>el&&[...el.children].find(c=>c.localName==='name')?.textContent;   // the element's own <name>, not a point's
  const nm=(own(doc.getElementsByTagName('rte')[0])||own(doc.getElementsByTagName('trk')[0])||own(doc.getElementsByTagName('metadata')[0])||'').trim();
  return {name: nm || pts[0].n+' – '+pts[pts.length-1].n, kind, pts, i: pts.length>1?1:0};
}
function fpSet(fp){ FP=fp; ls.set('fp',FP); if(FP) fpGo(); render(); }
/* ---------- saved flight plans (rcnz_plans: [{id, name, t (saved ms), pts:[{n, c, la, lo, desc, alt, land, ...}]}], newest first) ---------- */
let PLANS=ls.get('plans',[]); if(!Array.isArray(PLANS)) PLANS=[];
const fplRoute=pts=>pts.filter(p=>!p.cg).map(p=>p.c||p.n||'WP').join(' → ');   // a coast leg's turn points aren't part of the route's name
const fplDist=pts=>{ let D=0; for(let k=1;k<pts.length;k++) D+=distBrg(pts[k-1].la,pts[k-1].lo,pts[k].la,pts[k].lo)[0]; return D; };
const fplPts=pts=>JSON.parse(JSON.stringify(pts.map(p=>{ const q={...p}; delete q.seq; return q; })));   // a copy without run-time state
const fplSame=(a,b)=>a.length===b.length&&a.every((p,k)=>Math.abs(p.la-b[k].la)<1e-6&&Math.abs(p.lo-b[k].lo)<1e-6&&(p.alt??null)===(b[k].alt??null)&&!!p.land===!!b[k].land&&!!p.refuel===!!b[k].refuel);
function fplSaveCur(name){ if(!FP||FP.pts.length<2) return 'Build or import a plan with at least two points first.';
  name=(name||'').trim().slice(0,40)||FP.name||fplRoute([FP.pts[0],FP.pts[FP.pts.length-1]]);
  const old=PLANS.find(x=>x.name.toLowerCase()===name.toLowerCase());
  if(old&&old.id!==FP.plan&&!fplSame(old.pts,FP.pts)&&!confirm(`Replace the saved plan "${old.name}"?`)) return '';
  const e={id:old?old.id:Date.now().toString(36)+Math.random().toString(36).slice(2,6), name, t:Date.now(), pts:fplPts(FP.pts)};
  PLANS=[e,...PLANS.filter(x=>x!==old)]; ls.set('plans',PLANS); FP.name=name; FP.plan=e.id; ls.set('fp',FP); render();
  return `Saved "${name}".`; }
// a plan backwards (in place): a coast leg's flag and settings sit on the leg's end point, so each moves to the point
// the leg started from (now its end); its turn points are renumbered from the new start and say the new end
function fpReverse(pts){ const legs=[], F=['via','cgid','coff','cgap','cfrom','cto'];
  pts.forEach((p,k)=>{ if(p.via!=='coast') return; let j=k-1; while(j>=0&&p.cgid&&pts[j].cg===p.cgid) j--;
    if(j>=0) legs.push({from:pts[j], end:p, f:Object.fromEntries(F.filter(x=>p[x]!==undefined).map(x=>[x,p[x]]))}); });
  for(const L of legs) for(const x of F) delete L.end[x];
  for(const L of legs){ Object.assign(L.from,L.f); if(L.f.cfrom){ L.from.cfrom=[L.end.la,L.end.lo]; L.from.cto=[L.from.la,L.from.lo]; } }   // the leg now runs end → start
  pts.reverse(); const n={};
  for(const p of pts) if(p.cg){ n[p.cg]=(n[p.cg]||0)+1; p.n='CST'+n[p.cg]; const L=legs.find(l=>l.f.cgid===p.cg);
    if(L&&p.desc) p.desc=p.desc.replace(/^Coast route to [^,]*/,'Coast route to '+(L.from.c||L.from.n)); }
  return pts; }
function fplLoad(id,rev){ const e=PLANS.find(x=>x.id===id); if(!e) return;
  if(FP&&FP.pts.length>1&&FP.plan!==e.id&&!PLANS.some(x=>fplSame(x.pts,FP.pts))&&!confirm('Replace the current plan? It isn\'t saved.')) return;
  const pts=fplPts(e.pts); if(rev) fpReverse(pts);
  $('fpToggle').setAttribute('aria-expanded','true'); FP_EDIT=false;
  fpSet({name:rev? e.name+' (reversed)' : e.name, kind:'saved', plan:rev? null : e.id, pts, i:pts.length>1?1:0});
  e.used=Date.now(); ls.set('plans',PLANS); $('plDlg').close(); }
function fplRender(){ const cur=FP&&FP.pts.length>1, f=($('plFilter').value||'').trim().toUpperCase();
  $('plSave').disabled=!cur; if(cur&&!$('plName').value) $('plName').value=FP.name||'';
  $('plFilterRow').hidden=PLANS.length<6;
  const L=PLANS.filter(e=>!f||e.name.toUpperCase().includes(f)||e.pts.some(p=>String(p.c||'').toUpperCase()===f||String(p.n||'').toUpperCase().includes(f)));
  $('plList').innerHTML= !PLANS.length? '<li><span class="vnote">No saved plans yet. Build or import one, then Save current plan.</span></li>'
    : !L.length? '<li><span class="vnote">No saved plan matches.</span></li>'
    : L.map(e=>`<li data-id="${e.id}" class="${FP&&FP.plan===e.id?'cur':''}"><span><b>${esc(e.name)}</b><small>${esc(fplRoute(e.pts))}</small><small>${e.pts.length} points · ${Math.round(fplDist(e.pts))} NM · saved ${new Date(e.t).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'})}</small></span>`+
      `<button class="btn" data-a="load">Load</button><button class="btn" data-a="rev" title="Load it backwards (the return trip)">⇄</button><button class="btn" data-a="share" title="A link or QR code that loads this plan on another phone">Share</button><button class="btn" data-a="del" aria-label="Delete ${esc(e.name)}">✕</button></li>`).join(''); }
// saved plans from another phone's settings backup: every plan either has (same id: the newer save), minus deletions made
// after that plan was saved (rcnz_plansDel [{id, t}], kept a year). -> true if this phone's list changed
function fplMerge(rp,rd){ const del=new Map(ls.get('plansDel',[]).map(d=>[d.id,d.t]));
  for(const d of Array.isArray(rd)?rd:[]) if(d&&d.id&&(!del.has(d.id)||del.get(d.id)<d.t)) del.set(d.id,d.t);
  const by=new Map(PLANS.map(p=>[p.id,p])); let ch=false;
  for(const p of Array.isArray(rp)?rp:[]){ if(!p||!p.id||!Array.isArray(p.pts)) continue; const q=by.get(p.id); if(!q||(p.t||0)>(q.t||0)){ by.set(p.id,p); ch=true; } }
  for(const [id,t] of del){ const q=by.get(id); if(q&&(q.t||0)<=t){ by.delete(id); ch=true; } }
  if(ch){ PLANS=[...by.values()].sort((a,b)=>(b.t||0)-(a.t||0)); ls.set('plans',PLANS); }
  ls.set('plansDel',[...del].map(([id,t])=>({id,t})).filter(d=>Date.now()-d.t<365*864e5));
  return ch; }
function fplOpen(){ $('plStat').textContent=''; $('plName').value= FP&&FP.pts.length>1? (FP.name||'') : ''; $('plFilter').value=''; fplRender(); $('plDlg').showModal(); }
/* ---------- own lists that combine across phones (like saved plans): items {id, t (changed ms), ...}, deletions [{id, t}]
   kept a year. listMerge(mine, delKey, theirs, theirDel) -> the merged list, or null when nothing changed here. ---------- */
const newId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function listMerge(mine,delKey,rp,rd){ const del=new Map(ls.get(delKey,[]).map(d=>[d.id,d.t]));
  for(const d of Array.isArray(rd)?rd:[]) if(d&&d.id&&(!del.has(d.id)||del.get(d.id)<d.t)) del.set(d.id,d.t);
  const by=new Map(mine.map(p=>[p.id,p])); let ch=false;
  for(const p of Array.isArray(rp)?rp:[]){ if(!p||typeof p.id!=='string') continue; const q=by.get(p.id); if(!q||(p.t||0)>(q.t||0)){ by.set(p.id,p); ch=true; } }
  for(const [id,t] of del){ const q=by.get(id); if(q&&(q.t||0)<=t){ by.delete(id); ch=true; } }
  ls.set(delKey,[...del].map(([id,t])=>({id,t})).filter(d=>Date.now()-d.t<365*864e5));
  return ch? [...by.values()].sort((a,b)=>(b.t||0)-(a.t||0)) : null; }
const listDel=(delKey,id)=>ls.set(delKey,[...ls.get(delKey,[]).filter(d=>d.id!==id),{id,t:Date.now()}]);
/* ---------- own waypoints (rcnz_wpts: [{id, n (name), note, la, lo, t}], newest first; rcnz_wptsDel) ----------
   Saved from the map's press-and-hold menu, from where you are, or by typing a position. As a point they are k:'USR'
   (c = name, n = note, uw = id), so Go to, the plan and the map handle them like any map point. */
let WPTS=ls.get('wpts',[]); if(!Array.isArray(WPTS)) WPTS=[];
const wpValid=w=>w&&typeof w.id==='string'&&typeof w.n==='string'&&w.n&&typeof w.la==='number'&&typeof w.lo==='number'&&Math.abs(w.la)<=90&&Math.abs(w.lo)<=180;
WPTS=WPTS.filter(wpValid);
const wpPt=w=>({k:'USR',c:w.n,n:w.note||'Your waypoint',la:w.la,lo:w.lo,uw:w.id});
function wpStore(){ ls.set('wpts',WPTS); SEARCH=null; if(MAP.last) drawMap(...MAP.last); }
function wpNear(la,lo,nm=0.3){ let best=null; for(const w of WPTS){ if(Math.abs(w.la-la)>0.1) continue; const d=distBrg(la,lo,w.la,w.lo)[0]; if(d<=nm&&(!best||d<best.d)) best={w,d}; } return best; }
// "lat, lon" in decimal degrees, or degrees and decimal minutes with N/S/E/W (S38 12.34 E144 30.1) -> [la, lo] or null
function wpParseLL(tx){ const t=String(tx).trim().toUpperCase();
  let m=/^(-?\d{1,2}(?:\.\d+)?)[\s,;]+(-?\d{1,3}(?:\.\d+)?)$/.exec(t); if(m){ const la=+m[1], lo=+m[2]; return Math.abs(la)<=90&&Math.abs(lo)<=180? [la,lo] : null; }
  m=/^([NS])?\s*(\d{1,2})[°\s]+(\d{1,2}(?:\.\d+)?)['′]?\s*([NS])?[\s,;]+([EW])?\s*(\d{1,3})[°\s]+(\d{1,2}(?:\.\d+)?)['′]?\s*([EW])?$/.exec(t);
  if(m){ const ns=m[1]||m[4], ew=m[5]||m[8]; if(!ns||!ew||+m[3]>=60||+m[7]>=60) return null; const la=(+m[2]+m[3]/60)*(ns==='S'?-1:1), lo=(+m[6]+m[7]/60)*(ew==='W'?-1:1); return Math.abs(la)<=90&&Math.abs(lo)<=180? [la,lo] : null; }
  return null; }
let WP_ED=null;   // the waypoint being edited: {id (null = new), la, lo}
function wpForm(o){ WP_ED=o; $('wpForm').hidden=!o; $('wpAddRow').hidden=!!o; if(!o) return;
  $('wpName').value=o.n||''; $('wpNote').value=o.note||''; $('wpLL').value= o.la!=null? o.la.toFixed(5)+', '+o.lo.toFixed(5) : ''; $('wpStat').textContent='';
  setTimeout(()=>$(o.la!=null?'wpName':'wpLL').focus(),50); }
function wpSaveForm(){ const n=$('wpName').value.trim().replace(/\s+/g,' ').toUpperCase().slice(0,16), note=$('wpNote').value.trim().slice(0,80), ll=wpParseLL($('wpLL').value);
  if(!n){ $('wpStat').textContent='Give it a name.'; return; }
  if(!ll){ $('wpStat').textContent='Position: latitude, longitude in degrees (-38.1234, 144.5678) or S38 12.3 E144 30.1.'; return; }
  const same=WPTS.find(w=>w.n===n&&w.id!==WP_ED.id);
  if(same&&!confirm(`Replace your waypoint "${n}"?`)) return;
  if(same){ listDel('wptsDel',same.id); WPTS=WPTS.filter(w=>w!==same); }
  const e={id:WP_ED.id||newId(), n, note, la:+ll[0].toFixed(6), lo:+ll[1].toFixed(6), t:Date.now()};
  WPTS=[e,...WPTS.filter(w=>w.id!==e.id)]; wpStore(); wpForm(null); $('wpStat').textContent=`Saved ${n}.`; wpRender(); }
function wpDelete(id){ const w=WPTS.find(x=>x.id===id); if(!w||!confirm(`Delete your waypoint "${w.n}"?`)) return false;
  WPTS=WPTS.filter(x=>x!==w); listDel('wptsDel',id); wpStore(); if($('wpDlg').open) wpRender(); return true; }
function wpRender(){ const here=st.pos, varE=here? variation(here[0],here[1]) : 0;
  $('wpHere').disabled=!here;
  $('wpList').innerHTML= !WPTS.length? '<li><span class="vnote">None yet. Press and hold the map where you want one, then Save as waypoint.</span></li>'
    : WPTS.map(w=>{ const d=here? distBrg(here[0],here[1],w.la,w.lo) : null;
      return `<li data-id="${esc(w.id)}"><span><b>★ ${esc(w.n)}</b>${w.note?`<small>${esc(w.note)}</small>`:''}<small>${ddm(w.la,'N','S',2)} ${ddm(w.lo,'E','W',3)}${d?` · ${d[0]<10?d[0].toFixed(1):Math.round(d[0])} NM ${fmt3(d[1]-varE)}°M`:''}</small></span>`+
        `<button class="btn" data-a="go">Go to</button><button class="btn" data-a="ed">Edit</button><button class="btn" data-a="del" aria-label="Delete ${esc(w.n)}">✕</button></li>`; }).join(''); }
function wpOpen(o){ $('wpStat').textContent=''; wpForm(o||null); wpRender(); if(!$('wpDlg').open) $('wpDlg').showModal(); }
function fpPick(i){ // manual choice (Prev/Next/leg tap/Reverse): don't let auto-advance undo it
  if(!FP) return; FP.dct=null; FP.i=Math.max(0,Math.min(FP.pts.length-1,i));
  const p=FP.pts[FP.i], d=st.pos&&p? distBrg(st.pos[0],st.pos[1],p.la,p.lo)[0] : null;
  FP.man={i:FP.i, armed: d==null||d>=0.5, d0:d};   // if you're already on it, wait until you've moved 1 NM away
  ls.set('fp',FP); fpGo(); render();
}
let FP_EDIT=false, FP_REPL=null;   // FP_REPL: index of the waypoint the Add box will replace
function fpPt(p){ // a flight plan point from a map or AIP point
  return p.k==='USR'? {n:p.c,la:p.la,lo:p.lo,desc:p.n} : p.k==='TOWN'? {n:p.n,la:p.la,lo:p.lo,desc:ptDesc(p)} : {n:p.c,c:p.c,la:p.la,lo:p.lo,desc:ptDesc(p)}; }
function fpEdit(fn){ // change the point list, keeping the active waypoint where it went
  if(!FP) return; const cur=FP.pts[FP.i]; fn(FP.pts); FP.rev=(FP.rev||0)+1; fpCoastSoon();   // a coast leg the change touched is worked out again
  if(!FP.pts.length){ FP_EDIT=false; fpSet(null); setGo(null); return; }
  let i=FP.pts.indexOf(cur); if(i<0) i=Math.min(FP.i,FP.pts.length-1);
  if(FP.dct){ FP.i=i; ls.set('fp',FP); render(); return; }   // editing during a direct-to keeps it
  fpPick(i);
}
function fpBestSlot(p){ // where p adds the least distance to what's left of the route: index to insert at
  const P_=FP.pts, d=(a,b)=>distBrg(a.la,a.lo,b.la,b.lo)[0]; let best=P_.length, cost=d(P_[P_.length-1],p);
  for(let k=Math.max(1,FP.i);k<P_.length;k++){ const c=d(P_[k-1],p)+d(p,P_[k])-d(P_[k-1],P_[k]); if(c<cost){ cost=c; best=k; } }
  return best;
}
function fpAdd(p,at){ // at: index, 'best' or undefined (end); starts a plan when there is none
  const q=fpPt(p);
  if(!FP){ $('fpToggle').setAttribute('aria-expanded','true'); fpSet({name:'Map plan',kind:'map',pts:[q],i:0,rev:1}); return; }
  const k= at==='best'? fpBestSlot(q) : at==='next'? FP.i : at==null||at==='end'? FP.pts.length : at;
  const atStart=FP.pts.length===1&&FP.i===0&&st.pos&&distBrg(st.pos[0],st.pos[1],FP.pts[0].la,FP.pts[0].lo)[0]<1;
  fpEdit(P_=>P_.splice(k,0,q));
  if(at==='next') fpPick(k);   // head for it now
  else if(atStart&&FP.pts.length>1) fpPick(1);   // the plan started where you are: head for the point just added
}
/* ---------- coast legs: a flight plan leg that follows the coast a set distance off the shore ----------
   rcnz_coastOff (ft, default 500) off the shore, with hops over open water up to rcnz_coastGap (NM, default 2: across the Rip,
   river mouths, narrow bay entrances, to an island). Coastline: Geoscience Australia GEODATA COAST 100K 2004, cut into 1°
   tiles by tools/coast.py (coast/index.json lists the coastal tiles and the all-land ones; anything else is sea). The land
   round the leg is drawn onto a grid (cells a quarter of the offset, at most 2400 across; anything a cell touches counts as land), every water cell gets its
   exact distance to land, and the route is traced along the line at the offset (see coastTry). Its turn points go into
   the plan as ordinary waypoints (CST1…, cg = the leg's id; the leg's end point has via:'coast', cgid, coff, cgap), so
   sequencing, Go to, the profile, Plan check, saved plans and GPX all use them; the list and the map hide them (the end
   point says COAST). Direct again takes them out. If the route needs more room than the leg's surroundings (round Port
   Phillip's heads) the area grows: 6 → 12 → 24 → 48 NM round the leg. */
const COAST={idx:null, tiles:new Map(), off:ls.get('coastOff',500), gap:ls.get('coastGap',2)};
async function coastIndex(){ if(COAST.idx) return COAST.idx;
  const r=await fetch('coast/index.json',{cache:'no-cache'}).catch(()=>null); if(!r||!r.ok) throw new Error('the coastline data isn\'t on this device yet (it needs a connection the first time)');
  const j=await r.json(); COAST.c=new Set(j.c||[]); COAST.l=new Set(j.l||[]); COAST.idx=j; return j; }
const coastUrl=n=>'coast/'+n+'.json?v='+encodeURIComponent(COAST.idx.built||'');
function coastTile(n){ let p=COAST.tiles.get(n); if(p) return p;
  p=fetch(coastUrl(n)).catch(()=>null).then(r=>{ if(!r||!r.ok) throw new Error(navigator.onLine? `the coastline for ${n} didn't load` : `the coastline for ${n} isn't stored on this phone yet and there's no signal (the whole coastline downloads the next time there is)`); return r.json(); }).then(j=>j.p||[]);
  COAST.tiles.set(n,p); p.catch(()=>COAST.tiles.delete(n)); return p; }
/* What of the coastline this phone keeps for offline use. The service worker keeps each tile it fetches (in the terrain
   cache, keyed with ?v=<build>); the turn points of a coast leg are stored with the plan, so flying one needs no coastline:
   it's needed to make or change a coast leg, or to open a shared plan with one, without signal. All of it is kept
   (coastAuto); this shows how far that has got. */
function coastLegTiles(P_){ const need=new Set();   // the tiles round each coast leg (its route + 6 NM, the first area tried)
  P_.forEach((e,k)=>{ if(e.via!=='coast') return; let j=k-1; while(j>0&&P_[j].cg&&P_[j].cg===e.cgid) j--; const L=P_.slice(Math.max(0,j),k+1);
    const la=L.map(q=>q.la), lo=L.map(q=>q.lo), m=0.1, ml=0.1/Math.cos(la[0]*R);
    for(let a=Math.floor(Math.min(...la)-m);a<=Math.floor(Math.max(...la)+m);a++) for(let o=Math.floor(Math.min(...lo)-ml);o<=Math.floor(Math.max(...lo)+ml);o++){ const n=tName(a,o); if(COAST.c.has(n)) need.add(n); } });
  return need; }
async function coastStored(){   // {sw, have: Set of stored tile names (this build)}; drops tiles from older builds
  const sw=!!(navigator.serviceWorker&&navigator.serviceWorker.controller&&window.caches); if(!sw) return {sw, have:new Set()};
  const have=new Set(), c=await caches.open('radio-nz-terrain'), v=encodeURIComponent(COAST.idx.built||'');
  for(const k of await c.keys()){ const m=/\/coast\/([SN]\d\d[EW]\d{3})\.json\?v=([^&]*)/.exec(k.url); if(!m) continue; if(m[2]===v) have.add(m[1]); else c.delete(k); }
  return {sw, have}; }
async function coastOffl(){ const el=$('fpCoastOffl'), bt=$('fpCoastStore'); if(!el) return;
  try{ await coastIndex(); }catch(e){ el.innerHTML=`Coastline: <b class="no">not on this phone yet</b>${navigator.onLine?'':' · no signal'}: it downloads with signal as you make coast legs.`; bt.hidden=true; return; }
  if(COAST.storing) return;
  let st; try{ st=await coastStored(); }catch(e){ st={sw:false,have:new Set()}; }
  const all=COAST.c.size, n=st.have.size, kb=COAST.idx.kb||0, need=FP? [...coastLegTiles(FP.pts)] : [], miss=need.filter(t=>!st.have.has(t)), off=!navigator.onLine;
  if(!st.sw){ el.innerHTML=`Coastline: <b class="no">not kept for offline use</b> in this browser (it needs the installed app, over https)${off?' · <b class="no">no signal</b>':''}.`; bt.hidden=true; return; }
  el.innerHTML=`Coastline stored: <b class="${n>=all?'ok':''}">${n>=all?'all':n+' of '+all} areas</b>${n>=all?' (coast legs can be made anywhere without signal)':''}`+
    (need.length? ` · this plan's coast legs: <b class="${miss.length?'no':'ok'}">${need.length-miss.length}/${need.length} areas</b>${miss.length?' (needed only to change them without signal)':''}` : '')+
    (off?' · <b class="no">no signal</b>':'')+'.';
  if(n<all) el.insertAdjacentText('beforeend',` The rest downloads in the background with signal (${(kb/1024).toFixed(1)} MB in all).`);
  bt.hidden=n>=all; bt.disabled=off; bt.textContent='Store now'; bt.title=off?'Needs signal':'Download the rest of the coastline now'; }
// the whole coastline is small (about 1.6 MB), so it's all kept: downloaded in the background with signal after the app
// starts (and again when a rebuilt coastline replaces it, or when signal comes back with some missing)
async function coastAuto(){ if(!navigator.onLine||COAST.storing||!(navigator.serviceWorker&&navigator.serviceWorker.controller&&window.caches)) return;
  try{ await coastIndex(); const st=await coastStored(); if(st.have.size<COAST.c.size) await coastStoreAll(); }catch(e){} }
async function coastStoreAll(){ const el=$('fpCoastOffl'), bt=$('fpCoastStore'); if(COAST.storing) return;
  try{ await coastIndex(); }catch(e){ el.textContent='Coastline: '+e.message+'.'; return; }
  const st=await coastStored(), todo=[...COAST.c].filter(n=>!st.have.has(n)); let done=0, bad=0; COAST.storing=true; bt.disabled=true;
  const say=()=>{ el.textContent=`Storing the coastline: ${st.have.size+done} of ${COAST.c.size} areas…`; };
  say(); let i=0;
  const c=await caches.open('radio-nz-terrain');   // stored here too, not only by the service worker (which stores after answering), so the count after is right
  await Promise.all(Array.from({length:6},async()=>{ while(i<todo.length){ const n=todo[i++]; try{ const r=await fetch(coastUrl(n)); if(!r.ok) throw 0; await c.put(coastUrl(n),r); done++; }catch(e){ bad++; } say(); } }));
  COAST.storing=false; await coastOffl(); offlineStatus(); if(bad) el.insertAdjacentText('beforeend',` ${bad} area${bad>1?'s':''} didn't download: try again with signal.`); }
$('fpCoastStore').onclick=coastStoreAll;
addEventListener('online',()=>{ coastOffl(); setTimeout(coastAuto,3000); }); addEventListener('offline',()=>coastOffl());
// exact squared Euclidean distance transform (Felzenszwalb & Huttenlocher): f = 0 on land, BIG on water; in place, cells²
const EDT_BIG=1e20;
function edt2(f,W,H){ const n=Math.max(W,H), v=new Int32Array(n), z=new Float64Array(n+1), g=new Float64Array(n), d=new Float64Array(n);
  const one=N=>{ let k=0; v[0]=0; z[0]=-Infinity; z[1]=Infinity;
    for(let q=1;q<N;q++){ let s=((g[q]+q*q)-(g[v[k]]+v[k]*v[k]))/(2*q-2*v[k]);
      while(s<=z[k]){ k--; s=((g[q]+q*q)-(g[v[k]]+v[k]*v[k]))/(2*q-2*v[k]); }
      k++; v[k]=q; z[k]=s; z[k+1]=Infinity; }
    k=0; for(let q=0;q<N;q++){ while(z[k+1]<q) k++; const dq=q-v[k]; d[q]=dq*dq+g[v[k]]; } };
  for(let x=0;x<W;x++){ for(let y=0;y<H;y++) g[y]=f[y*W+x]; one(H); for(let y=0;y<H;y++) f[y*W+x]=d[y]; }
  for(let y=0;y<H;y++){ const o=y*W; for(let x=0;x<W;x++) g[x]=f[o+x]; one(W); for(let x=0;x<W;x++) f[o+x]=d[x]; }
  return f; }
// The land round a leg on a grid (metres, x east / y north about the leg's middle); land[] and dist[] (m to the nearest land)
async function coastGrid(a,b,M_nm,cellMin){
  const la0=(a.la+b.la)/2, lo0=(a.lo+b.lo)/2, kx=111320*Math.cos(la0*R), ky=110540;
  const X_=lo=>(lo-lo0)*kx, Y_=la=>(la-la0)*ky, M=M_nm*NM_M;
  const ax=X_(a.lo), ay=Y_(a.la), bx=X_(b.lo), by=Y_(b.la), x0=Math.min(ax,bx)-M, x1=Math.max(ax,bx)+M, y0=Math.min(ay,by)-M, y1=Math.max(ay,by)+M;
  const cell=Math.max(cellMin, Math.max(x1-x0,y1-y0)/2400), W=Math.ceil((x1-x0)/cell)+1, H=Math.ceil((y1-y0)/cell)+1;
  const laA=la0+y0/ky, laB=la0+y1/ky, loA=lo0+x0/kx, loB=lo0+x1/kx, need=[];
  for(let la=Math.floor(laA);la<=Math.floor(laB);la++) for(let lo=Math.floor(loA);lo<=Math.floor(loB);lo++) need.push([la,lo,tName(la,lo)]);
  const polys=await Promise.all(need.map(([,,n])=>COAST.c.has(n)? coastTile(n) : Promise.resolve(null)));
  const cv=document.createElement('canvas'); cv.width=W; cv.height=H; const g=cv.getContext('2d',{willReadFrequently:true});
  g.fillStyle=g.strokeStyle='#000'; g.lineWidth=1.5; const PX=lo=>(X_(lo)-x0)/cell, PY=la=>(y1-Y_(la))/cell;   // cell (i, j): centre at x0 + (i+0.5) cell, y1 - (j+0.5) cell
  need.forEach(([la,lo,n],i)=>{ if(COAST.l.has(n)){ g.fillRect(PX(lo),PY(la+1),PX(lo+1)-PX(lo),PY(la)-PY(la+1)); return; }
    for(const poly of polys[i]||[]){ g.beginPath();
      for(const r of poly){ let x=r[0], y=r[1]; g.moveTo(PX(x/1e4),PY(y/1e4)); for(let k=2;k<r.length;k+=2){ x+=r[k]; y+=r[k+1]; g.lineTo(PX(x/1e4),PY(y/1e4)); } g.closePath(); }
      g.fill('evenodd'); g.stroke(); } });   // the outline too: a cell any land touches is land (rocks, spits, a breakwater thinner than a cell), so the line errs to seaward
  const px=g.getImageData(0,0,W,H).data, N=W*H, f=new Float64Array(N), land=new Uint8Array(N);
  for(let i=0;i<N;i++){ const l=px[i*4+3]>40; land[i]=l?1:0; f[i]= l? 0 : EDT_BIG; }
  edt2(f,W,H); const dist=new Float32Array(N); for(let i=0;i<N;i++) dist[i]=Math.sqrt(f[i])*cell;
  return {la0,lo0,kx,ky,x0,y1,cell,W,H,land,dist,A:[ax,ay],B:[bx,by]}; }
const NM_M=1852;
/* One try at a given margin -> {pts:[{la,lo}]} | 'grow' | null. The line `off` metres off the coast is traced through the
   distance field (marching squares at off); its pieces are chained into lines, each point knowing how far along its line it
   is. Graph: each point to the next along its line; hops over open water up to `gap` (staying at least 85% of the offset off
   the land) where the hop saves at least half of the way round (or joins two different lines: an island, the far side of a
   river mouth); each end joined in a straight leg to the line's points within 5 NM of its nearest, the join counting 3x its length. Dijkstra, then the path
   is simplified (Douglas-Peucker, a fifth of the offset) into turn points. */
async function coastTry(a,b,off,gap,M){
  const G=await coastGrid(a,b,M,Math.max(15,off/4)), {W,H,cell,dist}=G, L=off-0.4*cell;   // touched cells count as land, which puts the line about 0.7 cell further out: aim a little in (measured against the polygons, play/coastleg.js)
  const cx=i=>G.x0+(i+0.5)*cell, cy=j=>G.y1-(j+0.5)*cell, v=(i,j)=>dist[j*W+i];
  // marching squares over the cell centres: a node on each grid edge the line crosses
  const nodeOf=new Map(), nx=[], ny=[], segA=[], segB=[];
  const node=(key,x,y)=>{ let n=nodeOf.get(key); if(n===undefined){ n=nx.length; nodeOf.set(key,n); nx.push(x); ny.push(y); } return n; };
  const eH=(i,j)=>{ const a_=v(i,j), b_=v(i+1,j), t=(L-a_)/(b_-a_); return node((j*W+i)*2,cx(i)+t*cell,cy(j)); };       // (i,j)-(i+1,j)
  const eV=(i,j)=>{ const a_=v(i,j), b_=v(i,j+1), t=(L-a_)/(b_-a_); return node((j*W+i)*2+1,cx(i),cy(j)-t*cell); };      // (i,j)-(i,j+1)
  for(let j=0;j<H-1;j++) for(let i=0;i<W-1;i++){
    const tl=v(i,j)>=L, tr=v(i+1,j)>=L, br=v(i+1,j+1)>=L, bl=v(i,j+1)>=L, c=(tl?8:0)|(tr?4:0)|(br?2:0)|(bl?1:0); if(c===0||c===15) continue;
    const T=()=>eH(i,j), B=()=>eH(i,j+1), Lf=()=>eV(i,j), Rt=()=>eV(i+1,j), seg=(p,q)=>{ segA.push(p); segB.push(q); };
    switch(c){ case 1: case 14: seg(Lf(),B()); break; case 2: case 13: seg(B(),Rt()); break; case 3: case 12: seg(Lf(),Rt()); break;
      case 4: case 11: seg(T(),Rt()); break; case 6: case 9: seg(T(),B()); break; case 7: case 8: seg(Lf(),T()); break;
      case 5: case 10: { const mid=(v(i,j)+v(i+1,j)+v(i+1,j+1)+v(i,j+1))/4>=L; if((c===5)===mid){ seg(Lf(),T()); seg(B(),Rt()); } else { seg(Lf(),B()); seg(T(),Rt()); } break; } } }
  const n=nx.length; if(n<2){ COAST.why='no coast in the area'; return M<48? 'grow' : null; }
  const adj=Array.from({length:n},()=>[]); for(let k=0;k<segA.length;k++){ if(segA[k]===segB[k]) continue; adj[segA[k]].push(segB[k]); adj[segB[k]].push(segA[k]); }
  // chain into lines: line id and distance along it per point; a closed line knows its length
  const lid=new Int32Array(n).fill(-1), s=new Float64Array(n), llen=[], lclosed=[];
  const walk=(st)=>{ const id=llen.length; let p=-1, q=st, acc=0; lid[q]=id; s[q]=0; let closed=false;
    for(;;){ const nxt=adj[q].find(r=>r!==p&&lid[r]===-1); if(nxt===undefined){ closed=adj[q].some(r=>r===st)&&q!==st&&p!==st; if(closed) acc+=Math.hypot(nx[q]-nx[st],ny[q]-ny[st]); break; }
      acc+=Math.hypot(nx[nxt]-nx[q],ny[nxt]-ny[q]); lid[nxt]=id; s[nxt]=acc; p=q; q=nxt; }
    llen.push(acc); lclosed.push(closed); };
  for(let k=0;k<n;k++) if(lid[k]===-1&&adj[k].length===1) walk(k);
  for(let k=0;k<n;k++) if(lid[k]===-1) walk(k);
  // graph
  const E=Array.from({length:n+2},()=>[]), add=(p,q,w)=>{ E[p].push(q,w); E[q].push(p,w); };
  for(let k=0;k<segA.length;k++) if(segA[k]!==segB[k]) add(segA[k],segB[k],Math.hypot(nx[segA[k]]-nx[segB[k]],ny[segA[k]]-ny[segB[k]]));
  if(gap>0){ const Gm=gap*NM_M, bk=new Map(), key=(x,y)=>Math.floor(x/Gm)+','+Math.floor(y/Gm);
    for(let k=0;k<n;k++){ const q=key(nx[k],ny[k]); let arr=bk.get(q); if(!arr) bk.set(q,arr=[]); arr.push(k); }
    const wet=(p,q)=>{ const d=Math.hypot(nx[q]-nx[p],ny[q]-ny[p]), m=Math.ceil(d/(cell/2)); for(let t=1;t<m;t++){ const x=nx[p]+(nx[q]-nx[p])*t/m, y=ny[p]+(ny[q]-ny[p])*t/m, i=Math.floor((x-G.x0)/cell), j=Math.floor((G.y1-y)/cell);
      if(i<0||j<0||i>=W||j>=H||dist[j*W+i]<off*0.85) return false; } return true; };
    for(let p=0;p<n;p++){ const bxk=Math.floor(nx[p]/Gm), byk=Math.floor(ny[p]/Gm);
      for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++){ const arr=bk.get((bxk+dx)+','+(byk+dy)); if(!arr) continue;
        for(const q of arr){ if(q<=p) continue; const d=Math.hypot(nx[q]-nx[p],ny[q]-ny[p]); if(d>Gm||d<3*cell) continue;
          if(lid[p]===lid[q]){ let round=Math.abs(s[q]-s[p]); if(lclosed[lid[p]]) round=Math.min(round,llen[lid[p]]-round); if(round<2*d+3*cell) continue; }
          if(wet(p,q)) add(p,q,d); } } } }
  const iA=n, iB=n+1;
  for(const [P,ie] of [[G.A,iA],[G.B,iB]]){ let dmin=Infinity; const dd=new Float64Array(n); for(let k=0;k<n;k++){ dd[k]=Math.hypot(nx[k]-P[0],ny[k]-P[1]); if(dd[k]<dmin) dmin=dd[k]; }
    if(M<48&&dmin>M*NM_M/2){ COAST.why='end '+(ie-n)+' far from the coast: '+(dmin/NM_M).toFixed(1)+' NM'; return 'grow'; }   // an inland end whose nearest coast may be outside the area (Bankstown: Botany Bay)
    // the joins (straight, over land if the end is inland) count 3x their length in the search, so the route meets the coast near
    // the end rather than cutting across to a point further along (from Moorabbin it went straight to Carrum, missing the coast
    // past Mordialloc); still any point within 5 NM of the nearest, so it can choose the right side of an estuary or headland
    const cand=[]; for(let k=0;k<n;k++) if(dd[k]<=dmin+5*NM_M) cand.push(k); const step=Math.max(1,Math.floor(cand.length/400));
    for(let c=0;c<cand.length;c++) if(c%step===0||dd[cand[c]]===dmin) add(ie,cand[c],3*dd[cand[c]]); }
  // Dijkstra
  const D=new Float64Array(n+2).fill(Infinity), par=new Int32Array(n+2).fill(-1), hp=[], hk=[];
  const push=(i,k)=>{ hp.push(i); hk.push(k); let c=hp.length-1; while(c>0){ const p=(c-1)>>1; if(hk[p]<=hk[c]) break; [hp[p],hp[c]]=[hp[c],hp[p]]; [hk[p],hk[c]]=[hk[c],hk[p]]; c=p; } };
  const pop=()=>{ const top=hp[0], last=hp.pop(), lk=hk.pop(); if(hp.length){ hp[0]=last; hk[0]=lk; let c=0; for(;;){ const l=2*c+1, r=l+1; let m=c; if(l<hp.length&&hk[l]<hk[m]) m=l; if(r<hp.length&&hk[r]<hk[m]) m=r; if(m===c) break; [hp[m],hp[c]]=[hp[c],hp[m]]; [hk[m],hk[c]]=[hk[c],hk[m]]; c=m; } } return top; };
  D[iA]=0; push(iA,0);
  while(hp.length){ const k=hp[0], dk=hk[0]; pop(); if(dk>D[k]) continue; if(k===iB) break; const e=E[k]; for(let z=0;z<e.length;z+=2){ const q=e[z], nd=dk+e[z+1]; if(nd<D[q]){ D[q]=nd; par[q]=k; push(q,nd); } } }
  if(!isFinite(D[iB])){ COAST.why='no way through'; return M<48? 'grow' : null; }
  const path=[]; for(let k=iB;k!==-1;k=par[k]) path.push(k); path.reverse();
  const XY=k=> k===iA? G.A : k===iB? G.B : [nx[k],ny[k]];
  if(M<48&&path.some(k=>{ if(k>=n) return false; const i=(nx[k]-G.x0)/cell, j=(G.y1-ny[k])/cell; return i<3||j<3||i>W-4||j>H-4; })){ COAST.why='along the edge'; return 'grow'; }
  // Douglas-Peucker (metres)
  const P=path.map(XY), keep=new Uint8Array(P.length); keep[0]=keep[P.length-1]=1; const st=[[0,P.length-1]], tol=Math.min(cell,off/5);
  while(st.length){ const [i0,i1]=st.pop(); const [ax_,ay_]=P[i0], [bx_,by_]=P[i1], dx=bx_-ax_, dy=by_-ay_, l2=dx*dx+dy*dy||1e-9; let md=0, mi=-1;
    for(let k=i0+1;k<i1;k++){ const t=Math.max(0,Math.min(1,((P[k][0]-ax_)*dx+(P[k][1]-ay_)*dy)/l2)), e=Math.hypot(P[k][0]-ax_-t*dx,P[k][1]-ay_-t*dy); if(e>md){ md=e; mi=k; } }
    if(md>tol&&mi>0){ keep[mi]=1; st.push([i0,mi],[mi,i1]); } }
  const pts=[]; for(let k=1;k<P.length-1;k++) if(keep[k]) pts.push({la:G.la0+P[k][1]/G.ky, lo:G.lo0+P[k][0]/G.kx});
  return {pts, cell, NM:D[iB]/NM_M}; }
async function coastRoute(a,b,offFt,gapNm){ await coastIndex(); const off=offFt*0.3048;
  for(let M=6;M<=48;M*=2){ const r=await coastTry(a,b,off,gapNm,Math.max(M,gapNm*2)); if(r==='grow') continue; return r; }
  return null; }
const coastId=()=>'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);
// make the leg into the point with id-less index k (the point itself, found again by reference after the await) coastal or direct
async function fpCoastSet(end,on,set){ COAST.busy=(COAST.busy||0)+1; try{ return await fpCoastSet0(end,on,set); } finally{ COAST.busy--; } }
async function fpCoastSet0(end,on,set){ if(!FP) return; const P_=FP.pts, st_=$('fpCoastStat');   // set: {off, gap} for this leg (a shared plan's), else the settings
  // flying this leg (heading for one of its turn points or its end): the active waypoint moves to its end before the turn
  // points go, and to the first new turn point after
  const onLeg=()=>{ const c=FP.pts[FP.i]; return !FP.dct&&!!c&&(c===end||(!!end.cgid&&c.cg===end.cgid)); };
  const strip=()=>{ if(!end.cgid) return; if(onLeg()) FP.i=FP.pts.indexOf(end); const gid=end.cgid; fpEdit(P=>{ for(let j=P.length-1;j>=0;j--) if(P[j].cg===gid) P.splice(j,1); }); };
  if(!on){ strip(); for(const x of ['via','cgid','coff','cgap','cfrom','cto']) delete end[x]; fpEdit(()=>{}); st_.textContent=''; return; }
  let k=P_.indexOf(end); if(k<1) return; const fly=onLeg(); strip(); k=FP.pts.indexOf(end);
  const a=FP.pts[k-1], off=set?set.off:COAST.off, gp=set?set.gap:COAST.gap, how=`${off} ft off the shore${gp?`, hops up to ${gp} NM`:''}`; st_.textContent=`Working out a route to ${end.c||end.n}, ${how}…`;
  let r; try{ r=await coastRoute(a,end,off,gp); }catch(e){ st_.textContent='No coast route: '+e.message+'.'; return false; }
  k=FP.pts.indexOf(end); if(k<1||FP.pts[k-1]!==a){ st_.textContent=''; return; }   // the plan changed meanwhile
  if(!r){ st_.textContent=`No coast route from ${a.c||a.n} to ${end.c||end.n} (${how}): try longer hops.`; return false; }
  const gid=coastId(), D0=distBrg(a.la,a.lo,end.la,end.lo)[0];
  const ins=r.pts.map((q,i)=>({n:'CST'+(i+1), la:+q.la.toFixed(5), lo:+q.lo.toFixed(5), desc:`Coast route to ${end.c||end.n}, ${how}`, cg:gid, coff:off, cgap:gp}));
  fpEdit(P=>{ P.splice(k,0,...ins); end.via='coast'; end.cgid=gid; end.coff=off; end.cgap=gp; end.cfrom=[a.la,a.lo]; end.cto=[end.la,end.lo]; delete end.cnm; });
  if(fly&&ins.length&&FP.pts[FP.i]===end) fpPick(FP.pts.indexOf(ins[0]));
  let D=0, L=[a,...ins,end]; for(let i=1;i<L.length;i++) D+=distBrg(L[i-1].la,L[i-1].lo,L[i].la,L[i].lo)[0];
  st_.textContent=`${a.c||a.n} → ${end.c||end.n} along the coast, ${how}: ${D.toFixed(1)} NM (direct ${D0.toFixed(1)}), ${ins.length} turn point${ins.length===1?'':'s'}.`; coastOffl(); return true; }
/* After any change to the plan (fpEdit: a waypoint added, inserted, moved, replaced or deleted), each coast leg is checked
   and worked out again where it no longer fits (11 Nov 2026, Michael: "When adding a waypoint, the coast check needs to
   rerun as the WP might adjust the coast path"), with its own settings:
   - its start or end isn't where it was when it was worked out (cfrom / cto), or its turn points aren't all together
     just before its end;
   - a waypoint now sits among its turn points (Add puts one where it fits best): the leg is split there, and both parts
     follow the coast (the new waypoint becomes a coast leg's end too);
   - its end was replaced (⇄): the turn points have no end, so the waypoint after them becomes the coast leg's end.
   Legs saved before cfrom existed get it now, without being worked out again. */
function fpCoastSoon(){ if(typeof COAST==='undefined'||COAST.busy||!FP||!FP.pts.some(p=>p.cg||p.via==='coast')) return; clearTimeout(COAST.chk); COAST.chk=setTimeout(fpCoastCheck,30); }
async function fpCoastCheck(){ if(!FP||COAST.busy){ if(COAST.busy) fpCoastSoon(); return; }
  const P_=FP.pts, same=(q,ll)=>!!ll&&Math.abs(q.la-ll[0])<1e-7&&Math.abs(q.lo-ll[1])<1e-7, redo=[];
  const gids=new Set(); for(const p of P_){ if(p.cg) gids.add(p.cg); if(p.via==='coast'&&p.cgid) gids.add(p.cgid); }
  for(const p of P_) if(p.via==='coast'&&!p.cgid) redo.push(p);   // a coast end with no turn points yet (shared plan not worked out, or a failed try)
  for(const gid of gids){
    let e=P_.find(q=>q.via==='coast'&&q.cgid===gid); const idx=[]; P_.forEach((q,k)=>{ if(q.cg===gid) idx.push(k); });
    const set=e? {off:e.coff, gap:e.cgap} : idx.length? {off:P_[idx[0]].coff, gap:P_[idx[0]].cgap} : null;
    let forced=false;
    if(!e){ forced=true; const after=idx.length? P_.slice(idx[idx.length-1]+1).find(q=>!q.cg) : null;   // its end was replaced: the waypoint after the turn points
      if(after&&after.via!=='coast'){ e=after; Object.assign(e,{via:'coast', cgid:gid, coff:set&&set.off!=null?set.off:COAST.off, cgap:set&&set.gap!=null?set.gap:COAST.gap}); }
      else { fpEdit(P=>{ for(let j=P.length-1;j>=0;j--) if(P[j].cg===gid) P.splice(j,1); }); continue; } }   // nothing to attach them to: they go
    const k=P_.indexOf(e), first=idx.length? idx[0] : k, startK=first-1;
    const inside=P_.slice(first,k).filter(q=>!q.cg);   // waypoints now among its turn points
    const together= idx.length? (idx[idx.length-1]===k-1&&idx.length===k-first&&!inside.length) : true;
    if(!forced&&e.cfrom==null&&together&&startK>=0){ e.cfrom=[P_[startK].la,P_[startK].lo]; e.cto=[e.la,e.lo]; continue; }   // a leg from before cfrom: take it as it is
    if(!forced&&together&&startK>=0&&same(P_[startK],e.cfrom)&&same(e,e.cto||[e.la,e.lo])) continue;   // still fits
    for(const w of inside) if(w.via!=='coast') Object.assign(w,{via:'coast', coff:e.coff, cgap:e.cgap});   // split: the inserted waypoint ends a coast leg too
    fpEdit(P=>{ for(let j=P.length-1;j>=0;j--) if(P[j].cg===gid) P.splice(j,1); });
    for(const w of inside){ delete w.cgid; redo.push(w); } delete e.cgid; redo.push(e); }
  for(const e of redo){ if(!FP||!FP.pts.includes(e)||FP.pts.indexOf(e)<1) continue; await fpCoastSet(e,true,{off:e.coff??COAST.off, gap:e.cgap??COAST.gap}); }
  if(redo.length){ ls.set('fp',FP); render(); } }
// a shared plan's coast legs (the link has the flag and settings, not the turn points): work them out here
async function fpCoastLinked(){ if(!FP) return; const bad=[];
  for(const p of FP.pts.filter(q=>q.via==='coast'&&!q.cgid)){ const ok=await fpCoastSet(p,true,{off:p.coff,gap:p.cgap});
    if(!ok){ bad.push(p.c||p.n); delete p.via; delete p.coff; delete p.cgap; } }
  if(bad.length){ $('fpErr').textContent=`The shared plan's coast leg${bad.length>1?'s':''} to ${bad.join(', ')} ${bad.length>1?'are':'is'} direct for now: ${$('fpCoastStat').textContent}`; $('fpErr').hidden=false; ls.set('fp',FP); }
  render(); }
// a new distance: every coast leg again
async function fpCoastAll(){ if(!FP) return; for(const p of FP.pts.filter(q=>q.via==='coast')) await fpCoastSet(p,true); }
function fpGo(){ if(!FP) return; const p=FP.pts[FP.i]; if(!p) return;
  // a coast leg's turn point: its aerodrome is the leg's end (if that's an aerodrome), not whatever is nearest the turn point,
  // so the Go to tile and the 10 NM inbound call are the destination's all along the leg (adc, goTarget)
  const end= p.cg? FP.pts.find(q=>q.cgid===p.cg) : null, ea= end? fpAd(end) : null;
  setGoRaw({k:'FP',c:p.c||p.n,n:p.desc?p.desc:'Flight plan waypoint',la:p.la,lo:p.lo,adc: p.cg? (ea? ea.i : '-') : undefined}); }
function xte(la,lo,a,b){ // cross-track (NM, + = right of course) and along-track remaining
  const [d13,b13]=distBrg(a.la,a.lo,la,lo), [,b12]=distBrg(a.la,a.lo,b.la,b.lo);
  const x=Math.asin(Math.sin(d13/NM)*Math.sin((b13-b12)*R))*NM; return x;
}
// Waypoint sequencing (fly-by, like a GNSS navigator):
//  - within 0.5 NM of the active waypoint, or
//  - across the turn bisector at the active waypoint (inbound and outbound legs), within 5 NM of it; on a straight
//    leg that is simply "abeam or past it", so cutting a corner or passing a mile or two off track still sequences;
//  - catch-up: if the GPS was off (screen locked, app closed) and you are now clearly on a later leg, jump to it.
// A waypoint chosen by hand (Prev/Next/leg tap) only sequences within 0.5 NM until you have flown 1 NM towards it,
// so picking one behind you doesn't immediately skip forward again.
function fpLocal(o,p){ const c=Math.cos(o.la*R); return [(p.lo-o.lo)*c*60,(p.la-o.la)*60]; }   // NM east/north of o
function fpLeg(k,pos){ const P_=FP.pts, a=P_[k-1], b=P_[k], [bx,by]=fpLocal(a,b), [px,py]=fpLocal(a,{la:pos[0],lo:pos[1]}), L=Math.hypot(bx,by)||1e-9;
  return {L, along:(px*bx+py*by)/L, xt:(px*by-py*bx)/L}; }   // xt + = right of course
function fpAdvance(){
  if(!FP||!st.pos||FP.dct) return;   /* direct-to: the plan is paused */ const P_=FP.pts, i=FP.i, p=P_[i]; if(!p) return;
  const pos=st.pos, d=distBrg(pos[0],pos[1],p.la,p.lo)[0], last=P_.length-1;
  let man=FP.man&&FP.man.i===i? FP.man : null;
  if(man && !man.armed){ if(d>1){ man.armed=true; man.d0=d; ls.set('fp',FP); } return; }
  if(man && man.d0!=null && !man.near && d<man.d0-1){ man.near=true; ls.set('fp',FP); }   // heading for it: only the 0.5 NM rule until you get there (the bisector would re-skip a point behind you)
  let next=null;
  if(d<0.5) next=i+1;
  else if(man && man.near){ /* flying to a point you picked: wait for it */ }
  else if(!man && i===0 && last>0){ const g=fpLeg(1,pos); if(g.along>0.3 && Math.abs(g.xt)<3) next=1; }   // left the start point
  else if(!man && i>0 && i<last && d<5){
    const [rx,ry]=fpLocal(p,{la:pos[0],lo:pos[1]}), [ax,ay]=fpLocal(P_[i-1],p), [cx_,cy_]=fpLocal(p,P_[i+1]);
    const la_=Math.hypot(ax,ay)||1, lc=Math.hypot(cx_,cy_)||1, nx=ax/la_+cx_/lc, ny=ay/la_+cy_/lc, nn=Math.hypot(nx,ny);
    if(nn>0.3 ? (rx*nx+ry*ny)/nn>0 : false) next=i+1;                                  // past the bisector
  }
  if(next==null && !man && i<last){                                                     // catch-up after a gap
    const cur=i>0? fpLeg(i,pos) : null, onCur=cur? Math.abs(cur.xt)<2 && cur.along>-1 && cur.along<cur.L+1 : d<2;
    const trkOk=k=>{ if(st.trk==null||!(st.gs>20)) return true; const lb=distBrg(P_[k-1].la,P_[k-1].lo,P_[k].la,P_[k].lo)[1]; return Math.abs(((st.trk-lb+540)%360)-180)<60; };
    if(!onCur) for(let k=i+1;k<=last;k++){ const g=fpLeg(k,pos); if(Math.abs(g.xt)<2 && g.along>0 && g.along<g.L && trkOk(k)){ next=k; break; } }
  }
  if(next!=null && next<=last){ FP.i=next; FP.man=null; ls.set('fp',FP); fpLogEv('seq',i,next,d); fpGo(); }
}
/* flight log: every GPS fix (at most one per 5 s) for the last 6 h, exportable as GPX, to check sequencing after a flight */
const TLOG={pts:ls.get('tlog',[]), last:0};
/* Flight log storage: IndexedDB (database radio-nz, store "log"), one record per fix or event, written as it happens and
   kept for 90 days (LOG_KEEP). The app itself (Log layer, Flight log button) works on the last 6 h in memory; older flights
   are listed under Options → Flight logs. Older builds kept it as one JSON array in localStorage ("rcnz_tlog", rewritten every 30 s and
   limited to a few MB); that copy is moved into IndexedDB once and removed. If IndexedDB isn't available the old
   localStorage way is used. */
const LOGDB={db:null, n:0, ok:typeof indexedDB!=='undefined'}, LOG_KEEP=90*86400e3;
// v2 adds store "tr": ADS-B traffic seen while flying with Traffic on, {t, r:[t, hex, reg, flt, type, lat, lon, alt ft MSL,
// gs, trk, vs, gnd, level 0-3, NM from you]} (see trLogAdd)
// v3 adds store "tx": radio transcripts, {t, r:[t, lat, lon, alt ft, text, 1 if your callsign was in it]} (txLogAdd)
function logDbOpen(){ return new Promise((ok,no)=>{ const r=indexedDB.open('radio-nz',3);
  r.onupgradeneeded=()=>{ const db=r.result; for(const n of ['log','tr','tx']) if(!db.objectStoreNames.contains(n)) db.createObjectStore(n,{autoIncrement:true}).createIndex('t','t'); };
  r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error); }); }
function logDbAdd(rows){ if(!LOGDB.db){ if(!LOGDB.ok) ls.set('tlog',TLOG.pts); return; }
  try{ const tx=LOGDB.db.transaction('log','readwrite'), os=tx.objectStore('log'); for(const r of rows) os.add({t:r[0],r});
    if((LOGDB.n+=rows.length)>=60){ LOGDB.n=0; const cut=Date.now()-LOG_KEEP; os.index('t').openCursor(IDBKeyRange.upperBound(cut,true)).onsuccess=e=>{ const c=e.target.result; if(c){ c.delete(); c.continue(); } };
      for(const sn of ['tr','tx']) try{ const tx2=LOGDB.db.transaction(sn,'readwrite'); tx2.objectStore(sn).index('t').openCursor(IDBKeyRange.upperBound(cut,true)).onsuccess=e=>{ const c=e.target.result; if(c){ c.delete(); c.continue(); } }; }catch(e){} }
  }catch(e){ ls.set('tlog',TLOG.pts); } }
async function logDbInit(){
  if(!LOGDB.ok) return;
  try{ LOGDB.db=await logDbOpen(); }catch(e){ LOGDB.ok=false; return; }
  const cut=Date.now()-6*3600e3;
  const rows=await new Promise(ok=>{ const out=[]; const q=LOGDB.db.transaction('log').objectStore('log').index('t').openCursor(IDBKeyRange.lowerBound(cut));
    q.onsuccess=e=>{ const c=e.target.result; if(c){ out.push(c.value.r); c.continue(); } else ok(out); }; q.onerror=()=>ok(out); });
  const old=ls.get('tlog',[]).filter(r=>r[0]>=Date.now()-LOG_KEEP), key=r=>r[0]+'|'+(r[1]==='ev'?'ev'+r[2]:'');   // move all of the old copy (within 90 days)
  const have=new Set(rows.map(key)), move=old.filter(r=>!have.has(key(r)));
  if(move.length) logDbAdd(move);
  LOGDB.n=60; logDbAdd([]);   // prune anything past 90 days now
  try{ localStorage.removeItem('rcnz_tlog'); }catch(e){}
  const seen=new Set(), all=[...rows,...move,...TLOG.pts].filter(r=>r[0]>=cut&&!seen.has(key(r))&&seen.add(key(r))).sort((a,b)=>a[0]-b[0]);
  const fresh=TLOG.pts.filter(r=>!have.has(key(r))&&!old.some(o=>key(o)===key(r)));   // logged this session before the database opened
  if(fresh.length) logDbAdd(fresh);
  TLOG.pts=all; }
logDbInit();
/* ---------- NOTAMs (NAIPS briefing only; the proxy is for traffic) ---------- */
try{ ls.set('notam',null); }catch(e){}   // proxy NOTAMs were removed 29 Oct 2026: drop any stored copy
const NT_DEFAULT='https://test.mission.workers.dev';   // default traffic proxy; the setting overrides it, an empty setting turns it off
const ntUrl=()=>{ const v=ls.get('notamUrl',null); return (v==null?NT_DEFAULT:v).trim().replace(/\/+$/,''); };
const ntTime=v=>v==='PERM'? Infinity : v? Date.parse(v) : NaN;
function ntActive(n,now=Date.now(),ahead=0){ const a=ntTime(n.from), b=ntTime(n.to); if(!((isNaN(a)||a<=now+ahead) && (isNaN(b)||b>now))) return false;
  return !n.per || n.per.some(([p,q])=>Date.parse(p)<=now+ahead&&Date.parse(q)>now); }   // NAIPS lists the active periods of a scheduled NOTAM
const NT_KEY=/\b(CLSD|CLOSED|U\/S|UNSERVICEABLE|NOT AVBL|NOT AVAILABLE|ACT|ACTIVE|ACTIVATED|WIP|CRANE|OBST(?:ACLE)?|LGT|PJE|PARA(?:CHUTE|CHUTING)?|UA|RPA|DRONE|TWR|CTAF|FREQ|ATIS|RWY\s?\d{2}[LRC]?(?:\/\d{2}[LRC]?)?)\b/g;
function ntWhen(n){ const M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];   // NOTAM times in UTC, local time in brackets
  const f=d=>{ const x=new Date(d), p=v=>String(v).padStart(2,'0'); return `${x.getUTCDate()} ${M[x.getUTCMonth()]} ${p(x.getUTCHours())}${p(x.getUTCMinutes())}Z (${p(x.getHours())}:${p(x.getMinutes())})`; };
  const a=ntTime(n.from), b=ntTime(n.to), now=Date.now();
  let per=''; if(n.per){ const nx=n.per.find(([p,q])=>Date.parse(q)>now); if(nx){ const [p,q]=nx.map(Date.parse); per= p<=now? ` · active now until ${f(q)}` : ` · next ${f(p)} to ${f(q)}`; } }
  return (a>now? 'from '+f(a)+' ' : '')+(b===Infinity? 'PERM' : isNaN(b)? '' : 'until '+f(b)+(n.est?' EST':''))+(n.sch? ' · '+n.sch : '')+per; }
function ntItem(n){ const fut=ntTime(n.from)>Date.now();
  const lim= n.lo!=null&&n.hi!=null&&!(n.lo===0&&n.hi>=99900)? ` · ${n.lo<=0?'SFC':n.agl?n.lo+' ft AGL':limTxt(n.lo)}–${n.hi>=99900?'UNL':n.agl?n.hi+' ft AGL':limTxt(n.hi)}` : '';
  return `<div class="nt${fut?' fut':''}"><div class="h"><b>${esc(n.loc||n.fir||'')} ${esc(n.id)}</b>${n.repl?' (replaces '+esc(n.repl)+')':''} · ${esc(ntWhen(n))}${lim}${n.src==='NAIPS'?' · NAIPS':''}</div><div class="tx">${esc(n.text||n.icao||'').replace(NT_KEY,'<mark>$1</mark>')}</div></div>`; }
function ntBox(el,list,title,open,key=title){ if(!list.length){ el.hidden=true; el.innerHTML=''; return; }
  // your own open/close wins for the same aerodrome (dataset.u, set when you tap the summary); a different aerodrome starts fresh
  if(el.dataset.k!==key){ el.dataset.k=key; delete el.dataset.u; }
  const was=el.open; el.hidden=false;
  el.innerHTML=`<summary>${title}</summary>`+list.map(ntItem).join('')+`<div class="meta">${ntSrcTxt()}. ${NTN?'Check for newer NOTAMs before flight.':'May be incomplete: check NAIPS.'}</div>`;
  el.open= el.dataset.u!=null? el.dataset.u==='1' : (was || open); }
document.addEventListener('click',e=>{ const sm=e.target.closest('details.notams>summary'); if(!sm) return; const d=sm.parentElement; setTimeout(()=>{ d.dataset.u=d.open?'1':'0'; },0); });
const ntIn=(n,la,lo,pad=0)=>n.la!=null&&n.lon!=null&&n.r!=null&&distBrg(la,lo,n.la,n.lon)[0]<=n.r+pad;
function ntFor(i){ return ntHave()? ntAllItems().filter(n=>n.loc===i&&ntActive(n,Date.now(),24*3600e3)) : []; }
function ntAt(la,lo){ return ntHave()? ntAllItems().filter(n=>ntActive(n,Date.now(),24*3600e3)&&n.r!=null&&n.r<=60&&ntIn(n,la,lo)&&!/^Q(M|F|L|C|N|I|P|S|A)/.test(n.q||'')).sort((a,b)=>(a.r||0)-(b.r||0)) : []; }
/* ---------- SUA status from the NAIPS briefing ----------
   R/D/M areas: "R352 PARTIAL ACT (RA3) / SFC TO 2500FT AMSL", "D342 DEACTIVATED", "R360CEF ACT (RA2)" (= R360C, E and F).
   suaStatus(id,t) -> null (unknown: no briefing, or nothing to go on) or {s:'act'|'off'|'hrs', n (NOTAM), lo, hi (NOTAM
   limits, ft AMSL), until (ms), why}. With no NOTAM in force: an area the briefing lists under "no current NOTAM" is off if
   ERSA says it's activated only by NOTAM, on if H24, on/off by its daily hours or HJ/HN where ERSA gives them.
   NOTAM schedules HJ, HN and DAILY hhmm-hhmm are applied; others count as the whole period. */
function sunUTC(la,lo,t,h0=-0.833){ // sunrise/sunset (ms UTC) for the UTC day of t, NOAA approximation (~2 min)
  const d=new Date(t), J=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate())/864e5+2440587.5, n=Math.ceil(J-2451545+0.0008);
  const Js=n-lo/360, M=(357.5291+0.98560028*Js)%360, Mr=M*R, C=1.9148*Math.sin(Mr)+0.02*Math.sin(2*Mr)+0.0003*Math.sin(3*Mr);
  const lam=((M+C+180+102.9372)%360)*R, Jt=2451545+Js+0.0053*Math.sin(Mr)-0.0069*Math.sin(2*lam), dec=Math.asin(Math.sin(lam)*Math.sin(23.44*R));
  const cw=(Math.sin(h0*R)-Math.sin(la*R)*Math.sin(dec))/(Math.cos(la*R)*Math.cos(dec)); if(cw<-1||cw>1) return null;
  const w=Math.acos(cw)/R/360, toMs=j=>(j-2440587.5)*864e5; return [toMs(Jt-w), toMs(Jt+w)]; }
function dayTime(t,la,lo){ const s=sunUTC(la,lo,t)||[0,0], s1=sunUTC(la,lo,t-864e5)||[0,0], s2=sunUTC(la,lo,t+864e5)||[0,0];   // the local day may straddle 0000Z
  return [s1,s,s2].some(([r,e])=>t>=r&&t<e); }
function schOn(sch,t,la,lo){ // a NOTAM / ERSA schedule at time t: true, false, or null (can't tell)
  if(!sch) return true; const S=sch.toUpperCase();
  if(/^(H24|ALL TIME)$/.test(S)) return true;
  if(/^HJ\b/.test(S)) return la==null? null : dayTime(t,la,lo);
  if(/^HN\b/.test(S)) return la==null? null : !dayTime(t,la,lo);
  const m=/^(?:DAILY|DLY)\s+(\d{2})(\d{2})\s*-\s*(\d{2})(\d{2})\b/.exec(S); if(!m) return null;
  const u=new Date(t), mins=u.getUTCHours()*60+u.getUTCMinutes(); let a=+m[1]*60+ +m[2], b=+m[3]*60+ +m[4];
  if(/1\s*HR EARLIER HDS/.test(S) && la!=null){ let st='VIC', bd=1e9; for(const x of DATA.ap){ if(!x.st) continue; const q=Math.abs(x.la-la)+Math.abs(x.lo-lo); if(q<bd){ bd=q; st=x.st; } } if(isHDS(st,u)){ a=(a+1380)%1440; b=(b+1380)%1440; } }
  return a<=b? mins>=a&&mins<b : mins>=a||mins<b; }
function ntAreaIds(n){ // areas a NOTAM switches: [[id, 'act'|'off']]
  const out=[], t=(n.text||'').replace(/\n/g,' ');
  for(const m of t.matchAll(/\b([PRDM])(\d{3})([A-Z]{0,5})\s+(PARTIAL\s+ACT|ACTIVATED|ACT|DEACTIVATED|NOT\s+ACT(?:IVE)?)\b/g)){
    const k=/DEACT|NOT/.test(m[4])?'off':'act', base=m[1]+m[2];
    if(!m[3]) out.push([base,k]); else if(m[3].length===1) out.push([base+m[3],k]); else for(const c of m[3]) out.push([base+c,k]); }
  return out; }
const SUAC=new Map();
function suaStatus(id,t=Date.now()){
  if(!ntHave()) return null;
  const key=id+'|'+Math.floor(t/60e3)+'|'+NTN.t; if(SUAC.has(key)) return SUAC.get(key); if(SUAC.size>4000) SUAC.clear();
  const x=ASP.find(z=>z.n.split(' ')[0]===id), la=x?(x.bb[0]+x.bb[1])/2:null, lo=x?(x.bb[2]+x.bb[3])/2:null;
  let r=null;
  for(const n of ntAllItems()){ const hit=ntAreaIds(n).find(([i])=>i===id||(id.startsWith(i)&&/^[PRDM]\d{3}$/.test(i))); if(!hit) continue;
    if(!ntActive(n,t)) continue; const on=schOn(n.sch,t,la,lo); if(on===false) continue;
    const per=n.per&&n.per.find(([p,q])=>Date.parse(p)<=t&&Date.parse(q)>t), until=per? Date.parse(per[1]) : ntTime(n.to);
    r={s:hit[1], n, lo:n.lo, hi:n.hi, agl:n.agl, until: isFinite(until)?until:null, why:'NOTAM '+n.id}; if(hit[1]==='act') break; }
  if(!r && t<=(NTN.validTo||NTN.issued+12*3600e3) && (NTN.none||[]).includes(id)){   // the briefing says: no current NOTAM for it
    const e=((DATA.sua&&DATA.sua.areas)||{})[id], hr=e&&e.hr||'';
    if(/^NOTAM$/.test(hr)) r={s:'off', why:'no NOTAM'};
    else if(/^H24$/.test(hr)) r={s:'act', why:'H24'};
    else { const on=schOn(hr,t,la,lo); if(on!=null) r={s:on?'act':'off', why:hr.replace(/\s*\(.*$/,'').replace(/ or as amended by NOTAM/,'')}; } }
  SUAC.set(key,r); return r; }
const suaOn=(id,t)=>{ const s=suaStatus(id,t); return !(s&&s.s==='off'); };
const hhmmZ=ms=>{ const d=new Date(ms); return String(d.getUTCHours()).padStart(2,'0')+String(d.getUTCMinutes()).padStart(2,'0')+'Z'; };
function suaShort(s){ return !s? '' : s.s==='off'? 'OFF' : s.s==='act'? 'ACT'+(s.until&&s.until-Date.now()<36*3600e3?' →'+hhmmZ(s.until):'') : ''; }
/* Temporary zones: a NOTAM that bounds an area with 3+ coordinates ("WI 3730S 14500E 3740S 14510E ...", a temporary
   restricted or danger area, an airshow box) is drawn and counts in the warning rows; circles ("WI 3NM RADIUS OF ...")
   are parsed already (n.r). Obstacle lists and apron/taxiway charts are left out. */
/* Obstacles from the briefing: cranes, towers, masts, trees... with a height and a position ("OBST CRANE 315FT AGL
   ERECTED / PSN 364524S 1441635E", "750FT AMSL PSN 364351S 1441958E", "C. 362513.17S 1452331.94E 418FT AMSL"). Each
   PSN takes the nearest height before it in the same item (or right after it on that line). AGL heights become AMSL
   with SRTM terrain. ntObstacles() -> [{n (NOTAM), la, lo, ft (AMSL), agl, lit, what}] for NOTAMs in force today. */
let OBS={t:-1,list:[]};
function ntObstacles(){ if(!ntHave()) return []; if(OBS.t===NTN.t+Math.floor(Date.now()/3600e3)) return OBS.list;
  const out=[], now=Date.now();
  for(const n of ntAllItems()){ const t=n.text||''; if(!/\b(OBST|CRANE|TOWER|MAST|POLE|TREE|CHIMNEY|STACK|ANTENNA|WIND ?TURBINE|DRILL|RIG)S?\b/.test(t)) continue;
    if(!ntActive(n,now,24*3600e3)) continue;
    const what=(/\b(CRANES?|TOWERS?|MASTS?|POLES?|TREES?|CHIMNEYS?|STACKS?|ANTENNAS?|WIND ?TURBINES?|DRILL(?:ING)? RIGS?|RIGS?|PUMPS?)\b/.exec(t)||['','OBST'])[1].replace(/S$/,'').toLowerCase();
    const lit=/\bLIT\b|\(LIT/.test(t)&&!/\bU\/S\b/.test(t);
    const L=t.split('\n'); let lastH=null;
    for(const line of L){ const hs=[...line.matchAll(/\b(\d{2,5})\s?FT\s+(AMSL|AGL)\b/g)];
      const ps=[...line.matchAll(/(?:PSN\s+)?\b(\d{4,6}(?:\.\d+)?[NS])\s+(\d{5,7}(?:\.\d+)?[EW])\b/g)];
      if(!ps.length){ if(hs.length) lastH=hs[hs.length-1]; continue; }
      for(const pm of ps){ const before=hs.filter(h=>h.index<pm.index).pop(), after=hs.find(h=>h.index>pm.index);
        const h=before||lastH||after; if(!h) continue; const ll=naipsLL(pm[1],pm[2]); if(!ll) continue;
        let ft=+h[1], agl=h[2]==='AGL'; if(agl){ const g=terrainFt(ll[0],ll[1]); ft=g!=null? Math.round(g+ft) : null; }
        out.push({n, la:ll[0], lo:ll[1], ft, hAgl:agl?+h[1]:null, lit, what});
        if(before) lastH=null; }
      if(hs.length&&hs[hs.length-1].index>ps[ps.length-1].index) lastH=hs[hs.length-1]; } }
  OBS={t:NTN.t+Math.floor(Date.now()/3600e3), list:out}; return out; }
const NTP=new Map();
function ntPoly(n){ if(NTP.has(n)) return NTP.get(n); let poly=null; const t=(n.text||'').replace(/\n/g,' ');
  if(!/\b(OBST|CRANE|TREE|MAST|LGT|LIGHT|APN|APRON|TWY|BAY|CHART|PSN\s+\d{4,6}(?:\.\d+)?[NS]\s+\d{5,7}(?:\.\d+)?[EW]\s+(?:BRG|'|\(|$))/.test(t) &&
     /\b(AREA|BOUNDED|BOUNDARY|WI|WITHIN|TEMPO|TEMPORARY|RESTRICTED|DANGER|AIRSPACE|TRA|TDA|AIRSHOW|DISPLAY|FIRE)\b/.test(t)){
    const pts=[...t.matchAll(/\b(\d{4,6}(?:\.\d+)?[NS])\s*-?\s*(\d{5,7}(?:\.\d+)?[EW])\b/g)].map(m=>naipsLL(m[1],m[2])).filter(Boolean);
    if(pts.length>=3 && Math.max(...pts.map(q=>q[0]))-Math.min(...pts.map(q=>q[0]))<5) poly=pts; }
  NTP.set(n,poly); return poly; }
function ntZonesAt(la,lo,altFt,gnd,t=Date.now()){ // temporary zones you're inside (horizontally and vertically)
  if(!ntHave()) return [];
  return ntAllItems().filter(n=>{ if(!ntActive(n,t)||schOn(n.sch,t,la,lo)===false) return false;
    const poly=ntPoly(n), inH= poly? inRing(la,lo,poly.map(q=>[q[0],q[1]])) : (n.r!=null&&n.r<=60&&n.la!=null&&!/^Q(M|F|L|C|N|I|P|S|A)/.test(n.q||'')&&ntIn(n,la,lo));
    if(!inH) return false; if(n.lo==null||n.hi==null) return !!poly;   // circles without limits are usually obstacles or works: only polygons count then
    const lo_=n.agl?n.lo+(gnd||0):n.lo, hi_=n.agl?n.hi+(gnd||0):n.hi; return altFt>=lo_-50&&altFt<hi_; }); }
function ntForArea(ident){ return ntHave()? ntAllItems().filter(n=>ntActive(n,Date.now(),24*3600e3)&&(n.area===ident||new RegExp('\\b'+ident+'\\b').test(n.text||''))) : []; }
function ntCountTxt(i){ const k=ntFor(i).filter(n=>ntActive(n)).length; return k? ` · ${k} NOTAM` : ''; }
function ntRoute(){ if(!ntHave()||!FP||FP.pts.length<2) return [];
  const P_=FP.pts, ads=new Set(P_.map(p=>(p.c||'').toUpperCase())), out=[];
  for(const n of ntAllItems()){ if(!ntActive(n,Date.now(),24*3600e3)) continue;
    if(ads.has(n.loc)){ out.push(n); continue; }
    if(n.r==null||n.la==null||n.r>60||/^Q(M|F|L|C|N|I|P|S|A)/.test(n.q||'')) continue;
    for(let k=1;k<P_.length;k++){ const a=P_[k-1], b=P_[k], [L]=distBrg(a.la,a.lo,b.la,b.lo), steps=Math.max(1,Math.ceil(L/2)); let hit=false;
      for(let j=0;j<=steps&&!hit;j++){ const f=j/steps; if(ntIn(n,a.la+(b.la-a.la)*f,a.lo+(b.lo-a.lo)*f,1)) hit=true; } if(hit){ out.push(n); break; } } }
  return out; }
/* ---------- NAIPS briefing text (location or area briefing, pasted / shared) ---------- */
// "0942 UTC 28/10/26 ... ARARAT (YARA) / C17/26 / PAL RWY 12/30 U/S / FROM 09 150427 TO 12 190000 EST / HN" -> NOTAM items
let NTN=ls.get('naips',null);   // {t: loaded ms, issued, validTo, title, items, none:[locations with no current NOTAM]}
function naipsLL(a,b){ // "375727.99S" "1434647.28E" (DDMMSS[.s] / DDDMMSS[.s]; DDMM / DDDMM)
  const f=(s,dd)=>{ const m=/^(\d+)(\.\d+)?([NSEW])$/.exec(s); if(!m) return null; const d=m[1], n=d.length; let v;
    if(n===dd+4) v=+d.slice(0,dd)+ +d.slice(dd,dd+2)/60+(+(d.slice(dd+2)+(m[2]||'')))/3600; else if(n===dd+2) v=+d.slice(0,dd)+ +(d.slice(dd)+(m[2]||''))/60; else return null;
    return /[SW]/.test(m[3])? -v : v; };
  const la=f(a,2), lo=f(b,3); return la==null||lo==null? null : [la,lo]; }
function naipsFt(s){ if(!s) return null; if(s==='SFC') return 0; if(s==='UNL') return 99999; const m=/^FL(\d{3})$/.exec(s); if(m) return +m[1]*100; const k=/^(\d+)FT/.exec(s); return k? +k[1] : null; }
function naipsParse(txt){
  const L=String(txt||'').replace(/\r/g,'').replace(/\t/g,'    ').split('\n');
  const H=/(\d{2})(\d{2}) UTC (\d{2})\/(\d{2})\/(\d{2})/.exec(txt||'');
  if(!H) return null;
  const yr=2000+ +H[5], mon0=+H[4], issued=Date.UTC(yr,mon0-1,+H[3],+H[1],+H[2]);
  const dt=(mm,s)=>{ let y=yr; const m=+mm; if(m<mon0-6) y++; else if(m>mon0+6) y--; return new Date(Date.UTC(y,m-1,+s.slice(0,2),+s.slice(2,4),+s.slice(4,6))).toISOString(); };
  const dt10=s=>new Date(Date.UTC(2000+ +s.slice(0,2),+s.slice(2,4)-1,+s.slice(4,6),+s.slice(6,8),+s.slice(8,10))).toISOString();
  const V=/VALID FROM .*? TO (\d{2})(\d{2}) UTC ([A-Z]{3}) (\d{1,2}), (\d{4})/.exec(txt), MO='JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC';
  const validTo= V? Date.UTC(+V[5],MO.indexOf(V[3])/3,+V[4],+V[1],+V[2]) : null;
  const title=(((/^(.*Brie\s*fing\s+Results\s+For.*)$/m.exec(txt)||[])[1]||'').replace(/Brie\s*fing/,'Briefing').replace(/\s+/g,' ')||(/\b(AREA|LOCATION) BRIEFING\b/.exec(txt)||[])[0]||'NAIPS briefing').trim();
  const items=[], none=[]; let loc=null, name='', cur=null, mode='';
  const flush=()=>{ if(!cur) return; const t=cur.lines.join('\n').trim();
    const lim=/\b(SFC|\d+FT (?:AMSL|AGL)|FL\d{3}) TO (\d+FT (?:AMSL|AGL)|FL\d{3}|UNL)\b/.exec(t.replace(/\n/g,' '));
    const wi=/\bWI (\d+(?:\.\d+)?)\s*(NM|M|KM) RADIUS OF (ARP|PSN (\d{4,6}(?:\.\d+)?[NS])\s+(\d{5,7}(?:\.\d+)?[EW]))/.exec(t.replace(/\n/g,' '));
    const psn=/\bPSN (\d{4,6}(?:\.\d+)?[NS])\s+(\d{5,7}(?:\.\d+)?[EW])/.exec(t.replace(/\n/g,' '));
    const ad=DATA.ap.find(a=>a.i===cur.loc);
    let la=null, lon=null, r=null;
    if(wi){ r=+wi[1]*(wi[2]==='NM'?1:wi[2]==='KM'?1/1.852:1/1852); const c= wi[3]==='ARP'? (ad?[ad.la,ad.lo]:null) : naipsLL(wi[4],wi[5]); if(c){ la=c[0]; lon=c[1]; } else r=null; }
    else if(psn){ const c=naipsLL(psn[1],psn[2]); if(c){ la=c[0]; lon=c[1]; } }
    else if(ad){ la=ad.la; lon=ad.lo; }
    const area=/^[PRDM]\d{3}[A-Z]?$/.test(cur.loc)? cur.loc : ((/\b([PRDM]\d{3}[A-Z]{0,3}) (?:ACT|DEACTIVATED|PARTIAL ACT)\b/.exec(t)||[])[1]||'');
    items.push({id:cur.id, repl:cur.repl, loc:cur.loc, name:cur.name, area, fir:'', q:'', lo:lim?naipsFt(lim[1]):null, hi:lim?naipsFt(lim[2]):null, agl:lim?/AGL/.test(lim[0]):false,
      la, lon, r, from:cur.from, to:cur.to, est:cur.est, sch:cur.sch, per:cur.per||null, text:t, src:'NAIPS'});
    cur=null; };
  for(const raw of L){ const l=raw.replace(/\s+$/,''), s=l.trim();
    if(/^(METAR|SPECI|TAF)(?:\s+(?:AMD|COR))*\s+[A-Z0-9]{3,4}\s+\d{6}Z\b/.test(s)){ flush(); loc=null; continue; }   // met (read separately by naipsMet); needs station + time, so NOTAM text "METAR/SPECI AND AD WX INFO ... NOT AVBL" stays a NOTAM
    if(/^THE FOLLOWING REQUESTED LOCATIONS HAVE NO CURRENT NOTAM/.test(s)){ flush(); mode='none'; continue; }
    if(mode==='none'){ const m=/\(([A-Z0-9\/]{3,11})\)$/.exec(s); if(m) none.push(...m[1].split('/')); continue; }
    if(/^FOR PROHIBITED, RESTRICTED OR DANGER AREAS/.test(s)){ flush(); loc=null; continue; }
    const h=/^([A-Z0-9].*?)\s+\(([A-Z0-9]{3,5}(?:\/[A-Z0-9]{3,5})?)\)$/.exec(l);   // column 0: "ARARAT (YARA)", "KYNETON (VIC) (YKTN)"; NOTAM text is indented
    if(h){ flush(); name=h[1]; loc=h[2].split('/')[0]; continue; }
    const idm=/^\s{12,}([A-Z]\d{1,4}\/\d{2})(?:\s+REPLACE\s+([A-Z]\d{1,4}\/\d{2}))?$/.exec(l);
    if(idm&&loc){ flush(); cur={id:idm[1], repl:idm[2]||'', loc, name, lines:[], from:null, to:null, est:false, sch:'', after:false}; continue; }
    if(!cur) continue;
    const fm=/^FROM (\d{2}) (\d{6}) TO (?:(\d{2}) (\d{6})|PERM)( EST)?$/.exec(s);
    if(fm&&!cur.from){ cur.from=dt(fm[1],fm[2]); cur.to=fm[3]? dt(fm[3],fm[4]) : 'PERM'; cur.est=!!fm[5]; cur.after=true; continue; }
    if(cur.after){ const p=/^(\d{10}) TO (\d{10})$/.exec(s); if(p) (cur.per=cur.per||[]).push([dt10(p[1]),dt10(p[2])]); else if(s) cur.sch=(cur.sch?cur.sch+' · ':'')+s; continue; }
    if(s||cur.lines.length) cur.lines.push(s); }
  flush();
  const met=naipsMet(txt,issued), {aq,sig,atis}=naipsWxx(txt,issued);
  return items.length||none.length||Object.keys(met).length||aq.length||sig.length? {t:Date.now(), issued, validTo, title, items, none, met, aq, sig, atis} : null; }
/* Area QNH and SIGMET / AIRMET from the weather part of a NAIPS briefing (before "NOTAM INFORMATION").
   "AREA30 (30) / AREA QNH 22/01 / AREA 30: NE OF JANGU/YORB/YBRN 1024, / REST 1027"
     -> aq: [{area:'30', from, to (ms; the HH/HH UTC validity), parts:[{d:'NE OF JANGU/YORB/YBRN', q:1024}, {d:'REST', q:1027}], raw}]
   "YMMM SIGMET U12 VALID 072235/080235 YMMC- / YMMM MELBOURNE FIR SEV TURB FCST WI S4930 E16100 - ... 10000FT/FL300 MOV ENE 30KT NC / RMK ...="
     -> sig: [{fir, kind:'SIGMET'|'AIRMET', id, from, to, off (issuing office), wx ('SEV TURB'), obs ('OBS'|'FCST'), poly [[la,lo]...] | null,
               lo, hi (ft; null = not given), top (true: "TOP ..." only, from the surface), mov, raw}]  ("CNL" reports drop the one they cancel) */
// current SIGMETs / AIRMETs from the loaded briefing; the same area issued for two FIRs (YMMM U12 = YBBB B11) is one entry, ids joined
function sigCur(t=Date.now()){ const out=[], by=new Map(); if(!NTN||!NTN.sig) return out;
  for(const z of NTN.sig){ if(!(t>=z.from&&t<z.to)) continue; const k=z.poly? z.poly.map(q=>q[0].toFixed(2)+','+q[1].toFixed(2)).join(' ')+'|'+z.wx : z.kind+z.id;
    const o=by.get(k); if(o){ o.ids.push(z.kind+' '+z.id); o.name=o.kind+' '+o.ids.map(i=>i.split(' ')[1]).join('/'); continue; } const e={...z, ids:[z.kind+' '+z.id], name:z.kind+' '+z.id}; by.set(k,e); out.push(e); }
  return out; }
function sigLim(z){ return z.top? z.topTxt.replace(/\b(\d{3,5})FT\b/,(a,b)=>limTxt(+b)) : z.lo!=null&&z.hi!=null? `${limTxt(z.lo)}–${limTxt(z.hi)}` : ''; }
function sigAt(la,lo,t){ return sigCur(t).filter(z=>z.poly&&inRing(la,lo,z.poly)); }
// SIGMET / AIRMET areas ahead at the level you'll be at: along the rest of the flight plan (each leg at its planned altitude,
// else yours), or straight ahead on your track; up to 60 NM / 40 min. Each area's first hit, at its time then (ETA at your GS).
// -> [{z, D (NM), min, alt}] (areas you're already inside at your level are left to the IN row)
function sigAhead(la,lo,altFt,trk,gs){ if(!NTN||!NTN.sig||!NTN.sig.some(z=>z.poly)) return [];
  const v=Math.max(gs||0,60), maxD=Math.min(60,v*40/60), pts=[];   // pts: [la, lo, D, alt]
  if(FP&&FP.pts.length>=2&&FP.i!=null&&FP.i<FP.pts.length){ let pla=la, plo=lo, D=0;
    for(let k=FP.i;k<FP.pts.length&&D<maxD;k++){ const q=FP.pts[k], L=distBrg(pla,plo,q.la,q.lo)[0], n=Math.max(1,Math.ceil(L/2)), a=q.alt!=null? q.alt : altFt;
      for(let j=1;j<=n&&D+L*j/n<=maxD;j++) pts.push([pla+(q.la-pla)*j/n, plo+(q.lo-plo)*j/n, D+L*j/n, a]);
      D+=L; pla=q.la; plo=q.lo; } }
  else if(gs>=30&&trk!=null){ for(let D=2;D<=maxD;D+=2){ const r=D/60, b=trk*R, dla=r*Math.cos(b), dlo=r*Math.sin(b)/Math.cos(la*R); pts.push([la+dla, lo+dlo, D, altFt]); } }
  if(!pts.length) return [];
  const now=Date.now(), inNow=new Set(sigAt(la,lo,now).filter(z=>z.lo==null||(altFt>=z.lo-50&&altFt<z.hi)).map(z=>z.name)), out=[], seen=new Set();
  for(const [pa,po,D,a] of pts){ const t=now+D/v*3600e3;
    for(const z of sigAt(pa,po,t)){ if(seen.has(z.name)||inNow.has(z.name)) continue; if(z.lo!=null&&z.hi!=null&&!(a>=z.lo-50&&a<z.hi)) continue;
      seen.add(z.name); out.push({z, D, min:Math.round(D/v*60), alt:a}); } }
  return out; }
function sigLine(z){ return `${z.wx}${z.obs?' '+z.obs:''}${sigLim(z)?' · '+sigLim(z):''}${z.mov?' · '+z.mov:''} · till ${hhmmZ(z.to)}`; }
function aqTxt(a){ return `Area ${a.area} QNH `+a.parts.map(p=>p.d==='REST'&&a.parts.length>1? `rest ${p.q}` : `${p.d?p.d+' ':''}${p.q}`).join(', ')+(a.from?` (${new Date(a.from).toISOString().slice(11,13)}–${new Date(a.to).toISOString().slice(11,13)}Z${Date.now()>a.to?', expired':''})`:''); }
function naipsWxx(txt,issued){ const aq=[], sig=[], cnl=new Set();
  const T=String(txt||'').replace(/\r/g,'').replace(/\t/g,'    '), cut=T.search(/^\s*NOTAM INFORMATION\s*$/m), W=cut>=0? T.slice(0,cut) : T;
  const iss=new Date(issued||Date.now()), ddhhmm=s=>{ let t=Date.UTC(iss.getUTCFullYear(),iss.getUTCMonth(),+s.slice(0,2),+s.slice(2,4),+s.slice(4,6)); if(t-(issued||Date.now())>15*864e5) t=Date.UTC(iss.getUTCFullYear(),iss.getUTCMonth()-1,+s.slice(0,2),+s.slice(2,4),+s.slice(4,6)); else if((issued||Date.now())-t>15*864e5) t=Date.UTC(iss.getUTCFullYear(),iss.getUTCMonth()+1,+s.slice(0,2),+s.slice(2,4),+s.slice(4,6)); return t; };
  const ft=s=>{ if(!s) return null; if(s==='SFC') return 0; let m=/^FL(\d{3})$/.exec(s); if(m) return +m[1]*100; m=/^(\d+)FT$/.exec(s); return m? +m[1] : null; };
  const ll=s=>{ const m=/^([NS])(\d{2})(\d{2})?$/.exec(s); return m? (m[1]==='S'?-1:1)*(+m[2]+(+(m[3]||0))/60) : null; }, lg=s=>{ const m=/^([EW])(\d{3})(\d{2})?$/.exec(s); return m? (m[1]==='W'?-1:1)*(+m[2]+(+(m[3]||0))/60) : null; };
  // area QNH blocks: a column-0 "AREAnn (nn)" heading, then its indented lines up to a blank line
  const B=/^AREA\s?(\d{1,3}) \(\d{1,3}\)\s*\n((?:[ \t]+\S.*\n?)+)/gm; let m;
  while((m=B.exec(W))){ const body=m[2].split('\n').map(x=>x.trim()).filter(Boolean), v=/^AREA QNH (\d{2})\/(\d{2})$/.exec(body[0]||'');
    const rest=body.slice(v?1:0).join(' ').replace(/^AREA \d{1,3}:\s*/,''), parts=[];
    for(const seg of rest.split(/,\s*/)){ const q=/^(.*?)\s*\b(9\d{2}|10\d{2})$/.exec(seg.trim()); if(q) parts.push({d:q[1].trim(), q:+q[2]}); }
    if(!parts.length) continue;
    let from=null, to=null; if(v){ const i=issued||Date.now(), d0=new Date(i); from=Date.UTC(d0.getUTCFullYear(),d0.getUTCMonth(),d0.getUTCDate(),+v[1]); if(from-i>12*3600e3) from-=864e5; else if(i-from>12*3600e3) from+=864e5; to=from+((+v[2]-+v[1]+24)%24||24)*3600e3; }
    aq.push({area:m[1], from, to, parts, raw:body.join('\n')}); }
  // SIGMET / AIRMET reports: "XXXX SIGMET|AIRMET id VALID ddhhmm/ddhhmm OFFC-" ... "="
  const R_=/^\s*([A-Z]{4}) (SIGMET|AIRMET) (\S+) VALID (\d{6})\/(\d{6}) ([A-Z]{4})-\s*\n([\s\S]*?)=\s*$/gm;
  while((m=R_.exec(W))){ const fir=m[1], body=m[7].split('\n').map(x=>x.trim()).filter(Boolean).join(' ').replace(/\s+/g,' ');
    const x=body.replace(new RegExp('^'+fir+' '),''), c=/\bCNL (?:SIGMET|AIRMET) (\S+) (\d{6})\/(\d{6})/.exec(x);
    if(c){ cnl.add(m[2]+' '+c[1]+' '+c[2]); continue; }
    const ph=/^(?:[A-Z]+ )*?FIR (.*?) (OBS|FCST)\b/.exec(x), wi=/\bWI ((?:[NS]\d{2,4} [EW]\d{3,5}(?: - |\s*-\s*|$| (?=[A-Z0-9])))+)/.exec(x);
    let poly=null; if(wi){ const pts=[...wi[1].matchAll(/([NS]\d{2,4}) ([EW]\d{3,5})/g)].map(q=>[ll(q[1]),lg(q[2])]).filter(q=>q[0]!=null&&q[1]!=null); if(pts.length>=3) poly=pts; }
    const after=wi? x.slice(wi.index+wi[0].length) : x;
    let lo=null, hi=null, top=false, q=/\b(SFC|\d{3,5}FT|FL\d{3})\/(\d{3,5}FT|FL\d{3})\b/.exec(after);
    if(q){ lo=ft(q[1]); hi=ft(q[2]); } else if((q=/\bFL(\d{3})\/(\d{3})\b/.exec(after))){ lo=+q[1]*100; hi=+q[2]*100; }
    else if((q=/\bTOP (?:ABV )?(FL\d{3}|\d{3,5}FT)\b/.exec(after))){ lo=0; hi=ft(q[1]); top=true; if(/\bTOP ABV\b/.test(after)) hi=99999; }
    const mv=/\b(MOV [NSEW]{1,3} \d+KT|STNR)\b/.exec(after), ch=/\b(NC|WKN|INTSF)\b/.exec(after);
    sig.push({fir, kind:m[2], id:m[3], from:ddhhmm(m[4]), to:ddhhmm(m[5]), off:m[6], wx:ph? ph[1] : '', obs:ph? ph[2] : '', poly, lo, hi, top, topTxt:q&&top?q[0]:'',
      mov:mv? mv[1] : '', chg:ch? ch[1] : '', raw:m[0].trim().split('\n').map(l=>l.trim()).join('\n')}); }
  // ATIS: "ATIS YMAV D   072235" then indented "KEY: value" lines ("+" = changed since the last letter; deeper-indented lines
  // continue the field above; lines without a key are free text), up to an empty line
  const atis={}, AL=W.split('\n'); let A=null;
  for(const raw of AL){ const h=/^\s*ATIS ([A-Z]{4}) ([A-Z])\s+(\d{6})\s*$/.exec(raw);
    if(h){ A={info:h[2], t:ddhhmm(h[3]), fields:[], raw:[raw.trim()]}; if(!atis[h[1]]||atis[h[1]].t<=A.t) atis[h[1]]=A; continue; }
    if(!A) continue;
    if(raw===''||/^\S/.test(raw)||/^\s*(METAR|SPECI|TAF|ATIS)\b/.test(raw)){ A=null; continue; }   // empty line, a column-0 heading or the next report ends it
    if(!raw.trim()) continue;                                                                     // a line of spaces inside it
    A.raw.push(raw.trim());
    const f=/^\s*(\+)?\s*([A-Z][A-Z ]{1,14}?)\s*:\s*(.*?)\s*$/.exec(raw), last=A.fields[A.fields.length-1];
    if(f) A.fields.push({k:f[2].trim(), v:f[3], chg:!!f[1]});
    else if(last&&last.k&&/^\s{8,}/.test(raw)&&!/:/.test(raw.slice(0,20))) last.v=(last.v?last.v+' ':'')+raw.trim();
    else A.fields.push({k:'', v:raw.trim().replace(/^\+\s*/,''), chg:/^\s*\+/.test(raw)}); }
  return {atis, aq, sig:sig.filter(z=>!cnl.has(z.kind+' '+z.id+' '+new Date(z.from).toISOString().slice(8,10)+new Date(z.from).toISOString().slice(11,13)+new Date(z.from).toISOString().slice(14,16)))}; }
/* METAR / SPECI / TAF in a NAIPS briefing (trial: format taken from the standard reports; NAIPS's own layout may need
   tuning). Each report runs from "METAR YMMB ..." / "TAF YMMB ..." to a blank line, "=", or the next report. Latest
   METAR/SPECI and TAF per aerodrome. -> {ICAO: {metar:{raw,t}, taf:{raw,t}}} */
function naipsMet(txt,issued){ const out={}, L=String(txt||'').replace(/\r/g,'').split('\n'); let cur=null;
  const iss=new Date(issued||Date.now()), when=(d,h,m)=>{ let t=Date.UTC(iss.getUTCFullYear(),iss.getUTCMonth(),+d,+h,+m); if(t-(issued||Date.now())>15*864e5) t=Date.UTC(iss.getUTCFullYear(),iss.getUTCMonth()-1,+d,+h,+m); return t; };
  const end=()=>{ if(!cur) return; const raw=cur.lines.join(' ').replace(/\s+/g,' ').replace(/\s*=\s*$/,'').trim(), m=/\b(\d{2})(\d{2})(\d{2})Z\b/.exec(raw);
    const t=m? when(m[1],m[2],m[3]) : null, o=out[cur.i]||(out[cur.i]={}), k=cur.k==='TAF'?'taf':'metar';
    if(!o[k]||(t||0)>=(o[k].t||0)) o[k]={raw,t,kind:cur.k}; cur=null; };
  for(const l of L){ const s=l.trim(), h=/^(METAR|SPECI|TAF)(?:\s+(?:AMD|COR))*\s+([A-Z]{4})\b/.exec(s);
    if(h){ end(); cur={k:h[1],i:h[2],lines:[s]}; if(/=\s*$/.test(s)) end(); continue; }
    if(!cur) continue; if(!s||/^[A-Z][A-Z .\/()-]+\([A-Z]{4}\)$/.test(s)){ end(); continue; }
    cur.lines.push(s); if(/=\s*$/.test(s)) end(); }
  end(); return out; }
function metDecode(raw){ const w=/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/.exec(raw), tq=/\s(M?\d{2})\/(M?\d{2}|\/\/)?\s/.exec(' '+raw+' '), q=/\bQ(\d{4})\b/.exec(raw);
  const n=v=>v==null||v==='//'?null:(v[0]==='M'?-(+v.slice(1)):+v);
  return {dir:w&&w[1]!=='VRB'?+w[1]:null, vrb:!!(w&&w[1]==='VRB'), spd:w?+w[2]:null, gust:w&&w[3]?+w[3]:null, temp:tq?n(tq[1]):null, dew:tq?n(tq[2]):null, qnh:q?+q[1]:null}; }
function ntHave(){ return !!(NTN&&NTN.items.length); }
function ntAllItems(){ const out=[], seen=new Set();
  for(const n of (NTN?NTN.items:[])){ out.push(n); seen.add(n.id+'|'+n.loc); }   // NAIPS first: it's the Australian source
  return out; }
function ntSrcTxt(){ const a=[]; if(NTN) a.push(`NAIPS ${esc(NTN.title.replace(/^.*Results For /,''))} issued ${new Date(NTN.issued).toISOString().slice(11,16).replace(':','')}Z ${new Date(NTN.issued).getUTCDate()}/${new Date(NTN.issued).getUTCMonth()+1}${NTN.validTo&&Date.now()>NTN.validTo?' <span class="w">(past its validity: get a new briefing)</span>':''}`);
  return a.join(' · '); }
/* ---------- ADS-B traffic (via the proxy's /traffic: adsb.lol, adsb.fi fallback) ---------- */
const TR={t:0, ac:[], err:null, busy:false, said:new Map(), sel:null};   // sel: hex of the target tapped on the map
const TRS={k:+ls.get('trSize',1)||1};   // traffic symbol size (Options → ADS-B traffic)
const trVoiceOn=()=>ls.get('trVoice',true);
const REGPFX=NZ?/^ZK/:/^VH/;
function trOwnId(){ const v=(typeof decodeSpoken==='function'? decodeSpoken($('cSign').value||'') : $('cSign').value||'').toUpperCase().replace(/[^A-Z0-9]/g,''); return v.replace(REGPFX,''); }
// ADS-B fetch radius (Options → ADS-B traffic; rcnz_trNm, default 25 NM; the proxy allows up to 100, older proxies 40)
const TR_NM=[10,15,25,40,60,100], trNm=()=>{ const v=+ls.get('trNm',25); return TR_NM.includes(v)? v : 25; };
$('optTrSize').value=String(TRS.k); $('optTrSize').addEventListener('change',()=>{ TRS.k=+$('optTrSize').value; ls.set('trSize',TRS.k); render(); });
$('optTrNm').value=String(trNm()); $('optTrNm').addEventListener('change',()=>{ ls.set('trNm',+$('optTrNm').value); TR.t=0; trPoll(); });
async function trPoll(){
  const u=ntUrl(); if(!MAP.traffic||!u||!st.pos||TR.busy||!navigator.onLine||document.hidden) return;
  if(TR.wait&&Date.now()<TR.wait) return;   // the feed said 429: wait for its Retry-After
  TR.busy=true;
  try{ const ac=new AbortController(), tm=setTimeout(()=>ac.abort(),12000);   // the proxy may try two feeds (5 s each)
    const r=await fetch(`${u}/traffic?lat=${st.pos[0].toFixed(3)}&lon=${st.pos[1].toFixed(3)}&nm=${trNm()}`,{signal:ac.signal,cache:'no-store'}).finally(()=>clearTimeout(tm));
    const j=await r.json().catch(()=>({}));
    if(r.status===429){ const s=Math.max(10,Math.min(86400,+j.retryAfter||+r.headers.get('Retry-After')||60)); TR.wait=Date.now()+s*1000;   // over the feed's quota (adsb.lol: 500 a day per IP without a key)
      throw new Error(`the ADS-B feed is over its request quota: next try ${new Date(TR.wait).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'})} (in ${s<120?s+' s':Math.round(s/60)+' min'})`); }
    TR.wait=0;
    if(!r.ok||!Array.isArray(j.ac)) throw new Error((j.error||('HTTP '+r.status))+(Array.isArray(j.errors)&&j.errors.length? ' ('+j.errors.join('; ')+')' : ''));
    TR.ac=j.ac; TR.t=Date.now(); TR.src=j.src||'ADS-B'; TR.nm=j.nm||Math.min(trNm(),40);   // an older proxy caps at 40 NM and doesn't say TR.skip=Array.isArray(j.skipped)?j.skipped:[]; TR.err=null; trLogAdd();
  }catch(e){ TR.err=String(e&&e.message||e).slice(0,220); }
  TR.busy=false; render(); }
setInterval(trPoll,10000);   // ADS-B refresh: every 10 s
// traffic into the flight log: every poll (10 s) while you're flying (20 kt+ in the last 5 min, so a hover mid-flight counts),
// not in the simulator, without yourself. Last 6 h in memory (TRLOG) for the Flight log button; all in IndexedDB "tr" (90 days)
const TRLOG=[]; let trFlyT=0;
function trLogAdd(){ if(st.sim||!st.pos||!TR.t) return; const now=Date.now(); if(st.gs>=20) trFlyT=now; if(now-trFlyT>5*60e3) return;
  const rows=[]; for(const t of trTargets()){ const a=t.a; if(a.la==null||a.lo==null) continue;
    rows.push([Math.round(TR.t-(a.seen||0)*1000), a.hex||'', a.reg||'', a.flt||'', a.type||'', +(+a.la).toFixed(5), +(+a.lo).toFixed(5), t.alt!=null?Math.round(t.alt):null, a.gs!=null?Math.round(a.gs):null, a.trk!=null?Math.round(a.trk):null, a.vs!=null?Math.round(a.vs):null, a.gnd?1:0, t.lvl, +t.d.toFixed(2)]); }
  if(!rows.length) return; TRLOG.push(...rows); const cut=now-6*3600e3; while(TRLOG.length&&TRLOG[0][0]<cut) TRLOG.shift();
  if(LOGDB.db) try{ const tx=LOGDB.db.transaction('tr','readwrite'), os=tx.objectStore('tr'); for(const r of rows) os.add({t:r[0],r}); }catch(e){} }
function logStoreRead(sn,mem,from,to){ return new Promise(ok=>{ if(!LOGDB.db) return ok(mem.filter(r=>r[0]>=from&&r[0]<=to)); const out=[];
  try{ const q=LOGDB.db.transaction(sn).objectStore(sn).index('t').openCursor(IDBKeyRange.bound(from,to)); q.onsuccess=e=>{ const c=e.target.result; if(c){ out.push(c.value.r); c.continue(); } else ok(out); }; q.onerror=()=>ok(out); }catch(e){ ok(out); } }); }
const trLogRead=(from,to)=>logStoreRead('tr',TRLOG,from,to);
// radio transcripts (offline speech-to-text): each line with where you were, kept like the fixes (90 days; last 6 h in memory)
// for the flight-log GPX (a <wpt> per line) and replay (21 Nov 2026, Michael chose "transcripts in the flight log")
const TXLOG=[];
function txLogAdd(x){ if(st.sim) return; const r=[x.t, st.pos?+st.pos[0].toFixed(5):null, st.pos?+st.pos[1].toFixed(5):null, st.alt!=null?Math.round(st.alt):null, x.text, x.me?1:0];
  TXLOG.push(r); const cut=Date.now()-6*3600e3; while(TXLOG.length&&TXLOG[0][0]<cut) TXLOG.shift();
  if(LOGDB.db) try{ LOGDB.db.transaction('tx','readwrite').objectStore('tx').add({t:r[0],r}); }catch(e){} }
const txLogRead=(from,to)=>logStoreRead('tx',TXLOG,from,to);
// targets relative to you: extrapolated along track (up to 30 s); height above MSL from GNSS altitude (ellipsoid - geoid), else pressure altitude
// Own-aircraft filter (never alert on yourself): (1) the registration / flight id matches your callsign; (2) the hex
// learnt for this callsign (rcnz_trOwnHex); (3) a target that moves with you: within 0.6 NM (feed lag at 100+ kt), track
// within 25°, GS within 20 kt, height within 600 ft (GNSS vs pressure altitude) or unknown; or within 0.15 NM / 300 ft,
// or on the ground within 0.1 NM while you're slow. A hex that matches (3) on two polls in a row is learnt as yours.
const TROWN={hex:ls.get('trOwnHex',null), cand:null, n:0, pollT:0};
function trIsMe(a,d,dA,own){
  if(own&&own.length>=2&&((a.reg||'').replace(/[^A-Z0-9]/g,'').replace(REGPFX,'')===own||(a.flt||'').replace(/[^A-Z0-9]/g,'').replace(REGPFX,'')===own)) return true;
  if(a.hex&&TROWN.hex&&TROWN.hex.h===a.hex&&(!own||!TROWN.hex.cs||TROWN.hex.cs===own)) return true;
  if(d<0.15&&(dA==null||Math.abs(dA)<300)) return true;
  if(a.gnd&&d<0.1&&!(st.gs>30)) return true;
  const moving=st.gs>30&&a.gs>30&&a.trk!=null&&st.trk!=null;
  if(moving&&d<0.6&&Math.abs(((a.trk-st.trk)%360+540)%360-180)<25&&Math.abs(a.gs-st.gs)<20&&(dA==null||Math.abs(dA)<600)){
    if(a.hex&&TR.t!==TROWN.pollT){ TROWN.pollT=TR.t; if(TROWN.cand===a.hex) TROWN.n++; else { TROWN.cand=a.hex; TROWN.n=1; }
      if(TROWN.n>=2&&!(TROWN.hex&&TROWN.hex.h===a.hex)){ TROWN.hex={h:a.hex,cs:own||'',reg:a.reg||a.flt||''}; ls.set('trOwnHex',TROWN.hex); } }
    return true; }
  return false; }
function trTargets(){
  if(!st.pos||!TR.t) return [];
  const now=Date.now(), own=trOwnId(), myAlt=st.alt, h=heading(), out=[];
  for(const a of TR.ac){
    const age=Math.min(30,(a.seen||0)+(now-TR.t)/1000); let la=a.la, lo=a.lo;
    if(a.gs>30&&a.trk!=null){ const s=a.gs*age/3600/60; la+=s*Math.cos(a.trk*R); lo+=s*Math.sin(a.trk*R)/Math.cos(la*R); }
    const [d,b]=distBrg(st.pos[0],st.pos[1],la,lo);
    const N=a.ag!=null? geoidN(la,lo) : null, alt= a.gnd? null : a.ag!=null&&N!=null? a.ag-N*3.28084 : a.ab;
    const dA= alt!=null&&myAlt!=null? alt-myAlt : null;
    if(trIsMe(a,d,dA,own)) continue;   // that's you
    const lvl= a.gnd||dA==null? 0 : d<=2.5&&Math.abs(dA)<=600? 3 : d<=6&&Math.abs(dA)<=1200? 2 : 1;
    const rel=h? ((b-h.deg)%360+360)%360 : null;
    out.push({a,la,lo,d,b,alt,dA,lvl,age,clock:rel==null?null:(Math.round(rel/30)%12||12)}); }
  return out.sort((x,y)=>y.lvl-x.lvl||x.d-y.d); }
function trAlert(T){
  const box=$('sTraffic'), fresh=TR.t&&Date.now()-TR.t<30e3, ta=MAP.traffic&&fresh? T.find(t=>t.lvl===3) : null;   // never alert on data over 30 s old
  if(!ta){ box.hidden=true; box.innerHTML=''; return; }
  const ab=ta.dA==null?'':Math.abs(ta.dA)<100?'same level':`${Math.round(Math.abs(ta.dA)/100)*100} ft ${ta.dA>0?'above':'below'}`, vs=ta.a.vs>500?' ↑':ta.a.vs<-500?' ↓':'';
  box.hidden=false; box.innerHTML=`<b>TRAFFIC</b><span>${ta.clock?ta.clock+' o’clock ':''}${ta.d.toFixed(1)} NM · ${ab}${vs} · ${esc(ta.a.reg||ta.a.flt||ta.a.hex)}${ta.a.type?' '+esc(ta.a.type):''}</span>`;
  const last=TR.said.get(ta.a.hex)||0;
  if(trVoiceOn()&&'speechSynthesis' in window&&Date.now()-last>60e3){ TR.said.set(ta.a.hex,Date.now());
    try{ const n=Math.max(1,Math.round(ta.d)), u=new SpeechSynthesisUtterance(`Traffic, ${ta.clock?ta.clock+' o\'clock, ':''}${n} mile${n>1?'s':''}, ${ta.dA==null?'':Math.abs(ta.dA)<100?'same level':Math.round(Math.abs(ta.dA)/100)*100+' feet '+(ta.dA>0?'above':'below')}`); u.rate=1.05; speechSynthesis.speak(u); }catch(e){} } }
const TR_RED='#e3161b';   // warning traffic (level 3: within 2.5 NM and 600 ft)
function drawTraffic(g,P,C,W,Hh,sc){
  const T=trTargets(), stale=TR.t? (Date.now()-TR.t)/1000 : null;
  g.font='700 10px "IBM Plex Mono", monospace'; g.textAlign='center';
  MAP.trHits=[]; let selT=null, selXY=null; const warn=[];
  const one=(t,X,Y)=>{
    const col= t.lvl===3? TR_RED : t.lvl===2? '#00b8d9' : C.dim, big=t.lvl===3; g.globalAlpha= stale>30? .45 : 1;
    if(t.lvl>=2&&t.a.gs>30&&t.a.trk!=null){ const an=t.a.trk*R, s=t.a.gs/60/60, [x2,y2]=P(t.la+s*Math.cos(an),t.lo+s*Math.sin(an)/Math.cos(t.la*R)); g.strokeStyle=col; g.lineWidth=big?2.5:1.5; g.beginPath(); g.moveTo(X,Y); g.lineTo(x2,y2); g.stroke(); }   // 1 min ahead (true to the map: not scaled)
    // the symbol, its stick and its label at the chosen size (Options → ADS-B traffic → Traffic symbol size): drawn about 0,0, scaled
    g.save(); g.translate(X,Y); g.scale(TRS.k,TRS.k); const x=0, y=0;
    if(t.a.trk!=null&&!t.a.gnd){ const an=t.a.trk*R, [xa,ya]=P(t.la+0.05*Math.cos(an),t.lo+0.05*Math.sin(an)/Math.cos(t.la*R)), L=Math.hypot(xa-X,ya-Y)||1;   // direction: a fixed 15 px stick along the track
      t.ux=(xa-X)/L; t.uy=(ya-Y)/L; g.strokeStyle=col; g.lineWidth=big?3.5:2; g.beginPath(); g.moveTo(x+t.ux*(big?10:6),y+t.uy*(big?10:6)); g.lineTo(x+t.ux*(big?26:15),y+t.uy*(big?26:15)); g.stroke(); }
    g.lineWidth=2; g.strokeStyle=col; g.fillStyle=col;
    if(big){ g.beginPath(); g.arc(x,y,10,0,2*Math.PI); g.fill(); g.lineWidth=2.5; g.strokeStyle='#fff'; g.stroke();   // red disc, white edge, red ring: stands out on any chart
      g.beginPath(); g.arc(x,y,15,0,2*Math.PI); g.lineWidth=2.5; g.strokeStyle=col; g.stroke(); g.lineWidth=2; }
    else { g.beginPath(); g.moveTo(x,y-7); g.lineTo(x+6,y); g.lineTo(x,y+7); g.lineTo(x-6,y); g.closePath(); if(t.lvl===2) g.fill(); else { g.fillStyle=C.bg; g.fill(); g.stroke(); } }
    if(t.dA!=null){ const v=Math.round(t.dA/100), txt=(v>0?'+':v<0?'−':'')+String(Math.abs(v)).padStart(2,'0')+(t.a.vs>500?'↑':t.a.vs<-500?'↓':''), ty= t.dA>0? y-10 : y+18;
      const ty2= big? (t.dA>0? y-19 : y+29) : ty; if(big) g.font='700 14px "IBM Plex Mono", monospace';
      g.lineWidth=big?4:3; g.strokeStyle=C.bg; g.strokeText(txt,x,ty2); g.fillStyle=col; g.fillText(txt,x,ty2); if(big) g.font='700 10px "IBM Plex Mono", monospace'; }
    else if(t.a.gnd){ g.fillStyle=C.dim; g.fillText('GND',x,y+18); }
    g.restore(); };
  for(const t of [...T].reverse()){ const [x,y]=P(t.la,t.lo); if(x<-12||y<-12||x>W+12||y>Hh+12) continue;
    MAP.trHits.push({x,y,hex:t.a.hex});
    if(TR.sel&&t.a.hex===TR.sel){ selT=t; selXY=[x,y]; }
    one(t,x,y); if(t.lvl===3) warn.push([t,x,y]); }
  g.globalAlpha=1;
  // warning traffic again after the lead line, ownship and labels, so nothing covers it
  MAP.trWarn= warn.length? ()=>{ g.font='700 10px "IBM Plex Mono", monospace'; g.textAlign='center'; for(const [t,x,y] of warn) one(t,x,y); g.globalAlpha=1; g.textAlign='left'; } : null;
  MAP.trBox=null;
  if(selT){ const [x,y]=selXY, t=selT, a=t.a, col= t.lvl===3? TR_RED : t.lvl===2? '#00b8d9' : C.ink;   // tapped target: ring now, details box last (over the lead line and ownship)
    g.strokeStyle=col; g.lineWidth=2; g.setLineDash([3,2]); g.beginPath(); g.arc(x,y,t.lvl===3?20:12,0,2*Math.PI); g.stroke(); g.setLineDash([]);
    MAP.trBox=()=>{
    const vr= st.pos? variation(st.pos[0],st.pos[1]) : 0, alt= a.gnd? 'GND' : t.alt!=null? `${Math.round(t.alt/100)*100} ft` : '— ft',
      rel= t.dA!=null&&!a.gnd? ` (${t.dA>=0?'+':'−'}${Math.round(Math.abs(t.dA)/100)*100})` : '', vs= a.vs>300? ` ↑${Math.round(a.vs/100)*100}` : a.vs<-300? ` ↓${Math.round(-a.vs/100)*100}` : '';
    const L=[ `${a.reg||a.flt||a.hex}${a.flt&&a.reg&&a.flt!==a.reg.replace('-','')?' '+a.flt:''}${a.type?' · '+a.type:''}`,
      `${alt}${rel}${vs}`,
      `${a.trk!=null?'→ '+fmt3(a.trk-vr)+'°M ':''}${a.gs!=null?Math.round(a.gs)+' kt':''}`.trim(),
      `${t.d<10?t.d.toFixed(1):Math.round(t.d)} NM ${fmt3(t.b-vr)}°M${t.clock?' · '+t.clock+' o’clock':''} · ${Math.round(t.age)} s` ].filter(Boolean);
    g.font='600 11px "IBM Plex Mono", monospace'; g.textAlign='left';
    const w=Math.max(...L.map(l=>g.measureText(l).width))+12, hh=L.length*14+8;
    // place the box beside the target: right, left, below or above, whichever stays on the map and clear of the
    // target, its direction stick and your own position
    const own= st.pos? P(st.pos[0],st.pos[1]) : null, stick= t.ux!=null? [x+t.ux*15,y+t.uy*15] : null;
    const clampY=v=>Math.min(Math.max(4,v),Hh-hh-22), clampX=v=>Math.min(Math.max(4,v),W-w-4);
    const C4=[[x+18,clampY(y-hh/2)],[x-18-w,clampY(y-hh/2)],[clampX(x-w/2),y+18],[clampX(x-w/2),y-18-hh]];
    const inside=(bx,by,px,py,m)=>px>bx-m&&px<bx+w+m&&py>by-m&&py<by+hh+m;
    const cost=([bx,by])=>(bx<4||by<4||bx+w>W-4||by+hh>Hh-20? 100:0)+(inside(bx,by,x,y,10)?50:0)+(stick&&inside(bx,by,stick[0],stick[1],2)?5:0)+(own&&inside(bx,by,own[0],own[1],14)?20:0);
    let [bx,by]=C4.reduce((m,c)=>cost(c)<cost(m)?c:m,C4[0]); bx=clampX(bx); by=Math.min(Math.max(4,by),Hh-hh-22);
    g.fillStyle=C.bg; g.globalAlpha=.92; g.fillRect(bx,by,w,hh); g.globalAlpha=1; g.strokeStyle=col; g.lineWidth=1.5; g.strokeRect(bx,by,w,hh);
    L.forEach((l,i)=>{ g.fillStyle= i===0? col===C.ink? C.ink : col : C.ink; g.fillText(l,bx+6,by+16+i*14); }); g.textAlign='left'; }; }
  else if(TR.sel&&TR.t&&Date.now()-TR.t<60e3&&!TR.ac.some(a=>a.hex===TR.sel)) TR.sel=null;   // gone from the feed
  g.textAlign='left'; g.font='600 10.5px "IBM Plex Mono", monospace';
  const msg= TR.err&&(!TR.t||stale>30)? 'ADS-B: '+TR.err : !TR.t? 'ADS-B: waiting…' : stale>30? `ADS-B stale ${Math.round(stale)} s` : `ADS-B ${T.length} · ${Math.round(stale)} s`;
  g.lineWidth=3; g.strokeStyle=C.bg; g.strokeText(msg,8,Hh-8); g.fillStyle= stale>30||TR.err? C.R : C.dim; g.fillText(msg,8,Hh-8);
  return T; }
const SIMT=[];   // simulated fixes, this session only (shown by Log on the map, never stored or exported)
function fpLogFix(){ if(!st.pos) return; const t=Date.now();
  if(st.sim){ const q=SIMT[SIMT.length-1]; if(!q||Math.abs(q[1]-st.pos[0])+Math.abs(q[2]-st.pos[1])>2e-4){ SIMT.push([t,st.pos[0],st.pos[1],st.alt!=null?Math.round(st.alt):null]); if(SIMT.length>5000) SIMT.shift(); } return; } if(t-TLOG.last<5000) return; TLOG.last=t;
  TLOG.pts.push([t,+st.pos[0].toFixed(6),+st.pos[1].toFixed(6),st.alt!=null?Math.round(st.alt):null,st.gs!=null?Math.round(st.gs):null,st.trk!=null?Math.round(st.trk):null,st.acc!=null?Math.round(st.acc):null,FP?FP.i:null]);
  const cut=t-6*3600e3; while(TLOG.pts.length&&TLOG.pts[0][0]<cut) TLOG.pts.shift(); logDbAdd([TLOG.pts[TLOG.pts.length-1]]); }
function fpLogEv(kind,a,b,d){ if(st.sim) return; const r=[Date.now(),'ev',kind,a,b,+d.toFixed(2)]; TLOG.pts.push(r); logDbAdd([r]); }
function fpLogGpx(rows=TLOG.pts,title,tr=[],tx=[]){ const fx=rows.filter(p=>p[1]!=='ev'), ev=rows.filter(p=>p[1]==='ev');
  const x=s=>String(s).replace(/[<&]/g,'');
  const pts=fx.map(p=>`<trkpt lat="${p[1]}" lon="${p[2]}">${p[3]!=null?`<ele>${(p[3]/3.28084).toFixed(1)}</ele>`:''}<time>${new Date(p[0]).toISOString()}</time><desc>gs ${p[4]} trk ${p[5]} acc ${p[6]} wp ${p[7]}</desc></trkpt>`).join('\n');
  const wpts=ev.map(e=>{ const f=fx.reduce((m,p)=>Math.abs(p[0]-e[0])<Math.abs(m[0]-e[0])?p:m,fx[0]||[e[0],0,0]); return `<wpt lat="${f[1]}" lon="${f[2]}"><time>${new Date(e[0]).toISOString()}</time><name>${x(e[2])} ${e[3]}->${e[4]}</name><desc>${e[5]} NM from waypoint</desc></wpt>`; }).join('\n');
  // radio transcripts (if any): a waypoint where you were, named by the UTC time, the text as its description
  const rx=tx.filter(r=>r[1]!=null).map(r=>`<wpt lat="${r[1]}" lon="${r[2]}">${r[3]!=null?`<ele>${(r[3]/3.28084).toFixed(1)}</ele>`:''}<time>${new Date(r[0]).toISOString()}</time><name>Radio ${new Date(r[0]).toISOString().slice(11,16).replace(':','')}Z</name><desc>${x(r[4])}</desc><type>radio${r[5]?' callsign':''}</type></wpt>`).join('\n');
  // traffic (if logged): one track per aircraft, named by registration / flight and type, with its level and distance from you
  const by=new Map(); for(const r of tr){ const k=r[1]||r[2]||r[3]; if(!k) continue; if(!by.has(k)) by.set(k,[]); by.get(k).push(r); }
  const lvlTxt=['','far','near','WARNING'], trks=[...by.values()].map(L=>{ L.sort((a,b)=>a[0]-b[0]); const f=L.find(r=>r[2]||r[3])||L[0], top=Math.max(...L.map(r=>r[12]||0)), near=Math.min(...L.map(r=>r[13]));
    return `<trk><name>${x(f[2]||f[3]||f[1])}${f[4]?' '+x(f[4]):''}</name><desc>ADS-B traffic${f[1]?' hex '+x(f[1]):''}${f[3]&&f[2]?' flight '+x(f[3]):''} · closest ${near.toFixed(1)} NM${top===3?' · traffic warning':''}</desc><type>traffic</type><trkseg>\n`+
      L.map(r=>`<trkpt lat="${r[5]}" lon="${r[6]}">${r[7]!=null?`<ele>${(r[7]/3.28084).toFixed(1)}</ele>`:''}<time>${new Date(r[0]).toISOString()}</time><desc>gs ${r[8]} trk ${r[9]} vs ${r[10]}${r[11]?' gnd':''} · ${r[13]} NM from you${r[12]>=2?' · '+lvlTxt[r[12]]:''}</desc></trkpt>`).join('\n')+`\n</trkseg></trk>`; }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Radio Calls NZ" xmlns="http://www.topografix.com/GPX/1/1">\n${wpts}${rx?'\n'+rx:''}\n<trk><name>Radio Calls NZ log${title?' · '+x(title):FP?' · '+x(FP.name):''}</name><trkseg>\n${pts}\n</trkseg></trk>${trks?'\n'+trks:''}</gpx>`; }
// Flight plan aerodromes take priority over "closest" so the right calls are on screen in time:
//  1. the next aerodrome in the plan, once within 10 NM (the CTAF inbound/overflying call point)
//  2. when the active waypoint is one of that aerodrome's ERSA VFR reporting points (e.g. ACE for Moorabbin), within 15 NM,
//     so the tower inbound call is up before you reach the point
//  3. the aerodrome you just left or overflew, within 5 NM (departure calls)
const RPTS=new Map(); for(const a of DATA.ap){ const r=a.keys&&a.keys.rpts; if(r) for(const c of r.split(/,\s*|\s+or\s+/)) RPTS.set(c.trim()+'>'+a.i,a); }
const FPAD=new Map();   // fpAd memo: "CODE|lat|lon" -> aerodrome or null (DATA doesn't change while the app runs)
function fpAd(p){ if(!p||p.cg) return null; const c=(p.c||p.n||'').toUpperCase(), k=c+'|'+p.la+'|'+p.lo; if(FPAD.has(k)) return FPAD.get(k);
  const a= DATA.ap.find(a=>a.i===c) || DATA.ap.find(a=>Math.abs(a.la-p.la)<0.01 && distBrg(a.la,a.lo,p.la,p.lo)[0]<0.5) || null;
  if(FPAD.size>2000) FPAD.clear(); FPAD.set(k,a); return a; }
function fpAerodrome(la,lo){
  if(!FP||!FP.pts.length||FP.dct) return null;
  const P_=FP.pts, i=FP.i, at=(a,why)=>{ const [d,b]=distBrg(la,lo,a.la,a.lo); return {a,d,b,why}; };
  let k=i, nx=null; for(;k<P_.length;k++){ nx=fpAd(P_[k]); if(nx) break; }
  if(nx){ const n=at(nx,'Flight plan · next aerodrome');
    if(n.d<=10) return n;
    if(k===i+1 && n.d<=15 && RPTS.has((P_[i].c||P_[i].n||'').toUpperCase()+'>'+nx.i)) return {...n,why:'Flight plan · reporting point for '+nx.i}; }
  for(let j=i-1;j>=0;j--){ const pa=fpAd(P_[j]); if(pa){ const n=at(pa,'Flight plan · last aerodrome'); if(n.d<=5) return n; break; } }
  return null;
}
/* ---------- flight plan elevation profile (SRTM terrain + DAH airspace along the route) ---------- */
let PROF=null, profSel=null, PROF_TOP=ls.get('profTop',null);
const PROF_STEPS=[1000,1500,2000,2500,3000,4000,5000,6000,8000,10000,12500,15000,20000,25000];
function profZoom(dir){ const cur=PROF_TOP||(PROF&&PROF.auto)||5000;
  const nx = dir<0 ? [...PROF_STEPS].reverse().find(v=>v<cur) : PROF_STEPS.find(v=>v>cur);
  PROF_TOP = nx || (dir<0?PROF_STEPS[0]:PROF_STEPS[PROF_STEPS.length-1]); ls.set('profTop',PROF_TOP); drawProf(); }
const PROF_TERR='#9c7a4a';
function profKey(){ const P_=FP.pts; return [FP.name,P_.length,P_[0].la,P_[0].lo,P_[P_.length-1].la,P_.map(p=>p.lo.toFixed(4)).join(),P_.map(p=>p.alt==null?'':p.alt).join('/'),TER.ok,TER.tiles.size,profRevKey(),CTA_BUF,$('cCat').value].join('|'); }   // tower open/closed states, not the clock: a rebuild costs ~0.5 s on the phone
function profRevKey(){ const n=Date.now(); if(!profRevKey.t||n-profRevKey.t>30e3){ profRevKey.t=n; profRevKey.v=REV.map(r=>{ const t=twrStatus(r.a); return t?+t.on:'?'; }).join(''); } return profRevKey.v; }
function profEnsure(){ if(!FP||FP.pts.length<2) return null; const key=profKey(); if(!PROF||PROF.key!==key){ PROF=profBuild(); PROF.key=key; } return PROF; }
function profBuild(){
  const P_=FP.pts, cum=[0];
  for(let k=1;k<P_.length;k++) cum.push(cum[k-1]+distBrg(P_[k-1].la,P_[k-1].lo,P_[k].la,P_[k].lo)[0]);
  const total=cum[cum.length-1]||0, step=Math.max(0.2,total/500), S=[], heli=$('cCat').value==='H';
  let missing=0;
  for(let k=1;k<P_.length;k++){ const a=P_[k-1], b=P_[k], L=cum[k]-cum[k-1], n=Math.max(1,Math.ceil(L/step));
    for(let j=(k===1?0:1);j<=n;j++){ const f=j/n, la=a.la+(b.la-a.la)*f, lo=a.lo+(b.lo-a.lo)*f;
      const t=terrainFt(la,lo); if(t==null&&TER.ok) missing++;
      const AS=airStack(la,lo,t||0);
      // minimum height (CASR 91.265 / 91.267, MOS 12.01 note): 1,000 ft over a populous area within 600 m (rotorcraft 300 m),
      // otherwise 500 ft within 300 m. Terrain only: the SRTM grid has no buildings, masts or other obstacles.
      const u=urbanAt(la,lo), rm=u?(heli?300:600):300, dla=rm/1852/60, dlo=dla/Math.cos(la*R);
      let tr=t; for(const [p,q] of RING8){ const v=terrainFt(la+p*dla,lo+q*dlo); if(v!=null&&(tr==null||v>tr)) tr=v; }
      S.push({x:cum[k-1]+L*f, leg:k, la, lo, t, u:u&&u.n, tr, need:tr==null?null:tr+(u?1000:500),
        b:AS.bands.filter(x=>x.k!=='G').map(x=>({k:x.k==='CTR'?(x.ctrCls||'D'):x.k, L:x.L, H:x.H, n:x.n})),
        p:AS.prd.map(x=>({k:x.k, L:x.L, H:x.H, n:x.n}))}); } }
  // summary: highest terrain, lowest controlled-airspace base, and where terrain comes within 1,000 ft of that base
  let hi=null, lo=null, tight=null;
  for(const q of S){ const base=q.b.length?Math.min(...q.b.map(x=>x.L)):null; q.base=base;
    if(q.t!=null && (!hi||q.t>hi.t)) hi=q;
    if(base!=null && base>0 && (!lo||base<lo.base)) lo=q;
    if(q.t!=null && base!=null && base>0 && base-q.t<1000 && (!tight||base-q.t<tight.base-tight.t)) tight=q; }
  const zones=new Map(); for(const q of S) for(const a of q.b) if(a.L<=0 && !zones.has(a.n)) zones.set(a.n,{...a,x:q.x});
  const pr={S,cum,total,missing,hi,lo,tight,zones:[...zones.values()]};
  pr.legs=P_.map((_,k)=>k?legSet(legPlan(pr,k),P_[k],k):null);
  return pr;
}
let CTA_BUF=ls.get('ctaBuf',500);
const RING8=[[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[.707,-.707],[-.707,.707],[-.707,-.707]];
// suggested VFR altitude for one leg: the lowest level from AIP ENR 1.7 Table B (magnetic track 000-179: 1,500 3,500 5,500 7,500 9,500;
// 180-359: 2,500 4,500 6,500 8,500) that is at or above the minimum height and at least 500 ft below the base of controlled
// airspace. Below 3,000 ft AMSL the table applies "whenever practicable" (ENR 1.7 3.1.4, CASR 91.275), so a non-table
// altitude is offered there when no table level fits. Control zones of the aerodromes at either end of the leg are left out
// (you'll be in contact with the tower), and so is the minimum height within 2 NM of the plan's first and last aerodrome.
const VFR_ODD=NZ?[1500,3500,5500,7500,9500,11500]:[1500,3500,5500,7500,9500], VFR_EVEN=NZ?[2500,4500,6500,8500,10500,12500]:[2500,4500,6500,8500];
function legPlan(pr,k){
  const P_=FP.pts, a=P_[k-1], b=P_[k], ss=pr.S.filter(q=>q.leg===k); if(!ss.length) return null;
  const mid=[(a.la+b.la)/2,(a.lo+b.lo)/2], trk=norm(distBrg(a.la,a.lo,b.la,b.lo)[1]-variation(mid[0],mid[1])), east=NZ? (trk>=270||trk<90) : trk<180;   /* NZ rule 91.313: northbound (270-089°M) odd + 500, southbound (090-269°M) even + 500 */
  const ends=[fpAd(a),fpAd(b)].filter(Boolean), endW=ends.map(x=>callName(x.n).split(' ')[0].toUpperCase()+' ');
  // the zone of the aerodrome at either end (you'll be talking to its tower): matched by name, or by the zone containing the aerodrome
  const endZN=new Set(ASP.filter(x=>(x.k==='D'||x.k==='C'||x.k==='CTR') && ends.some(e=>inAsp(x,e.la,e.lo))).map(x=>x.n));
  const endZone=z=>(z.k==='D'||z.k==='C') && z.L<=0 && (endW.some(w=>z.n.startsWith(w)) || endZN.has(z.n));
  const exempt=[k===1?fpAd(P_[0]):null, k===P_.length-1?fpAd(P_[P_.length-1]):null].filter(Boolean);
  let need=null, needQ=null, base=null, baseQ=null, eBase=null, unknown=0; const zones=new Set();
  let hard=null;   // a single point where the minimum height is above the airspace limit right there
  for(const q of ss){
    const ex=exempt.some(e=>distBrg(q.la,q.lo,e.la,e.lo)[0]<2);
    if(!ex){ if(q.need==null) unknown++; else if(need==null||q.need>need){ need=q.need; needQ=q; } }
    let qb=null; for(const z of q.b){ if(z.k==='E') continue; if(endZone(z)) continue; if(qb==null||z.L<qb) qb=z.L; }
    if(!ex && q.need!=null && qb!=null && q.need>qb-CTA_BUF && (!hard||q.need-(qb-CTA_BUF)>hard.over)) hard={q,over:q.need-(qb-CTA_BUF),cap:qb};
    for(const z of q.b){ if(endZone(z)){ zones.add(z.n); continue; }
      if(z.k==='E'){ if(eBase==null||z.L<eBase) eBase=z.L; continue; }          // class E: VFR needs no clearance
      if(base==null||z.L<base){ base=z.L; baseQ=q; } } }
  const minA=need==null?null:Math.ceil(need/100)*100, maxA=base==null?null:base-CTA_BUF;
  const table=east?VFR_ODD:VFR_EVEN;
  let alt=null, kind;
  const fits=v=>(minA==null||v>=minA)&&(maxA==null||v<=maxA);
  const lvl=table.find(fits);
  if(lvl!=null){ alt=lvl; kind='level'; }
  else if(minA!=null && maxA!=null && minA<3000 && Math.min(maxA,2900)>=minA){   // at 3,000 ft AMSL or more the table is mandatory
    alt=Math.min(maxA,2900,Math.max(minA,Math.ceil(minA/500)*500)); kind='low'; }
  else if(minA!=null && maxA!=null && maxA>=minA){ kind='nolevel'; }
  else if(minA!=null && maxA!=null){ kind= hard? 'conflict' : 'split'; }
  else { kind='none'; }
  const entry=ends.filter(e=>e.keys&&(e.keys.entry||e.keys.hel)&&[...zones].some(n=>n.startsWith(callName(e.n).split(' ')[0].toUpperCase()+' '))).map(e=>({i:e.i,entry:e.keys.entry,hel:e.keys.hel}));
  return {k,trk,east,need,needQ,minA,base,baseQ,maxA,eBase,alt,kind,zones:[...zones],entry,unknown,exempt:exempt.map(e=>e.i),hard, legStart:pr.cum[k-1], inE:eBase!=null&&alt!=null&&alt>=eBase?eBase:null,
    belowE: eBase!=null&&alt!=null&&alt>=eBase&&minA!=null&&minA<3000&&Math.min(eBase-CTA_BUF,2900)>=minA ? Math.floor(Math.min(eBase-CTA_BUF,2900)/100)*100 : null};
}
// your own altitude for a leg (Edit plan): kept on the leg's end point as p.alt (ft AMSL); checked against the suggestion's limits
function legSet(lp,p,k){ if(!p||p.alt==null) return lp; const alt=p.alt;
  if(!lp) return {k,alt,kind:'set',set:true,warn:[]};
  const f=v=>Math.round(v).toLocaleString('en-AU')+' ft', warn=[];
  if(lp.minA!=null&&alt<lp.minA) warn.push(`below the minimum height ${f(lp.minA)}`);
  if(lp.maxA!=null&&alt>lp.maxA) warn.push(`above ${f(lp.maxA)}: into the ${limTxt(lp.base)} class C/D/A base (clearance needed)`);
  const table=lp.east?VFR_ODD:VFR_EVEN;
  if(alt>=3000&&!table.includes(alt)) warn.push(`not a VFR table level for ${NZ?(lp.east?'north':'south'):(lp.east?'east':'west')}bound (${table.filter(v=>v>=3000).slice(0,3).map(v=>v.toLocaleString('en-AU')).join(' / ')}…)`);
  return {...lp, sug:lp.alt, sugKind:lp.kind, alt, kind:'set', set:true, warn, inE:lp.eBase!=null&&alt>=lp.eBase?lp.eBase:null, belowE:lp.eBase!=null&&alt>=lp.eBase?lp.belowE:null}; }
function legAltTxt(lp){ if(!lp) return ''; if(lp.set) return lp.alt.toLocaleString('en-AU')+(lp.warn.length?' !':''); return lp.alt!=null? lp.alt.toLocaleString('en-AU') : lp.kind==='conflict'||lp.kind==='nolevel'? '!' : lp.kind==='split'? 'split' : '—'; }
function legAltNote(lp){
  if(!lp) return ''; const f=v=>Math.round(v).toLocaleString('en-AU')+' ft';
  const hemi=`track ${fmt3(lp.trk)}°M, ${lp.east?(NZ?'270–089':'east')+': 1,500 / 3,500 / 5,500…':(NZ?'090–269':'west')+': 2,500 / 4,500 / 6,500…'}`;
  const why=lp.needQ? `min ${f(lp.minA)} (terrain ${f(lp.needQ.tr)} + ${lp.needQ.u?'1,000 over '+esc(titleCase(lp.needQ.u)):'500'})` : 'min height unknown (no terrain)';
  const cap=(lp.base!=null&&lp.base>=18000? `no class C/D below ${limTxt(lp.base)}` : lp.base!=null? `below the ${limTxt(lp.base)} C/D/A base with ${CTA_BUF} ft buffer (max ${f(lp.maxA)})` : 'no C/D/A airspace above')+(lp.inE!=null?` · in class E above ${limTxt(lp.inE)} (no clearance needed; transponder on)${lp.belowE!=null?`, or ${f(lp.belowE)} to stay below the E (not a table level; allowed below 3,000 ft)`:''}`:'');
  let head;
  if(lp.set&&lp.minA===undefined) return `Your altitude <b>${f(lp.alt)}</b> (set in the plan)`;
  if(lp.set) head=`Your altitude <b>${f(lp.alt)}</b> (set in the plan${lp.sug!=null?`; suggested ${f(lp.sug)}`:''})${lp.warn.length?' <span class="w">'+lp.warn.join(' · ')+'</span>':''}`;
  else if(lp.kind==='level') head=`Suggested <b>${f(lp.alt)}</b>`;
  else if(lp.kind==='low') head=`Suggested <b>${f(lp.alt)}</b> <span class="w">(no table level fits below the airspace; below 3,000 ft the table applies only when practicable)</span>`;
  else if(lp.kind==='nolevel') head=`<span class="w"><b>No VFR level fits</b> between ${f(lp.minA)} and ${f(lp.maxA)}: get a clearance or change the route</span>`;
  else if(lp.kind==='conflict') head=`<span class="w"><b>At ${(lp.hard.q.x-lp.legStart).toFixed(1)} NM along the leg${lp.hard.q.u?' ('+esc(titleCase(lp.hard.q.u))+')':''} the minimum height ${f(lp.hard.q.need)} is above ${lp.hard.cap<=0?'the class C/D/A airspace from the surface there':`${f(lp.hard.cap-CTA_BUF)} (${limTxt(lp.hard.cap)} base less buffer)`}</b>: get a clearance or change the route</span>`;
  else if(lp.kind==='split') head=`<span class="w"><b>No single altitude fits the whole leg</b>: ${f(lp.minA)} needed at ${(lp.needQ.x-lp.legStart).toFixed(1)} NM${lp.needQ.u?' ('+esc(titleCase(lp.needQ.u))+')':''}, but max ${f(lp.maxA)} under the ${limTxt(lp.base)} base at ${(lp.baseQ.x-lp.legStart).toFixed(1)} NM. Add a waypoint between them and change level there.</span>`;
  else head='Suggested level unavailable';
  const heli=$('cCat').value==='H';
  const z=lp.zones.length? ` · ${lp.zones.map(n=>esc(titleCase(n))).join(', ')}: with tower clearance${lp.entry.map(e=>` (ERSA ${e.i}: ${heli&&e.hel?'helicopters '+esc(e.hel):'CTR entry '+esc(e.entry||'')})`).join('')}` : '';
  const ex=lp.exempt.length? ` · climb/descent within 2 NM of ${lp.exempt.join('/')} not counted` : '';
  return `${head} · ${hemi} · ${why} · ${cap}${z}${ex}`;
}
/* ABS urban centres and localities (populous areas for CASR 91.265), from data.json "urb" */
const URB=(DATA.urb||[]).map(([n,c,bb,rings])=>({n,c,bb:bb.map(v=>v/1e4),r:rings.map(f=>{ const o=[]; for(let i=0;i<f.length;i+=2) o.push([f[i]/1e4,f[i+1]/1e4]); return o; })}));
// towns: one point per ABS urban centre / locality (area centroid of its largest part); used for search and map labels
const TOWNS=URB.map(u=>{ let best=null,ba=-1; for(const r of u.r){ let A=0,x=0,y=0; for(let i=0,j=r.length-1;i<r.length;j=i++){ const f=r[j][1]*r[i][0]-r[i][1]*r[j][0]; A+=f; x+=(r[j][1]+r[i][1])*f; y+=(r[j][0]+r[i][0])*f; }
    if(Math.abs(A)>ba){ ba=Math.abs(A); best=A? [y/(3*A), x/(3*A)] : [r[0][0],r[0][1]]; } }
  const n=u.n.replace(/\s*\([^)]*\)\s*$/,'').trim(); return {k:'TOWN',c:n.toUpperCase(),n,t:u.c,la:best[0],lo:best[1],area:ba}; });
// suburbs: ABS suburbs and localities (data.json "sal"), t:'S'; skipped where a town of the same name is within 5 NM
//  ("Ocean Grove" is dropped next to the town "Ocean Grove - Barwon Heads")
(()=>{ const near=new Map(); for(const t of TOWNS) for(const k of [t.c,...t.c.split(' - ')]){ if(!near.has(k)) near.set(k,[]); near.get(k).push(t); }
  for(const [n,a,b,ste] of (DATA.sal||[])){ const la=a/1e4, lo=b/1e4, c=n.toUpperCase();
    if((near.get(c)||[]).some(t=>Math.abs(t.la-la)<0.1&&distBrg(t.la,t.lo,la,lo)[0]<5)) continue;
    TOWNS.push({k:'TOWN',c,n,t:'S',ste:ste||'',la,lo,area:0}); } })();
/* fuzzy search over aerodromes, VFR waypoints, navaids, towns and IFR waypoints */
function lev(a,b,max){ if(Math.abs(a.length-b.length)>max) return max+1; let p=Array.from({length:b.length+1},(_,j)=>j);
  for(let i=1;i<=a.length;i++){ const c=[i]; let m=i; for(let j=1;j<=b.length;j++){ c[j]=Math.min(p[j]+1,c[j-1]+1,p[j-1]+(a[i-1]===b[j-1]?0:1)); m=Math.min(m,c[j]); } if(m>max) return max+1; p=c; } return p[b.length]; }
const FZ=new Map();
function fuzzy(q,s,lite){ if(!s) return 0; if(s===q) return 100; if(s.startsWith(q)) return 92-Math.min(12,(s.length-q.length)/2);
  const k=FZ.get(s)||(FZ.set(s,{c:s.indexOf(' ')>0?s.replace(/ /g,''):null,w:s.split(/[\s\/\-()]+/)}),FZ.get(s));   // per-string work, done once
  if(k.c){ const c=k.c; if(c===q) return 98; if(q.length>=4&&c.startsWith(q)) return 88-Math.min(12,(c.length-q.length)/2); }   // typed without spaces: STKILDA
  const w=k.w; if(w.some(x=>x.startsWith(q))) return 78; if(s.includes(q)) return 64;
  if(q.length>=4){ const L=x=>x[0]===q[0]||x[1]===q[1]? lev(q,x.slice(0,q.length+1),2) : 3;   // a typo rarely hits both of the first two letters
    let e=L(s); for(const x of w) if(e>1) e=Math.min(e,L(x)); if(e<=1) return 56; if(e===2&&q.length>=6) return 44; }
  if(q.length>=3&&!lite){ let i=0; for(const ch of s) if(ch===q[i]) i++; if(i===q.length) return 36; }   // letters in order: suburbs skip this (too many)
  return 0; }
let SEARCH=null;
function searchIdx(){ if(SEARCH) return SEARCH; SEARCH=[];
  for(const a of DATA.ap){ if(a.t==='H'&&!st.heli) continue; SEARCH.push({p:{k:'AD',c:a.i,n:a.n,la:a.la,lo:a.lo},keys:[a.i,a.n.toUpperCase(),...a.n.toUpperCase().split('/')],w:4}); }
  for(const p of VW) SEARCH.push({p,keys:[p.c,p.n.toUpperCase()],w:3});
  for(const p of NA) SEARCH.push({p,keys:[p.c,(p.n||'').toUpperCase()],w:2});
  for(const p of TOWNS) SEARCH.push({p,keys:p.t==='S'?[p.c]:[p.c,...p.c.split(' - ')],w:p.t==='S'?0.5:p.t==='L'?1:2.5,lite:p.t==='S'});   // "Ocean Grove - Barwon Heads" matches either
  for(const w of (DATA.iw||[])) SEARCH.push({p:{k:'IFR',c:w[0],n:'IFR waypoint',la:w[1],lo:w[2]},keys:[w[0]],w:0});
  for(const w of WPTS) SEARCH.push({p:wpPt(w),keys:[w.n,...w.n.split(' ').filter(x=>x.length>2)],w:5});   // your own waypoints: ahead of everything of the same name
  return SEARCH; }
/* Spoken input: "go to yankee lima india lima" -> YLIL, "charlie alpha romeo romeo" -> CARR, "Y L I L" -> YLIL.
   Runs of 2+ phonetic-alphabet words (or single letters / digit words) collapse into one code; other words are
   kept, so "Lilydale" or "St Andrews" pass through. Leading "go to" / "direct (to)" is dropped. */
const SPOKEN=(()=>{ const m={}; 'alpha alfa:A bravo:B charlie charley:C delta:D echo:E foxtrot:F golf:G hotel:H india:I juliet juliett:J kilo keylo:K lima leema:L mike:M november:N oscar:O papa:P quebec:Q romeo:R sierra:S tango:T uniform:U victor:V whiskey whisky:W xray:X yankee yankey:Y zulu:Z zero:0 one:1 two:2 three tree:3 four:4 five fife:5 six:6 seven:7 eight:8 nine niner:9'
  .split(' ').reduce((acc,w)=>{ if(w.includes(':')){ const [k,v]=w.split(':'); acc.push(k); for(const x of acc) m[x]=v; acc.length=0; } else acc.push(w); return acc; },[]); return m; })();
function decodeSpoken(q){
  let t=String(q).toLowerCase().replace(/x[\s-]ray/g,'xray').replace(/[^a-z0-9\s]/g,' ').trim();
  t=t.replace(/^(please\s+)?(go\s*to|goto|direct\s+to|direct|navigate\s+to|take\s+me\s+to|head\s+to|fly\s+to)\s+/,'');
  const w=t.split(/\s+/).filter(Boolean), out=[]; let run=[];
  const flush=()=>{ if(run.length>=2) out.push(run.map(x=>SPOKEN[x]||x.toUpperCase()).join('')); else out.push(...run); run=[]; };
  for(const x of w){ if(SPOKEN[x]||/^[a-z]$/.test(x)||/^\d$/.test(x)) run.push(x); else { flush(); out.push(x); } }
  flush(); return out.join(' ').toUpperCase(); }
function searchPoints(q,n=8){ q=decodeSpoken(q); if(!q) return [];
  const ref=st.pos||(GO?[GO.la,GO.lo]:[-37.8,145]), out=[];
  for(const it of searchIdx()){ let sc=0; for(const k of it.keys){ const v=fuzzy(q,k,it.lite); if(v>sc) sc=v; } if(sc<36) continue;
    const d=distBrg(ref[0],ref[1],it.p.la,it.p.lo)[0]; out.push({p:it.p,sc:sc+it.w-Math.min(15,d/30),d}); }
  out.sort((a,b)=>b.sc-a.sc||a.d-b.d);
  const seen=new Set(); return out.filter(o=>{ const k=o.p.k+o.p.c+o.p.la.toFixed(3); if(seen.has(k)) return false; seen.add(k); return true; }).slice(0,n); }
function suggest(inp,list,pick){ // dropdown under an input: type to search, tap or Enter to choose, Esc to close
  let res=[], on=0; const varE=()=>st.pos?variation(st.pos[0],st.pos[1]):0;
  const show=()=>{ const q=inp.value; res=/^[-\d\s.,°'"NSEW]+$/i.test(q)&&/\d/.test(q)? [] : searchPoints(q); on=0;
    if(!res.length||(document.activeElement!==inp&&!inp._voice)){ list.hidden=true; return; }
    list.innerHTML=res.map((o,i)=>{ const b=st.pos?distBrg(st.pos[0],st.pos[1],o.p.la,o.p.lo):null;
      return `<li data-i="${i}" class="${i===on?'on':''}"><span class="t">${o.p.k==='AD'?'AD':o.p.k==='VFR'?'VFR':o.p.k==='NAV'?esc(o.p.t||'NAV'):o.p.k==='TOWN'?(o.p.t==='S'?'Suburb':'Town'):o.p.k==='USR'?'★':'IFR'}</span><span><b>${esc(o.p.k==='TOWN'?o.p.n:o.p.c)}</b> <span class="n">${o.p.k==='TOWN'?esc(o.p.ste||''):o.p.k==='USR'?esc(o.p.n||''):esc(titleCase(o.p.n||''))}</span></span><span class="d">${b?(b[0]<10?b[0].toFixed(1):Math.round(b[0]))+' NM '+fmt3(b[1]-varE())+'°':''}</span></li>`; }).join('');
    list.hidden=false; };
  const choose=i=>{ const o=res[i]; if(!o) return false; list.hidden=true; inp._voice=false; pick(o.p); return true; };
  let showT=null; inp.addEventListener('input',()=>{ clearTimeout(showT); showT=setTimeout(show,120); });   // a keystroke is ~100 ms of search on the phone
  inp.addEventListener('focus',()=>{ inp._voice=false; show(); });
  inp.addEventListener('blur',()=>setTimeout(()=>{ list.hidden=true; },200));
  inp.addEventListener('keydown',e=>{ if(list.hidden) return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){ e.preventDefault(); on=(on+(e.key==='ArrowDown'?1:res.length-1))%res.length; [...list.children].forEach((li,i)=>li.classList.toggle('on',i===on)); }
    else if(e.key==='Enter'){ if(choose(on)){ e.preventDefault(); e.stopImmediatePropagation(); } }
    else if(e.key==='Escape') list.hidden=true; },true);
  list.addEventListener('pointerdown',e=>{ const li=e.target.closest('li'); if(li){ e.preventDefault(); choose(+li.dataset.i); } });
}
function urbanAt(la,lo){ for(const u of URB){ const b=u.bb; if(la<b[0]||la>b[1]||lo<b[2]||lo>b[3]) continue; if(u.r.some(r=>inRing(la,lo,r))) return u; } return null; }
function profAlong(){ // your distance along the plan (projected onto the active leg)
  if(!st.pos||!FP||!PROF) return null; const i=FP.i, P_=FP.pts;
  if(i===0) return distBrg(st.pos[0],st.pos[1],P_[0].la,P_[0].lo)[0]<5? 0 : null;
  const a=P_[i-1], b=P_[i], [dap]=distBrg(a.la,a.lo,st.pos[0],st.pos[1]), xt=xte(st.pos[0],st.pos[1],a,b);
  if(Math.abs(xt)>5) return null;   // well off the route: don't pretend you're on the profile
  const along=Math.sqrt(Math.max(0,dap*dap-xt*xt)), L=PROF.cum[i]-PROF.cum[i-1];
  const bh=Math.abs(((distBrg(a.la,a.lo,st.pos[0],st.pos[1])[1]-distBrg(a.la,a.lo,b.la,b.lo)[1]+540)%360)-180)>90;
  return PROF.cum[i-1]+Math.max(0,Math.min(L, bh?0:along));
}
function legName(k){ const P_=FP.pts; return `${P_[k-1].c||P_[k-1].n}→${P_[k].c||P_[k].n}`; }
const PROF_BG={key:'',tx:''};   // drawProf's cached fixed layer (canvas), its key, colours and the last info text
function drawProf(){
  const cv=$('fpProf'); if(!FP||$('fpBody').hidden||FP.pts.length<2) return;
  // size from a ResizeObserver: reading clientWidth here, right after renderFP has written HTML, forced a layout every update
  if(!PROF_BG.ro&&window.ResizeObserver){ PROF_BG.ro=new ResizeObserver(e=>{ const r=e[0].contentRect; const ch=r.width!==PROF_BG.W||r.height!==PROF_BG.H; PROF_BG.W=r.width; PROF_BG.H=r.height; if(ch&&r.width) drawProf(); }); PROF_BG.ro.observe(cv); }
  const W=PROF_BG.W||cv.clientWidth, H=PROF_BG.H||cv.clientHeight; if(!W||!H) return;
  profEnsure();
  const pr=PROF, S=pr.S, dpr=window.devicePixelRatio||1;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){ cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); }
  const g0=cv.getContext('2d');
  const theme=document.documentElement.getAttribute('data-theme')||'', dark=matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches;
  if(!PROF_BG.C||PROF_BG.th!==theme+dark){ PROF_BG.th=theme+dark; PROF_BG.C={ink:cssv('--ink'),dim:cssv('--dim'),rule:cssv('--rule'),acc:cssv('--accent'),warn:cssv('--warn'),wp:cssv('--wp'),
    C:cssv('--as-c'),A:cssv('--as-c'),D:cssv('--as-d'),E:cssv('--as-e'),R:cssv('--as-r'),Q:cssv('--as-q'),mono:cssv('--f-mono')}; PROF_BG.key=''; }
  const C=PROF_BG.C;
  if(pr.maxT==null) pr.maxT=Math.max(0,...S.map(q=>q.t||0));
  const maxT=pr.maxT, alt=st.alt;
  let top=Math.max(maxT+1500, alt!=null?alt+1000:0, 3000);
  if(pr.lo && pr.lo.base<12000) top=Math.max(top,pr.lo.base+1500);
  top=Math.min(Math.ceil(top/1000)*1000, 15000);
  PROF.auto=top; if(PROF_TOP) top=PROF_TOP;      // altitude zoom: fixed top chosen with +/−
  $('profTop').textContent=(PROF_TOP?'':'auto ')+(top>=1000?(top/1000)+'k':top)+' ft'; $('profAuto').hidden=!PROF_TOP;
  const l=34, r=8, t=16, b=16, x=d=>l+(pr.total?d/pr.total:0)*(W-l-r), y=f=>t+(1-Math.min(f,top)/top)*(H-t-b);
  if(!PL.d) plLoad();
  const bgKey=[pr.key,pr.missing?1:0,W,H,dpr,top,FP.i,PROF_BG.th,PROF_TERR,PL.d?1:0,NTN?NTN.t:0].join('|');
  if(PROF_BG.key!==bgKey||PROF_BG.pr!==pr){ PROF_BG.key=bgKey; PROF_BG.pr=pr; PROF_BG.n=(PROF_BG.n||0)+1;
  const bc=PROF_BG.cv||(PROF_BG.cv=document.createElement('canvas')); bc.width=cv.width; bc.height=cv.height;
  const g=bc.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  // altitude grid
  const gs=top>12000?5000:top>8000?2000:top>3000?1000:500; g.font='10px '+C.mono; g.textBaseline='middle'; g.textAlign='right';
  for(let f=0;f<=top;f+=gs){ g.strokeStyle=C.rule; g.lineWidth=1; g.beginPath(); g.moveTo(l,y(f)); g.lineTo(W-r,y(f)); g.stroke();
    g.fillStyle=C.dim; g.fillText(f?(f>=1000?(f/1000)+'k':f):'0',l-4,y(f)); }
  // anything above the top of the chart: mark it so a zoomed-in view doesn't hide terrain or your altitude
  if(maxT>top){ g.fillStyle=C.warn; g.font='600 10px '+C.mono; g.textAlign='left'; g.fillText('terrain above '+(top/1000)+'k ▲',l+4,t+10); g.textAlign='right'; }
  // controlled airspace and restricted/danger areas: one column per sample, base edge drawn solid
  // (runs of samples with the same band are drawn as one rectangle: one per band rather than one per sample)
  const xA=i=>x(i?(S[i-1].x+S[i].x)/2:S[i].x), xB=i=>x(i<S.length-1?(S[i].x+S[i+1].x)/2:S[i].x), runs=[], open=new Map();
  for(let i=0;i<S.length;i++){ const seen=new Set();
    for(const a of S[i].b.concat(S[i].p)){ if(a.L>=top) continue; const k=a.k+'|'+a.L+'|'+a.H; seen.add(k); const o=open.get(k); if(o) o.i1=i; else open.set(k,{a,i0:i,i1:i}); }
    for(const [k,o] of open) if(!seen.has(k)){ runs.push(o); open.delete(k); } }
  runs.push(...open.values());
  for(const {a,i0,i1} of runs){ const x0=xA(i0), w=Math.max(1,xB(i1)-x0), c=C[a.k]||C.C;
    g.globalAlpha=a.k==='R'||a.k==='Q'?.16:.13; g.fillStyle=c; g.fillRect(x0,y(a.H),w,y(a.L)-y(a.H));
    g.globalAlpha=.9; g.fillRect(x0,y(a.L)-1,w,2); }
  g.globalAlpha=1;
  // terrain
  g.fillStyle=PROF_TERR; g.globalAlpha=.75; g.beginPath(); g.moveTo(x(0),y(0));
  for(const q of S) g.lineTo(x(q.x),y(q.t||0)); g.lineTo(x(pr.total),y(0)); g.closePath(); g.fill(); g.globalAlpha=1;
  // terrain within 1,000 ft of the airspace base: red under the base line
  g.fillStyle=C.warn;
  for(let i=0;i<S.length;i++){ const q=S[i]; if(q.t==null||q.base==null||q.base<=0||q.base-q.t>=1000) continue;
    let j=i; while(j+1<S.length&&S[j+1].base===q.base&&S[j+1].t!=null&&q.base-S[j+1].t<1000) j++;   // a run at the same base: one bar
    const x0=xA(i); g.fillRect(x0,y(q.base)-1.5,Math.max(1,xB(j)-x0),3); i=j; }
  // power lines crossed and NOTAM obstacles within 0.5 NM of the plan (25 Nov 2026)
  try{ const hz=pathHaz(FP.pts.map((p,k)=>[p.la,p.lo,pr.cum[k]]),0.5); PROF_BG.hz=hz; hazDraw(g,hz,x,y,C,null); }catch(e){}
  // waypoints
  const P_=FP.pts; g.textAlign='center'; g.textBaseline='alphabetic';
  P_.forEach((p,k)=>{ if(p.cg&&k!==FP.i) return; const X=x(pr.cum[k]), on=k===FP.i; g.strokeStyle=on?C.wp:C.dim; g.globalAlpha=on?.9:.45; g.setLineDash([2,3]);
    g.beginPath(); g.moveTo(X,t); g.lineTo(X,H-b); g.stroke(); g.setLineDash([]); g.globalAlpha=1; });
  // labels: active waypoint first, then start and end, then the rest left to right, skipping any that would overlap
  const order=[FP.i,0,P_.length-1,...P_.map((_,k)=>k)].filter((k,j,a)=>a.indexOf(k)===j), placed=[];
  for(const k of order){ const p=P_[k], on=k===FP.i; if(p.cg&&!on) continue; g.font=(on?'600 ':'')+'10px '+C.mono;
    const lab=(p.c||p.n||'').slice(0,5), wdt=g.measureText(lab).width, LX=Math.min(W-r-wdt/2,Math.max(l+wdt/2,x(pr.cum[k])));
    if(placed.some(q=>LX+wdt/2+4>q[0]&&LX-wdt/2-4<q[1])) continue; placed.push([LX-wdt/2,LX+wdt/2]);
    g.fillStyle=on?C.wp:C.ink; g.fillText(lab,LX,t-4); }
  g.font='10px '+C.mono; g.fillStyle=C.dim; g.textAlign='right'; g.fillText(Math.round(pr.total)+' NM',W-r,H-4);
  g.textAlign='left'; g.fillText('ft AMSL',l+2,H-4);
  // populous areas along the route: strip along the bottom
  g.fillStyle=C.ink; g.globalAlpha=.35;
  for(let i=0;i<S.length;i++){ if(!S[i].u) continue; let j=i; while(j+1<S.length&&S[j+1].u) j++; const x0=xA(i); g.fillRect(x0,y(0)-4,Math.max(1,xB(j)-x0),4); i=j; }
  g.globalAlpha=1;
  // minimum height (thin dashed) and suggested VFR level per leg (solid)
  g.strokeStyle=C.warn; g.lineWidth=1; g.setLineDash([3,3]); g.beginPath(); let on=false;
  for(const q of S){ if(q.need==null){ on=false; continue; } const X=x(q.x), Y=y(q.need); if(on) g.lineTo(X,Y); else { g.moveTo(X,Y); on=true; } }
  g.stroke(); g.setLineDash([]);
  for(const lp of (pr.legs||[])){ if(!lp||lp.alt==null) continue; const X0=x(pr.cum[lp.k-1]), X1=x(pr.cum[lp.k]), Y=y(lp.alt);
    g.strokeStyle=C.wp; g.lineWidth=2.5; g.beginPath(); g.moveTo(X0,Y); g.lineTo(X1,Y); g.stroke();
    if(X1-X0>34 && lp.alt<=top){ g.fillStyle=C.wp; g.font='600 9.5px '+C.mono; g.textAlign='center'; g.fillText(String(lp.alt),(X0+X1)/2,Y-4); } }
  }   // end of the cached part
  const g=g0; g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cv.width,cv.height); g.drawImage(PROF_BG.cv,0,0); g.setTransform(dpr,0,0,dpr,0,0);
  // you: position along the plan and GPS altitude
  const al=profAlong();
  if(al!=null){ const X=x(al); g.strokeStyle=C.acc; g.lineWidth=2; g.beginPath(); g.moveTo(X,t); g.lineTo(X,H-b); g.stroke();
    if(alt!=null){ g.fillStyle=C.acc; g.beginPath(); g.arc(X,y(alt),4.5,0,7); g.fill(); g.strokeStyle=C.ink; g.lineWidth=1; g.stroke(); } }
  // tapped point
  let sel=null;
  if(profSel!=null){ sel=S.reduce((m,q)=>Math.abs(q.x-profSel)<Math.abs(m.x-profSel)?q:m,S[0]);
    const X=x(sel.x); g.strokeStyle=C.ink; g.lineWidth=1; g.setLineDash([4,3]); g.beginPath(); g.moveTo(X,t); g.lineTo(X,H-b); g.stroke(); g.setLineDash([]); }
  // text
  const ft=v=>Math.round(v/10)*10, nm=v=>v<10?v.toFixed(1):Math.round(v);
  let tx='';
  if(sel){ const parts=sel.b.concat(sel.p).sort((a,c)=>a.L-c.L).map(a=>`${a.k==='R'?'R':a.k==='Q'?'Danger':a.k} ${limTxt(a.L)}–${limTxt(a.H)}`);
    tx=`<b>${nm(sel.x)} NM</b> · ${esc(legName(sel.leg))} · terrain <b>${sel.t==null?'—':ft(sel.t).toLocaleString('en-AU')+' ft'}</b> · ${parts.length?'above: '+esc(parts.slice(0,4).join(', ')):'class G to the top of the chart'}<br>`; }
  if(!TER.ok) tx+='<span class="w">SRTM terrain not installed: airspace only.</span> ';
  else if(pr.missing) tx+=`Loading terrain… `;
  if(pr.hi&&pr.hi.t!=null) tx+=`Highest terrain <b>${ft(pr.hi.t).toLocaleString('en-AU')} ft</b> at ${nm(pr.hi.x)} NM (${esc(legName(pr.hi.leg))}). `;
  if(pr.lo) tx+=`Lowest controlled airspace <b>${limTxt(pr.lo.base)}</b> at ${nm(pr.lo.x)} NM. `;
  if(pr.tight) tx+=`<span class="w">Terrain within ${ft(pr.tight.base-pr.tight.t).toLocaleString('en-AU')} ft of the ${limTxt(pr.tight.base)} base at ${nm(pr.tight.x)} NM (${esc(legName(pr.tight.leg))}).</span> `;
  for(const z of pr.zones) tx+=`Crosses <b>${esc(titleCase(z.n))}</b>${/\(/.test(z.n)?"":" ("+z.k+")"} SFC–${limTxt(z.H)} at ${nm(z.x)} NM. `;
  tx+=`Purple: suggested VFR level per leg (rule 91.313 by magnetic track, ${CTA_BUF} ft below class C/D; class E needs no clearance). Red dashed: minimum height from terrain (rule 91.311: 1,000 ft over populous areas${URB.length?' (Stats NZ urban areas, grey strip)':' — urban areas not loaded, so 500 ft used everywhere'}, else 500 ft; radius for ${$('cCat').value==='H'?'helicopters':'aeroplanes'} as set in Radio calls). Obstacles such as masts and buildings are not included: check the VNC. `;
  tx+='Colours as on the airspace map; red line: terrain within 1,000 ft of the base above it. Terrain is the highest SRTM point per 30″ cell; airspace is from CAA NZ data along the straight legs. Tap for details.';
  if(PROF_BG.tx!==tx){ PROF_BG.tx=tx; $('fpPInfo').innerHTML=tx; }
}
$('ctaBuf').value=String(CTA_BUF); $('ctaBuf').onchange=()=>{ CTA_BUF=+$('ctaBuf').value; ls.set('ctaBuf',CTA_BUF); PROF=null; render(); };
$('cCat').addEventListener('change',()=>{ PROF=null; });
$('profIn').onclick=()=>profZoom(-1); $('profOut').onclick=()=>profZoom(1);
$('profAuto').onclick=()=>{ PROF_TOP=null; ls.set('profTop',null); drawProf(); };
$('fpProf').addEventListener('click',e=>{ if(!PROF) return; const cv=$('fpProf'), rc=cv.getBoundingClientRect(), l=34, r=8;
  const d=(e.clientX-rc.left-l)/(rc.width-l-r)*PROF.total; profSel = profSel!=null&&Math.abs(profSel-d)<PROF.total/80 ? null : Math.max(0,Math.min(PROF.total,d)); drawProf(); });
function renderFP(h,varE){
  $('fpAddRow').hidden=!FP_EDIT; $('fpNew').hidden=!!FP||FP_EDIT;
  { const r=$('fpAddRow'), w= FP? $('fpLegs') : $('fpBody'); if(r.nextElementSibling!==w) w.before(r); }   // with a plan, right above the waypoint list
  $('fpBody').hidden=!FP||$('fpToggle').getAttribute('aria-expanded')==='false'; $('fpImport').textContent=FP?'New GPX':'Import GPX';
  if(!FP){ $('fpSum').textContent='none loaded'; $('fpDct').hidden=true; return; }
  if($('fpBody').hidden){ return; }   // collapsed: nothing below is visible, and the profile build is the dear part
  const P_=FP.pts, i=FP.i, nx=P_[i], here=st.pos;
  let dNext=null,bNext=null,rem=0;
  if(here&&nx){ [dNext,bNext]=distBrg(here[0],here[1],nx.la,nx.lo); rem=dNext; for(let k=i;k<P_.length-1;k++) rem+=distBrg(P_[k].la,P_[k].lo,P_[k+1].la,P_[k+1].lo)[0]; }
  const gs=st.gs||0, ete=m=>gs>20&&m!=null? (m/gs*60<90? Math.round(m/gs*60)+' min' : (m/gs).toFixed(1)+' h') : '—';
  const xt = here&&i>0 ? xte(here[0],here[1],P_[i-1],nx) : null;
  const legT = i>0 ? fmt3(distBrg(P_[i-1].la,P_[i-1].lo,nx.la,nx.lo)[1]-varE) : null;
  { const D=$('fpDct'); D.hidden=!FP.dct; if(FP.dct){ const w=P_[i]; D.innerHTML=`<span>Direct to <b>${esc(GO?GO.c:FP.dct.c)}</b>. Plan paused at ${i+1}/${P_.length}${w?' <b>'+esc(w.c||w.n)+'</b>':''}: waypoints won't sequence until you resume.</span><button class="btn" id="fpResume">Resume plan</button>`; } }
  $('fpSum').textContent=FP.dct? `${FP.name} · paused: direct to ${GO?GO.c:FP.dct.c}` : `${FP.name} · ${i+1}/${P_.length}${nx?' → '+(nx.c||nx.n):''}`;
  $('fpNext').innerHTML=nx&&here?`<div><small>Next ${i+1}/${P_.length}</small><b>${esc(nx.c||nx.n)}</b></div><div><small>°M · NM</small><b>${fmt3(bNext-varE)} ${dNext<10?dNext.toFixed(1):Math.round(dNext)}</b></div><div><small>XTE</small><b>${xt==null?'—':Math.abs(xt).toFixed(1)+(Math.abs(xt)<0.05?'':xt>0?'R':'L')}</b></div><div><small>ETE</small><b>${ete(dNext)}</b></div><p class="fp-line">${legT?'Leg course '+legT+'°M · ':''}${rem<10?rem.toFixed(1):Math.round(rem)} NM to go${gs>20?' · total '+ete(rem):''}</p>`:'';
  profEnsure();
  const lpA=PROF&&PROF.legs&&i>0?PROF.legs[i]:null;
  if(lpA && $('fpNext').innerHTML) $('fpNext').insertAdjacentHTML('beforeend',`<p class="fp-line fp-alt">${legAltNote(lpA)}</p>`);
  drawProf();
  // not while you're typing in it: the keyboard opening resizes the page, which re-renders
  if(!($('fpLegs').contains(document.activeElement)&&document.activeElement.tagName==='INPUT')){ const html=P_.map((p,k)=>{ const leg=k>0?distBrg(P_[k-1].la,P_[k-1].lo,p.la,p.lo):null; const lp=PROF&&PROF.legs?PROF.legs[k]:null;
    return `<li class="${k<i?'done':k===i?'on':''}${p.cg&&k!==i?' cgh':''}" data-k="${k}"><span class="n">${k+1}</span><span class="w"><b>${esc(p.c||p.n)}</b>${fpAd(p)&&fpLand(k)?' <i class="landt">LAND</i>':''}${fpRefuel(k)?' <i class="landt">REFUEL</i>':''}${p.via==='coast'?` <i class="cstt" title="Coast leg: ${p.coff||COAST.off} ft off the shore, hops up to ${p.cgap??COAST.gap} NM">COAST</i>`:''} <span>${esc(p.desc||(p.c?'':''))}</span></span><span class="m">${leg?fmt3(leg[1]-varE)+'°':''}</span><span class="m">${leg?leg[0].toFixed(1)+' NM':''}</span><span class="m alt ${lp?'k-'+lp.kind:''}" title="Suggested VFR altitude for this leg">${legAltTxt(lp)}</span><span class="ed">${k?`<input class="altin${p.alt!=null?' set':''}" data-k="${k}" type="text" inputmode="numeric" autocomplete="off" maxlength="6" value="${p.alt!=null?p.alt:''}" placeholder="${lp&&lp.set?(lp.sug!=null?lp.sug:''):(lp&&lp.alt!=null?lp.alt:'alt')}" title="Altitude for the leg to ${esc(p.c||p.n)} (ft AMSL, or A045 / FL095). Empty = the suggestion" aria-label="Altitude for the leg to ${esc(p.c||p.n)}">`:''}<button class="btn" data-a="up" aria-label="Move ${esc(p.c||p.n)} up"${k?'':' disabled'}>▲</button><button class="btn" data-a="dn" aria-label="Move ${esc(p.c||p.n)} down"${k<P_.length-1?'':' disabled'}>▼</button>${fpAd(p)?`<button class="btn landb${fpLand(k)?' on':''}" data-a="land" aria-pressed="${fpLand(k)}" title="Landing here: the 10 NM reminder is an inbound call (otherwise a transit call)">Land</button>`:''}${fpAd(p)&&k&&k<P_.length-1?`<button class="btn landb${fpRefuel(k)?' on':''}" data-a="refuel" aria-pressed="${fpRefuel(k)}" title="Refuel stop: you land and refuel here. Plan check, weight and balance and hover performance start again with full fuel after it">Fuel</button>`:''}${k&&!p.cg?`<button class="btn cst${p.via==='coast'?' on':''}" data-a="cst" aria-pressed="${p.via==='coast'}" title="The leg to ${esc(p.c||p.n)}: direct, or along the coast (${COAST.off} ft off the shore, hops up to ${COAST.gap} NM)" aria-label="Coast leg to ${esc(p.c||p.n)}">≈</button>`:''}<button class="btn${FP_REPL===k?' on':''}" data-a="rep" aria-label="Replace ${esc(p.c||p.n)}" aria-pressed="${FP_REPL===k}" title="Replace with a point from the Add box">⇄</button><button class="btn" data-a="del" aria-label="Delete ${esc(p.c||p.n)}">✕</button></span></li>`; }).join('');
    if(renderFP.legs!==html||!$('fpLegs').firstChild){ renderFP.legs=html; $('fpLegs').innerHTML=html; } }   // unchanged: leave the DOM alone
  if(FP_REPL!=null&&!P_[FP_REPL]) FP_REPL=null;
  { const r=FP_REPL!=null&&FP_EDIT? P_[FP_REPL] : null; $('fpAddLbl').textContent=r?'Replace':'Add'; $('fpAddAt').hidden=!!r;
    $('fpAddIn').placeholder=r? `Replace ${r.c||r.n} with: name or code` : 'Name or code: CARR, Lilydale, AV';
    [...$('fpLegs').children].forEach((li,k)=>li.classList.toggle('rep',FP_EDIT&&k===FP_REPL)); }
  { const L=ntRoute(); ntBox($('fpNotam'),L,`NOTAMs along the route (${L.length})`,false,'fp'); }
  $('fpLegs').classList.toggle('edit',FP_EDIT); $('fpEdit').setAttribute('aria-pressed',FP_EDIT); $('fpEdit').textContent=FP_EDIT?'Done':'Edit';
}


// the ERSA services shown on the aerodrome card and in the map menu (ACC ... BASE added after the 5 Dec 2026 data audit: military and
// other centres, Sydney PRM / coordinator, Brisbane finals, apron, weapons range control, mine-site bases)
// airspace whose boundary follows a shoreline the DAH only names ("then along SY Darling Harbour"): traced from OpenStreetMap by
// tools/shore.py (5 Dec 2026); shown with that source wherever the area is listed
const SHORE_NOTE=x=>x&&x.x&&x.x.sh? ' <span class="tag w" title="The DAH gives two points and “then along SY Darling Harbour”; the shoreline between them is from OpenStreetMap (ODbL). Check the VTC.">shoreline: OpenStreetMap</span>' : '';
const XLAB=['FIS','TWR','GND','SMC','DEL','APP','DEP','UNICOM','AFIS','ACC','TFC','PRM','FINAL','COORD','APRON','RANGE','BASE'];
function renderCtl(a,tp,open,ts,id='sCtl'){ // controlled aerodrome: the other frequencies in one row under CTAF/AREA
  const box=$(id); if(!a){ box.hidden=true; box.innerHTML=''; return; } const X=(a.x||[]).filter(x=>/^(TWR|GND|SMC|DEL|APP|DEP)$/.test(x[0]));
  if(!X.some(x=>x[0]==='TWR'||x[0]==='APP')){ box.hidden=true; box.innerHTML=''; return; }
  const items=[], seen=new Set(), add=(lbl,f,side,off)=>{ if(!f||seen.has(lbl+f)) return; seen.add(lbl+f); items.push({lbl,f,side,off}); };
  if(a.a) add('ATIS',a.a[0]); else if(a.w) add('AWIS',a.w);
  for(const k of ['TWR','GND','DEL','APP','DEP']) for(const x of X.filter(x=>(x[0]==='SMC'?'GND':x[0])===k)){
    if(k==='DEP'&&items.some(i=>i.lbl==='DEP')) continue;   // one departures frequency is enough here
    add(k,x[2],x[4]?x[4][0]:'',(k==='TWR'||k==='GND'||k==='DEL')&&!open); }
  const closed=!open&&ts? ' · TWR closed' : '';
  const al=atisOf(a.i); box.dataset.ad=a.i;
  box.innerHTML=`<small>${esc(a.i)}${closed}</small>`+items.map(i=>`<span class="${i.off?'off':''}"${i.lbl==='ATIS'?' data-atis="1"':''}>${i.lbl}<b>${i.f}</b>${i.side?`<i>${i.side}</i>`:''}${i.lbl==='ATIS'?`<i class="atl">${al||'?'}</i>`:''}</span>`).join('');
  box.hidden=false;
}
$('sCtl').onclick=e=>{ if(e.target.closest('[data-atis]')){ clrOpen(DATA.ap.find(x=>x.i===$('sCtl').dataset.ad)); return; } if(FS.bar){ FS.bar=false; fsApply(); } fsShow($('adCard')); };
$('gCtl').onclick=e=>{ if(e.target.closest('[data-atis]')){ clrOpen(DATA.ap.find(x=>x.i===$('gCtl').dataset.ad)); return; } const i=$('gCtl').dataset.ad; if(i){ st.pin=i; render(); } if(FS.bar){ FS.bar=false; fsApply(); } fsShow($('adCard')); };
function ctafTile(a,pk,P,when){ // one CTAF/TWR tile (ids P+'Ctaf', P+'CtafLbl', P+'CtafAd'); when: time for tower hours (ETA)
  const CI=ctafInfo(a), tp=twrPick(a,pk), ts=tp?twrStatus(a,when||new Date()):null, open=tp&&(ts?ts.on:true), pre=P==='g'?'→ ':'';   // hours unknown: assume the tower is active
  const L=$(P+'CtafLbl'), F=$(P+'Ctaf'), W=$(P+'CtafAd'); let ap=null;
  // top tile inside class A, C, D or E (not a control zone: there the tile already has the tower or approach): the ATC frequency
  // for your position and altitude, not the CTAF of a field below (1 Dec 2026, Michael: "When in a class C, D, E airspace, the now
  // frequency should show the relevant frequency vs CTAF, i.e. Avalon, over Geelong at 2700 ft"). In class E within 5 NM of the
  // aerodrome and below 1,500 ft above it (its circuit area) the CTAF stays: CTAF procedures apply there
  if(NZ&&P==='s'&&st.pos){ const q=st.nzNow; if(q&&q.lab!=='TWR'){   /* New Zealand: the zone, aerodrome or nothing (nzAt) */
      L.textContent=q.lab; F.textContent=q.f||'—'; W.textContent=q.who; const N=$('sCtafCn');
      let t=q.cn; if(q.ad&&pk&&pk.a===q.ad) t+=pk.d<0.5? ' · overhead' : ` · ${pk.d<10?pk.d.toFixed(1):Math.round(pk.d)} NM ${COMP[Math.round((((pk.b+180)%360+360)%360)/45)%8]}`;
      if(q.src&&q.src!=='CAA NZ') t+=q.src==='AIP'? ' · default, check Vol 4' : ' · unofficial'; if(q.lab==='FIS'){ const w=nzFisNote(st.pos[0],st.pos[1]); if(w&&q.f) t+=' · '+w; } if(N) N.textContent=t;
      return {tp:null,ts:null,open:false,CI:{f:q.f,src:q.src,far:!q.ad}}; } }
  let inCtl=null;
  if(!NZ&&P==='s'&&st.pos&&st.alt!=null){ const t=terrainFt(st.pos[0],st.pos[1]), AS=airStack(st.pos[0],st.pos[1],t!=null?t:0), b=AS.bands.find(q=>st.alt>=q.L-50&&st.alt<q.H);
    if(b&&b.f&&/^[ACDE]$/.test(b.k)&&!(b.k==='E'&&pk&&pk.d<5&&st.alt<(a.e||0)+1500)) inCtl=b; }
  if(inCtl){ const b=inCtl, f=b.f, unit=sosUnit(f,b.unit,st.pos[0],st.pos[1]);
    L.textContent='ATC'; F.textContent=f; W.textContent=unitShort(b.unit||unit||'')+' · class '+b.k;
    const N=$(P+'CtafCn'); if(N) N.textContent=(unit||'ATC')+` · in class ${b.k}${b.k==='E'?'':' (clearance)'}`;
    return {tp:null,ts:null,open:false,CI:{f,src:b.us||'DAH',far:true,ctl:b.k}}; }
  // top tile with no aerodrome within 10 NM of you (and not inside the control zone of an open tower): the broadcast area's
  // frequency where there is one, else 126.7, as the map menu does; the closest aerodrome stays on the card and the ATC row
  if(!NZ&&P==='s'&&pk&&pk.d>10&&st.pos&&!(open&&aspNear(st.pos[0],st.pos[1]).some(z=>z.k==='CTR'&&inAsp(z,st.pos[0],st.pos[1])&&inAsp(z,a.la,a.lo)))){
    // no broadcast area either: the area frequency for your position and altitude (owner, 1 Nov 2026)
    const ba=baAt(st.pos[0],st.pos[1]); let f, lab='CTAF', who, cn;
    if(ba&&ba.f){ f=ba.f; who='broadcast area'; cn=titleCase(ba.n)+' broadcast area'; }
    else { const t=terrainFt(st.pos[0],st.pos[1]), alt=st.alt!=null?st.alt:0, AS=airStack(st.pos[0],st.pos[1],t!=null?t:0), b=AS.bands.find(q=>alt>=q.L-50&&alt<q.H)||AS.bands[AS.bands.length-1];
      f=b&&b.f||'—'; lab= b&&!(b.k==='G'||b.k==='E')? 'ATC' : 'AREA'; who=b&&b.unit? unitShort(b.unit) : 'area'; cn=`no aerodrome within 10 NM (${a.i} ${Math.round(pk.d)} NM)`; }
    L.textContent=lab; F.textContent=f; W.textContent=who;
    const N=$(P+'CtafCn'); if(N) N.textContent=cn;
    return {tp:null,ts:null,open:false,CI:{f,src:ba&&ba.f?ASRC:'DAH',far:true}}; }
  if(open&&tp.ground&&P==='s'){ L.textContent='GND'; F.textContent=tp.ground[2]; W.textContent=a.i+' · on the ground'; }
  else if(open&&P==='s'&&(ap=towerApp(a))){ L.textContent='APP'; F.textContent=ap[2]; W.textContent=a.i+' · '+unitShort(ap[1]||'')+' · not in plan'; }   // just passing a towered field: its approach unit
  else if(open){ const t=tp.tw; L.textContent=pre+(tp.split&&t[4]&&tp.side? 'TWR '+t[4][0] : 'TWR'); F.textContent=t[2]; W.textContent=a.i+(tp.via?' · via '+tp.via.rp+(tp.via.rwys.length?' (RWY '+tp.via.rwys.join('/')+')':''):tp.split&&!tp.side?' · see ATIS':''); }
  else { L.textContent=pre+(CI.lab||'CTAF'); F.textContent=CI.f||'—'; W.textContent=a.i; }
  { const cn=callName(a.n,a.i), N=$(P+'CtafCn');   // the name you say on the radio, on its own line: "Barwon Heads traffic", "Moorabbin Tower"
    let t= ap? titleCase(ap[1]||a.i+' approach').replace(/\bApp\b/,'Approach') : open&&tp.ground&&P==='s'? cn+' Ground' : open? cn+' Tower' : cn+' traffic';
    // where you are from the aerodrome, as you'd say it in a call: "Riddell traffic · 4.2 NM NW" (the bearing reversed: from the field to you)
    if(P==='s'&&pk&&pk.d!=null&&!(open&&tp.ground)){ const r=((pk.b+180)%360+360)%360; t+= pk.d<0.5? ' · overhead' : ` · ${pk.d<10?pk.d.toFixed(1):Math.round(pk.d)} NM ${COMP[Math.round(r/45)%8]}`; }
    if(NZ){ if(open) t+= a.xS==='Z'? nzOther(a,'TWR',tp.tw[2])+(ts?'':' · check its hours') : ' · unofficial, hours not known'; else if(CI.src==='OurAirports') t+=' · unofficial'; }
    if(N) N.textContent=t; }   // written once (a write then += was two layouts)
  { const n=ntCountTxt(a.i); if(n) W.textContent=W.textContent+n; }
  return {tp,ts,open,CI};
}
// A towered aerodrome you're only passing (not in the flight plan, not the Go to point or its aerodrome, and you're not
// inside its control zone): the CTAF tile shows its approach frequency, the unit you'd talk to around it. ERSA APP
// entries; with several, the one whose sector holds you at your altitude. null -> show the tower as before.
function adPlanned(a){ if(FP&&FP.pts.some(p=>(p.c||'').toUpperCase()===a.i||distBrg(p.la,p.lo,a.la,a.lo)[0]<0.5)) return true;
  return goLandsAt(a); }
// does your Go to mean landing at this aerodrome? Its own point, one of its ERSA reporting points (CARR -> Moorabbin), or a coast
// leg's turn point ending there. Not a town, suburb or other point that merely has the aerodrome within 10 NM (Michael: Moorabbin
// to Norlane gave Avalon Tower though not landing; Norlane's nearest aerodrome is Avalon)
function goLandsAt(a){ if(!GO||!a) return false; if(GO.adc) return GO.adc===a.i;
  const c=String(GO.c||'').toUpperCase(); if(c===a.i||distBrg(GO.la,GO.lo,a.la,a.lo)[0]<0.5) return true;
  if(!c) return false; const rp=((a.keys||{}).rpts||'').toUpperCase().split(/,\s*|\s+OR\s+/).map(x=>x.trim());
  return rp.includes(c)||twrRules(a).some(r=>r.rp===c); }
const TWRFAR={};   // when you were last 3 NM+ from each towered aerodrome (towerApp: transit vs circuit / departing)
function towerApp(a){
  const apps=(a.x||[]).filter(x=>x[0]==='APP'); if(NZ||!apps.length||!st.pos||adPlanned(a)) return null;   /* NZ: a VFR transit of a zone talks to its tower */
  const alt=st.alt!=null?st.alt:0, t=terrainFt(st.pos[0],st.pos[1]);
  const dA=distBrg(st.pos[0],st.pos[1],a.la,a.lo)[0], now=Date.now(); if(dA>=3) TWRFAR[a.i]=now;
  // within 3 NM of the field in its zone: the tower when you're in the circuit or departing, i.e. you haven't come in from 3 NM+
  // in the last 15 min (or you've landed since). Crossing near the field on a transit stays with approach (Michael: Moorabbin
  // to Norlane passes within 3 NM of Avalon and showed Avalon Tower)
  const cameIn=TWRFAR[a.i]&&now-TWRFAR[a.i]<15*60e3&&!(PH.last&&PH.last.k==='land'&&PH.last.t>TWRFAR[a.i]);
  if(dA<3&&!cameIn&&aspNear(st.pos[0],st.pos[1]).some(z=>z.k==='CTR'&&inAsp(z,st.pos[0],st.pos[1])&&inAsp(z,a.la,a.lo)&&alt<limFt(z.hi,z.hik,t!=null?t:0,0))) return null;   // in its zone within 3 NM of the field (circuit, departing): tower. Elsewhere in the zone you're transiting: approach (owner, 1 Nov 2026)
  if(apps.length>1){ const fs=sectorsAt(st.pos[0],st.pos[1],alt).map(x=>x.f); const m=apps.find(x=>fs.includes(x[2])); if(m) return m; }
  return apps[0]; }
// weather box on the aerodrome card (trial): the briefing's METAR/SPECI with wind, QNH, temperature, density altitude
// and the wind on each runway, and its TAF as published
// ---------- TAF decoder: the briefing's TAF as an hour-by-hour table (like metar-taf.com): flight category (VFR / MVFR / IFR /
// LIFR from ceiling and visibility), weather, visibility, ceiling, wind (arrow points downwind) and speed, gusts, the RMK T/Q
// temperatures and QNH (3-hourly from the start of validity), and TEMPO / INTER / PROB periods as a second line per hour.
// FM replaces the whole forecast from its time; BECMG changes the groups it lists from the start of its period.
const TAF_WX={DZ:'drizzle',RA:'rain',SN:'snow',SG:'snow grains',GR:'hail',GS:'small hail',PL:'ice pellets',BR:'mist',FG:'fog',FU:'smoke',HZ:'haze',DU:'dust',SA:'sand',VA:'ash',SQ:'squalls',FC:'funnel cloud',SS:'sandstorm',DS:'duststorm',PO:'dust whirls',UP:'precipitation'};
function tafCond(toks){ const c={wx:[],cl:[]}; let any=false;
  for(const t of toks){ let m;
    if((m=/^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/.exec(t))){ c.vrb=m[1]==='VRB'; c.dir=c.vrb?null:+m[1]; c.spd=+m[2]; c.gust=m[3]?+m[3]:null; if(m[4]==='MPS'){ c.spd=Math.round(c.spd*1.944); if(c.gust) c.gust=Math.round(c.gust*1.944); } c.wind=true; any=true; }
    else if(t==='CAVOK'){ c.cavok=true; c.vis=10000; c.cl=[]; c.nsw=true; any=true; }
    else if(/^\d{4}$/.test(t)){ c.vis=+t; any=true; }
    else if((m=/^(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU)?$/.exec(t))){ c.cl.push({c:m[1],h:+m[2]*100,cb:m[3]||''}); c.clSet=true; any=true; }
    else if(t==='NSC'||t==='SKC'||t==='NCD'){ c.cl=[]; c.clSet=true; any=true; }
    else if(t==='NSW'){ c.wx=[]; c.nsw=true; any=true; }
    else if((m=/^(VV)(\d{3})$/.exec(t))){ c.cl.push({c:'OVC',h:+m[2]*100}); c.clSet=true; any=true; }
    else if((m=/^([+-]|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS)*)$/.exec(t))&&(m[2]||m[3])){ c.wx.push(t); c.wxSet=true; any=true; } }
  return any? c : null; }
function tafTime(dd,hh,mm,ref){ const r=new Date(ref); let t=Date.UTC(r.getUTCFullYear(),r.getUTCMonth(),+dd,+hh,+(mm||0)); if(t-ref>15*864e5) t=Date.UTC(r.getUTCFullYear(),r.getUTCMonth()-1,+dd,+hh,+(mm||0)); else if(ref-t>15*864e5) t=Date.UTC(r.getUTCFullYear(),r.getUTCMonth()+1,+dd,+hh,+(mm||0)); return t; }
// NAIPS writes TAF/METAR weather in words ("SHOWERS OF LIGHT RAIN", "THUNDERSTORMS WITH MODERATE RAIN", "NO SIG WX"): back to codes
function naipsWx(raw){ const I={LIGHT:'-',MODERATE:'',HEAVY:'+'}, P={RAIN:'RA',DRIZZLE:'DZ',SNOW:'SN',HAIL:'GR','SMALL HAIL':'GS','SNOW GRAINS':'SG','ICE PELLETS':'PL'};
  const pr='(SMALL HAIL|SNOW GRAINS|ICE PELLETS|RAIN|DRIZZLE|SNOW|HAIL)', it='(LIGHT|MODERATE|HEAVY)';
  return String(raw)
    .replace(new RegExp('\\bTHUNDERSTORMS? WITH '+it+' '+pr+'(?: AND '+pr+')?\\b','g'),(m,a,b,c)=>I[a]+'TS'+P[b]+(c?P[c]:''))
    .replace(new RegExp('\\bSHOWERS OF '+it+' '+pr+'(?: AND '+pr+')?\\b','g'),(m,a,b,c)=>I[a]+'SH'+P[b]+(c?P[c]:''))
    .replace(new RegExp('\\bFREEZING '+it+' (RAIN|DRIZZLE)\\b','g'),(m,a,b)=>I[a]+'FZ'+P[b])
    .replace(new RegExp('\\b'+it+' '+pr+'\\b','g'),(m,a,b)=>I[a]+P[b])
    .replace(/\bRECENT THUNDERSTORMS?\b/g,'RETS').replace(/\bTHUNDERSTORMS? IN VICINITY,?/g,'VCTS').replace(/\bSHOWERS IN VICINITY,?/g,'VCSH').replace(/\bTHUNDERSTORMS?\b/g,'TS')
    .replace(/\bSHALLOW FOG\b/g,'MIFG').replace(/\bPATCHES OF FOG\b/g,'BCFG').replace(/\bFREEZING FOG\b/g,'FZFG').replace(/\bFOG\b/g,'FG').replace(/\bMIST\b/g,'BR').replace(/\bHAZE\b/g,'HZ').replace(/\bSMOKE\b/g,'FU').replace(/\bBLOWING DUST\b/g,'BLDU').replace(/\bDUST\b/g,'DU')
    .replace(/\bNO SIG WX\b/g,'NSW').replace(/,(?=\s)/g,''); }
function tafDecode(raw,issued){ const T=naipsWx(raw).replace(/=\s*$/,'').split(/\s+/), ref=issued||Date.now(); let i=0;
  while(i<T.length&&/^(TAF|AMD|COR)$/.test(T[i])) i++; const icao=T[i++]; if(/^\d{6}Z$/.test(T[i]||'')) i++;
  const v=/^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(T[i]||''); if(!v) return T.includes('NIL')? {nil:true,icao} : null; i++;
  const from=tafTime(v[1],v[2],0,ref), to=tafTime(v[3],v[4],0,ref);
  const groups=[]; let cur={k:'BASE',t0:from,t1:to,toks:[]}; const rmk=[];
  for(;i<T.length;i++){ const t=T[i]; let m;
    if(t==='RMK'){ rmk.push(...T.slice(i+1)); break; }
    if((m=/^FM(\d{2})(\d{2})(\d{2})$/.exec(t))){ groups.push(cur); cur={k:'FM',t0:tafTime(m[1],m[2],m[3],ref),toks:[]}; continue; }
    if(t==='BECMG'||t==='TEMPO'||t==='INTER'||/^PROB\d{2}$/.test(t)){ groups.push(cur); let k=t, p=null; if(/^PROB/.test(t)){ p=+t.slice(4); if(T[i+1]==='TEMPO'||T[i+1]==='INTER'){ k=T[i+1]; i++; } else k='PROB'; }
      const pm=/^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(T[i+1]||''); if(pm) i++;
      cur={k,prob:p,t0:pm?tafTime(pm[1],pm[2],0,ref):null,t1:pm?tafTime(pm[3],pm[4],0,ref):null,toks:[]}; continue; }
    cur.toks.push(t); }
  groups.push(cur);
  for(const g of groups) g.c=tafCond(g.toks)||{wx:[],cl:[]};
  // RMK: T and Q lists, 3-hourly from the start of validity
  const tq={T:[],Q:[]}; let key=null; for(const r of rmk){ if(r==='T'||r==='Q'){ key=r; continue; } if(key&&/^M?\d{1,4}$/.test(r)) tq[key].push(r[0]==='M'?-(+r.slice(1)):+r); else key=null; }
  // RMK extras (BoM TAF guide): TAF3 (3-hourly premium TAF, reviewed hourly), VALID TL ddhhmm, MOD/SEV TURB [BLW nnnnFT] [FMddhhmm] [TLddhhmm]
  const rs=rmk.join(' '), vtl=/\bVALID TL (\d{2})(\d{2})(\d{2})\b/.exec(rs), turb=[];
  for(const m of rs.matchAll(/\b(MOD(?:\/SEV)?|SEV) TURB(?: BLW (\d+)FT)?(?: FM(\d{2})(\d{2})(\d{2}))?(?: TL(\d{2})(\d{2})(\d{2}))?/g))
    turb.push({sev:m[1],blw:m[2]?+m[2]:null,t0:m[3]?tafTime(m[3],m[4],m[5],ref):null,t1:m[6]?tafTime(m[6],m[7],m[8],ref):null});
  return {icao,from,to,groups,tq,taf3:/\bTAF3\b/.test(rs),validTl:vtl?tafTime(vtl[1],vtl[2],vtl[3],ref):null,turb,cnl:T.includes('CNL')}; }
function tafAt(D,t){ let s=null, becm=false; const tmp=[];
  for(const g of D.groups){ if(g.k==='BASE'||(g.k==='FM'&&g.t0<=t)){ s=JSON.parse(JSON.stringify(g.c)); becm=false; continue; }
    if(g.k==='BECMG'&&g.t0!=null&&g.t0<=t&&s){ const c=g.c; if(c.wind) Object.assign(s,{dir:c.dir,vrb:c.vrb,spd:c.spd,gust:c.gust,wind:true}); if(c.vis!=null) s.vis=c.vis; if(c.cavok){ s.cavok=true; s.cl=[]; s.wx=[]; }
      if(c.clSet){ s.cl=c.cl; s.cavok=false; } if(c.wxSet||c.nsw) s.wx=c.wx; if(t<g.t1) becm=true; continue; }
    if((g.k==='TEMPO'||g.k==='INTER'||g.k==='PROB')&&g.t0!=null&&g.t0<=t&&t<g.t1) tmp.push(g); }
  return {s:s||{wx:[],cl:[]},becm,tmp}; }
function tafCeil(c){ if(c.cavok) return null; const b=c.cl.filter(x=>x.c==='BKN'||x.c==='OVC').map(x=>x.h); return b.length? Math.min(...b) : null; }
function tafCat(c){ const ce=tafCeil(c), v=c.vis!=null?c.vis:10000;
  return (ce!=null&&ce<500)||v<1600? 'LIFR' : (ce!=null&&ce<1000)||v<5000? 'IFR' : (ce!=null&&ce<=3000)||v<=8000? 'MVFR' : 'VFR'; }
const TAF_RANK={VFR:0,MVFR:1,IFR:2,LIFR:3};
function tafWxTxt(c){ const w=(c.wx||[]).map(x=>{ const m=/^([+-]|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)?(.*)$/.exec(x), ph=(m[3].match(/../g)||[]).map(p=>TAF_WX[p]||p).join(' and ');
    const q=m[1]==='+'?'heavy ':m[1]==='-'?'light ':m[1]==='VC'?'nearby ':'', d={SH:'showers of ',TS:'thunderstorm',FZ:'freezing ',BL:'blowing ',DR:'drifting ',MI:'shallow ',BC:'patches of ',PR:'partial '}[m[2]]||'';
    return (q+(m[2]==='TS'?'thunderstorm'+(ph?' with '+ph:''):d+ph)).trim(); });
  const top=c.cavok?'':['OVC','BKN','SCT','FEW'].find(k=>c.cl.some(x=>x.c===k)), cl={OVC:'overcast',BKN:'broken cloud',SCT:'scattered cloud',FEW:'few clouds'}[top]||(c.cavok?'CAVOK':'clear');
  return w.length? w.join(', ') : cl; }
function tafIcon(c,night){ const wx=(c.wx||[]).join(' '), top=['OVC','BKN','SCT','FEW'].find(k=>(c.cl||[]).some(x=>x.c===k));
  if(/TS/.test(wx)) return '⛈️'; if(/SH/.test(wx)) return night?'🌧️':'🌦️'; if(/RA|DZ/.test(wx)) return '🌧️'; if(/SN|GR|GS|PL/.test(wx)) return '🌨️'; if(/FG|BR|HZ|FU|DU/.test(wx)) return '🌫️';
  if(top==='OVC'||top==='BKN') return '☁️'; if(top==='SCT') return night?'☁️':'⛅'; if(top==='FEW') return night?'🌙':'🌤️'; return night?'🌙':'☀️'; }
function tafVis(v){ return v==null? '—' : v>=9999? '10 km+' : v>=5000? Math.round(v/1000)+' km' : v>=1000? (v/1000).toFixed(1)+' km' : v+' m'; }
function tafTable(raw,issued,ad){ const D=tafDecode(raw,issued); if(!D) return '';
  if(D.nil) return '<div class="vnote w">TAF NIL: no forecast will be issued for '+esc(D.icao)+'.</div>';
  if(D.cnl) return '<div class="vnote w">This TAF has been cancelled (CNL).</div>';
  const now=Date.now(), h0=Math.max(D.from,Math.floor(now/3600e3)*3600e3), cols=[];
  for(let t=h0;t<D.to&&cols.length<30;t+=3600e3) cols.push(t);
  if(!cols.length) return '<div class="vnote">This TAF has expired.</div>';
  const loc=t=>new Date(t), dn=t=>loc(t).toLocaleDateString('en-AU',{weekday:'short'}), hh=t=>String(loc(t).getHours()).padStart(2,'0')+':00';
  const night=t=>{ const L=ad? lastLight(ad.la,ad.lo,t) : null; return !!(L&&L.night); };
  const tqAt=(k,t)=>{ const a=D.tq[k]; if(!a.length) return null; const f=(t-D.from)/(3*3600e3), i=Math.floor(f); if(f<0||f>a.length-1) return null; return i===a.length-1? a[i] : Math.round(a[i]+(a[i+1]-a[i])*(f-i)); };
  const arrow=d=>d==null? '' : `<svg class="tafw" viewBox="0 0 20 20" style="transform:rotate(${(d+180)%360}deg)"><path d="M10 2 15 12 10 9.5 5 12Z"/><path d="M10 9 V18" stroke-width="2"/></svg>`;
  const A=cols.map(t=>({t,...tafAt(D,t)}));
  const badge=c=>`<span class="tafc ${c.toLowerCase()}">${c}</span>`;
  const row=(lab,f,cls='')=>`<tr class="${cls}"><th>${lab}</th>${A.map((x,i)=>`<td class="${x.t<=now&&now<x.t+3600e3?'now':''}">${f(x,i)}</td>`).join('')}</tr>`;
  let h='<div class="tafwrap"><table class="taft"><tbody>';
  h+=row('Time',x=>`<small>${dn(x.t)}</small><b>${hh(x.t)}</b><small>${new Date(x.t).toISOString().slice(11,13)}Z</small>`);
  h+=row('Code',x=>badge(tafCat(x.s))+(x.becm?'<small>becoming</small>':''));
  h+=row('Weather',x=>`<span class="tafi">${tafIcon(x.s,night(x.t))}</span><small>${esc(tafWxTxt(x.s))}</small>`);
  h+=row('Visibility',x=>tafVis(x.s.vis));
  h+=row('Ceiling',x=>{ const c=tafCeil(x.s); return c==null? '–' : c.toLocaleString('en-AU')+' ft'; });
  h+=row('Cloud',x=>x.s.cavok?'CAVOK':(x.s.cl||[]).map(c=>`${c.c} ${c.h/100|0}${c.cb?' '+c.cb:''}`).join('<br>')||'–');
  h+=row('Wind',x=>x.s.vrb? 'VRB' : x.s.dir!=null? arrow(x.s.dir)+`<small>${String(x.s.dir).padStart(3,'0')}°T</small>` : '–');
  h+=row('Speed',x=>x.s.spd!=null? x.s.spd+' kt' : '–');
  h+=row('Gusts',x=>x.s.gust? x.s.gust+' kt' : '');
  if(D.tq.T.length||D.tq.Q.length) h+=row('Temp / QNH',x=>{ const T=tqAt('T',x.t), Q=tqAt('Q',x.t); return [T!=null?T+'°C':'',Q!=null?'Q'+Q:''].filter(Boolean).join('<br>'); });
  if(A.some(x=>x.tmp.length)) h+=row('TEMPO / INTER',x=>x.tmp.map(g=>{ const c={...x.s,...g.c, cl:g.c.clSet?g.c.cl:x.s.cl, wx:g.c.wxSet?g.c.wx:x.s.wx, vis:g.c.vis!=null?g.c.vis:x.s.vis}; const cat=tafCat(c);
      return `<div class="taftmp">${g.prob?'PROB'+g.prob+' ':''}${g.k==='PROB'?'':g.k}<br>${TAF_RANK[cat]>TAF_RANK[tafCat(x.s)]?badge(cat):''}<small>${esc([g.c.vis!=null?tafVis(g.c.vis):'',g.c.wx.length?tafWxTxt(g.c):'',g.c.clSet?(g.c.cl.map(q=>q.c+' '+(q.h/100|0)).join(' ')||'NSC'):'',g.c.wind?(g.c.vrb?'VRB':String(g.c.dir).padStart(3,'0'))+'/'+g.c.spd+(g.c.gust?'G'+g.c.gust:''):''].filter(Boolean).join(' · '))}</small></div>`; }).join(''),'tmp');
  const fT=t=>new Date(t).toLocaleString('en-AU',{weekday:'short',hour:'2-digit',minute:'2-digit',hour12:false}), ex=[];
  for(const u of D.turb||[]) ex.push(`<b>${u.sev==='SEV'?'Severe':u.sev==='MOD'?'Moderate':'Moderate to severe'} turbulence</b>${u.blw?' below '+u.blw.toLocaleString()+' ft':''}${u.t0?' from '+fT(u.t0):''}${u.t1?' until '+fT(u.t1):''} (not counting CB/TCU)`);
  if(D.taf3) ex.push('TAF3: issued every 3 hours and reviewed hourly');
  if(D.validTl) ex.push('Valid only until '+fT(D.validTl)+' (VALID TL)');
  return h+'</tbody></table></div>'+(ex.length?'<div class="vnote">'+ex.join(' · ')+'</div>':'')+'<div class="vnote">Decoded from the briefing\'s TAF, local times; TEMPO = 30 to 60 min at a time, INTER = under 30 min, PROB alone = an hour or more; temperature and QNH interpolated between the 3-hourly RMK values; wind °T (the arrow points downwind). Categories: VFR ceiling above 3,000 ft and visibility over 8 km, MVFR 1,000–3,000 ft or 5–8 km, IFR 500–1,000 ft or 1.6–5 km, LIFR below that (US-style codes, a guide only).</div>'; }
// an aerodrome's ATIS from the briefing: {info, t, fields:[{k,v,chg}]} -> html (empty fields left out; "+" = changed)
const ATIS_K={WND:'WIND',TMP:'TEMP',CLD:'CLOUD',VIS:'VIS',APCH:'APPROACH','SFC COND':'SURFACE','OPR INFO':'OPS INFO',SIGWX:'SIG WX'};
function atisAge(A){ return A? Date.now()-A.t : Infinity; }
function atisHtml(A){ if(!A) return ''; const old=atisAge(A)>3*3600e3, F=A.fields.filter(f=>f.v);
  return `<div class="nt"><div class="h"><b>ATIS ${esc(A.info)}</b> ${hhmmZ(A.t)}${old?' · <span class="w">old ('+Math.round(atisAge(A)/3600e3)+' h)</span>':''} <small>(briefing)</small></div>`+
    `<div class="wxd atis">${F.map(f=>`<div${f.chg?' class="chg" title="changed since the last ATIS"':''}>${f.k?`<small>${esc(ATIS_K[f.k]||f.k)}</small> `:''}${f.chg?'<b>':''}${esc(f.v)}${f.chg?'</b>':''}</div>`).join('')}</div></div>`; }
function wxBox(a){ const el=$('adWx'), M=NTN&&NTN.met&&NTN.met[a.i], AQ=NTN&&NTN.aq&&NTN.aq.length? NTN.aq : null, AT=NTN&&NTN.atis&&NTN.atis[a.i];
  let AH=null; try{ const x=ATIS[a.i]; if(x&&x.f&&Date.now()-x.t<90*60e3) AH=x; }catch(e){}   // ATIS heard and transcribed (Listen to ATIS)
  if(!M&&!AQ&&!AT&&!AH){ el.hidden=true; el.innerHTML=''; return; }
  const was=el.open; el.hidden=false; let h=''; const age=t=>{ if(!t) return ''; const m=Math.round((Date.now()-t)/60e3); return m<0?'':m<90? m+' min ago' : Math.round(m/60)+' h ago'; };
  if(M&&M.metar){ const d=metDecode(M.metar.raw), old=M.metar.t&&Date.now()-M.metar.t>90*60e3; const bits=[];
    if(d.spd!=null) bits.push(`wind <b>${d.vrb?'VRB':String(d.dir).padStart(3,'0')+'°T'} ${d.spd}${d.gust?'G'+d.gust:''} kt</b>`);
    if(d.qnh) bits.push(`QNH <b>${d.qnh}</b>`); if(d.temp!=null) bits.push(`${d.temp}°C${d.dew!=null?' / '+d.dew:''}`);
    if(d.qnh&&d.temp!=null&&a.e!=null){ const pa=a.e+(1013.25-d.qnh)*30, isa=15-1.98*pa/1000, da=Math.round((pa+118.8*(d.temp-isa))/10)*10; bits.push(`density alt <b${da>a.e+1000?' class="w"':''}>${da} ft</b>`); }
    let rw=''; if(d.dir!=null&&d.spd&&a.rw&&a.rw.length){ const vm=variation(a.la,a.lo), wm=d.dir-vm;   // METAR wind is true, runway numbers magnetic
      const ends=a.rw.flatMap(r=>[r[0],r[1]]).filter(x=>/^\d{2}/.test(x)).map(x=>{ const hd=+x.slice(0,2)*10, r_=(wm-hd)*R, hw=Math.round(d.spd*Math.cos(r_)), xw=Math.round(d.spd*Math.sin(r_)); return {x,hw,xw}; }).sort((p,q)=>q.hw-p.hw);
      rw=`<div class="wxrw">${ends.map(e=>`<span>${e.x}: ${e.hw>=0?'head '+e.hw:'<span class="w">tail '+(-e.hw)+'</span>'}, cross ${Math.abs(e.xw)}${e.xw?(e.xw>0?' R':' L'):''}</span>`).join('')}</div>`; }
    h+=`<div class="nt"><div class="h"><b>${esc(M.metar.kind)}</b> ${esc(age(M.metar.t))}${old?' · <span class="w">old</span>':''}</div><div class="wxd">${bits.join(' · ')}</div>${rw}<div class="tx mono">${esc(M.metar.raw)}</div></div>`; }
  if(M&&M.taf){ let tt=''; try{ tt=tafTable(M.taf.raw,M.taf.t,a); }catch(e){ tt=''; }
    h+=`<div class="nt"><div class="h"><b>TAF</b> ${esc(age(M.taf.t))}</div>${tt}<details class="tafraw"><summary>Original</summary><div class="tx mono">${esc(M.taf.raw).replace(/ (FM\d{6}|BECMG|TEMPO|INTER|PROB\d{2}|RMK)/g,'<br>$1')}</div></details></div>`; }
  const d=M&&M.metar?metDecode(M.metar.raw):null;
  h=atisHtml(AT)+h;   // the ATIS first: it's what you'll be flying with
  if(AH) h=`<div class="nt"><div class="h"><b>ATIS ${esc(AH.l||'')}</b> heard ${hhmmZ(AH.heard||AH.t)} (transcribed: check it)</div><div class="wxd">${ATIS_FK.filter(([k])=>k!=='info'&&AH.f[k]!=null&&AH.f[k]!=='').map(([k,l])=>`${l} <b>${esc(String(AH.f[k]))}</b>`).join(' · ')}</div></div>`+h;
  if(AQ) h+=`<div class="nt"><div class="h"><b>Area QNH</b> (briefing)</div><div class="wxd">${AQ.map(q=>esc(aqTxt(q))).join('<br>')}</div></div>`;
  el.innerHTML=`<summary>Weather ${esc(a.i)}${AT?' · ATIS '+esc(AT.info):''}${d&&d.spd!=null?' · '+(d.vrb?'VRB':String(d.dir).padStart(3,'0'))+'/'+d.spd+(d.gust?'G'+d.gust:'')+(d.qnh?' · Q'+d.qnh:''):''} <small>(NAIPS briefing)</small></summary>`+h; el.open=was; }
function goTarget(){ // the Go to point (flight plan waypoints set it too) and its aerodrome: the point itself, or the nearest within 10 NM
  if(!GO||!st.pos) return null;
  let ad=GO.k==='AD'? DATA.ap.find(x=>x.i===GO.c) : null, dA=0;
  if(GO.adc){ ad= GO.adc==='-'? null : DATA.ap.find(x=>x.i===GO.adc)||null; if(ad) dA=distBrg(GO.la,GO.lo,ad.la,ad.lo)[0]; const [d,b]=distBrg(st.pos[0],st.pos[1],GO.la,GO.lo); return {ad,dA,d,b}; }   // a coast leg's turn point (fpGo)
  if(!ad){ for(const x of DATA.ap){ if(x.t==='H'&&!st.heli) continue; if(!st.all&&x.s!=='E'&&x.t!=='H') continue; if(Math.abs(x.la-GO.la)>0.17||Math.abs(x.lo-GO.lo)>0.22) continue;
    const d=distBrg(GO.la,GO.lo,x.la,x.lo)[0]; if(d<=10&&(!ad||d<dA)){ ad=x; dA=d; } } }
  const [d,b]=distBrg(st.pos[0],st.pos[1],GO.la,GO.lo); return {ad,dA,d,b}; }
// more than one area (class G/E) frequency stacked over this point: say which band yours is ("LL A045")
function areaLL(AS,b){ if(!AS||!b||!(b.k==='G'||b.k==='E')||!b.f) return '';
  const A=AS.bands.filter(q=>(q.k==='G'||q.k==='E')&&q.f), fs=new Set(A.map(q=>q.f)); if(fs.size<2) return '';
  const L=Math.min(...A.filter(q=>q.f===b.f).map(q=>q.L));   // where this frequency starts (135.3: G from A085, then E above)
  return 'LL '+(L<=0?'SFC':limTxt(L)); }
// where the Go to comes from: the flight plan's active waypoint, a direct-to that pauses the plan, or a plain Go to
function goSrc(){ if(!GO) return null;
  if(FP&&FP.dct) return {t:'DIRECT', c:'dct', tip:`Direct to ${GO.c}: the flight plan is paused (Go to → Resume plan, or Clear)`};
  if(FP&&GO.k==='FP') return {t:`PLAN ${FP.i+1}/${FP.pts.length}`, c:'plan', tip:`Flight plan "${FP.name||''}": waypoint ${FP.i+1} of ${FP.pts.length}`};
  return {t:'GO TO', c:'go', tip:`Go to ${GO.c} (no flight plan)`}; }
function srcChip(el,S){ if(!el) return; el.hidden=!S; if(!S) return; el.textContent=S.t; el.className='src '+S.c; el.title=S.tip||''; }
function renderGoTiles(here,curF,altFt){
  const g=goTarget(), hide=()=>{ $('gCtafBox').hidden=$('gAreaBox').hidden=true; renderCtl(null,0,0,0,'gCtl'); }, S=goSrc(); srcChip($('gCtafSrc'),S); srcChip($('gAreaSrc'),S);
  if(!g||g.d<0.3){ hide(); return; }
  const dd=g.d<10?g.d.toFixed(1):Math.round(g.d), eta=st.gs>20? new Date(Date.now()+g.d/st.gs*3600e3) : null;
  // area/ATC over the Go to point at your altitude
  const t=terrainFt(GO.la,GO.lo), AS=airStack(GO.la,GO.lo,t!=null?t:0), b=AS.bands.find(q=>altFt>=q.L-50&&altFt<q.H)||AS.bands[AS.bands.length-1];
  const k=b?(b.k==='CTR'?b.ctrCls:b.k):null, gC=!b||k==='G'||k==='E'; let f=b&&b.f, who=b&&b.unit?unitShort(b.unit):'';
  const sp=!gC&&f? splitTwr(f,st.pos[0],st.pos[1],GO.la,GO.lo) : null; if(sp){ f=sp[2]; who=unitShort(sp[1]||b.unit)+' '+sp[4][0]; }
  const same= g.ad&&here&&g.ad===here && f===curF;
  if(same){ hide(); return; }   // already there: the top tiles say it
  $('gAreaLbl').textContent='→ '+(gC?'AREA':'ATC'+(k?' '+k:'')); $('gArea').textContent=f||'—'; { const ll=areaLL(AS,b); $('gAreaWho').textContent=who+(ll?(who?' · ':'')+ll:''); } $('gAreaNx').textContent=`over ${GO.c} at ${altFt>=0?Math.round(altFt/100)*100:0} ft`;
  $('gArea').style.color=gC?'':'var(--as-'+(k==='A'?'c':String(k).toLowerCase())+')';
  $('gAreaBox').hidden=false;
  if(g.ad){ const [d2,b2]=distBrg(st.pos[0],st.pos[1],g.ad.la,g.ad.lo); const r=ctafTile(g.ad,{a:g.ad,d:d2,b:b2},'g',eta);
    const ete=eta? (g.d/st.gs*60<90? Math.round(g.d/st.gs*60)+' min' : (g.d/st.gs).toFixed(1)+' h') : '';
    $('gCtafNx').textContent=(g.ad.i!==GO.c? `${GO.c} ${dd} NM · ${g.ad.i} ${g.dA.toFixed(1)} NM from it` : `${dd} NM`+(ete?' · '+ete:''))+(r.ts&&eta&&r.tp&&twrStatus(g.ad).on!==r.ts.on?(r.ts.on?' · TWR open at ETA':' · TWR closed at ETA'):'');   // tower hours at your ETA
    $('gCtafBox').hidden=false;
    if(g.ad!==here){ renderCtl(g.ad,r.tp,r.open,r.ts,'gCtl'); $('gCtl').dataset.ad=g.ad.i; const s0=$('gCtl').querySelector('small'); if(s0&&!s0.textContent.startsWith('→')) s0.textContent='→ '+s0.textContent; } else renderCtl(null,0,0,0,'gCtl'); }
  else if(NZ){ const q=nzAt(GO.la,GO.lo,altFt); $('gCtafLbl').textContent='→ '+q.lab; $('gCtaf').textContent=q.f||'—'; $('gCtafAd').textContent=q.who; $('gCtafNx').textContent=`${GO.c} ${dd} NM`; $('gCtafBox').hidden=false; renderCtl(null,0,0,0,'gCtl'); }
  else { $('gCtafLbl').textContent='→ CTAF'; $('gCtaf').textContent='—'; $('gCtafAd').textContent=''; $('gCtafNx').textContent=`${GO.c} ${dd} NM · no aerodrome within 10 NM`; $('gCtafBox').hidden=false; renderCtl(null,0,0,0,'gCtl'); }
  { const dup=$('gCtaf').textContent!=='—'&&$('gCtaf').textContent===$('gArea').textContent; if(dup) $('gAreaBox').hidden=true; $('gCtafBox').classList.toggle('solo',dup); }   // → TWR and → ATC on one frequency (Moorabbin's zone): one tile
}
function setGo(p){
  if(FP&&p&&p.k!=='FP'){ // GNSS-style direct-to
    const P_=FP.pts, near=(q)=>(p.c&&(q.c||q.n||'').toUpperCase()===String(p.c).toUpperCase()&&distBrg(q.la,q.lo,p.la,p.lo)[0]<2)||distBrg(q.la,q.lo,p.la,p.lo)[0]<0.1;
    let k=-1; for(let j=FP.i;j<P_.length;j++) if(near(P_[j])){ k=j; break; } if(k<0) k=P_.findIndex(near);
    if(k>=0){ fpPick(k); return; }   // a waypoint of the plan: fly the plan from there
    FP.dct={c:p.c,t:Date.now(),i:FP.i}; ls.set('fp',FP); }
  else if(FP&&!p&&FP.dct){ fpResume(); return; }   // clearing a direct-to goes back to the plan
  setGoRaw(p); }
function fpResume(){ if(!FP) return; FP.dct=null; FP.man=null; ls.set('fp',FP); fpGo(); }   // back to the plan's active waypoint; normal sequencing (incl. catch-up) takes it on from there
function setGoRaw(p){ GO=p?{k:p.k,c:p.c,n:p.n,la:p.la,lo:p.lo,t:p.t,f:p.f,ste:p.ste,adc:p.adc}:null; ls.set('goto',GO); $('goIn').value=GO?GO.c:''; $('goErr').hidden=true; render(); }
function renderGo(h,varE){
  $('goClr').hidden=!GO||!!(FP&&FP.dct); $('goResume').hidden=!(FP&&FP.dct); $('goRes').hidden=!GO||!st.pos;
  if(!GO||!st.pos) return;
  const [d,b]=distBrg(st.pos[0],st.pos[1],GO.la,GO.lo);
  $('goName').textContent=GO.c; $('goSub').textContent=ptDesc(GO);
  $('goDist').textContent=(d<10?d.toFixed(1):Math.round(d))+' NM'; $('goBrg').textContent=fmt3(b-varE)+'°M';
  $('goArrow').style.transform=`rotate(${h?b-h.deg:b}deg)`;
}

/* ---------- runways: list + mini aerodrome map ---------- */
const SURF={a:'sealed',b:'concrete',c:'gravel/grass'};
function rwLabel(a){ return (a.rw||[]).map(r=>r[0]+'/'+r[1]); }
function renderRunways(a,pick,h){
  const box=$('rwBox'); if(!a.rw||!a.rw.length){ box.hidden=true; return; } box.hidden=false;
  const cc=a.cct||{};
  const end=d=>{ const c=cc[d]; return c&&c[0]==='R' ? `<span class="rh" title="${esc(c[1])}">${d}&nbsp;RH</span>` : ''; };
  if(RWC.a!==a||RWC.cct!==a.cct){ RWC.a=a; RWC.cct=a.cct;   // the list only changes with the aerodrome: rewriting it every update cost a layout
  const sch=a.rw.some(r=>r[10]), appx=a.rw.some(r=>r[10]===2);
  $('rwList').innerHTML=a.rw.map(r=>{
    const rh=[end(r[0]),end(r[1])].filter(Boolean).join(' ');
    return `<div class="rw" title="${r[8]?r[8]+' m wide':''}"><b>${r[0]}/${r[1]}</b><span>${r[6]?r[6].toLocaleString('en-AU')+' m':''}${r[7]?' '+SURF[r[7]]:''}</span>${rh}</div>`;
  }).join('') + `<div class="rwnote">${NZ? chip('OurAirports')+' Runways are unofficial: check AIP NZ Vol 4 for lengths and surface. '+(Object.keys(cc).length||a.rh?chip('CAA NZ')+' RH = right-hand circuit (NZANR Part 93)'+(a.rh?', which also lists right-hand circuits for '+a.rh.map(d=>'RWY '+d).join(', ')+', not among the runways drawn here':'')+'. ':'No right-hand circuit is listed for this aerodrome (NZANR Part 93). ')+(sch?'Drawn from the designator heading (schematic). ':'')+'</div>' : `${chip(a.rw.every(r=>r[9]==='DAH')?'DAH':a.rw.some(r=>r[9]==='DAH')?'DAH':'ERSA')} ${a.rw.some(r=>r[9]==='DAH')?'Thresholds from DAH. ':''}${sch?(appx?'Drawn from the ERSA designator heading and length (schematic, position approximate). ':'Drawn from the ERSA bearing and length (schematic). '):''}${a.rw.some(r=>!r[6])?'ERSA gives no length for '+a.rw.filter(r=>!r[6]).map(r=>r[0]+'/'+r[1]).join(', ')+' (drawn 600 m). ':'Lengths and surface from ERSA. '}${Object.keys(cc).length?'RH = right-hand circuit per ERSA (tap for conditions); other circuits left-hand unless ERSA says otherwise.':'Circuits left-hand unless ERSA says otherwise.'}</div>`}`; }
  drawAdMap(a,pick,h);
}
// drawAdMap redraws only when what it shows changes (aerodrome, size, theme, track-up turn, where you are to the pixel, your heading,
// the distance text). Size comes from a ResizeObserver and colours are read once per theme: clientWidth and getComputedStyle
// right after the card's HTML was written forced a layout and a style pass every update.
const RWC={a:null, key:'', th:'', C:null, W:0, H:0, ro:null, last:null};
function drawAdMap(a,pick,h){
  const cv=$('adMap'); RWC.last=[a,pick,h];
  if(!RWC.ro&&window.ResizeObserver){ RWC.W=cv.clientWidth; RWC.H=cv.clientHeight;
    RWC.ro=new ResizeObserver(e=>{ const r=e[0].contentRect; if(r.width===RWC.W&&r.height===RWC.H) return; RWC.W=r.width; RWC.H=r.height; RWC.key=''; if(r.width&&RWC.last) drawAdMap(...RWC.last); }); RWC.ro.observe(cv); }
  const W=RWC.ro?RWC.W:cv.clientWidth, H=RWC.ro?RWC.H:cv.clientHeight; if(!W||!H) return;
  const dpr=window.devicePixelRatio||1;
  const theme=document.documentElement.getAttribute('data-theme')||'', dark=matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches;
  if(!RWC.C||RWC.th!==theme+dark){ RWC.th=theme+dark; RWC.C={ink:cssv('--ink'),dim:cssv('--dim'),acc:cssv('--accent'),fr:cssv('--freq'),bg:cssv('--panel'),rule:cssv('--rule')}; }
  const C=RWC.C;
  const la0=a.la, lo0=a.lo, cosl=Math.cos(la0*R);
  const rot = MAP.up==='trk'&&h ? h.deg : 0, cr=Math.cos(rot*R), sr=Math.sin(rot*R);   // track up: rotate the world by +rot so your heading points up
  // metres from ARP
  const xy=(la,lo)=>{ const x=(lo-lo0)*cosl*111320, y=(la-la0)*110540; return [x*cr-y*sr, x*sr+y*cr]; };
  const ends=a.rw.map(r=>[xy(r[2],r[3]),xy(r[4],r[5])]);
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for(const [p,q] of ends) for(const v of [p,q]){ x0=Math.min(x0,v[0]);x1=Math.max(x1,v[0]);y0=Math.min(y0,v[1]);y1=Math.max(y1,v[1]); }
  const mx=(x0+x1)/2, my=(y0+y1)/2, ext=Math.max(150,(x1-x0)/2/(W/H>1?W/H:1),(y1-y0)/2);
  const sc=(H/2-34)/ext, cx=W/2, cy=H/2, S=v=>[cx+(v[0]-mx)*sc, cy-(v[1]-my)*sc];
  { const m0=S(xy(st.pos[0],st.pos[1])), key=[a.i,W,H,dpr,RWC.th,rot.toFixed(1),Math.round(m0[0]),Math.round(m0[1]),h?Math.round(h.deg):'',pick.d<10?pick.d.toFixed(1):Math.round(pick.d)].join('|');
    if(key===RWC.key&&cv.width===Math.round(W*dpr)) return; RWC.key=key; }
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){ cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); }
  const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  const placed=[];
  // runways (labels drawn after all runways so they sit on top)
  const pend=[];
  a.rw.forEach((r,i)=>{ const [p,q]=ends[i].map(S);
    g.lineCap='butt'; g.strokeStyle=r[10]?C.dim:C.ink; g.lineWidth=Math.max(4,(r[8]||20)*sc*1.6);
    if(r[10]){ g.setLineDash([6,3]); } g.beginPath(); g.moveTo(p[0],p[1]); g.lineTo(q[0],q[1]); g.stroke(); g.setLineDash([]);
    // designators just beyond each end (label sits at the threshold you land on)
    const dx=q[0]-p[0], dy=q[1]-p[1], L=Math.hypot(dx,dy)||1, ux=dx/L, uy=dy/L;
    g.font='700 10px "IBM Plex Mono", monospace'; g.textAlign='center'; g.textBaseline='middle';
    const lab=(d,x,y,sx,sy)=>{ const rh=(a.cct||{})[d]&&(a.cct||{})[d][0]==='R'; const tw=g.measureText(d).width+4;
      for(let k=0;k<5;k++){ const bx=[x-tw/2,y-6,tw,12]; if(!placed.some(b=>!(bx[0]>b[0]+b[2]||bx[0]+bx[2]<b[0]||bx[1]>b[1]+b[3]||bx[1]+bx[3]<b[1]))){ placed.push(bx); break; } x+=sx*9; y+=sy*9; }
      x=Math.min(W-tw/2-2,Math.max(tw/2+2,x)); y=Math.min(H-16,Math.max(8,y));   // never off the canvas (track up turns the diagram)
      g.fillStyle=C.bg; g.globalAlpha=.85; g.fillRect(x-tw/2,y-6,tw,12); g.globalAlpha=1; g.fillStyle=rh?C.acc:C.ink; g.fillText(d,x,y); };
    pend.push(()=>{ lab(r[0],p[0]-ux*12,p[1]-uy*12,-ux,-uy); lab(r[1],q[0]+ux*12,q[1]+uy*12,ux,uy); });
  });
  pend.forEach(f=>f());
  g.textBaseline='alphabetic';
  // you: inside the diagram if close, otherwise an arrow on the edge pointing in from your side
  const me=xy(st.pos[0],st.pos[1]); let m=S(me); const inside=m[0]>8&&m[0]<W-8&&m[1]>8&&m[1]<H-8;
  if(!inside){ const ang=Math.atan2(-(m[1]-cy),m[0]-cx), c_=Math.cos(ang), s_=Math.sin(ang), r0=Math.min((W/2-10)/Math.max(1e-6,Math.abs(c_)),(H/2-10)/Math.max(1e-6,Math.abs(s_))); m=[cx+c_*r0, cy-s_*r0];
    g.fillStyle=C.dim; g.font='600 9px "IBM Plex Mono", monospace'; g.textAlign='center';
    g.fillText((pick.d<10?pick.d.toFixed(1):Math.round(pick.d))+' NM', m[0]-Math.cos(ang)*22, m[1]+Math.sin(ang)*22+3); }
  g.save(); g.translate(m[0],m[1]); g.rotate(((h?h.deg:0)-rot)*R);
  g.beginPath(); g.moveTo(0,-8); g.lineTo(5,6); g.lineTo(0,3); g.lineTo(-5,6); g.closePath(); g.fillStyle=C.fr; g.strokeStyle=C.bg; g.lineWidth=1.5; g.stroke(); g.fill(); g.restore();
  // north tick + scale
  g.save(); g.translate(W-11,12); g.rotate(-rot*R); g.fillStyle=C.dim; g.beginPath(); g.moveTo(0,-7); g.lineTo(3,-1); g.lineTo(-3,-1); g.closePath(); g.fill(); g.font='700 8px sans-serif'; g.textAlign='center'; g.fillText('N',0,7); g.restore();
  const bar=ext>1500?1000:500, bl=bar*sc; g.strokeStyle=C.dim; g.lineWidth=1.5; g.beginPath(); g.moveTo(6,H-7); g.lineTo(6+bl,H-7); g.stroke();
  g.fillStyle=C.dim; g.font='500 8.5px "IBM Plex Mono", monospace'; g.textAlign='left'; g.fillText(bar+' m',8+bl,H-4);
}

/* ---------- map ---------- */
// rcnz_mapRange is the map's range (NM). The Range circle was saved under the same name (true/false), so every zoom (a
// number) switched the circle on, and turning it off put the map back to 10 NM (Michael: "As I zoom out range turns
// itself back on"). The circle is rcnz_rangeRing now; a true/false left in rcnz_mapRange moves there.
{ const v=ls.get('mapRange',10); if(typeof v==='boolean'){ ls.set('rangeRing',v); ls.set('mapRange',10); } }
const MAP={elev:ls.get('mapElev',false), hide:new Set(ls.get('mapHide',[])), vor:ls.get('mapVor',false), range:(v=>typeof v==='number'&&v>0? v : 10)(ls.get('mapRange',10)), up:ls.get('mapUp','trk'), rotF:ls.get('mapRotF',0), cyF:ls.get('mapCyF',0.5), hold:null, rotNow:0, ctaf:ls.get('mapCtaf',false), ter:ls.get('mapTer',true), lead:ls.get('mapLead',true), log:ls.get('mapLog',false)};
const CTAF_NM=10;           // AIP: CTAF calls are made within 10 NM of the aerodrome
// CTAF frequency colours: no reds, oranges or magenta (0, 30, 345, then 320 were taken out, 11 Nov 2026, Michael: "Ctaf frequency colours red and
// orange need to be removed, they clash with danger and restricted zones"): R areas are red, D/Q orange (--as-r, --as-q)
const CTAF_HUES=[210,130,275,185,55,240,160,95];   // magenta (320) out too: too close to the R areas' red
let CTAF_OD=1;   // CTAF layer offscreen density cap (px per CSS px): 1 is ~5x faster than the screen's 2.6 on a phone, edges a little softer
let ctafPal=new Map();       // frequency -> palette slot, kept while the frequency stays in view
function ctafAssign(freqs){  // stable hash slot, bumped to a free slot so frequencies in view never share a colour
  const next=new Map(), used=new Set();
  for(const f of freqs){ if(f==='126.7') continue; if(ctafPal.has(f)&&!used.has(ctafPal.get(f))){ next.set(f,ctafPal.get(f)); used.add(ctafPal.get(f)); } }
  for(const f of freqs){ if(f==='126.7'||next.has(f)) continue;
    let k=Math.round(parseFloat(f)*1000/5)%CTAF_HUES.length; for(let i=0;i<CTAF_HUES.length&&used.has(k);i++) k=(k+1)%CTAF_HUES.length;
    next.set(f,k); used.add(k); }
  ctafPal=next;
}
function ctafColour(f){
  cssv('--ink'); let dark=CSSV.m.get(' dark'); if(dark===undefined){ dark=getComputedStyle(document.documentElement).colorScheme.includes('dark'); CSSV.m.set(' dark',dark); }
  if(f==='126.7') return dark?'hsl(210 12% 62%)':'hsl(210 12% 45%)';   // AIP default: neutral so specific CTAFs stand out
  const h=CTAF_HUES[ctafPal.get(f)??0];
  return `hsl(${h} ${dark?80:72}% ${dark?62:42}%)`;
}
let ctafOff=null, ctafOff2=null;
/* CTAF areas, painted onto g (CSS px, W×Hh) with the projection P: 10 NM round each aerodrome (and DAH broadcast areas),
   merged per frequency, one colour each. Selects aerodromes within reach (deg) of la,lo; od = offscreen px per CSS px.
   Returns at: [aerodrome, frequency, label] for the frequency labels, leg: [f, colour, shapes, tower only, box in g's px]. */
function ctafPaint(g,W,Hh,P,la,lo,reach,cosl,sc,od){
  const at=[], bbHit=bb=>!(bb[1]<la-reach||bb[0]>la+reach||bb[3]<lo-reach/cosl||bb[2]>lo+reach/cosl);
  const groups=new Map(); const add=(f,shape)=>{ if(!f) return; if(!groups.has(f)) groups.set(f,[]); groups.get(f).push(shape); };
  const rr=reach+CTAF_NM/60;
  const claim=new Map();
  const CTRS=ASP.filter(z=>z.k==='CTR'&&!(z.bb[1]<la-rr||z.bb[0]>la+rr||z.bb[3]<lo-rr/cosl||z.bb[2]>lo+rr/cosl));
  if(NZ) for(const z of ASP){ if(z.k!=='BA'||!z.f||!bbHit(z.bb)) continue; claim.set(z,{f:z.f,onlyTwr:false,zs:[z]}); }   /* NZ: the MBZ and CFZ areas themselves; no 10 NM circles */
  for(const ad of DATA.ap){
    if(ad.t==='H'&&!st.heli) continue; if(!st.all && ad.s!=='E' && ad.t!=='H') continue;
    if(Math.abs(ad.la-la)>rr||Math.abs(ad.lo-lo)>rr/cosl) continue;
    const ctr=CTRS.filter(z=>inAsp(z,ad.la,ad.lo)), tw=ad.x&&ad.x.find(q=>q[0]==='TWR');
    const ci=ctafInfo(ad), f=ci.f||(tw&&ctr.length?tw[2]:null), onlyTwr=!ci.f;   // a tower aerodrome with no CTAF (YMML, YMEN): its zone on the tower frequency
    if(!f) continue;
    const [x,y]=P(ad.la,ad.lo); at.push([ad,f,onlyTwr?'TWR '+f:f]);
    // a tower aerodrome's CTAF (or tower) area is its own control zone, not a 10 NM circle: the smallest zone round it
    // (Essendon's, not Melbourne's), with every piece of that name
    if(tw&&ctr.length){ const ar=z=>(z.bb[1]-z.bb[0])*(z.bb[3]-z.bb[2]), own=ctr.reduce((m,z)=>ar(z)<ar(m)?z:m);
      // two tower aerodromes in one zone (Essendon in Melbourne's): the zone goes to the one nearer its middle
      const d=Math.hypot(ad.la-(own.bb[0]+own.bb[1])/2,(ad.lo-(own.bb[2]+own.bb[3])/2)*cosl), c0=claim.get(own.n);
      if(!c0||d<c0.d) claim.set(own.n,{d,f,onlyTwr,zs:ctr.filter(z=>z.n===own.n)}); }
    else if(!NZ) add(f,{c:[x,y],f,inCtr:ctr.length>0});   // a strip inside a control zone (YAVE in Avalon's) doesn't cut its neighbours' circles
  }
  for(const {f,onlyTwr,zs} of claim.values()) for(const z of zs){ const pp=z.p.map(q=>P(q[0],q[1])); let A=0;
    for(let k=0;k<pp.length;k++){ const q=pp[k], r=pp[(k+1)%pp.length]; A+=q[0]*r[1]-r[0]*q[1]; }
    add(f,{p:pp,ctr:true,twr:onlyTwr,f,area:Math.abs(A)/2}); }
  // Options → split overlapping CTAF areas: where two aerodromes with different CTAFs are within 20 NM, the overlap of
  // their 10 NM circles is cut along the line halfway between them (each point goes to the nearer aerodrome)
  // a tower aerodrome's zone has priority: with the split on, the other frequencies' areas stop at its edge (and a zone
  // inside another one, Essendon in Melbourne's, wins over the bigger one)
  const split=ls.get('ctafSplit',true), zones=split? [...groups.values()].flat().filter(q=>q.ctr) : [];
  if(split){ const R0=CTAF_NM*sc, split127=ls.get('ctafSplit127',false), circ=[...groups.values()].flat().filter(q=>q.c&&(split127||q.f!=='126.7'));   // Options: 126.7 circles left out of the split unless ticked
    const cut=[];
    for(const sh of circ){ const others=circ.filter(o=>o.f!==sh.f&&!o.inCtr&&Math.hypot(o.c[0]-sh.c[0],o.c[1]-sh.c[1])<2*R0);
      if(!others.length) continue;
      let poly=[]; for(let k=0;k<72;k++){ const t=k/72*2*Math.PI; poly.push([sh.c[0]+R0*Math.cos(t),sh.c[1]+R0*Math.sin(t)]); }
      for(const o of others){ const nx=o.c[0]-sh.c[0], ny=o.c[1]-sh.c[1], mx=(o.c[0]+sh.c[0])/2, my=(o.c[1]+sh.c[1])/2, side=q=>(q[0]-mx)*nx+(q[1]-my)*ny;
        const out=[]; for(let k=0;k<poly.length;k++){ const A=poly[k], B=poly[(k+1)%poly.length], sa=side(A), sb=side(B);
          if(sa<=0) out.push(A); if((sa<=0)!==(sb<=0)){ const t=sa/(sa-sb); out.push([A[0]+(B[0]-A[0])*t, A[1]+(B[1]-A[1])*t]); } }
        poly=out; if(poly.length<3) break; }
      cut.push([sh,poly]); }
    for(const [sh,poly] of cut){ delete sh.c; sh.p=poly; } }   // after all the cuts: they need the other centres
  for(const x of ASP) if(x.k==='BA' && x.f && bbHit(x.bb)) add(x.f,{p:x.p.map(q=>P(q[0],q[1]))});
  ctafAssign([...groups.keys()]);
  // offscreen work is the cost here (two passes per group of touching shapes), at od px per CSS px (translucent areas don't
  // need the screen's full density). The offscreen canvases are sized to each group's box: drawing a canvas onto another and
  // then changing it makes Chrome copy the whole source first, so one picture-sized canvas cost a full copy per pass.
  if(!ctafOff) ctafOff=document.createElement('canvas'); const o=ctafOff.getContext('2d');
  if(!ctafOff2) ctafOff2=document.createElement('canvas'); const o2=ctafOff2.getContext('2d');
  const fit=()=>{ const w=Math.max(1,Math.ceil((BB[2]-BB[0])*od)), h=Math.max(1,Math.ceil((BB[3]-BB[1])*od)); for(const c of [ctafOff,ctafOff2]){ c.width=w; c.height=h; } };
  let BB=[0,0,W,Hh];   // the current frequency's box, CSS px
  const R_=CTAF_NM*sc, shapePath=(sh,c=o)=>{ c.beginPath(); if(sh.c) c.arc(sh.c[0],sh.c[1],R_,0,2*Math.PI); else { sh.p.forEach((q,i)=>i?c.lineTo(q[0],q[1]):c.moveTo(q[0],q[1])); c.closePath(); } };
  // draw one frequency's shapes into o: fill (union) or outline (union edge); other frequencies' tower zones cut it,
  // all of them for circles and broadcast areas, only the smaller (nested) ones for a zone
  const layer=(f,shapes,col,fill)=>{
    const put=(c,list,cut)=>{ c.setTransform(od,0,0,od,-BB[0]*od,-BB[1]*od); c.clearRect(BB[0],BB[1],BB[2]-BB[0],BB[3]-BB[1]); c.globalCompositeOperation='source-over';
      c.fillStyle=col; c.strokeStyle=col; c.lineWidth=2;
      for(const sh of list){ shapePath(sh,c); fill? c.fill() : c.stroke(); }
      c.globalCompositeOperation='destination-out';
      if(!fill) for(const sh of shapes){ shapePath(sh,c); c.fill(); }   // outline: keep only the edge of the union
      for(const z of cut){ shapePath(z,c); c.fill(); }
      c.globalCompositeOperation='source-over'; };
    const foreign=zones.filter(z=>z.f!==f), own=shapes.filter(q=>q.ctr&&foreign.length);
    put(o,shapes.filter(q=>!own.includes(q)),foreign);
    for(const sh of own){ put(o2,[sh],foreign.filter(z=>z.area<sh.area)); o.setTransform(1,0,0,1,0,0); o.drawImage(ctafOff2,0,0); }
  };
  const leg=[];
  for(const [f,shapes] of groups){
    const col=ctafColour(f), le=[f,col,shapes.length,shapes.some(q=>q.twr)&&!shapes.some(q=>!q.twr),null];
    // shapes that don't touch go in separate groups, each done in its own box: the 126.7 circles are spread over the whole
    // picture, and one box round all of them made every pass cover all of it (~3.5× the picture's area per frequency set)
    const box=sh=>{ if(sh.c) return [sh.c[0]-R_-3,sh.c[1]-R_-3,sh.c[0]+R_+3,sh.c[1]+R_+3]; let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9; for(const q of sh.p){ x0=Math.min(x0,q[0]); x1=Math.max(x1,q[0]); y0=Math.min(y0,q[1]); y1=Math.max(y1,q[1]); } return [x0-3,y0-3,x1+3,y1+3]; };
    let cl=shapes.map(sh=>({b:box(sh),s:[sh]}));
    for(let merged=true;merged;){ merged=false;
      for(let i=0;i<cl.length&&!merged;i++) for(let j=i+1;j<cl.length;j++){ const A=cl[i].b, B=cl[j].b;
        if(A[0]<B[2]&&B[0]<A[2]&&A[1]<B[3]&&B[1]<A[3]){ cl[i]={b:[Math.min(A[0],B[0]),Math.min(A[1],B[1]),Math.max(A[2],B[2]),Math.max(A[3],B[3])],s:cl[i].s.concat(cl[j].s)}; cl.splice(j,1); merged=true; break; } } }
    let all=null;
    for(const k of cl){ BB=[Math.max(0,Math.floor(k.b[0])),Math.max(0,Math.floor(k.b[1])),Math.min(W,Math.ceil(k.b[2])),Math.min(Hh,Math.ceil(k.b[3]))];
      if(BB[2]<=BB[0]||BB[3]<=BB[1]) continue;   // off the picture
      all= all? [Math.min(all[0],BB[0]),Math.min(all[1],BB[1]),Math.max(all[2],BB[2]),Math.max(all[3],BB[3])] : BB.slice();
      const bx=BB[0], by=BB[1], bw=BB[2]-BB[0], bh=BB[3]-BB[1]; fit();
      // union fill (drawn opaque, composited once with alpha so overlaps don't darken), then the union outline
      layer(f,k.s,col,true); g.globalAlpha= f==='126.7'?.10:.22; g.drawImage(ctafOff,0,0,bw*od,bh*od,bx,by,bw,bh); g.globalAlpha=1;
      layer(f,k.s,col,false); g.globalAlpha=.85; g.drawImage(ctafOff,0,0,bw*od,bh*od,bx,by,bw,bh); g.globalAlpha=1; }
    if(all){ le[4]=all; leg.push(le); }
  }
  return {at,leg}; }
/* The CTAF layer is the costly one (two offscreen passes per frequency, ~60–450 ms a frame at CPU x4), and it only changes
   with the view's scale, the settings and the data. So, like the charts and terrain, it's painted into a north-up cache
   canvas around the view (1.25× the screen diagonal) in the map's projection about the cache's own centre, and each redraw
   lays that on the map with drawCache. Rebuilt when the view leaves it, or the scale, size, theme, CTAF settings or data change. */
const CTC={cv:null, key:'', la0:0, lo0:0, sc0:0, S:0, dc:1, n:0, at:[], leg:[], data:null, asp:null};
function drawCtaf(g0,W,Hh,inv,P,sc,dpr){
  const S=Math.ceil(Math.hypot(W,Hh)*1.25);
  const key=[sc.toFixed(6),S,ls.get('ctafSplit',true),ls.get('ctafSplit127',false),!!st.heli,!!st.all,themeKey(),CTAF_OD,dpr].join('|');
  let [cF,cI]=projMake(CTC.la0,CTC.lo0);
  const toC=(la,lo)=>{ const [x,y]=cF(la,lo); return [CTC.S/2+x*CTC.sc0, CTC.S/2-y*CTC.sc0]; };
  const invC=(u,v)=>cI((u-CTC.S/2)/CTC.sc0,(CTC.S/2-v)/CTC.sc0);
  let ok= CTC.cv && CTC.key===key && CTC.data===DATA && CTC.asp===ASP;
  if(ok){ for(const [px,py] of [[0,0],[W,0],[0,Hh],[W,Hh]]){ const [u,v]=toC(...inv(px,py)); if(u<2||v<2||u>CTC.S-2||v>CTC.S-2){ ok=false; break; } } }
  if(!ok){ const [la0,lo0]=inv(W/2,Hh/2); Object.assign(CTC,{key,la0,lo0,sc0:sc,S,data:DATA,asp:ASP}); CTC.n++; [cF,cI]=projMake(la0,lo0);
    const dc=Math.min(dpr,CTAF_OD,4096/S), px=Math.ceil(S*dc); CTC.dc=dc;
    if(!CTC.cv) CTC.cv=document.createElement('canvas');
    if(CTC.cv.width!==px||CTC.cv.height!==px){ CTC.cv.width=px; CTC.cv.height=px; }
    const g=CTC.cv.getContext('2d'); g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,px,px); g.setTransform(dc,0,0,dc,0,0);
    const r=ctafPaint(g,S,S,toC,la0,lo0,S*0.71/sc/60,Math.cos(la0*R),sc,dc); CTC.at=r.at; CTC.leg=r.leg; }
  if(CTC.leg.length){ const e0=DCE.err, m0=DCE.mesh;   // DCE describes the chart underlay (tests, perf panel): leave it so
    drawCache(g0,CTC.cv,CTC.S,CTC.dc,(u,v)=>P(...invC(u,v)),(x,y)=>toC(...inv(x,y)),W,Hh,dpr); DCE.err=e0; DCE.mesh=m0; }
  // the legend: frequencies with an area on screen (the screen's box in the cache)
  let a=1e9,b=1e9,c=-1e9,d=-1e9; for(const [px,py] of [[0,0],[W,0],[0,Hh],[W,Hh]]){ const [u,v]=toC(...inv(px,py)); a=Math.min(a,u); b=Math.min(b,v); c=Math.max(c,u); d=Math.max(d,v); }
  const leg=CTC.leg.filter(q=>q[4][0]<c&&q[4][2]>a&&q[4][1]<d&&q[4][3]>b);
  leg.sort((x,y)=>(x[0]==='126.7')-(y[0]==='126.7')||y[2]-x[2]);
  $('ctafLeg').innerHTML=leg.length? leg.map(([f,c,n,t])=>`<span><i class="dotc" style="background:${c}"></i>${t?'TWR ':''}${f}</span>`).join('') : '<span>No CTAF aerodromes in view</span>';
  return CTC.at.map(([ad,f,lab])=>{ const [x,y]=P(ad.la,ad.lo); return [ad,x,y,f,lab]; }); }
// theme colours, read once per theme: getComputedStyle every draw (about 20 per frame) forced a style pass each time
const CSSV={k:null,m:new Map(),mq:window.matchMedia?matchMedia('(prefers-color-scheme: dark)'):null};
function themeKey(){ return (document.documentElement.getAttribute('data-theme')||'')+(CSSV.mq&&CSSV.mq.matches?'d':'l'); }
function cssv(n){ const k=themeKey(); if(k!==CSSV.k){ CSSV.k=k; CSSV.m.clear(); } let v=CSSV.m.get(n);
  if(v===undefined){ v=getComputedStyle(document.documentElement).getPropertyValue(n).trim(); CSSV.m.set(n,v); } return v; }
function clipRect(pts,W,H){ // Sutherland-Hodgman against [0,W]x[0,H]
  const edges=[[p=>p[0]>=0,(a,b)=>{const t=(0-a[0])/(b[0]-a[0]);return[0,a[1]+t*(b[1]-a[1])]}],
               [p=>p[0]<=W,(a,b)=>{const t=(W-a[0])/(b[0]-a[0]);return[W,a[1]+t*(b[1]-a[1])]}],
               [p=>p[1]>=0,(a,b)=>{const t=(0-a[1])/(b[1]-a[1]);return[a[0]+t*(b[0]-a[0]),0]}],
               [p=>p[1]<=H,(a,b)=>{const t=(H-a[1])/(b[1]-a[1]);return[a[0]+t*(b[0]-a[0]),H]}]];
  let out=pts;
  for(const [ins,isect] of edges){ const inp=out; out=[]; if(!inp.length) break;
    for(let i=0;i<inp.length;i++){ const cur=inp[i], prev=inp[(i+inp.length-1)%inp.length];
      if(ins(cur)){ if(!ins(prev)) out.push(isect(prev,cur)); out.push(cur); } else if(ins(prev)) out.push(isect(prev,cur)); } }
  return out;
}
function polyCentroid(p){ let A=0,x=0,y=0; for(let i=0,j=p.length-1;i<p.length;j=i++){ const f=p[j][0]*p[i][1]-p[i][0]*p[j][1]; A+=f; x+=(p[j][0]+p[i][0])*f; y+=(p[j][1]+p[i][1])*f; }
  A/=2; if(Math.abs(A)<1) return null; return [x/(6*A),y/(6*A),Math.abs(A)]; }
function inScreenPoly(x,y,p){ let c=false; for(let i=0,j=p.length-1;i<p.length;j=i++){ const a=p[i],b=p[j];
  if((a[1]>y)!==(b[1]>y) && x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]) c=!c; } return c; }
/* ---------- VTC/VNC underlay: imported on the device, rendered with pdf.js, stored in Cache Storage ---------- */
// Georeference per chart sheet panel: chart pt (u,v) = similarity( Lambert conformal conic(lat,lon) ), LCC on a sphere with
// standard parallels 36°S/39°S, origin 37.8°S 145°E. Fitted offline (tools/chartref.py) by matching the chart's printed
// controlled-airspace boundaries to the DAH: median misfit 0.5 pt (about 45 m on the VTC, 90 m on the VNC).
const CHART_SHEETS=[];
const AUS_MASK=null;   // 0.1° land grid of Australia (tools/ausmask.py), for the chart locator maps
const CH={on:ls.get('mapCharts',true), op:ls.get('chartOp',0.7), idx:[], site:[], local:[], imgs:new Map(), busy:false, need:0, have:0};
const CH_CACHE='radio-nz-charts', CH_TILE=512;
function lccFwd(la,lo){ const R_=6371008.8/1852, rad=Math.PI/180, p1=-36*rad, p2=-39*rad, p0=-37.8*rad, l0=145*rad;
  const n=Math.log(Math.cos(p1)/Math.cos(p2))/Math.log(Math.tan(Math.PI/4+p2/2)/Math.tan(Math.PI/4+p1/2)), F=Math.cos(p1)*Math.pow(Math.tan(Math.PI/4+p1/2),n)/n;
  const r0=R_*F/Math.pow(Math.tan(Math.PI/4+p0/2),n), r=R_*F/Math.pow(Math.tan(Math.PI/4+la*rad/2),n), th=n*(lo*rad-l0);
  return [r*Math.sin(th), r0-r*Math.cos(th)]; }
// a sheet's own Lambert conformal conic (charts.json "proj": lat1, lat2, lat0, lon0; chartref.py centres it on the sheet).
// Sheets without one use lccFwd above (Victoria). Must match tools/chartref.py LCC.
const LCCP=new Map();
function lccFwdP(pr,la,lo){ const k=pr.join(); let c=LCCP.get(k);
  if(!c){ const R_=6371008.8/1852, rad=Math.PI/180, p1=pr[0]*rad, p2=pr[1]*rad, p0=pr[2]*rad;
    const n=Math.log(Math.cos(p1)/Math.cos(p2))/Math.log(Math.tan(Math.PI/4+p2/2)/Math.tan(Math.PI/4+p1/2)), F=Math.cos(p1)*Math.pow(Math.tan(Math.PI/4+p1/2),n)/n;
    c={R_,rad,n,F,l0:pr[3]*rad,r0:R_*F/Math.pow(Math.tan(Math.PI/4+p0/2),n)}; LCCP.set(k,c); }
  const r=c.R_*c.F/Math.pow(Math.tan(Math.PI/4+la*c.rad/2),c.n), th=c.n*(lo*c.rad-c.l0); return [r*Math.sin(th), c.r0-r*Math.cos(th)]; }
for(const sh of CHART_SHEETS) if(sh.proj) for(const p of sh.panels) if(!p.proj) p.proj=sh.proj;   // a panel can carry its own (an inset at another place)
function chartPt(pan,la,lo){ const [x,y]=pan.proj? lccFwdP(pan.proj,la,lo) : lccFwd(la,lo);
  if(pan.aff){ const A=pan.aff; return [A[0]*x+A[1]*y+A[2], A[3]*x+A[4]*y+A[5]]; }   // graticule fit (the chart art is ~0.4% wider E-W)
  const [a,b,c,d]=pan.sim; return [a*x+b*y+c, -a*y+b*x+d]; }
function affine3(src,dst){ // canvas = [a c e; b d f]·[u v 1] from three point pairs
  const [[u1,v1],[u2,v2],[u3,v3]]=src, det=u1*(v2-v3)-v1*(u2-u3)+(u2*v3-u3*v2);
  const sol=k=>{ const [y1,y2,y3]=dst.map(p=>p[k]); return [ (y1*(v2-v3)-v1*(y2-y3)+(y2*v3-y3*v2))/det, (u1*(y2-y3)-y1*(u2-u3)+(u2*y3-u3*y2))/det, (u1*(v2*y3-v3*y2)-v1*(u2*y3-u3*y2)+y1*(u2*v3-u3*v2))/det ]; };
  const [a,c,e]=sol(0), [b,d,f]=sol(1); return [a,b,c,d,e,f]; }
// Charts come from the site (app/charts/, pre-rendered by tools/chartiles.py, downloaded and cached by default) or from a
// PDF imported on this device (stored the same way, and preferred for its sheet). Both live in Cache Storage CH_CACHE.
// Which site sheets to download (Options): on first run the sheets marked default in tools/charts.json are on (all, if none is marked); a sheet added to the site later
// starts off (so new regions don't download by themselves) and is marked new until the options are opened.
function chartSel(){ let sel=ls.get('chartSel',null), known=ls.get('chartKnown',null); const ids=CH.site.map(s=>s.sheet);
  if(!sel){ const d=CH.site.filter(s=>s.def).map(s=>s.sheet); sel= d.length? d : ids.slice(); known=ids.slice(); ls.set('chartSel',sel); ls.set('chartKnown',known); }   // first run: the sheets charts.json marks "default" (else all)
  CH.newSheets=ids.filter(i=>!(known||[]).includes(i)); return new Set(sel); }
function chartMerge(){ const sel=chartSel(); CH.idx=CH.site.filter(s=>sel.has(s.sheet)&&!CH.local.some(l=>l.sheet===s.sheet)).concat(CH.local); }
function optsRender(){
  const sel=chartSel(), loc=new Set(CH.local.map(l=>l.sheet));
  $('optsCharts').innerHTML= CH.site.length? CH.site.map(s=>`<label data-row="${esc(s.sheet)}"><input type="checkbox" data-sheet="${esc(s.sheet)}"${sel.has(s.sheet)?' checked':''}><button type="button" class="chgo" data-go="${esc(s.sheet)}" title="Show ${esc(s.name)} on the map" aria-label="Show ${esc(s.name)} on the map"><canvas class="chth" data-th="${esc(s.sheet)}" width="116" height="100" aria-hidden="true"></canvas></button>`+
      `<span><b>${esc(s.name)}</b>${CH.newSheets.includes(s.sheet)?'<span class="new">NEW</span>':''}<br><small class="mono">${esc(s.ed||'')}</small></span>`+
      `<span class="meta">${(s.bytes/1048576).toFixed(1)} MB${loc.has(s.sheet)?'<br>imported copy in use':''}</span></label>`).join('')
    : '<div class="vnote">No chart list yet: open the app once with signal.</div>';
  const mb=CH.site.filter(s=>sel.has(s.sheet)).reduce((a,s)=>a+s.bytes,0)/1048576;
  chThumbs(); chOvDraw(); chViewUI(); chFilter();
  $('optsNote').innerHTML=`Ticked charts download in the background with signal and are kept for offline use (${mb.toFixed(1)} MB). Unticking one removes its stored tiles.${CH.need?` Stored now: ${CH.have}/${CH.need} tiles.`:''} Charts you import yourself (Chart underlay under the map) are kept regardless.`; }
$('bOpts').onclick=()=>{ optsRender(); sttModelUI(); try{ srwUI(); }catch(e){} logsRender(); tilesOpts(); satUI(); gdPrep(); gdUI(); const d=$('optsDlg'); if(d.showModal) d.showModal(); else d.setAttribute('open',''); chThumbs(); chOvDraw();
  ls.set('chartKnown',CH.site.map(s=>s.sheet)); };   // seen: no longer new
$('optsClose').onclick=()=>$('optsDlg').close();
const OPT_ICO={map:'<path d="M12 21s-7-6.5-7-12a7 7 0 0114 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',tiles:'<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="4" width="8" height="7" rx="1"/><rect x="3" y="13" width="18" height="7" rx="1"/>',
  trf:'<path d="M12 3l2 7 7 3-7 2-2 6-2-6-7-2 7-3z"/>',say:'<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9a4 4 0 010 6"/>',radio:'<path d="M4 14v-2a8 8 0 0116 0v2"/><rect x="2" y="14" width="5" height="6" rx="1"/><rect x="17" y="14" width="5" height="6" rx="1"/>',
  chart:'<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z"/><path d="M9 4v14M15 6v14"/>',log:'<path d="M5 3h12a2 2 0 012 2v16H7a2 2 0 01-2-2z"/><path d="M9 8h6M9 12h6"/>',drive:'<path d="M8 4h8l6 10-4 6H6l-4-6z"/><path d="M2 14h20"/>',
  file:'<path d="M6 3h9l4 4v14H6z"/><path d="M12 10v7M9 14l3 3 3-3"/>'};
{ const nav=$('optsNav'), body=$('optsBody'), S=[...body.querySelectorAll('.osec')];
  nav.innerHTML=S.map(x=>`<button type="button" data-os="${x.id}" title="${x.dataset.nav}"><svg viewBox="0 0 24 24" aria-hidden="true">${OPT_ICO[x.dataset.ico]||''}</svg><span>${x.dataset.nav}</span></button>`).join('');
  // the section whose heading has passed the top of the list; at the bottom of the list (the last few sections are short and can't
  // reach the top) the one tapped in the rail, else the first heading in view
  let pick=null, pickTop=-1;
  const spy=()=>{ const bt=body.getBoundingClientRect().top, top=bt+24; let cur=S[0]; for(const x of S) if(x.getBoundingClientRect().top<=top) cur=x;
    if(body.scrollTop+body.clientHeight>=body.scrollHeight-2){ if(pick&&Math.abs(body.scrollTop-pickTop)<2) cur=pick; else { const v=S.find(x=>x.getBoundingClientRect().top>=bt-2); if(v) cur=v; } }
    for(const b of nav.children) b.classList.toggle('on',b.dataset.os===cur.id); };
  nav.addEventListener('click',e=>{ const b=e.target.closest('[data-os]'); if(!b) return; const x=$(b.dataset.os); body.scrollTop+=x.getBoundingClientRect().top-body.getBoundingClientRect().top; pick=x; pickTop=body.scrollTop; spy(); });
  body.addEventListener('scroll',()=>requestAnimationFrame(spy),{passive:true}); $('optsDlg').addEventListener('toggle',()=>requestAnimationFrame(spy)); window.optsSpy=spy; }
// More → Logbook: Options opened at the logbook (totals, legs, CSV export)
$('bLog').onclick=async()=>{ $('bOpts').onclick(); await logsRender(); const l=$('optsLogsLbl'); l.scrollIntoView({block:'start'}); l.classList.add('fqflash'); setTimeout(()=>l.classList.remove('fqflash'),1600); };
// flights stored in IndexedDB: fixes split where there's a gap of more than 30 min, newest first, each downloadable as GPX
function logRead(from,to){ return new Promise(ok=>{ if(!LOGDB.db) return ok([]); const out=[];
  const q=LOGDB.db.transaction('log').objectStore('log').index('t').openCursor(IDBKeyRange.bound(from,to));
  q.onsuccess=e=>{ const c=e.target.result; if(c){ out.push(c.value.r); c.continue(); } else ok(out); }; q.onerror=()=>ok(out); }); }
// auto flight times: take-off = first fix of a run at 20 kt GS or more; landing = the start of a stop (GS under 5 kt) that lasts
// 3 min or more, or the last fix. A helicopter hovering for 3 min reads as a landing; times are only as good as the 5 s fixes.
function logLegs(rows){ const fx=rows.filter(r=>r[1]!=='ev'&&r[4]!=null), legs=[]; let i=0;
  const place=(la,lo)=>{ let best=null; for(const a of DATA.ap){ if(Math.abs(a.la-la)>0.1) continue; const d=distBrg(la,lo,a.la,a.lo)[0]; if(d<=(a.t==='H'?1:3)&&(!best||d<best.d)) best={a,d}; }
    return best? best.a.i : `${Math.abs(la).toFixed(2)}${la<0?'S':'N'} ${lo.toFixed(2)}E`; };
  while(i<fx.length){ while(i<fx.length&&fx[i][4]<20) i++; if(i>=fx.length) break;
    const s=i>0&&fx[i][0]-fx[i-1][0]<60e3? i-1 : i; let j=i, end=-1;
    for(;j<fx.length;j++){ if(j>s&&fx[j][0]-fx[j-1][0]>10*60e3){ end=j-1; break; }   // a gap in the log: the flight ends at the last fix before it
      if(fx[j][4]<5){ let k=j; while(k+1<fx.length&&fx[k+1][4]<20&&fx[k+1][0]-fx[k][0]<10*60e3) k++; if(fx[k][0]-fx[j][0]>=3*60e3||k===fx.length-1){ end=j; break; } j=k; } }
    if(end<0) end=fx.length-1;
    let nm=0, hi=null; for(let k=s+1;k<=end;k++) nm+=distBrg(fx[k-1][1],fx[k-1][2],fx[k][1],fx[k][2])[0]; for(let k=s;k<=end;k++) if(fx[k][3]!=null) hi=Math.max(hi??-1e9,fx[k][3]);
    const off=fx[s][0], on=fx[end][0];
    if(on-off>=60e3&&nm>=0.3) legs.push({from:place(fx[s][1],fx[s][2]),to:place(fx[end][1],fx[end][2]),off,on,nm,hi,la:fx[s][1],lo:fx[s][2]});
    i=end+1; }
  return legs; }
const hmm=ms=>{ const m=Math.round(ms/60e3); return Math.floor(m/60)+':'+String(m%60).padStart(2,'0'); };
function logCsv(legs){ const z=t=>new Date(t).toISOString().slice(11,16), lc=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false});
  const dt=t=>{ const d=new Date(t); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
  const reg=($('cSign')&&$('cSign').value||'').toUpperCase(), typ=$('cType')&&$('cType').value||'';
  return 'Date (local),Aircraft,Type,From,To,Off UTC,On UTC,Off local,On local,Airborne h:mm,Airborne hrs,Day hrs,Night hrs,Landings,Distance NM,Max alt ft\n'+
    legs.map(l=>[dt(l.off),l.ac||reg,l.ty||typ,l.from,l.to,z(l.off),z(l.on),lc(l.off),lc(l.on),hmm(l.on-l.off),((l.on-l.off)/3600e3).toFixed(1),((l.on-l.off)/3600e3-(l.night||0)/60).toFixed(1),((l.night||0)/60).toFixed(1),l.ldg!=null?l.ldg:1,(+l.nm||0).toFixed(1),l.hi!=null?Math.round(l.hi):''].map(v=>/[",\n]/.test(v)?'"'+String(v).replace(/"/g,'""')+'"':v).join(',')).join('\n')+'\n'; }
// the logged flights (newest first: rows, legs with your edits) and every kept leg; a gap of 30 min starts a new flight
async function logFlights(from){ const all=await logRead(from||Date.now()-LOG_KEEP,Date.now()+1), fl=[];
  for(const r of all){ if(r[1]==='ev'){ if(fl.length) fl[fl.length-1].rows.push(r); continue; }
    const f=fl[fl.length-1]; if(!f||r[0]-f.t1>30*60e3) fl.push({t0:r[0],t1:r[0],n:0,rows:[]}); const g=fl[fl.length-1]; g.t1=r[0]; g.n++; g.rows.push(r); }
  const L=fl.filter(f=>f.n>=6).reverse(); for(const f of L){ f.raw=logLegs(f.rows); f.legs=legsEdited(f.raw); logbookStore(f.legs,f.raw); }
  return {L, legs:L.flatMap(f=>f.legs).filter(l=>!l.del).sort((x,y)=>x.off-y.off)}; }
async function logsRender(){ const el=$('optsLogs');
  if(!LOGDB.db){ el.innerHTML='<div class="vnote">'+(LOGDB.ok?'Loading…':'This browser can\'t store the log (no IndexedDB).')+'</div>'; return; }
  const fmt=t=>new Date(t).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}), tm=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'});
  const {L, legs:all_}=await logFlights(), tl=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'});
  const T=logTotals(), BK=logbookLegs(), totRow=`<div class="logtot">${T.map(t=>`<span><b>${t.d} days</b> ${hmm(t.ms)} · ${t.n} leg${t.n===1?'':'s'} · ${t.ldg} ldg${t.night?' · night '+hmm(t.night*60e3):''}</span>`).join('')}</div>`;
  const legRow=(l,fi,li)=>`<div class="lg${l.del?' del':''}" data-f="${fi}" data-l="${li}"><b>${esc(l.from)} → ${esc(l.to)}</b> · off ${tl(l.off)} · on ${tl(l.on)} · <b>${hmm(l.on-l.off)}</b>${l.night?' (night '+hmm(l.night*60e3)+')':''} · ${l.ldg} ldg · ${Math.round(l.nm)} NM${l.hi!=null?' · max '+Math.round(l.hi).toLocaleString('en-AU')+' ft':''}${l.merged?' · merged':''} <button class="btn meta" data-ed="${fi}:${li}">Edit</button></div>`;
  el.innerHTML= L.length? (all_.length?`<label style="cursor:default;flex-wrap:wrap"><span><b>Logbook</b><br><small>${all_.length} leg${all_.length>1?'s':''} · ${hmm(all_.reduce((a,l)=>a+l.on-l.off,0))} airborne (last 90 days, from GPS)${BK.length>all_.length?` · CSV: all ${BK.length} legs since ${new Date(BK[0].off).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'})}`:''}</small></span><button class="btn meta" data-csv="all" style="margin-left:auto">CSV</button>${totRow}</label>`:'')+
      L.map((f,i)=>`<label style="cursor:default;flex-wrap:wrap"><span><b>${fmt(f.t0)}–${tm(f.t1)}</b><br><small>${Math.round((f.t1-f.t0)/60e3)} min · ${f.n} fixes</small></span><span style="margin-left:auto;display:flex;gap:6px">${f.legs.length?`<button class="btn meta" data-csv="${i}">CSV</button>`:''}<button class="btn meta" data-rp="${i}" title="Replay this flight through the app">▶</button><button class="btn meta" data-log="${i}">GPX</button></span>`+
        (f.legs.length?`<div class="legs">${f.legs.map((l,j)=>legRow(l,i,j)).join('')}</div>`:'')+`</label>`).join('')
    : BK.length? `<label style="cursor:default;flex-wrap:wrap"><span><b>Logbook</b><br><small>No flights in the last 90 days · CSV: all ${BK.length} leg${BK.length>1?'s':''} since ${new Date(BK[0].off).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'})}</small></span><button class="btn meta" data-csv="all" style="margin-left:auto">CSV</button>${totRow}</label>`
    : '<div class="vnote">No flights logged yet.</div>';
  el.onclick=e=>{ const c=e.target.closest('[data-csv]'); if(c){ const lg=c.dataset.csv==='all'? BK : L[+c.dataset.csv].legs.filter(l=>!l.del), t0=lg[0].off;   // all = every leg ever logged
      dlFile('radio-calls-logbook-'+(c.dataset.csv==='all'?'all-':'')+new Date(t0).toISOString().slice(0,10)+'.csv',logCsv(lg),'text/csv'); return; }
    const rp=e.target.closest('[data-rp]'); if(rp){ const f=L[+rp.dataset.rp]; txLogRead(f.t0-60e3,f.t1+60e3).then(tx=>{ rpLoad(f.rows.filter(r=>r[1]!=='ev').map(r=>({t:r[0],la:r[1],lo:r[2],alt:r[3],gs:r[4],trk:r[5]})),fmt(f.t0),tx); $('optsDlg').close(); fsShow($('simBox')); }); return; }
    const ed=e.target.closest('[data-ed]'); if(ed){ const [fi,li]=ed.dataset.ed.split(':').map(Number); logEdit(L[fi],li,ed.closest('.lg')); return; }
    const b=e.target.closest('[data-log]'); if(!b) return; const f=L[+b.dataset.log];
    Promise.all([trLogRead(f.t0-60e3,f.t1+60e3),txLogRead(f.t0-60e3,f.t1+60e3)]).then(([tr,tx])=>{
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([fpLogGpx(f.rows,fmt(f.t0),tr,tx)],{type:'application/gpx+xml'}));
    a.download='radio-calls-log-'+new Date(f.t0).toISOString().slice(0,16).replace(/:/g,'').replace('T','-')+'.gpx'; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },1000); }); }; }
function logEdit(f,li,row){ const l=f.legs[li], k=l.key, e=LOGED[k]||{}, idxRaw=f.raw.findIndex(r=>String(r.off)===k), next=f.raw[idxRaw+1];
  row.insertAdjacentHTML('afterend',`<div class="lgedit"><label>From <input data-k="from" value="${esc(l.from)}"></label><label>To <input data-k="to" value="${esc(l.to)}"></label><label>Landings <input data-k="ldg" type="number" min="0" value="${l.ldg}" style="width:60px"></label>
    <span class="ctl">${next?'<button class="btn meta" data-a="merge">Merge with next leg</button>':''}${l.merged?'<button class="btn meta" data-a="unmerge">Split again</button>':''}<button class="btn meta" data-a="del">${l.del?'Restore':'Not a flight'}</button><button class="btn meta" data-a="save">Save</button></span></div>`);
  const box=row.nextElementSibling;
  box.addEventListener('click',ev=>{ const a=ev.target.closest('[data-a]'); if(!a) return; ev.preventDefault(); const E=LOGED[k]=LOGED[k]||{};
    if(a.dataset.a==='save'){ for(const i of box.querySelectorAll('[data-k]')){ const v=i.value.trim(); if(i.dataset.k==='ldg') E.ldg=Math.max(0,parseInt(v)||0); else if(v) E[i.dataset.k]=v.toUpperCase(); } }
    if(a.dataset.a==='merge'&&next){ (LOGED[String(next.off)]=LOGED[String(next.off)]||{}).merge=true; }
    if(a.dataset.a==='unmerge'){ for(const r of f.raw) if(r.off>l.off&&r.off<=l.on&&LOGED[String(r.off)]) delete LOGED[String(r.off)].merge; }
    if(a.dataset.a==='del') E.del=!E.del;
    ls.set('logEd',LOGED); logsRender(); }); }
// top bar tiles on/off (Options): rcnz_tilesOff = keys of hidden tiles. On a wide screen the top row's grid columns and the
// frequency rows' spans are recomputed so the remaining tiles fill the width; at 370 px or less the CSS layout flows as is
const TILES=[['gps','GPS',['gpsTile']],['trk','TRK / HDG',['sHdgBox']],['gs','GS (and last light)',['sGsBox']],['plan','PLAN',['sPlanBox']],['alt','ALT / AGL',['sAltBox']],
  ['cls','CLASS',['sClsBox']],['lims','CAP / LL',['sLimBox']],['ctaf','CTAF / TWR',['sCtafBox']],['area','AREA / ATC',['sAreaBox']],['go','Go to tiles (→)',['gCtafBox','gAreaBox','gCtl']],
  ['ctl','Controlled aerodrome row',['sCtl']],['insua','IN alert (R/D area)',['sInSua']],['nxcls','NEXT CLASS alert',['sNxCls']],['clr','Clearance notes row',['sClr']],['inbound','Inbound call reminder',['sInbound']],['clrreq','Clearance call reminder',['sClrReq']],...(NZ?[['mbz','MBZ row',['sMbz']]]:[]),['wires','WIRES alert',['sWires']],['ahead','LSALT ahead row',['sAhead']],['last','LAST LIGHT row',['sLastRow']],['fuel','FUEL timer row',['sFuel']],['sar','SARTIME row',['sSar']],['chk','Checklist reminder',['sChk']],['stt','Radio transcript row',['sStt']],['traffic','TRAFFIC alert',['sTraffic']],
  ['nhdg','HDG: compass heading',['nHdg']],['nto','→HDG: heading to steer to the next point',['nTo']],['ntot','TOT: time over target',['nTot']],['tapea','Heading tape (A, Options → Map)',['sTapeA']]];
// two sets (Michael: "2 tick boxes ... one for phone mode one for tablet mode"): rcnz_tilesOff for the phone (and a tablet held
// upright), rcnz_tilesOffTab for the tablet in landscape (FS_TAB); the tablet's starts as a copy of the phone's
const tilesKey=()=>typeof FS_TAB!=='undefined'&&FS_TAB? 'tilesOffTab' : 'tilesOff';
const tilesOffFor=m=>new Set(m==='tab'? (ls.get('tilesOffTab',null)??ls.get('tilesOff',[])) : ls.get('tilesOff',[]));
const tilesOffNow=()=>{ const off=tilesOffFor(tilesKey()==='tilesOffTab'?'tab':'phone');
  try{ if(hdgOn('A')||hdgOn('D')) off.add('trk'); }catch(e){}   // a heading tape shows your track: no TRK tile (Michael: "hide TRK when the tape is on"); at start-up HDGO doesn't exist yet
  return off; };
/* ---------- compact top bar (8 Dec 2026, Michael chose mock-up 1D: "make the bar follow the colour theme. Also the tiles shown need to be
   selectable" -> "Full screen"). Phone full-screen map only (not the tablet column, not the classic page): body.cbar hides the floating
   tile columns and the tape; #cbar shows the heading tape (when one is on in Options → Map) and two rows of cells chosen in Options:
   instruments (default GS, TRK, ALT, LSALT, CLASS) and frequencies (default CTAF, AREA). Each cell reads its value from the tile it
   stands for (they keep updating while hidden), so nothing is worked out twice; a tap on a cell is a tap on that tile. Alerts sit
   under the bar. CB = rcnz_cbar {on, i:[keys], f:[keys]}. */
const CB_CELLS={
  gps:{r:'i',l:'GPS',box:'gpsTile',v:()=>{ const d=$('gpsDot'), c=d.className; return {v:'●',i:$('gpsAge').textContent||$('sAcc').textContent, cls:/bad/.test(c)?'warn':/warn/.test(c)?'amber':''}; }},
  gs:{r:'i',l:'GS',box:'sGsBox',v:()=>({v:$('sGs').textContent,i:$('sGsW').textContent})},
  trk:{r:'i',l:'TRK °M',box:'sHdgBox',v:()=>({v:$('sHdg').textContent.replace('°',''),i:''})},
  plan:{r:'i',l:()=>$('sPlanLbl').textContent||'PLAN',box:'sPlanBox',v:()=>({v:$('sPlan').textContent,i:[$('sPlanTo').textContent,$('sPlanTurn').textContent].filter(Boolean).join(' ')})},
  alt:{r:'i',l:'ALT',box:'sAltBox',v:()=>({v:$('sAlt').textContent,i:$('sAgl').textContent})},
  lsalt:{r:'i',l:'LSALT',box:'sAhead',v:()=>{ const e=$('sAhead'), t=e.textContent.replace(/\s+/g,' '), m=/LSALT\s*([\d,]+)/.exec(t); return {v:m?m[1]:'—',i:'',cls:/\bwarn\b/.test(e.className)?'warn':/\bamber\b/.test(e.className)?'amber':''}; }},
  cls:{r:'i',l:'CLASS',box:'sClsBox',v:()=>({v:$('sCls').textContent,i:$('sClsP').textContent,col:$('sCls').style.color})},
  lims:{r:'i',l:'CAP / LL',box:'sLimBox',v:()=>({v:$('sCap').textContent,i:'LL '+$('sLL').textContent})},
  hdg:{r:'i',l:'HDG °M',box:'nHdg',v:()=>({v:$('nHdgV').textContent,i:$('nHdgS').textContent})},
  to:{r:'i',l:'→HDG °M',box:'nTo',v:()=>({v:$('nToV').textContent,i:$('nToS').textContent})},
  tot:{r:'i',l:'TOT',box:'nTot',v:()=>({v:$('nTotV').textContent,i:$('nTotS').textContent})},
  wind:{r:'i',l:'WIND',box:'sGsBox',v:()=>({v:($('sWind').textContent||'—').replace(/^W\/V\s*/,''),i:''})},
  last:{r:'i',l:'LAST LIGHT',box:'sGsBox',v:()=>({v:$('sLast').textContent||'—',i:''})},
  ctaf:{r:'f',l:()=>$('sCtafLbl').textContent+' · '+$('sCtafAd').textContent,box:'sCtafBox',v:()=>({v:$('sCtaf').textContent,i:$('sCtafNx').textContent||$('sCtafCn').textContent})},
  area:{r:'f',l:()=>$('sAreaLbl').textContent+' · '+$('sAreaWho').textContent,box:'sAreaBox',hid:()=>$('sAreaBox').classList.contains('dup'),v:()=>({v:$('sArea').textContent,i:$('sAreaNx').textContent})},
  gctaf:{r:'f',l:()=>'→ '+$('gCtafLbl').textContent.replace(/^→\s*/,'')+' · '+$('gCtafAd').textContent,box:'gCtafBox',hid:()=>$('gCtafBox').hidden,v:()=>({v:$('gCtaf').textContent,i:$('gCtafNx').textContent})},
  garea:{r:'f',l:()=>'→ '+$('gAreaLbl').textContent.replace(/^→\s*/,'')+' · '+$('gAreaWho').textContent,box:'gAreaBox',hid:()=>$('gAreaBox').hidden||$('gAreaBox').classList.contains('dup'),v:()=>({v:$('gArea').textContent,i:$('gAreaNx').textContent})},
  ctl:{r:'f',l:'ATIS / TWR / GND',box:'sCtl',hid:()=>$('sCtl').hidden,v:()=>({v:'',i:$('sCtl').innerText.replace(/\s+/g,' ')})} };
const CB_NAME={gps:'GPS status',gs:'GS (with head/tail wind)',trk:'TRK',plan:'PLAN (bearing to the active point)',alt:'ALT (with AGL)',lsalt:'LSALT ahead',cls:'CLASS',lims:'CAP / LL',hdg:'HDG (compass)',to:'→HDG (heading to steer)',tot:'TOT (time over target)',wind:'Wind (GPS estimate)',last:'Last light',
  ctaf:'CTAF / TWR (with next)',area:'AREA / ATC (with next)',gctaf:'→ CTAF / TWR at your Go to',garea:'→ AREA / ATC at your Go to',ctl:'ATIS / TWR / GND row'};
const CB=Object.assign({on:true,i:['gs','trk','alt','lsalt','cls'],f:['ctaf','area']},ls.get('cbar',{}));
function cbActive(){ return CB.on&&document.body.classList.contains('fsm')&&!document.body.classList.contains('fsm-tab'); }
function cbApply(){ const on=cbActive(); document.body.classList.toggle('cbar',on); $('cbar').hidden=!on; CB.key=''; if(on) cbUpdate(); try{ fsHudPos(); }catch(e){} }
function cbUpdate(){ document.body.classList.toggle('cb-lsalt',cbActive()&&CB.i.includes('lsalt')); if(!cbActive()) return;   // with an LSALT cell, the LSALT row under the bar would repeat it
  const key=CB.i.join()+'|'+CB.f.join(); if(CB.key!==key){ CB.key=key;   // build the cells once per selection; values are written in place below
    for(const [id,list] of [['cbI',CB.i],['cbF',CB.f]]) $(id).innerHTML=list.filter(k=>CB_CELLS[k]).map(k=>`<button type="button" class="cbc" data-cb="${k}"><small></small><b></b><i></i></button>`).join(''); }
  for(const id of ['cbI','cbF']){ let n=0;
    for(const el of $(id).children){ const c=CB_CELLS[el.dataset.cb], hid=c.hid? !!c.hid() : false; el.classList.toggle('hid',hid); if(hid) continue; n++;
      const V=c.v()||{}, L=typeof c.l==='function'? c.l() : c.l, set=(e,t)=>{ if(e.textContent!==t) e.textContent=t; };
      set(el.children[0],L||''); set(el.children[1],V.v==null?'—':String(V.v).trim()||(id==='cbF'?'':'—')); set(el.children[2],(V.i||'').trim());
      el.children[1].style.color=V.col||''; el.classList.toggle('warn',V.cls==='warn'); el.classList.toggle('amber',V.cls==='amber'); }
    $(id).style.setProperty('--n', id==='cbI'? Math.min(5,Math.max(1,n)) : Math.min(2,Math.max(1,n))); }
  // the heading tape in the bar's top row when one is on (Options → Map → Heading display)
  let tape=false; try{ tape=hdgOn('A')||hdgOn('D'); }catch(e){}
  $('cbTapeRow').hidden=!tape; if(tape){ try{ hdgTape1($('cbTape'),$('cbTapeS'),variation(st.pos[0],st.pos[1])); }catch(e){} } }
// a tap on a cell is a tap on its tile (the tile-zoom tap is skipped: the tile is hidden)
$('cbar').addEventListener('click',e=>{ const b=e.target.closest('[data-cb]'); if(!b) return; const t=$(CB_CELLS[b.dataset.cb].box); if(!t) return;
  const z=TZ.on; TZ.on=false; try{ t.click(); } finally{ TZ.on=z; } });
// Options: on/off, and the cells: tick, and move up / down within their row
function cbOpts(){ const row=(r,title)=>{ const sel=CB[r], rest=Object.keys(CB_CELLS).filter(k=>CB_CELLS[k].r===r&&!sel.includes(k));
    return `<div class="cb-h">${title}</div>`+[...sel,...rest].map(k=>{ const on=sel.includes(k), i=sel.indexOf(k);
      return `<div class="cb-o"><input type="checkbox" data-cbk="${k}" data-r="${r}"${on?' checked':''}><span>${CB_NAME[k]}</span>${on?`<button class="btn" type="button" data-cbm="${k}" data-d="-1" data-r="${r}"${i===0?' disabled':''} aria-label="Move up">▲</button><button class="btn" type="button" data-cbm="${k}" data-d="1" data-r="${r}"${i===sel.length-1?' disabled':''} aria-label="Move down">▼</button>`:''}</div>`; }).join(''); };
  $('cbOn').checked=CB.on; $('cbOpts').innerHTML=row('i','Instrument row (up to 5 a row)')+row('f','Frequency row (up to 2 a row)'); }
function cbSave(){ ls.set('cbar',{on:CB.on,i:CB.i,f:CB.f}); cbOpts(); cbApply(); }
$('cbOn').addEventListener('change',()=>{ CB.on=$('cbOn').checked; cbSave(); });
$('cbOpts').addEventListener('change',e=>{ const c=e.target.closest('[data-cbk]'); if(!c) return; const r=c.dataset.r, k=c.dataset.cbk;
  CB[r]= c.checked? [...CB[r].filter(x=>x!==k),k] : CB[r].filter(x=>x!==k); cbSave(); });
$('cbOpts').addEventListener('click',e=>{ const b=e.target.closest('[data-cbm]'); if(!b) return; const r=b.dataset.r, L=CB[r], i=L.indexOf(b.dataset.cbm), j=i+ +b.dataset.d;
  if(i<0||j<0||j>=L.length) return; [L[i],L[j]]=[L[j],L[i]]; cbSave(); });
cbOpts(); document.body.appendChild($('cbar')); cbApply();   // page level, above the floating tiles and the sheet (inside #mapSec it would sit under them)
function tilesLayout(){ const off=tilesOffNow(); navRowOff();
  for(const [k,,ids] of TILES) for(const id of ids){ const e=$(id); if(e) e.classList.toggle('off',off.has(k)); }
  const sb=document.querySelector('.status'), narrow=matchMedia('(max-width:370px)').matches, fqIds=['sCtafBox','sAreaBox','gCtafBox','gAreaBox'];
  sb.style.gridAutoFlow= off.size? 'row dense' : '';   // fill the holes hidden tiles leave (narrow layout spans)
  if(narrow||!off.size){ sb.style.gridTemplateColumns=''; for(const id of fqIds) $(id).style.gridColumn=''; return; }
  let n=0; for(const [k,sp] of [['trk',2],['gs',2],['plan',2],['alt',2],['cls',2],['lims',3]]) if(!off.has(k)) n+=sp;
  const gps=!off.has('gps'), T=Math.max(2,n+(gps?1:0)), cols=n? (gps?'30px ':'')+`repeat(${n},minmax(0,1fr))` : `repeat(${T},minmax(0,1fr))`;
  sb.style.gridTemplateColumns=cols; const half=Math.max(1,Math.round(T/2));
  const pair=(a,b,on)=>{ if(on.a&&on.b){ $(a).style.gridColumn=`1/span ${half}`; $(b).style.gridColumn=`${half+1}/-1`; } else { $(a).style.gridColumn='1/-1'; $(b).style.gridColumn='1/-1'; } };
  pair('sCtafBox','sAreaBox',{a:!off.has('ctaf'),b:!off.has('area')}); pair('gCtafBox','gAreaBox',{a:true,b:true}); }
function navRowOff(){ const off=tilesOffNow(); let A=false, D=false; try{ A=hdgOn('A'); D=hdgOn('D'); }catch(e){}   // at start-up the heading settings don't exist yet
  $('sNav').classList.toggle('off',!D&&(A||['nhdg','nto'].every(k=>off.has(k)))&&off.has('ntot')); }
// small examples beside each tick box (fixed sample values, the tiles' own classes, shrunk with zoom)
const TILE_EX={gps:()=>`<div class="st gps"><span class="dot ok">${$('gpsDot').innerHTML}</span></div>`,
  trk:`<div class="st t"><small>TRK °M</small><b>275</b></div>`, gs:`<div class="st t"><small>GS kt</small><b>95</b><small class="agl">last 0920Z</small></div>`,
  plan:`<div class="st t plan"><small>PLAN</small><b style="color:var(--wp)">312</b><small class="turn">CARR</small><small class="turn">R 12°</small></div>`,
  alt:`<div class="st t"><small>ALT ft</small><b>1500</b><small class="agl">AGL 1420</small></div>`, cls:`<div class="st t cls"><small>CLASS</small><b style="color:var(--ink)">G</b></div>`,
  lims:`<div class="st t lims" style="width:130px"><div class="ln"><small>CAP</small><b>A085</b></div><div class="ln"><small>LL</small><b>SFC</b></div></div>`,
  ctaf:`<div class="st fq l"><small>CTAF</small><b>119.0</b><small class="who">YBRS</small><small class="cn">Taupo traffic</small><small class="nx">next <b>120.9</b> in 9.0 NM · Tarawera</small></div>`,
  area:`<div class="st fq"><small>AREA</small><b>123.35</b><small class="who">Melbourne Ctr · LL SFC</small><small class="nx">next <b>135.7</b> in 12 NM</small></div>`,
  go:`<div class="st fq gt l"><small>→ CTAF</small><b>119.1</b><small class="who">YLIL 25 NM · 16 min</small><small class="cn">Lilydale traffic</small></div>`,
  ctl:`<div class="st ctl"><small>YMMB</small><span>ATIS<b>120.9</b></span><span>TWR<b>118.1</b><i>E</i></span><span>TWR<b>123.0</b><i>W</i></span><span>GND<b>134.25</b></span></div>`,
  insua:`<div class="st nxcls insua warn"><div><small>IN</small><b style="color:var(--as-q)">D373</b><span>SFC–FL125 · danger area · parachuting</span></div></div>`,
  nxcls:`<div class="st nxcls warn"><small>NEXT CLASS</small><b style="color:var(--as-d)">D</b><span>SFC–A025 in 4.0 NM · Moorabbin Twr W 123.0</span></div>`,
  ahead:`<div class="st nxcls ahead"><small>LSALT</small><b>2,500</b><span>highest 1,450 ft terrain in 6.2 NM</span></div>`,
  clr:`<div class="st nxcls clr"><small>CLEARANCE</small><b>4123</b><span>A015 · via CARR · ATIS C</span></div>`,
  clrreq:`<div class="st nxcls amber inbound"><small>CLEARANCE CALL</small><b>133.55</b><span>Avalon Approach, Bell 206 …, 4 miles north-west of Barwon Heads, 1,500 feet, received …, request clearance to transit …</span></div>`,
  inbound:`<div class="st nxcls amber inbound"><small>INBOUND CALL</small><b>119.1</b><span>Lilydale traffic, Bell 206 …, 10 miles south, 1,500 feet, inbound …</span></div>`,
  last:`<div class="st nxcls amber"><small>LAST LIGHT</small><b style="color:var(--accent)">in 15 min</b><span>0920Z (8:20 pm)</span></div>`,
  traffic:`<div class="st traffic"><b>TRAFFIC</b><span>2 o’clock 1.4 NM · 300 ft above · VH-ABC C172</span></div>`,
  wires:`<div class="st traffic wires"><b>WIRES</b><span>0.8 NM ahead · 220 kV power line · you're 350 ft above terrain</span></div>`,
  tapea:`<div class="st t" style="width:150px"><small>TAPE</small><b>02 ‹040› 06</b><small class="agl" style="color:#b03fd6">STEER 030 · L10°</small></div>`,
  nhdg:`<div class="st t"><small>HDG °M</small><b>268</b><small class="agl">drift R7°</small></div>`,
  nto:`<div class="st t"><small>→HDG °M</small><b>281</b><small class="agl">CARR WCA R6</small></div>`,
  ntot:`<div class="st t"><small>TOT</small><b>0432Z</b><small class="agl">CARR 12 min</small></div>`,
  sar:`<div class="st nxcls sar amber"><small>SARTIME</small><b style="color:var(--accent)">0430Z</b><span>in 0:25 · with ATS · tap when cancelled</span></div>`,
  chk:`<div class="st nxcls amber chk"><small>CHECKLIST</small><b>Pre-landing</b><span>Before landing · tap to open</span></div>`,
  stt:`<div class="st nxcls stt"><small>RADIO</small><span><i>0412Z</i> <mark>ABC</mark> cleared to enter control zone, not above <b>1500</b></span></div>`,
  fuel:`<div class="st nxcls fuel"><small>FUEL</small><b style="color:var(--ink)">145 L</b><span>1:05 to reserve · 103 NM at 95 kt · reserve 20 min</span></div>`};
// ---------- full-screen map. FS.on = rcnz_fsMap (default on); applied while the map is shown. Elements are moved, not copied, so
// every render/handler keeps working: a comment marker is left where each one came from and fsBack puts it back.
const FS={on:ls.get('fsMap',true), bar:false, marks:new Map(), s:'peek'};
const FS_TABQ=matchMedia('(orientation:landscape) and (min-width:800px) and (min-height:460px)');
// tablet landscape from the screen, not the viewport: the on-screen keyboard shrinks the viewport (and can make a portrait
// tablet look landscape), which used to switch layouts mid-typing and close the keyboard
const fsTab=()=>{ const sw=screen.width, sh=screen.height; return innerWidth>=800 && sw>sh && Math.min(sw,sh)>=460; };
let FS_TAB=fsTab();   // tablet landscape (a 10" Android tab can be ~850 CSS px wide); a phone on its side is under 460 px tall
function fsMove(el,to){ if(!el) return; if(!FS.marks.has(el)){ const m=document.createComment('fs'); el.before(m); FS.marks.set(el,m); } if(el.parentNode!==to) to.append(el); }
function fsBack(el){ if(!el) return; const m=FS.marks.get(el); if(m){ m.replaceWith(el); FS.marks.delete(el); } }
const FS_HUD_R=['gpsTile','sAltBox','sHdgBox','sGsBox','sClsBox'], FS_HUD_L=['sCtafBox','sAreaBox','gCtafBox','gAreaBox','sNav'], FS_HUD_A=['sOut','sTraffic','sWires','sMbz','sClrReq','sInbound','sClr','sInSua','sNxCls','sAhead','sLastRow','sFuel','sSar','sChk','sStt'], FS_HUD_T=['sTapeA'], FS_HUD=FS_HUD_L.concat(FS_HUD_R,FS_HUD_A,FS_HUD_T);
const FS_LAY=['mapCtaf','mapTer','mapElev','mapSat','mapChart','mapWire','mapCoast',...(NZ?['mapHems']:[]),'mapFuel','mapRadar','mapLead','mapRange','mapMeas','mapLog','mapWx','mapSide'];
const FS_TABS=[['Aerodrome','adCard'],['Radio calls','calls'],['Flight plan','fpBox'],['Go to','goBox'],['Legend','fsLayers'],['Traffic','ntSet'],['Nearby','fsNear'],['More','moreCtl']];
const FS_NEAR=document.querySelector('.wrap>.sec-h'); if(FS_NEAR) FS_NEAR.id='fsNear';
function fsSecs(){ return [$('effBanner'),$('adCard'),$('colA'),$('ntSet'),FS_NEAR,$('list'),$('moreCtl'),$('foot')].filter(Boolean); }
function fsApply(){ try{ if(!$('mapMenu').hidden) mmPlace(); }catch(e){}   // an open map menu follows the layout
  const want=FS.on&&!$('mapSec').hidden, tab=want&&FS_TAB, hud=want&&!tab&&!FS.bar;
  document.body.classList.toggle('fsm',want); document.body.classList.toggle('fsm-tab',tab); document.body.classList.toggle('fsm-bar',want&&!tab&&FS.bar);
  try{ cbApply(); }catch(e){}   // the compact bar (phone full screen only); at start-up its settings may not exist yet
  $('fsBtn').textContent= FS.on? '⤡' : '⤢'; $('fsBtn').title= FS.on? 'Exit the full-screen map (classic page)' : 'Full-screen map';
  if(want){ for(const id of FS_LAY) fsMove($(id),$('layPop')); for(const id of ['ctafLeg','fuelLeg','mapLeg','chartBox']) fsMove($(id),$('fsLayers'));
    for(const el of fsSecs()) fsMove(el,$('fsBody')); }
  else { for(const el of [...FS.marks.keys()]) if(!FS_HUD.includes(el.id)) fsBack(el); layPopShow(false); }
  if(hud){ for(const id of FS_HUD_L) fsMove($(id),$('hudL')); for(const id of FS_HUD_R) fsMove($(id),$('hudR')); for(const id of FS_HUD_A) fsMove($(id),$('hudA')); for(const id of FS_HUD_T) fsMove($(id),$('hudT')); }
  else for(const id of FS_HUD) fsBack($(id));
  if(!$('fsTabs').children.length) $('fsTabs').innerHTML=FS_TABS.map(([l,id])=>`<button type="button" role="tab" data-fs="${id}">${l}</button>`).join('');
  if(want){ fsSheet(FS.s); fsHudPos(); } tilesLayout(); }
// tablet full screen: the divider between the tile column and the map (rcnz_tabW, 240 px up to 45% of the width; default 300)
{ const sp=$('fsSplit'), lim=w=>Math.round(Math.max(240,Math.min(w,Math.max(260,innerWidth*0.45))));
  const setW=(w,save)=>{ w=lim(w); document.documentElement.style.setProperty('--tabW',w+'px'); if(save) ls.set('tabW',w); if(document.body.classList.contains('fsm-tab')){ fsSheet(FS.s); if(MAP.last) requestAnimationFrame(()=>drawMap(...MAP.last)); } };
  const w0=ls.get('tabW',null); if(w0) setW(w0,false);
  let drag=null;
  sp.addEventListener('pointerdown',e=>{ drag={id:e.pointerId}; sp.classList.add('drag'); try{ sp.setPointerCapture(e.pointerId); }catch(_){} e.preventDefault(); });
  sp.addEventListener('pointermove',e=>{ if(drag&&e.pointerId===drag.id) setW(e.clientX,false); });
  const end=e=>{ if(!drag||e.pointerId!==drag.id) return; drag=null; sp.classList.remove('drag'); setW(e.clientX,true); };
  sp.addEventListener('pointerup',end); sp.addEventListener('pointercancel',end);
  sp.addEventListener('keydown',e=>{ const cur=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabW'))||300;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){ e.preventDefault(); setW(cur+(e.key==='ArrowRight'?20:-20),true); } });
  addEventListener('resize',()=>{ const w=ls.get('tabW',null); if(w) setW(w,false); }); }
function fsHudPos(){ const ds=document.documentElement.style, vis=e=>[...e.children].some(c=>!c.hidden&&getComputedStyle(c).display!=='none');
  if(document.body.classList.contains('cbar')){ ds.setProperty('--hudAT',Math.round($('cbar').getBoundingClientRect().bottom+6)+'px'); ds.removeProperty('--hudTop'); return; }   // compact bar: alerts under it
  // the heading tape (A) is at the top of the screen; the tile columns start under it
  if(vis($('hudT'))) ds.setProperty('--hudTop',Math.round($('hudT').getBoundingClientRect().bottom+6)+'px'); else ds.removeProperty('--hudTop');
  const r=$('hudL').getBoundingClientRect(); ds.setProperty('--hudAT',Math.round(r.bottom+5)+'px'); }
if(window.ResizeObserver){ const ro=new ResizeObserver(()=>{ if(document.body.classList.contains('fsm')) fsHudPos(); }); for(const id of ['hudL','hudR','hudA','hudT','cbar']) ro.observe($(id)); }   /* cbar: alerts follow the compact bar's height */
function fsPeekH(){ return $('fsHead').offsetHeight+Math.max(0,parseFloat(getComputedStyle($('fsBody')).paddingBottom)-14); }
function fsSheet(s){ FS.s=s; if(!document.body.classList.contains('fsm')) return; const pk=fsPeekH(), H=innerHeight;
  const h= s==='full'? H-Math.max(56,Math.round(H*0.08)) : s==='half'? Math.round(H*0.5) : pk;
  document.documentElement.style.setProperty('--fsPeek',pk+'px'); document.documentElement.style.setProperty('--fsH',h+'px'); $('fsSheet').dataset.s=s;
  if(s==='peek') for(const b of $('fsTabs').children) b.classList.remove('on'); }
function fsShow(el,opt={block:'start',behavior:'smooth'}){ if(!el) return; if(document.body.classList.contains('fsm')&&$('fsBody').contains(el)){ if(FS.s==='peek') fsSheet('half'); setTimeout(()=>el.scrollIntoView(opt),220); } else el.scrollIntoView(opt); }
$('fsTabs').addEventListener('click',e=>{ const b=e.target.closest('[data-fs]'); if(!b) return; const el=$(b.dataset.fs);
  if(b.classList.contains('on')&&FS.s!=='peek'){ fsSheet('peek'); return; }
  for(const x of $('fsTabs').children) x.classList.toggle('on',x===b);
  if(b.dataset.fs==='calls'&&el) el.open=true; if(FS.s==='peek') fsSheet('half'); setTimeout(()=>el&&el.scrollIntoView({block:'start',behavior:'smooth'}),220); });
{ let y0=null,h0=0,moved=false,pid=null; const hd=$('fsHead');   // drag the tab bar / handle: the sheet follows, then snaps to peek, half or full
  hd.addEventListener('pointerdown',e=>{ y0=e.clientY; h0=$('fsSheet').offsetHeight; moved=false; pid=e.pointerId; });
  addEventListener('pointermove',e=>{ if(y0==null||e.pointerId!==pid) return; const dy=e.clientY-y0; if(!moved&&Math.abs(dy)<8) return;
    if(!moved){ moved=true; try{ hd.setPointerCapture(pid); }catch(_){} $('fsSheet').classList.add('drag'); }
    document.documentElement.style.setProperty('--fsH',Math.max(fsPeekH(),Math.min(innerHeight-40,h0-dy))+'px'); });
  const end=e=>{ if(y0==null) return; const was=moved; y0=null; $('fsSheet').classList.remove('drag');
    if(!was){ if(e.type==='pointerup'&&e.target.closest&&e.target.closest('.fs-grab')) fsSheet(FS.s==='peek'?'half':'peek'); return; }
    const h=$('fsSheet').offsetHeight, H=innerHeight, opts=[['peek',fsPeekH()],['half',H*0.5],['full',H-Math.max(56,H*0.08)]];
    fsSheet(opts.reduce((m,o)=>Math.abs(o[1]-h)<Math.abs(m[1]-h)?o:m)[0]); };
  addEventListener('pointerup',end); addEventListener('pointercancel',end);
  hd.addEventListener('click',e=>{ if(moved){ e.stopPropagation(); e.preventDefault(); moved=false; } },true); }
$('hud').addEventListener('click',e=>{ if(e.target.closest('#hudA')) return; FS.bar=true; fsApply(); });   // tap the tiles: the whole top bar
$('fsBarX').onclick=()=>{ FS.bar=false; fsApply(); };
$('fsBtn').onclick=()=>{ FS.on=!FS.on; ls.set('fsMap',FS.on); FS.bar=false; $('optFs').checked=FS.on; fsApply(); render(); };
$('optFs').checked=FS.on; $('optFs').addEventListener('change',()=>{ FS.on=$('optFs').checked; ls.set('fsMap',FS.on); FS.bar=false; fsApply(); render(); });
addEventListener('resize',()=>{ const t=fsTab(); if(t!==FS_TAB){ FS_TAB=t; fsApply(); render(); } else if(document.body.classList.contains('fsm')){ fsSheet(FS.s); fsHudPos(); } });
if(window.ResizeObserver) new ResizeObserver(()=>fsHudPos()).observe($('hudL'));
// flash the CTAF / AREA tile when its frequency (or label: CTAF -> TWR, AREA -> ATC) changes: rcnz_fqFlash pulses (default 5, 0 = off).
// Watches the tiles' text, so every path that updates them (GPS, sim, Go to, tower hours) is covered; the first value doesn't flash.
const FQF={n:ls.get('fqFlash',5)};
// the compact bar hides these tiles, so its CTAF / AREA cell flashes too (8 Dec 2026, Michael: "the flashing on frequency change doesn't work")
const fqFlash=el=>{ if(!el||FQF.n<=0) return; el.classList.remove('fqflash'); void el.offsetWidth; el.style.setProperty('--flashN',FQF.n); el.classList.add('fqflash'); };
document.addEventListener('animationend',e=>{ if(e.animationName==='fqflash'&&e.target.classList&&e.target.classList.contains('cbc')) e.target.classList.remove('fqflash'); });
for(const [box,lbl,f,cb] of [['sCtafBox','sCtafLbl','sCtaf','ctaf'],['sAreaBox','sAreaLbl','sArea','area']]){ let last=null, q=0;
  const chk=()=>{ q=0; const v=$(f).textContent.trim(), k=$(lbl).textContent.trim()+' '+v; if(!v||v==='—'){ return; }
    if(last!==null&&k!==last&&FQF.n>0){ fqFlash($(box)); const cbar=$('cbar'); if(cbar&&!cbar.hidden){ fqFlash(cbar.querySelector(`.cbc[data-cb="${cb}"]`)); if(cb==='area'&&$('sAreaBox').classList.contains('dup')) fqFlash(cbar.querySelector('.cbc[data-cb="ctaf"]')); } }
    last=k; };
  new MutationObserver(()=>{ if(!q) q=requestAnimationFrame(chk); }).observe($(box),{subtree:true,childList:true,characterData:true});
  $(box).addEventListener('animationend',()=>$(box).classList.remove('fqflash')); }
$('optFlash').value=String(FQF.n); $('optFlash').addEventListener('change',()=>{ FQF.n=+$('optFlash').value; ls.set('fqFlash',FQF.n); });
// ---------- inbound / transit call reminder: crossing 10 NM (closing, more than 3 NM out) of an aerodrome, once per approach (re-armed
// beyond 12 NM). Inbound when you're landing there (adStop: last plan point, a point marked Land, or the Go to aerodrome without a plan);
// otherwise, for a non-towered aerodrome, the transit call (CAAP 166: within 10 NM). Row #sInbound with the frequency and the inbound call filled in; the Go to tile flashes.
// Tap the row to dismiss; it goes by itself inside 4 NM or after 4 min.
const INB={armed:{}, on:null, t:0, lastD:{}, kind:'inb', far:{}};   // far: when you were last 3 NM+ from each candidate (arriving vs departing, twrDep)
// transponder code for a towered aerodrome's airspace: a code ATC gave you (clearance panel), else the aerodrome's own ERSA
// instruction ("shall SQUAWK code 0100", Essendon), else AIP ENR 1.6 7.1.4 a: civil flights in class A, C and D airspace 3000
// (Moorabbin's class D zone). After leaving it, VFR in class E or G: 1200 (7.1.4 c).
function sqkOf(a){ if(!a||!(a.x||[]).some(x=>x[0]==='TWR')) return null;
  if(NZ&&!(CLR.sq&&CLR.sq.length===4)) return null;   /* NZ codes aren't in this data: only one ATC gave you */
  if(CLR.sq&&CLR.sq.length===4) return {code:CLR.sq, src:'assigned by ATC, from your clearance notes'};
  const m=/SQUAWK\s+code\s+(\d{4})/i.exec(JSON.stringify([a.cnotes||'',a.proc||''])); if(m) return {code:m[1], src:'ERSA '+a.i};
  return {code:'3000', src:'AIP ENR 1.6 7.1.4: class C/D, unless ATC assigns one'}; }
// are you landing at this aerodrome? the plan's last point, or a plan point marked Land; with no plan, the Go to aerodrome
function fpLand(k){ const p=FP&&FP.pts[k]; return !!p&&(p.land!=null? p.land : k===FP.pts.length-1); }
// a refuel stop (30 Nov 2026, Michael: "refuel stops in the plan"): a plan aerodrome you land at and refuel, not the departure or the end
function fpRefuel(k){ const p=FP&&FP.pts[k]; return !!p&&!!p.refuel&&k>0&&k<FP.pts.length-1&&fpLand(k); }
function adStop(a){ if(!a) return false;
  if(FP&&FP.pts.length>1){ if(FP.dct&&goLandsAt(a)) return true;   // direct-to an aerodrome (or one of its reporting points) during a plan: a diversion, so you land there
    const at=p=>(p.c||'').toUpperCase()===a.i||distBrg(p.la,p.lo,a.la,a.lo)[0]<0.5; return FP.pts.some((p,k)=>at(p)&&fpLand(k)); }
  return goLandsAt(a); }
// "Ballarat traffic, Cessna 175 Alpha Bravo Charlie, 10 miles north, 4,500 feet, transiting east to west, Ballarat."
function transitCall(ad,d,b){ const cn=callName(ad.n,ad.i), csR=sayCallsign($('cSign').value), typ=$('cType').value.trim(), cs=csR||'[callsign]', ty=typ||'[type]';
  const from=norm(b+180-variation(st.pos[0],st.pos[1])), nm=Math.max(1,Math.round(d)), nv=nearestVFR(st.pos[0],st.pos[1],1.5), pos=(nv?`over ${titleCase(nv.p.n)}, `:'')+`${nm} mile${nm===1?'':'s'} ${PTS[Math.round(from/45)%8]}`, lvl=sayLevel(st.alt).replace(/<[^>]+>/g,'');
  const trk=st.trk!=null? st.trk : norm(b), to=PTS[Math.round(norm(trk)/45)%8], fr=PTS[Math.round(norm(trk+180)/45)%8];
  return {f:ctafInfo(ad).f||(NZ?'—':'126.7'), txt:`${cn} traffic, ${ty} ${cs}, ${pos}, ${lvl}, transiting ${fr} to ${to}, ${cn}.`}; }
function inboundCall(ad,d,b){ const cn=callName(ad.n,ad.i), csR=sayCallsign($('cSign').value), typ=$('cType').value.trim(), cs=csR||'[callsign]', ty=typ||'[type]';
  const from=norm(b+180-variation(st.pos[0],st.pos[1])), nm=Math.max(1,Math.round(d)), nv=nearestVFR(st.pos[0],st.pos[1],1.5), pos=(nv?`over ${titleCase(nv.p.n)}, `:'')+`${nm} mile${nm===1?'':'s'} ${PTS[Math.round(from/45)%8]}`, lvl=sayLevel(st.alt).replace(/<[^>]+>/g,'');
  const pe=planEtaTo(ad), eta= pe? pe.t : Date.now()+(st.gs>20? d/st.gs*3600e3 : 0), mm=String(new Date(eta).getUTCMinutes()).padStart(2,'0');   // along the plan when it's in it (coast route, waypoints), else straight
  const tw=(ad.x||[]).filter(x=>x[0]==='TWR'), ts=tw.length?twrStatus(ad,new Date(eta)):null, open=tw.length&&(ts?ts.on:true);
  if(open){ let w=tw[0]; const tp=twrPick(ad,{a:ad,d,b}); if(tp&&tp.tw) w=tp.tw; else if(tw.some(x=>x[4])) w=twrSideAt(ad,st.pos[0],st.pos[1])||w;   // the tile's rules: side, and ERSA reporting-point rules (CARR -> 123.0)
    return {f:w[2], sq:sqkOf(ad), html:mycRow(ad,'twr',{station:cn+' Tower',type:ty,callsign:cs,position:pos,level:lvl,atis:atisWord(ad.i)||'[ATIS '+ad.i+']',runway:'runway [XX]',place:cn}), txt:`${cn} Tower, ${ty} ${cs}, ${pos}, ${lvl}${ad.a?', received '+(atisWord(ad.i)||'[ATIS '+ad.i+']'):''}, inbound.`}; }
  const f=ctafInfo(ad).f||(NZ?'—':'126.7');
  return {f, html:mycRow(ad,'ctaf',{station:cn+' traffic',type:ty,callsign:cs,position:pos,level:lvl,atis:'[ATIS]',runway:'runway [XX]',place:cn}), txt:`${cn} traffic, ${ty} ${cs}, ${pos}, ${lvl}, inbound, estimate circuit at time ${mm}, [joining intentions], ${cn}.`}; }
// the 10 NM inbound row in your own wording, when you've set one for the Inbound call (values are plain text here)
function mycRow(ad,mode,v){ const m=mycGet(ad.i,mode,'Inbound'); if(!m) return null; const e={}; for(const k in v) e[k]=esc(v[k]); return mycRender(m.t,e); }
function inboundUI(){ const box=$('sInbound'); if(!st.pos){ box.hidden=true; INB.on=null; return; }
  // candidates: your Go to / plan aerodrome, and any non-towered aerodrome (tower closed counts) you come within 10 NM of
  const g=goTarget(), tgt=g&&g.ad, la=st.pos[0], lo=st.pos[1];
  const twrOpen=a=>{ const tw=(a.x||[]).filter(x=>x[0]==='TWR'); if(!tw.length) return false; const ts=twrStatus(a); return ts?ts.on:true; };
  const inCtl= st.curBand&&/^(A|C|D|CTR)$/.test(st.curBand.k)&&!(st.curBand.k==='CTR'&&/^(G|E)$/.test(st.curBand.ctrCls||''));   // in controlled airspace: you're talking to ATC, no CTAF transit calls
  const openZone=a=>aspNear(a.la,a.lo).some(z=>z.k==='CTR'&&inAsp(z,a.la,a.lo)&&DATA.ap.some(t=>t!==a&&Math.abs(t.la-a.la)<0.3&&Math.abs(t.lo-a.lo)<0.4&&twrOpen(t)&&inAsp(z,t.la,t.lo)));   // a strip under an open tower's zone (YAVE, YVPC)
  const C=DATA.ap.filter(a=>Math.abs(a.la-la)<0.25&&Math.abs(a.lo-lo)<0.32&&(a===tgt||(!inCtl&&(st.all||a.s==='E')&&(a.t!=='H'||st.heli)&&!twrOpen(a)&&!openZone(a))));
  if(NZ) for(let i=C.length-1;i>=0;i--) if(C[i]!==tgt||!adStop(C[i])) C.splice(i,1);   // NZ: only where you're landing; the MBZ row has the zone calls
  // within 15 NM of the aerodrome you're landing at (Go to / plan stop, towered or not), you're on its frequency for the
  // approach and circuit: no transit calls for other fields (Tyabb → CARR → Moorabbin gave a Caribbean Park call at 3.5 NM)
  const landNear=DATA.ap.some(a=>Math.abs(a.la-la)<0.3&&Math.abs(a.lo-lo)<0.38&&distBrg(la,lo,a.la,a.lo)[0]<=15&&adStop(a));   // 15 NM (Michael: Caribbean Park's transit call came up 12 NM from Moorabbin)
  if(INB.on&&INB.kind==='trn'&&!INB.man&&(landNear||inCtl)){ INB.on=null; box.hidden=true; }   // a transit call showing when you get there: gone
  let hit=null;
  for(const a of C){ const [d,b]=distBrg(la,lo,a.la,a.lo), prev=INB.lastD[a.i]; INB.lastD[a.i]=d; if(d>3) INB.far[a.i]=Date.now();
    if(d>12) INB.armed[a.i]=true;
    const closing= prev!=null? d<prev-0.002 : st.gs>30, stop=adStop(a);
    if(!stop&&twrOpen(a)) continue;   // passing a towered field: a clearance (NEXT CLASS / Radio calls), not a CTAF call
    if(!stop&&landNear) continue;
    // one row at a time, but the inbound call for where you're landing takes over from a transit call (a coast leg into
    // Moorabbin runs within 10 NM of Tyabb till 7 NM out)
    const free=!INB.on||(stop&&INB.kind==='trn'&&INB.on!==a.i);
    if(free&&INB.armed[a.i]&&d<=10.2&&d>3&&closing&&st.gs>30&&(!hit||d<hit.d||stop&&!hit.stop)) hit={a,d,stop}; }
  if(hit){ INB.armed[hit.a.i]=false; INB.on=hit.a.i; INB.kind=hit.stop?'inb':'trn'; INB.t=Date.now(); INB.man=false; if(hit.stop) phEvent('inb',hit.a);
    const el=$(hit.a===tgt?'gCtafBox':'sCtafBox'); if(el&&FQF.n>0){ el.classList.remove('fqflash'); void el.offsetWidth; el.style.setProperty('--flashN',FQF.n); el.classList.add('fqflash'); el.addEventListener('animationend',()=>el.classList.remove('fqflash'),{once:true}); } if($('cbar')&&!$('cbar').hidden) fqFlash($('cbar').querySelector(`.cbc[data-cb="${hit.a===tgt?'gctaf':'ctaf'}"]`)); }
  const ad=INB.on&&DATA.ap.find(a=>a.i===INB.on); if(!ad){ box.hidden=true; INB.on=null; return; }
  const [d,b]=distBrg(la,lo,ad.la,ad.lo);
  if((INB.man? d>15 : d<4&&INB.kind==='inb'||d>10.5&&INB.kind==='trn')||Date.now()-INB.t>240e3){ INB.on=null; INB.man=false; box.hidden=true; return; }   // brought back by a tap (INB.man): till you're 15 NM away or 4 min   // inbound: till 4 NM; transit: while inside 10 NM; 4 min at most
  const c= INB.kind==='inb'? inboundCall(ad,d,b) : transitCall(ad,d,b); box.hidden=false;
  box.innerHTML=`<small>${INB.kind==='inb'?'INBOUND CALL':'TRANSIT CALL'}</small><b>${c.f}</b>${c.sq?`<small class="sq">SQUAWK ${c.sq.code}</small>`:''}<small class="x">✕</small><span>${c.html||esc(c.txt)}</span>${INB.kind==='inb'?`<button type="button" class="arrb" data-arr="${ad.i}">Arrival card</button>`:''}`; }
$('mbzMinBox').hidden=!NZ; $('mbzMin').value=String(MBZ.min); $('mbzMin').addEventListener('change',()=>{ MBZ.min=+$('mbzMin').value; ls.set('mbzMin',MBZ.min); nzMbzUI(); });
$('sMbz').addEventListener('click',()=>{ MBZ.call=Date.now(); MBZ.cn=$('sMbz').dataset.z; nzMbzUI(); });
$('sInbound').addEventListener('click',e=>{ const b=e.target.closest('[data-arr]'); if(b){ e.stopPropagation(); const a=DATA.ap.find(x=>x.i===b.dataset.arr); if(a) arrOpen(a); return; } INB.on=null; INB.man=false; $('sInbound').hidden=true; });
// bring the inbound (or transit) call back: a tap on the → CTAF tile (the Go to / plan aerodrome) or the CTAF tile (its aerodrome),
// within 15 NM, while no call row is showing. Worked out afresh for where you are now. A towered field with its tower open that
// you're only passing gets no CTAF call (as at 10 NM). Otherwise the tap does what it did before (the whole top bar over the map).
function inbRecall(a){ if(!a||!st.pos||INB.on) return false; const [d]=distBrg(st.pos[0],st.pos[1],a.la,a.lo); if(d>15) return false;
  const stop=adStop(a), tw=(a.x||[]).filter(x=>x[0]==='TWR'), ts=tw.length?twrStatus(a):null, open=tw.length&&(ts?ts.on:true);
  if(!stop&&(open||NZ)) return false;
  INB.on=a.i; INB.kind=stop?'inb':'trn'; INB.t=Date.now(); INB.man=true; INB.armed[a.i]=false; inboundUI(); return !$('sInbound').hidden; }
for(const [id,ad] of [['gCtafBox',()=>{ const g=goTarget(); return g&&g.ad; }],['sCtafBox',()=>st.ctafTileAd]])
  $(id).addEventListener('click',e=>{ if(inbRecall(ad())){ e.stopPropagation(); if(FS.bar){ FS.bar=false; fsApply(); } } });

// ---------- wind from GPS: the ground-velocity vectors you fly at one airspeed lie on a circle whose centre is the wind (the
// "circle method"). Last 3 min of 1 s samples at 30 kt+; once the tracks span 120°+ (a turn, an orbit), a least-squares
// circle fit (Kasa) gives wind and TAS. Accepted when the fit is tight (RMS < 4 kt). Shown on the TRK tile as W/V °M/kt.
const WIND={s:[], est:null, fitT:0};
function windAdd(t,gs,trk){ if(!(gs>30)||trk==null) return; const a=trk*R; WIND.s.push({t,x:gs*Math.sin(a),y:gs*Math.cos(a),trk});
  while(WIND.s.length&&WIND.s[0].t<t-180e3) WIND.s.shift(); if(t-WIND.fitT>4000){ WIND.fitT=t; windFit(t); } }
function windFit(t){ const S=WIND.s; if(S.length<15) return;
  const an=S.map(p=>((p.trk%360)+360)%360).sort((a,b)=>a-b); let gap=360-an[an.length-1]+an[0]; for(let i=1;i<an.length;i++) gap=Math.max(gap,an[i]-an[i-1]);
  if(360-gap<120) return;   // not enough turn yet
  let Sx=0,Sy=0,Sxx=0,Syy=0,Sxy=0,Sz=0,Sxz=0,Syz=0; const n=S.length;
  for(const p of S){ const z=p.x*p.x+p.y*p.y; Sx+=p.x; Sy+=p.y; Sxx+=p.x*p.x; Syy+=p.y*p.y; Sxy+=p.x*p.y; Sz+=z; Sxz+=p.x*z; Syz+=p.y*z; }
  // normal equations for x²+y²+Dx+Ey+F=0
  const A=[[Sxx,Sxy,Sx],[Sxy,Syy,Sy],[Sx,Sy,n]], B=[-Sxz,-Syz,-Sz];
  const det=m=>m[0][0]*(m[1][1]*m[2][2]-m[1][2]*m[2][1])-m[0][1]*(m[1][0]*m[2][2]-m[1][2]*m[2][0])+m[0][2]*(m[1][0]*m[2][1]-m[1][1]*m[2][0]);
  const D0=det(A); if(Math.abs(D0)<1e-9) return; const col=(k)=>A.map((r,i)=>r.map((v,j)=>j===k?B[i]:v));
  const D=det(col(0))/D0, E=det(col(1))/D0, F=det(col(2))/D0, cx=-D/2, cy=-E/2, r2=cx*cx+cy*cy-F; if(!(r2>0)) return; const r=Math.sqrt(r2);
  let ss=0; for(const p of S){ const e=Math.hypot(p.x-cx,p.y-cy)-r; ss+=e*e; } const rms=Math.sqrt(ss/n), spd=Math.hypot(cx,cy);
  if(rms>4||r<30||r>250||spd>80) return;
  const to=Math.atan2(cx,cy)/R, from=((to+180)%360+360)%360;
  WIND.est={from, spd, tas:r, rms, t, la:st.pos&&st.pos[0], lo:st.pos&&st.pos[1]}; windUI(); }
function windUI(){ const el=$('sWind'), w=WIND.est; if(!el) return;
  if(!w||Date.now()-w.t>20*60e3){ el.textContent=''; return; }
  const m=((w.from-(w.la!=null?variation(w.la,w.lo):0))%360+360)%360, age=Math.round((Date.now()-w.t)/60e3);
  el.textContent= w.spd<3? 'W/V calm' : `W/V ${fmt3(m)}/${Math.round(w.spd)}${age>=5?' '+age+'m':''}`;
  el.title=`Wind from GPS (circle fit over ${Math.round(WIND.s.length)} s of turning): from ${fmt3(m)}°M at ${Math.round(w.spd)} kt, TAS ${Math.round(w.tas)} kt, fit ±${w.rms.toFixed(1)} kt, ${age} min ago`; }
setInterval(()=>{ try{ if(st.pos&&st.trk!=null&&st.gs>30) windAdd(Date.now(),st.gs,st.trk); windUI(); }catch(e){} },1000);
const ZHI={on:ls.get('zoneHi',true)};
$('optZoneHi').checked=ZHI.on; $('optZoneHi').addEventListener('change',()=>{ ZHI.on=$('optZoneHi').checked; ls.set('zoneHi',ZHI.on); render(); });
// ---------- ATIS letter + clearance notes. ATIS[code]={l,t} (60 min), CLR={sq,lvl,rt,t,ad,was,leftT}. One dialog #clrDlg, opened by
// tapping the NEXT CLASS row, the CLR row, or the ATIS frequency in the controlled-aerodrome row. The letter goes into the
// tower / clearance / inbound calls ("received Charlie"); the notes show as the CLR row while you're in or about to enter
// controlled airspace, and clear themselves 2 min after you leave it.
const ATIS=ls.get('atis',{}), CLR=ls.get('clr',{});
const ATIS_W=['Alpha','Bravo','Charlie','Delta','Echo','Foxtrot','Golf','Hotel','India','Juliett','Kilo','Lima','Mike','November','Oscar','Papa','Quebec','Romeo','Sierra','Tango','Uniform','Victor','Whiskey','X-ray','Yankee','Zulu'];
function atisOf(code){ const x=code&&ATIS[code]; return x&&Date.now()-x.t<60*60e3? x.l||null : null; }
function atisWord(code){ const l=atisOf(code); return l? ATIS_W[l.charCodeAt(0)-65] : null; }
function atisRecv(code){ const w=atisWord(code); return w? w : `<i>[ATIS${code?' '+code:''}]</i>`; }   // for calls: "received Charlie"
function atisAdNow(){ const n=NX.cls; let a=null;
  if(n&&!n.prd&&n.b&&n.b.k==='CTR') a=ctrApp(n.b).ad;
  if(!a&&st.curBand&&st.curBand.k==='CTR') a=ctrApp(st.curBand).ad;
  if(!a){ const g=goTarget(); if(g&&g.ad&&g.ad.a&&distBrg(st.pos[0],st.pos[1],g.ad.la,g.ad.lo)[0]<30) a=g.ad; }
  if(!a&&st.ctlAd) a=st.ctlAd;
  return a&&a.a? a : a; }
function clrOpen(ad){ ad=ad||atisAdNow(); const d=$('clrDlg'); d.dataset.ad=ad?ad.i:'';
  const aq=ad&&ATIS[ad.i]&&Date.now()-ATIS[ad.i].t<60*60e3&&ATIS[ad.i].q;
  $('clrAtisLbl').textContent= ad&&ad.a? `ATIS ${ad.i} ${ad.a[0]} · letter${aq?' · QNH '+aq:''}` : 'ATIS (no ATIS aerodrome nearby)';
  const cur=ad&&atisOf(ad.i);
  $('clrAtis').innerHTML= ad&&ad.a? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(c=>`<button type="button" class="btn${cur===c?' on':''}" data-l="${c}">${c}</button>`).join('') : '';
  $('clrSq').value=CLR.sq||''; $('clrLvl').value=CLR.lvl||''; $('clrRt').value=CLR.rt||'';
  try{ if(!ATC.on){ ATC.ad=ad&&ad.a? ad : null; ATC.why=''; } atisCapUI(); }catch(e){}
  if(d.showModal) d.showModal(); else d.setAttribute('open',''); requestAnimationFrame(padDraw); }
function clrSave(){ ls.set('atis',ATIS); ls.set('clr',CLR); }
$('clrAtis').addEventListener('click',e=>{ const b=e.target.closest('[data-l]'); if(!b) return; const ad=$('clrDlg').dataset.ad; if(!ad) return;
  if(atisOf(ad)===b.dataset.l) delete ATIS[ad]; else ATIS[ad]={l:b.dataset.l,t:Date.now()}; clrSave();
  for(const x of $('clrAtis').children) x.classList.toggle('on',atisOf(ad)===x.dataset.l); render(); });
const clrIn=()=>{ CLR.sq=$('clrSq').value.replace(/\D/g,'').slice(0,4); CLR.lvl=$('clrLvl').value.trim(); CLR.rt=$('clrRt').value.trim(); CLR.t=Date.now(); CLR.leftT=0; clrSave(); render(); };
for(const id of ['clrSq','clrLvl','clrRt']) $(id).addEventListener('input',clrIn);
$('clrOk').onclick=()=>$('clrDlg').close(); $('clrClose').onclick=()=>$('clrDlg').close();
$('clrClear').onclick=()=>{ for(const k of Object.keys(CLR)) delete CLR[k]; const ad=$('clrDlg').dataset.ad; if(ad) delete ATIS[ad]; clrSave(); $('clrDlg').close(); render(); };
$('sNxCls').addEventListener('click',()=>clrOpen());
$('sClr').addEventListener('click',()=>clrOpen());
$('cAtis').onclick=()=>{ const a=st.cardAd; clrOpen(a&&a.a? a : atisAdNow()); };   // the card's aerodrome if it has an ATIS, else the nearest relevant one (or none: notes only)
function clrUI(cur){ const box=$('sClr'), ctl=cur&&!(cur.k==='G'||cur.k==='E'), has=CLR.sq||CLR.lvl||CLR.rt||(CLR.ink&&CLR.ink.length);
  if(ctl){ CLR.was=true; CLR.leftT=0; } else if(CLR.was&&has){ if(!CLR.leftT){ CLR.leftT=Date.now(); clrSave(); } else if(Date.now()-CLR.leftT>120e3){ for(const k of Object.keys(CLR)) delete CLR[k]; clrSave(); } }
  if(has&&!CLR.was&&CLR.t&&Date.now()-CLR.t>45*60e3){ for(const k of Object.keys(CLR)) delete CLR[k]; clrSave(); }
  const ad=atisAdNow(), l=ad&&atisOf(ad.i);
  const ink=CLR.ink&&CLR.ink.length? padImg() : '';
  if(!(CLR.sq||CLR.lvl||CLR.rt||ink)){ box.hidden=true; return; }
  box.hidden=false; box.innerHTML=`<small>CLEARANCE</small>${CLR.sq?`<b>${esc(CLR.sq)}</b>`:''}${ink?`<img class="ink" alt="read-back pad" src="${ink}">`:''}<span>${[CLR.lvl,CLR.rt,l?'ATIS '+l:''].filter(Boolean).map(esc).join(' · ')}</span>`; }
/* ---------- read-back pad (in #clrDlg): finger writing kept in CLR.ink = strokes [x0,y0,x1,y1,…] as fractions of the pad's
   width (so it redraws at any size), CLR.inkV counts changes. Cleared with the rest of CLR (2 min after leaving controlled
   airspace, Clear all). One finger only: a second touch (a palm) is ignored. */
const PAD={st:null, id:null, img:'', imgV:-1};
function padSize(){ const cv=$('clrPad'), dpr=window.devicePixelRatio||1, W=cv.clientWidth, H=cv.clientHeight;
  if(W&&(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr))){ cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); } return {cv,W,H,dpr}; }
function padStroke(g,s,W){ if(s.length<2) return; g.beginPath(); g.moveTo(s[0]*W,s[1]*W); if(s.length===2) g.lineTo(s[0]*W+0.1,s[1]*W); for(let i=2;i<s.length;i+=2) g.lineTo(s[i]*W,s[i+1]*W); g.stroke(); }
function padInk(g,W){ g.strokeStyle=cssv('--ink'); g.lineWidth=Math.max(2.5,W/150); g.lineCap='round'; g.lineJoin='round'; for(const s of CLR.ink||[]) padStroke(g,s,W); }
function padDraw(){ const {cv,W,H,dpr}=padSize(); if(!W) return; const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  g.strokeStyle=cssv('--rule'); g.lineWidth=1; for(let y=44;y<H;y+=44){ g.beginPath(); g.moveTo(10,y); g.lineTo(W-10,y); g.stroke(); }   // writing lines
  padInk(g,W); $('clrUndo').disabled=$('clrWipe').disabled=!(CLR.ink&&CLR.ink.length); }
// a picture of the pad for the CLEARANCE row: cropped to the writing, redrawn only when it changes
function padImg(){ if(PAD.imgV===CLR.inkV&&PAD.img) return PAD.img; let x0=1,y0=1e9,x1=0,y1=0;
  for(const s of CLR.ink) for(let i=0;i<s.length;i+=2){ x0=Math.min(x0,s[i]); x1=Math.max(x1,s[i]); y0=Math.min(y0,s[i+1]); y1=Math.max(y1,s[i+1]); }
  const S=600, pad=0.02, w=Math.max(0.05,x1-x0+2*pad), h=Math.max(0.05,y1-y0+2*pad), sc=S/Math.max(w,h*2.5), c=document.createElement('canvas');
  c.width=Math.ceil(w*sc); c.height=Math.ceil(h*sc); const g=c.getContext('2d'); g.translate(-(x0-pad)*sc,-(y0-pad)*sc);
  g.strokeStyle=cssv('--ink'); g.lineWidth=Math.max(3,sc/120); g.lineCap='round'; g.lineJoin='round'; for(const s of CLR.ink) padStroke(g,s,sc);
  PAD.img=c.toDataURL('image/png'); PAD.imgV=CLR.inkV; return PAD.img; }
function padChanged(){ CLR.inkV=(CLR.inkV||0)+1; CLR.t=Date.now(); CLR.leftT=0; clrSave(); padDraw(); render(); }
{ const cv=$('clrPad'), pt=e=>{ const r=cv.getBoundingClientRect(), W=r.width||1; return [Math.round((e.clientX-r.left)/W*1000)/1000, Math.round((e.clientY-r.top)/W*1000)/1000]; };
  cv.addEventListener('pointerdown',e=>{ if(PAD.id!=null) return; e.preventDefault(); PAD.id=e.pointerId; try{ cv.setPointerCapture(e.pointerId); }catch(_){}
    if(!CLR.ink) CLR.ink=[]; if(CLR.ink.reduce((n,s)=>n+s.length,0)>12000) return; PAD.st=pt(e); CLR.ink.push(PAD.st); padDraw(); });
  cv.addEventListener('pointermove',e=>{ if(e.pointerId!==PAD.id||!PAD.st) return; e.preventDefault();
    const {W,dpr}=padSize(), g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.strokeStyle=cssv('--ink'); g.lineWidth=Math.max(2.5,W/150); g.lineCap='round'; g.lineJoin='round';
    for(const ev of (e.getCoalescedEvents?e.getCoalescedEvents():[])[0]? e.getCoalescedEvents() : [e]){ const q=pt(ev), s=PAD.st, n=s.length;
      if(Math.abs(q[0]-s[n-2])+Math.abs(q[1]-s[n-1])<0.002) continue; g.beginPath(); g.moveTo(s[n-2]*W,s[n-1]*W); g.lineTo(q[0]*W,q[1]*W); g.stroke(); s.push(q[0],q[1]); } });
  const up=e=>{ if(e.pointerId!==PAD.id) return; PAD.id=null; if(PAD.st){ PAD.st=null; padChanged(); } };
  cv.addEventListener('pointerup',up); cv.addEventListener('pointercancel',up);
  $('clrUndo').onclick=()=>{ if(CLR.ink&&CLR.ink.length){ CLR.ink.pop(); padChanged(); } };
  $('clrWipe').onclick=()=>{ CLR.ink=[]; padChanged(); };
  $('bPad').onclick=()=>clrOpen();
  addEventListener('resize',()=>{ if($('clrDlg').open) padDraw(); }); }
// ---------- flight replay: a GPX track (file, or a flight from Options → Flight logs) played through the app at 1–10×, as the
// simulator (so nothing is logged). Position interpolated between fixes; GS and track from the fixes; altitude from <ele>.
// The app's clock is not shifted: tower hours, last light and NOTAM times are for now, not for the flight.
const RP={pts:[],i:0,on:false,wall:0,t:0,spd:5,timer:null,tx:[]};
function rpLoad(pts,name,tx){ RP.tx=(tx||pts.tx||[]).slice().sort((a,b)=>a[0]-b[0]); pts=pts.filter(p=>p.t&&p.la!=null).sort((a,b)=>a.t-b.t); if(pts.length<2){ $('rpStat').textContent='No timed track points in that file.'; return; }
  RP.pts=pts; RP.t=pts[0].t; RP.i=0; $('rpPos').max=String(pts[pts.length-1].t-pts[0].t); $('rpPos').value='0'; $('rpBox').hidden=false;
  if(!st.sim) setSim(true); setFly(false); rpShow(); $('rpStat').textContent=`${name||'Track'}: ${pts.length} fixes, ${hmm(pts[pts.length-1].t-pts[0].t)}`; }
function rpParseGpx(txt){ const d=new DOMParser().parseFromString(txt,'application/xml'), out=[];
  for(const p of d.querySelectorAll('trkpt,rtept')){ const t=p.querySelector('time'), e=p.querySelector('ele'), ds=p.querySelector('desc');
    const g=ds&&/gs (\d+)/.exec(ds.textContent), tr=ds&&/trk (\d+)/.exec(ds.textContent);
    out.push({t:t?Date.parse(t.textContent):null, la:+p.getAttribute('lat'), lo:+p.getAttribute('lon'), alt:e?+e.textContent*3.28084:null, gs:g?+g[1]:null, trk:tr?+tr[1]:null}); }
  out.tx=[]; for(const w of d.querySelectorAll('wpt')){ const ty=w.querySelector('type'), t=w.querySelector('time'), ds=w.querySelector('desc');   // radio transcripts saved by this app
    if(ty&&/^radio/.test(ty.textContent)&&t&&ds) out.tx.push([Date.parse(t.textContent),+w.getAttribute('lat'),+w.getAttribute('lon'),null,ds.textContent,/callsign/.test(ty.textContent)?1:0]); }
  return out; }
function rpShow(){ const P=RP.pts; if(!P.length) return; let i=RP.i; while(i>0&&P[i].t>RP.t) i--; while(i<P.length-2&&P[i+1].t<=RP.t) i++; RP.i=i;
  const a=P[i], b=P[Math.min(i+1,P.length-1)], f=b.t>a.t? Math.max(0,Math.min(1,(RP.t-a.t)/(b.t-a.t))) : 0;
  const la=a.la+(b.la-a.la)*f, lo=a.lo+(b.lo-a.lo)*f; const [d,brg]=distBrg(a.la,a.lo,b.la,b.lo), dt=(b.t-a.t)/3600e3;
  st.pos=[la,lo]; st.acc=0; st.alt= a.alt!=null&&b.alt!=null? a.alt+(b.alt-a.alt)*f : a.alt;
  st.gs= a.gs!=null? a.gs : dt>0? d/dt : 0; if(d>0.01) st.trk= brg; else if(a.trk!=null) st.trk=a.trk; st.simHdg=st.trk;
  $('simPos').value=la.toFixed(5)+', '+lo.toFixed(5); $('simAlt').value=st.alt!=null?String(Math.round(st.alt)):''; $('simGs').value=String(Math.round(st.gs||0)); if(st.trk!=null) $('simTrk').value=fmt3(st.trk-variation(la,lo));
  try{ sttRow(); }catch(e){}
  $('rpPos').value=String(RP.t-P[0].t); $('rpTime').textContent=`${hmm(RP.t-P[0].t)} / ${hmm(P[P.length-1].t-P[0].t)} · ${new Date(RP.t).toISOString().slice(11,16)}Z`;
  simStatus(); fpLogFix(); render(); }
function rpPlay(on){ RP.on=on; $('rpPlay').textContent=on?'❚❚':'▶'; clearInterval(RP.timer); RP.timer=null;
  if(on){ if(RP.t>=RP.pts[RP.pts.length-1].t) RP.t=RP.pts[0].t; RP.wall=performance.now();
    RP.timer=setInterval(()=>{ const now=performance.now(); RP.t+= (now-RP.wall)*RP.spd; RP.wall=now; if(RP.t>=RP.pts[RP.pts.length-1].t){ RP.t=RP.pts[RP.pts.length-1].t; rpShow(); rpPlay(false); return; } rpShow(); },250); } }
$('rpFile').addEventListener('change',async e=>{ const f=e.target.files[0]; if(!f) return; rpLoad(rpParseGpx(await f.text()),f.name); e.target.value=''; });
$('rpPlay').onclick=()=>rpPlay(!RP.on);
$('rpSpd').onchange=()=>{ RP.spd=+$('rpSpd').value; };
$('rpPos').addEventListener('input',()=>{ RP.t=RP.pts[0].t+(+$('rpPos').value); RP.i=0; rpShow(); });
$('rpStop').onclick=()=>{ rpPlay(false); $('rpBox').hidden=true; RP.pts=[]; };
// ---------- logbook: legs from logLegs, with your edits (rcnz_logEd {key:{from,to,ldg,del,merge}}; key = off time) and a
// permanent summary (rcnz_logbook {key:{off,on,from,to,ldg,night,nm,hi}}) so 7/28/365-day totals outlive the 90-day fix log.
// Night = minutes after last light / before first light (civil twilight) at the departure point, sampled every 2 min.
const LOGED=ls.get('logEd',{}), LOGBK=ls.get('logbook',{});
function nightMin(la,lo,off,on){ let n=0; for(let t=off;t<on;t+=120e3){ const L=lastLight(la,lo,t); if(L&&L.night) n+=Math.min(2,(on-t)/60e3); } return Math.round(n); }
function legsEdited(legs){ const out=[];
  for(const l of legs){ const k=String(l.off), e=LOGED[k]||{}, x={...l,key:k,from:e.from||l.from,to:e.to||l.to,ldg:e.ldg!=null?e.ldg:1,del:!!e.del,merge:!!e.merge};
    if(x.night==null) x.night= l.la!=null? nightMin(l.la,l.lo,l.off,l.on) : 0;
    const p=out[out.length-1];
    if(x.merge&&p&&!p.del){ p.on=x.on; p.to=x.to; p.nm+=x.nm; p.hi=Math.max(p.hi??-1e9,x.hi??-1e9); p.ldg+=x.ldg; p.night+=x.night; p.merged=(p.merged||0)+1; x.hidden=true; }
    out.push(x); }
  return out.filter(x=>!x.hidden); }
function logbookStore(legs,raw){ let ch=false; const keep=new Set(legs.map(l=>l.key)); for(const r of raw||[]){ const k=String(r.off); if(!keep.has(k)&&LOGBK[k]&&!LOGBK[k].gone){ LOGBK[k]={off:r.off,del:true,gone:true}; ch=true; } }   // merged away: kept as a marker so a Drive logbook row can't bring it back
  const reg=($('cSign')&&$('cSign').value||'').toUpperCase()||undefined, typ=$('cType')&&$('cType').value||undefined;
  for(const l of legs){ const o=LOGBK[l.key]||{}, v={off:l.off,on:l.on,from:l.from,to:l.to,ldg:l.del?0:l.ldg,night:l.night,nm:Math.round(l.nm*10)/10,hi:l.hi,del:l.del||undefined,ac:o.ac||reg,ty:o.ty||typ};   // aircraft as it was when the leg was first logged   // merged-away legs leave the summary
    if(JSON.stringify(LOGBK[l.key])!==JSON.stringify(v)){ LOGBK[l.key]=v; ch=true; } } if(ch) ls.set('logbook',LOGBK); }
// every leg ever logged (the permanent summary, not just the 90-day fix log), oldest first, in logCsv's shape
function logbookLegs(){ return Object.values(LOGBK).filter(v=>!v.del).sort((a,b)=>a.off-b.off); }
// Logbook.csv rows from another phone or an older install (found in Drive) go into the summary, so the CSV never loses history.
// Times come back to the minute from the local date and off/on local columns; a row matching a leg already here (off within 2 min) is skipped.
function logbookFromCsv(text){ const rows=csvRows(text); if(!rows.length||rows[0][0]!=='Date (local)') return 0; const H=rows[0], c=n=>H.indexOf(n); let n=0;
  const have=Object.values(LOGBK).map(v=>v.off);
  for(const r of rows.slice(1)){ const d=r[c('Date (local)')], a=r[c('Off local')], b=r[c('On local')]; if(!/^\d{4}-\d\d-\d\d$/.test(d||'')||!/^\d\d:\d\d$/.test(a||'')||!/^\d\d:\d\d$/.test(b||'')) continue;
    const off=new Date(d+'T'+a+':00').getTime(); let on=new Date(d+'T'+b+':00').getTime(); if(on<off) on+=86400e3; if(!isFinite(off)) continue;
    if(have.some(t=>Math.abs(t-off)<=120e3)) continue;
    const num=k=>{ const v=parseFloat(r[c(k)]); return isFinite(v)?v:undefined; };
    LOGBK['csv'+off]={off,on,from:r[c('From')]||'',to:r[c('To')]||'',ldg:num('Landings')??1,night:Math.round((num('Night hrs')||0)*60),nm:num('Distance NM')??0,hi:num('Max alt ft'),ac:r[c('Aircraft')]||undefined,ty:r[c('Type')]||undefined};
    have.push(off); n++; }
  if(n) ls.set('logbook',LOGBK); return n; }
function csvRows(t){ const out=[]; let row=[], f='', q=false;
  for(let i=0;i<t.length;i++){ const ch=t[i];
    if(q){ if(ch==='"'){ if(t[i+1]==='"'){ f+='"'; i++; } else q=false; } else f+=ch; }
    else if(ch==='"') q=true; else if(ch===','){ row.push(f); f=''; } else if(ch==='\n'||ch==='\r'){ if(ch==='\r'&&t[i+1]==='\n') i++; row.push(f); f=''; if(row.length>1||row[0]) out.push(row); row=[]; } else f+=ch; }
  if(f||row.length){ row.push(f); out.push(row); } return out; }
function logTotals(){ const now=Date.now(), V=Object.values(LOGBK).filter(v=>!v.del);
  return [7,28,365].map(d=>{ const S=V.filter(v=>v.off>now-d*86400e3); const ms=S.reduce((a,v)=>a+v.on-v.off,0);
    return {d, n:S.length, ms, night:S.reduce((a,v)=>a+(v.night||0),0), ldg:S.reduce((a,v)=>a+(v.ldg||0),0)}; }); }
function tilesOpts(){ const P=tilesOffFor('phone'), T=tilesOffFor('tab'), now=tilesKey()==='tilesOffTab'?'tab':'phone';
  const cb=(k,m,off)=>`<label class="tl-cb${now===m?' now':''}"><input type="checkbox" data-tile="${k}" data-m="${m}"${off.has(k)?'':' checked'} aria-label="${m==='tab'?'Tablet':'Phone'}: ${esc(TILES.find(t=>t[0]===k)[1])}"><small>${m==='tab'?'Tablet':'Phone'}</small></label>`;
  $('optsTiles').innerHTML=`<div class="tl-row tl-head"><span>Tile</span><small class="tl-h${now==='phone'?' now':''}">Phone</small><small class="tl-h${now==='tab'?' now':''}">Tablet</small></div>`+
    TILES.map(([k,l])=>{ const ex=TILE_EX[k]; return `<div class="tl-row">${cb(k,'phone',P)}${cb(k,'tab',T)}<span class="tl-n">${esc(l)}</span><span class="tpv" aria-hidden="true"><span class="status">${typeof ex==='function'?ex():ex||''}</span></span></div>`; }).join(''); }
$('optsTiles').addEventListener('change',e=>{ const c=e.target.closest('[data-tile]'); if(!c) return; const m=c.dataset.m==='tab'?'tab':'phone', off=tilesOffFor(m);
  if(c.checked) off.delete(c.dataset.tile); else off.add(c.dataset.tile); ls.set(m==='tab'?'tilesOffTab':'tilesOff',[...off]); tilesLayout(); });
matchMedia('(max-width:370px)').addEventListener('change',tilesLayout);
tilesLayout();
$('optCtafSplit').checked=ls.get('ctafSplit',true);
$('optCtafSplit').addEventListener('change',()=>{ ls.set('ctafSplit',$('optCtafSplit').checked); $('optCtafSplit127').disabled=!$('optCtafSplit').checked; render(); });
$('optCtafSplit127').checked=ls.get('ctafSplit127',false); $('optCtafSplit127').disabled=!$('optCtafSplit').checked;
$('optTerRainbow').checked=ls.get('terRainbow',true); $('optTerRainbow').addEventListener('change',()=>{ ls.set('terRainbow',$('optTerRainbow').checked); legUI(); render(); });
$('optCtafSplit127').addEventListener('change',()=>{ ls.set('ctafSplit127',$('optCtafSplit127').checked); render(); });
$('optsDlg').addEventListener('click',e=>{ if(e.target===$('optsDlg')) $('optsDlg').close(); });   // tap outside the box
$('optsCharts').addEventListener('change',e=>{ const cb=e.target.closest('[data-sheet]'); if(!cb) return;
  const sel=chartSel(); if(cb.checked) sel.add(cb.dataset.sheet); else sel.delete(cb.dataset.sheet); chartSetSel(sel); });
function chartSetSel(sel){ ls.set('chartSel',[...sel]); chartMerge(); chartUI(); render(); CH.again=true; chartsPrecache(); if($('optsDlg').open) optsRender(); }
/* ---------- where each chart is (Options → Chart downloads, chart underlay): footprints, locator maps, charts in view ----------
   A panel's outline in lat/lon is its clip (PDF pt), densified and taken back through chartPt (inverse affine / similarity,
   inverse Lambert). The locator maps draw Australia from AUS_MASK (tools/ausmask.py) in a plate carrée squeezed by cos 27°. */
const CHV={hi:null, ov:null, msk:new Map()};
function lccInvP(pr,x,y){ lccFwdP(pr,0,0); const c=LCCP.get(pr.join()), dy=c.r0-y, s=Math.sign(c.F)||1, r=s*Math.hypot(x,dy), th=Math.atan2(x/r,dy/r);
  return [(2*Math.atan(Math.pow(c.R_*c.F/r,1/c.n))-Math.PI/2)/c.rad, (th/c.n+c.l0)/c.rad]; }
function panLL(pan){ if(pan.ll) return pan.ll; const pr=pan.proj||[-36,-39,-37.8,145];
  let inv; if(pan.aff){ const [a,b,c,d,e,f]=pan.aff, det=a*e-b*d; inv=(X,Y)=>{ const u=X-c, v=Y-f; return [(e*u-b*v)/det,(-d*u+a*v)/det]; }; }
  else { const [a,b,c,d]=pan.sim, det=-a*a-b*b; inv=(X,Y)=>{ const u=X-c, v=Y-d; return [(-a*u-b*v)/det,(-b*u+a*v)/det]; }; }
  const C=pan.clip, out=[];
  for(let i=0;i<C.length;i++){ const A=C[i], B=C[(i+1)%C.length], n=Math.max(1,Math.ceil(Math.hypot(B[0]-A[0],B[1]-A[1])/40));
    for(let k=0;k<n;k++){ const [x,y]=inv(A[0]+(B[0]-A[0])*k/n, A[1]+(B[1]-A[1])*k/n); out.push(lccInvP(pr,x,y)); } }
  return pan.ll=out; }
const sheetPans=id=>{ const sh=CHART_SHEETS.find(s=>s.sheet===id); return sh? sh.panels.filter(p=>p.clip&&(p.aff||p.sim)) : []; };
function llIn(poly,la,lo){ let c=false; for(let i=0,j=poly.length-1;i<poly.length;j=i++){ const [ai,oi]=poly[i], [aj,oj]=poly[j];
  if((ai>la)!==(aj>la)&&lo<(oj-oi)*(la-ai)/(aj-ai)+oi) c=!c; } return c; }
const panBB=p=>{ if(p.bb) return p.bb; const L=panLL(p); let a0=90,a1=-90,o0=360,o1=-360; for(const [a,o] of L){ a0=Math.min(a0,a); a1=Math.max(a1,a); o0=Math.min(o0,o); o1=Math.max(o1,o); } return p.bb=[a0,a1,o0,o1]; };
const sheetHas=(id,la,lo)=>sheetPans(id).some(p=>{ const b=panBB(p); return la>=b[0]&&la<=b[1]&&lo>=b[2]&&lo<=b[3]&&llIn(panLL(p),la,lo); });
const sheetArea=id=>sheetPans(id).reduce((t,p)=>{ const L=panLL(p); let a=0; for(let i=0,j=L.length-1;i<L.length;j=i++) a+=(L[j][1]+L[i][1])*(L[j][0]-L[i][0]); return t+Math.abs(a/2); },0);
// the map view now: its four corners (and a 9 x 9 grid of points across it) in lat/lon
function chViewPts(){ if(!MAP.inv||!MAP.W||!MAP.H||!st.pos) return null; const pts=[]; for(let j=0;j<9;j++) for(let i=0;i<9;i++) pts.push(MAP.inv(MAP.W*i/8,MAP.H*j/8)); return pts; }
function chViewPoly(){ if(!MAP.inv||!MAP.W||!st.pos) return null; const W=MAP.W, H=MAP.H, P=[]; for(const [x0,y0,x1,y1] of [[0,0,W,0],[W,0,W,H],[W,H,0,H],[0,H,0,0]]) for(let k=0;k<8;k++) P.push(MAP.inv(x0+(x1-x0)*k/8,y0+(y1-y0)*k/8)); return P; }
// site sheets covering any part of the map view (kind: '' = all, else VTC / VNC / WAC)
function chartsInView(kind){ const V=chViewPts(); if(!V) return null;
  return CH.site.filter(s=>(!kind||s.kind===kind||(CHART_SHEETS.find(x=>x.sheet===s.sheet)||{}).kind===kind)&&V.some(([la,lo])=>sheetHas(s.sheet,la,lo))).map(s=>s.sheet); }
const sheetKind=id=>(CHART_SHEETS.find(x=>x.sheet===id)||{}).kind||'';
// Australia as a picture: cached per size and theme
function ausImg(W,H,fr){ const k=W+'x'+H+'|'+fr.join()+'|'+themeKey(); let c=CHV.msk.get(k); if(c) return c;
  c=document.createElement('canvas'); c.width=W; c.height=H; const g=c.getContext('2d'); g.fillStyle=cssv('--dim');   // solid here; faded once where it's drawn (rows that land on the same pixel row would double up)
  const M=AUS_MASK; if(M){ const rows=M.r.split(';'), sx=W/(fr[2]-fr[0]), sy=H/(fr[1]-fr[3]);
    rows.forEach((row,j)=>{ if(!row) return; let i=0, land=false; const y=Math.floor((fr[1]-(M.y0-j*M.d))*sy), y1=Math.floor((fr[1]-(M.y0-(j+1)*M.d))*sy), h=Math.max(1,y1-y);   // whole pixels: no seams between rows
      for(const t of row.split(',')){ const n=parseInt(t,36); if(land&&n){ const x=Math.floor((M.x0+i*M.d-fr[0])*sx); g.fillRect(x, y, Math.max(1,Math.floor((M.x0+(i+n)*M.d-fr[0])*sx)-x), h); } i+=n; land=!land; } }); }
  if(CHV.msk.size>20) CHV.msk.clear(); CHV.msk.set(k,c); return c; }
const CH_FR=[111,-8.5,155,-44.5];   // west, north, east, south (degrees)
function chProj(W,H,fr){ return (la,lo)=>[(lo-fr[0])/(fr[2]-fr[0])*W, (fr[1]-la)/(fr[1]-fr[3])*H]; }
function chPoly(g,L,P){ g.beginPath(); L.forEach(([la,lo],i)=>{ const [x,y]=P(la,lo); if(i) g.lineTo(x,y); else g.moveTo(x,y); }); g.closePath(); }
// a sheet's area on a locator map; off the map (Christmas, Cocos, Norfolk, Lord Howe) as a marker on the edge
function chSheet(g,id,P,W,H,on,hi,lw=1.5){ const acc=cssv('--accent'), dim=cssv('--dim');
  for(const p of sheetPans(id)){ const L=panLL(p), c=L.reduce((a,q)=>[a[0]+q[0]/L.length,a[1]+q[1]/L.length],[0,0]), [cx,cy]=P(c[0],c[1]);
    if(cx<0||cx>W||cy<0||cy>H){ const x=Math.min(W-5,Math.max(5,cx)), y=Math.min(H-5,Math.max(5,cy)); g.fillStyle=on||hi?acc:dim; g.beginPath(); g.arc(x,y,hi?5:3.5,0,7); g.fill(); continue; }
    chPoly(g,L,P); g.lineWidth=hi?lw+1.5:lw; g.setLineDash(on?[]:hi?[5,3]:[3,2.5]);   // highlighted but not ticked: a bold dashed outline, no fill (a fill would look ticked)
    if(on){ g.globalAlpha=hi?.45:.22; g.fillStyle=acc; g.fill(); g.globalAlpha=1; g.strokeStyle=acc; } else if(hi) g.strokeStyle=acc; else { g.strokeStyle=dim; if(sheetKind(id)==='WAC'){ g.globalAlpha=.4; g.lineWidth=1; } }
    g.stroke(); g.setLineDash([]); g.globalAlpha=1; } }
function chCanvas(cv){ const dpr=window.devicePixelRatio||1, W=cv.clientWidth||cv.width, H=cv.clientHeight||cv.height;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){ cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); }
  const g=cv.getContext('2d'); g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cv.width,cv.height); g.setTransform(dpr,0,0,dpr,0,0); return {g,W,H,dpr}; }
function chThumbs(){ const sel=chartSel();
  for(const cv of document.querySelectorAll('#optsCharts canvas[data-th]')){ const id=cv.dataset.th, {g,W,H,dpr}=chCanvas(cv), P=chProj(W,H,CH_FR);
    g.globalAlpha=.32; g.drawImage(ausImg(Math.round(W*dpr),Math.round(H*dpr),CH_FR),0,0,W,H); g.globalAlpha=1; chSheet(g,id,P,W,H,true,false,1.2);
    let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for(const pn of sheetPans(id)) for(const q of panLL(pn)){ const [x,y]=P(q[0],q[1]); x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y); }
    if(x1-x0<8&&y1-y0<8&&x0>=0&&x1<=W){ g.strokeStyle=cssv('--accent'); g.lineWidth=1.5; g.beginPath(); g.arc((x0+x1)/2,(y0+y1)/2,6.5,0,7); g.stroke(); } } }   // a small sheet: ring it so it shows
function chOvDraw(){ const cv=$('chOv'); if(!cv||!cv.clientWidth) return; const {g,W,H,dpr}=chCanvas(cv), P=chProj(W,H,CH_FR), sel=chartSel();
  g.globalAlpha=.32; g.drawImage(ausImg(Math.round(W*dpr),Math.round(H*dpr),CH_FR),0,0,W,H); g.globalAlpha=1;
  const ord=CH.site.map(s=>s.sheet).sort((a,b)=>sheetArea(b)-sheetArea(a));   // big sheets first, so the small ones stay visible on top
  for(const id of ord) if(!sel.has(id)) chSheet(g,id,P,W,H,false,false);
  for(const id of ord) if(sel.has(id)) chSheet(g,id,P,W,H,true,false);
  if(CHV.hi) chSheet(g,CHV.hi,P,W,H,sel.has(CHV.hi),true);
  const V=chViewPoly(); if(V){ chPoly(g,V,P); g.strokeStyle='#d22'; g.lineWidth=2; g.stroke(); const [x,y]=P(st.pos[0],st.pos[1]); g.fillStyle='#d22'; g.beginPath(); g.arc(x,y,3,0,7); g.fill(); }
  if(CHV.hi){ const s=CH.site.find(x=>x.sheet===CHV.hi); if(s){ g.font='600 12px '+cssv('--f-label'); const t=s.name+(sel.has(s.sheet)?' · ticked':' · not ticked'), w=g.measureText(t).width;
    g.fillStyle=cssv('--panel'); g.globalAlpha=.9; g.fillRect(6,H-24,w+12,19); g.globalAlpha=1; g.fillStyle=cssv('--ink'); g.fillText(t,12,H-10); } } }
// the smallest sheet under a point of the locator map (VTC before VNC before WAC)
function chOvPick(x,y){ const cv=$('chOv'), W=cv.clientWidth, H=cv.clientHeight, fr=CH_FR, la=fr[1]-y/H*(fr[1]-fr[3]), lo=fr[0]+x/W*(fr[2]-fr[0]);
  const hit=CH.site.map(s=>s.sheet).filter(id=>sheetHas(id,la,lo)).sort((a,b)=>sheetArea(a)-sheetArea(b));
  if(hit.length) return hit[0];
  const P=chProj(W,H,fr); for(const s of CH.site) for(const p of sheetPans(s.sheet)){ const L=panLL(p), c=L.reduce((a,q)=>[a[0]+q[0]/L.length,a[1]+q[1]/L.length],[0,0]), [cx,cy]=P(c[0],c[1]);   // an island sheet's edge marker
    if((cx<0||cx>W||cy<0||cy>H)&&Math.hypot(Math.min(W-5,Math.max(5,cx))-x,Math.min(H-5,Math.max(5,cy))-y)<12) return s.sheet; }
  return null; }
function chViewUI(){ chPlanUI(); const k=chKindNow(), L=chartsInView(k), sel=chartSel(), mb=ids=>(ids.reduce((t,id)=>t+((CH.site.find(s=>s.sheet===id)||{}).bytes||0),0)/1048576).toFixed(0);
  $('chView').disabled=$('chOnly').disabled=!L;
  if(!L){ $('chViewNote').textContent='The map view buttons need the map: once there is a GPS position (or the simulator), they use what the map shows.'; return; }
  const add=L.filter(id=>!sel.has(id)), out=[...sel].filter(id=>!L.includes(id)&&CH.site.some(s=>s.sheet===id));
  $('chView').textContent= add.length? `Tick ${add.length} more in this map view (+${mb(add)} MB)` : 'All charts in this map view are ticked';
  $('chView').disabled=!add.length; $('chOnly').disabled=!out.length&&!add.length;
  $('chOnly').textContent= out.length? `Only this view (untick ${out.length}, −${mb(out)} MB)` : 'Only charts in this view';
  $('chViewNote').textContent= L.length? `In this map view (${rngTxt(MAP.range)} range): ${L.map(id=>(CH.site.find(s=>s.sheet===id)||{}).name||id).join(', ')}.` : 'No chart covers this map view.'; }
$('chView').onclick=()=>{ const L=chartsInView(chKindNow())||[], sel=chartSel(); for(const id of L) sel.add(id); chartSetSel(sel); };
$('chOnly').onclick=()=>{ const L=chartsInView(chKindNow())||[], sel=chartSel(), keep=new Set([...sel].filter(id=>L.includes(id)||!CH.site.some(s=>s.sheet===id))); for(const id of L) keep.add(id);
  const gone=[...sel].filter(id=>!keep.has(id)); if(gone.length&&!confirm(`Untick ${gone.length} chart${gone.length>1?'s':''} outside this view? Their stored tiles are removed from this device.`)) return; chartSetSel(keep); };
{ const cv=$('chOv'); const xy=e=>{ const r=cv.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top]; };
  cv.addEventListener('click',e=>{ const id=chOvPick(...xy(e)); if(!id) return; const sel=chartSel(); if(sel.has(id)) sel.delete(id); else sel.add(id); CHV.hi=id; chartSetSel(sel); chOvDraw();
    clearTimeout(CHV.hiT); CHV.hiT=setTimeout(()=>{ if(CHV.hi===id){ CHV.hi=null; chOvDraw(); } },2500); });   // a touch has no pointerleave: the tap's highlight (and name) go after 2.5 s
  cv.addEventListener('pointermove',e=>{ if(e.pointerType==='touch') return; const id=chOvPick(...xy(e)); if(id!==CHV.hi){ CHV.hi=id; chOvDraw(); } });
  cv.addEventListener('pointerleave',()=>{ if(CHV.hi){ CHV.hi=null; chOvDraw(); } });
  const rowHi=e=>{ const r=e.target.closest('label[data-row]'); const id=r? r.dataset.row : null; if(id!==CHV.hi){ CHV.hi=id; for(const l of $('optsCharts').querySelectorAll('label.hi')) l.classList.remove('hi'); if(r) r.classList.add('hi'); chOvDraw(); } };
  $('optsCharts').addEventListener('pointerover',rowHi); $('optsCharts').addEventListener('focusin',rowHi);
  if(window.ResizeObserver) new ResizeObserver(()=>{ if($('optsDlg').open) chOvDraw(); }).observe(cv); }
/* ---------- chart list: kind tabs and search (CHV.kind '' | VTC | VNC | WAC | 'on' = ticked; CHV.q), charts along the plan,
   and Show on the map (the thumbnail button). The view and plan buttons follow the tab (Ticked counts as all kinds). */
CHV.kind=''; CHV.q='';
const chKindNow=()=>/^(VTC|VNC|WAC)$/.test(CHV.kind)? CHV.kind : '';
const chOfKind=(id,k)=>!k||sheetKind(id)===k||(CH.site.find(s=>s.sheet===id)||{}).kind===k;
// a place typed in the search box (aerodrome, waypoint, town): the point, if the text names one
function chFindPlace(q){ if(q.length<3) return null; try{ return findPoint(q.toUpperCase()); }catch(e){ return null; } }
function chFilter(){ const sel=chartSel(), q=CHV.q.trim(), Q=q.toLowerCase(), pl=q? chFindPlace(q) : null;
  const byName=id=>{ const s=CH.site.find(x=>x.sheet===id)||{}; return (s.name||'').toLowerCase().includes(Q)||id.toLowerCase().includes(Q); };
  const tabs=[['','All'],['VTC','VTC'],['VNC','VNC'],['WAC','WAC'],['on','Ticked']];
  const cnt=k=>CH.site.filter(s=>k==='on'? sel.has(s.sheet) : chOfKind(s.sheet,k)).length;
  $('chTabs').innerHTML=tabs.filter(([k])=>!k||k==='on'||cnt(k)).map(([k,t])=>`<button type="button" class="btn" role="tab" data-k="${k}" aria-selected="${CHV.kind===k}">${t}<small>${cnt(k)}</small></button>`).join('');
  let shown=0, viaPlace=0;
  for(const l of $('optsCharts').querySelectorAll('label[data-row]')){ const id=l.dataset.row;
    const kOk= CHV.kind==='on'? sel.has(id) : chOfKind(id,CHV.kind), nm=!q||byName(id), at=!!(pl&&sheetHas(id,pl.la,pl.lo)), on=kOk&&(nm||at);
    l.hidden=!on; if(on){ shown++; if(at&&!nm) viaPlace++; } }
  $('chFindNote').textContent= !q&&!CHV.kind? '' : shown? `${shown} chart${shown>1?'s':''}${pl?` (covering ${pl.c||''}${pl.n&&pl.n!==pl.c?' '+titleCase(String(pl.n)):''}${viaPlace?'':''})`:''}` : `No chart${q?' matches "'+q+'"':''}${CHV.kind?' in this tab':''}.`; }
$('chTabs').addEventListener('click',e=>{ const b=e.target.closest('[data-k]'); if(!b) return; CHV.kind=b.dataset.k; chFilter(); chViewUI(); });
{ let t=0; $('chFind').addEventListener('input',()=>{ clearTimeout(t); t=setTimeout(()=>{ CHV.q=$('chFind').value; chFilter(); },150); }); }
// charts the flight plan crosses (the legs and 3 NM either side)
function chartsOnPlan(kind){ if(!FP||FP.pts.length<2) return null; const S=routeSamples(FP.pts);
  return CH.site.filter(s=>chOfKind(s.sheet,kind)&&S.some(([la,lo])=>sheetHas(s.sheet,la,lo))).map(s=>s.sheet); }
function chPlanUI(){ const L=chartsOnPlan(chKindNow()), sel=chartSel(), b=$('chPlan'); if(!L){ b.hidden=true; return; } b.hidden=false;
  const add=L.filter(id=>!sel.has(id)), mb=(add.reduce((t,id)=>t+((CH.site.find(s=>s.sheet===id)||{}).bytes||0),0)/1048576).toFixed(0);
  b.disabled=!add.length; b.textContent= add.length? `Tick ${add.length} along the flight plan (+${mb} MB)` : `All ${L.length} charts along the plan are ticked`;
  b.title='The plan crosses: '+L.map(id=>(CH.site.find(s=>s.sheet===id)||{}).name||id).join(', '); }
function chPlanTick(){ const L=chartsOnPlan(chKindNow())||[], sel=chartSel(); for(const id of L) sel.add(id); chartSetSel(sel); }
$('chPlan').onclick=chPlanTick;
$('pcOut').addEventListener('click',e=>{ if(!e.target.closest('[data-chplan]')) return; const L=chartsOnPlan('')||[], sel=chartSel(); for(const id of L) sel.add(id); chartSetSel(sel); setTimeout(pcRun,50); });
// show a chart's area on the map: centred on it, zoomed to fit, its outline drawn for 10 s
function chartShow(id){ const pans=sheetPans(id), s=CH.site.find(x=>x.sheet===id)||{}; if(!pans.length) return;
  if(!st.pos){ $('chFindNote').textContent='The map shows once there is a GPS position (or the simulator).'; return; }
  let a0=90,a1=-90,o0=360,o1=-360; for(const p of pans){ const b=panBB(p); a0=Math.min(a0,b[0]); a1=Math.max(a1,b[1]); o0=Math.min(o0,b[2]); o1=Math.max(o1,b[3]); }
  // fit: the map's range is the distance from the centre to the edge of the shorter side (scale = min(W,H)·0.46/range); track up puts
  // the centre at 62% of the height; turned (track up / by hand), the sheet can be at any angle, so fit its half diagonal
  const ca=(a0+a1)/2, co=(o0+o1)/2, h=(a1-a0)*30, w=(o1-o0)*30*Math.cos(ca*R), W=MAP.W||300, H=MAP.H||300, m=Math.min(W,H)*0.46;
  const cyf= MAP.up==='trk'? 0.62 : MAP.up==='free'? (MAP.cyF||0.5) : 0.5, hW=W/2, hH=Math.min(cyf,1-cyf)*H;
  const rg= MAP.up==='north'? Math.max(w*m/hW, h*m/hH) : Math.hypot(w,h)*m/Math.min(hW,hH);
  MAP.pan=[ca,co]; MAP.range=Math.min(320,Math.max(2.5,rg*1.05)); ls.set('mapRange',MAP.range);
  MAP.chHi={id,name:s.name||id,t:Date.now()}; clearTimeout(chartShow.t); chartShow.t=setTimeout(()=>{ MAP.chHi=null; if(MAP.last) drawMap(...MAP.last); },10100);
  if($('optsDlg').open) $('optsDlg').close(); if($('chartBox').open) $('chartBox').open=false;
  if(!document.body.classList.contains('fsm')) $('mapSec').scrollIntoView({block:'start'});
  render(); }
$('optsCharts').addEventListener('click',e=>{ const b=e.target.closest('[data-go]'); if(!b) return; e.preventDefault(); e.stopPropagation(); chartShow(b.dataset.go); });
// chart underlay pop-up: every chart covering this view on (downloads them), or Options at the chart list
function chartViewBtn(){ const L=chartsInView(''), sel=chartSel(); const add=L? L.filter(id=>!sel.has(id)) : [];
  $('chartView').disabled=!add.length; $('chartView').textContent= !L? 'Turn on every chart in this view' : add.length? `Turn on every chart in this view (+${add.length})` : 'Every chart in this view is on';
  $('chartViewNote').textContent= L&&add.length? 'Adds: '+add.map(id=>(CH.site.find(s=>s.sheet===id)||{}).name||id).join(', ')+'. They download in the background with signal and are kept for offline use.' : ''; }
$('chartView').onclick=()=>{ const L=chartsInView('')||[], sel=chartSel(); for(const id of L) sel.add(id); CH.on=true; ls.set('mapCharts',true); chartSetSel(sel); chartViewBtn(); };
$('chartPick').onclick=()=>{ $('chartBox').open=false; $('bOpts').click(); setTimeout(()=>{ const b=$('chMapBox'); if(b) b.scrollIntoView({block:'start'}); },60); };
$('chartBox').addEventListener('toggle',()=>{ if($('chartBox').open) chartViewBtn(); });
async function chartIndexLoad(){
  const c=await caches.open(CH_CACHE);
  try{ const r=await c.match('charts/local.json'); CH.local=r? await r.json() : []; }catch(e){ CH.local=[]; }
  try{ const r=await fetch('charts/index.json',{cache:'no-cache'}); if(!r.ok) throw 0; CH.site=await r.clone().json(); await c.put('charts/index.json',r); }
  catch(e){ try{ const r=await c.match('charts/index.json'); CH.site=r? await r.json() : []; }catch(e2){ CH.site=[]; } }
  chartMerge(); chartUI(); render(); chartsPrecache();
}
async function chartIndexSave(){ const c=await caches.open(CH_CACHE); await c.put('charts/local.json', new Response(JSON.stringify(CH.local),{headers:{'Content-Type':'application/json'}})); chartMerge(); }
const chartUrl=(e,L,i,j)=>`charts/${e.dir}/${L}/${i}_${j}.jpg`;
async function chartsPrecache(){ // download every site tile not yet stored (4 at a time), and drop tiles of old editions
  if(CH.pre){ CH.again=true; return; } CH.pre=true; CH.again=false;
  try{
    const c=await caches.open(CH_CACHE), keys=(await c.keys()).map(k=>new URL(k.url).pathname), have=new Set(keys.map(p=>p.slice(p.indexOf('/charts/')+1)));
    const dirs=new Set(CH.idx.map(e=>e.dir));
    for(const p of keys){ const rel=p.slice(p.indexOf('/charts/')+1), d=rel.split('/')[1]; if(rel.split('/').length>2 && !dirs.has(d)) await c.delete(p); }
    const todo=[]; let need=0;
    for(const e of CH.idx) if(e.src==='site') e.levels.forEach((lv,L)=>(lv.tiles||[]).forEach(([i,j])=>{ need++; const u=chartUrl(e,L,i,j); if(!have.has(u)) todo.push(u); }));
    CH.need=need; CH.have=need-todo.length; chartUI();
    let k=0; const worker=async()=>{ while(k<todo.length){ const u=todo[k++];
      try{ const r=await fetch(u); if(r.ok){ await c.put(u,r); CH.have++; } }catch(e){ break; }
      if(CH.have%10===0) chartUI(); } };
    if(todo.length && navigator.onLine!==false) await Promise.all([worker(),worker(),worker(),worker()]);
  }catch(e){}
  CH.pre=false; chartUI(); offlineStatus(); if(document.getElementById('optsDlg')?.open) optsRender();
  if(CH.again){ CH.again=false; chartsPrecache(); }
}
function chartTile(e,L,i,j){ const k=e.dir+'/'+L+'/'+i+'_'+j, v=CH.imgs.get(k); if(CH.use) CH.use.add(k);
  if(v instanceof ImageBitmap || (v&&v.width)) { CH.imgs.delete(k); CH.imgs.set(k,v); return v; }   // LRU touch
  if(v==='loading'||v==='none') return null;
  CH.imgs.set(k,'loading');
  const u='charts/'+k+'.jpg';
  caches.open(CH_CACHE).then(async c=>{ let r=await c.match(u);
      if(!r && e.src==='site'){ try{ const n=await fetch(u); if(n.ok){ await c.put(u,n.clone()); r=n; } }catch(er){} }
      return r? r.blob() : null; })
    .then(b=>b?createImageBitmap(b):null).then(img=>{
    CH.imgs.set(k,img||'none');
    // never drop a tile the current chart picture uses: when one picture needed more tiles than the cap, the oldest of its own
    // tiles were dropped, reloaded and repainted in turn, and the chart flickered between detailed and coarse/blank (56 NM on a phone)
    const keep=new Set([...(CH.keep||[]),...(V3.on&&V3.keep||[])]), cap=Math.max(180,keep.size+40);   // the map's picture and the 3D view's
    if(CH.imgs.size>cap){ for(const [kk,vv] of CH.imgs){ if(CH.imgs.size<=cap-30) break; if(keep.has(kk)||vv==='loading') continue; if(vv&&vv.close) vv.close(); CH.imgs.delete(kk); } }
    if(img){ CHC.dirty=true; if(CHC.fresh) CHC.fresh.add(k); }   // drawn into the chart picture where it goes on the next redraw (drawCharts)
    if(!chartTile.raf) chartTile.raf=requestAnimationFrame(()=>{ chartTile.raf=0; if(MAP.last) drawMap(...MAP.last); });
  }).catch(()=>CH.imgs.set(k,'none'));
  return null; }
/* ---------- satellite underlay (Esri, online only) ----------
   wi: World Imagery raster tiles (256 px, Web Mercator z/y/x) from ibasemaps-api with the API key as token;
   st: the Static Basemap Tiles service, arcgis/imagery/labels (512 px, levels one less). Each tile is drawn with the
   affine that maps its three corners onto the screen (the map is a local flat projection; a tile is small enough). */
const SAT={on:ls.get('mapSat',false), key:ls.get('satKey',''), src:ls.get('satSrc','wi'), op:ls.get('satOp',0.85), img:new Map(), err:0, ok:0, lastErr:''};
const SAT_SRC={
  wi:{size:256, z:z=>z, max:19, url:(z,y,x,k)=>`https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?token=${encodeURIComponent(k)}`,
      attr:'Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community'},
  st:{size:512, z:z=>z-1, max:21, url:(z,y,x,k)=>`https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/imagery/labels/static/tile/${z}/${y}/${x}?token=${encodeURIComponent(k)}`,
      attr:'Esri, TomTom, Garmin, FAO, NOAA, USGS, © OpenStreetMap contributors, and the GIS User Community'}};
const mercX=(lo,n)=>(lo+180)/360*n, mercY=(la,n)=>{ const r=la*R; return (1-Math.log(Math.tan(r)+1/Math.cos(r))/Math.PI)/2*n; };
const mercLo=(x,n)=>x/n*360-180, mercLa=(y,n)=>Math.atan(Math.sinh(Math.PI*(1-2*y/n)))/R;
// tiles come through the traffic proxy when one is set (the Esri key is a secret there, Cloudflare caches them and the
// service worker keeps them for offline use); otherwise straight from Esri with the key entered in Options
const satVia=()=>ntUrl()? 'proxy' : SAT.key? 'key' : '';
const satUrl=(src,z,y,x,k)=> satVia()==='proxy'&&k==null? `${ntUrl()}/tile/${src}/${z}/${y}/${x}` : SAT_SRC[src].url(z,y,x,k!=null?k:SAT.key);
function satTile(src,z,x,y){ const key=src+'/'+z+'/'+x+'/'+y; let t=SAT.img.get(key);
  if(!t){ if(SAT.img.size>600){ for(const k of [...SAT.img.keys()].slice(0,200)) SAT.img.delete(k); }
    const im=new Image(); t={im,ok:false,bad:false}; SAT.img.set(key,t);
    const ok=()=>{ t.ok=true; SAT.ok++; SAT.lastErr=''; clearTimeout(SAT.rt); SAT.rt=setTimeout(()=>{ if(MAP.last) drawMap(...MAP.last); },120); };
    const bad=()=>{ t.bad=true; SAT.err++; SAT.lastErr= satVia()==='proxy'? 'tiles not loading (proxy needs the ESRI_KEY secret, or no signal)' : 'tiles not loading (check the key, its privileges and the source, or the signal)'; setTimeout(()=>SAT.img.delete(key),60e3); };
    if(satVia()==='proxy') im.crossOrigin='anonymous';   // CORS from the proxy: the service worker can store it, the canvas stays clean
    im.src=satUrl(src,z,y,x);
    // decode() decodes the JPEG off the main thread before the tile is used; with onload, the first drawImage decoded it on the
    // main thread in the middle of a map redraw (the benchmark's first satellite pan at 10 NM ran at 8 frames/s on the phone).
    // A rejected decode of an image that did load (some browsers) still counts as loaded.
    im.decode().then(ok,()=>{ if(im.complete&&im.naturalWidth>0) ok(); else bad(); }); }
  return t; }
function drawSat(g,W,Hh,P,inv,la,cosl,sc){
  if(!SAT.on||!satVia()) return false;
  const S=SAT_SRC[SAT.src]||SAT_SRC.wi;
  // 256-px zoom where a tile is about 256 screen px wide, then the source's level
  let z=Math.round(Math.log2(360*60*cosl*sc/256)); z=Math.max(3,Math.min(S.max+(S.size===512?1:0),z)); const L=S.z(z), n=2**L;
  const c=[inv(0,0),inv(W,0),inv(0,Hh),inv(W,Hh)];
  const xs=c.map(q=>mercX(q[1],n)), ys=c.map(q=>mercY(q[0],n));
  const x0=Math.floor(Math.min(...xs)), x1=Math.floor(Math.max(...xs)), y0=Math.max(0,Math.floor(Math.min(...ys))), y1=Math.min(n-1,Math.floor(Math.max(...ys)));
  if((x1-x0+1)*(y1-y0+1)>140) return false;   // far too many: stop rather than flood the provider
  const dpr=window.devicePixelRatio||1; let drew=false;
  // Tiles overlap their neighbours by a pixel (no hairline gaps). Faded one by one, the overlaps would be drawn twice and show
  // as a grid of darker lines. The satellite is the first thing drawn on the cleared map, so the tiles go down solid and
  // the whole layer is then faded at once ('destination-in' keeps what's there at the opacity's alpha): one pass, no spare canvas.
  const fade=SAT.op<1;
  g.save();
  for(let ty=y0;ty<=y1;ty++) for(let tx=x0;tx<=x1;tx++){
    const xx=((tx%n)+n)%n; let t=satTile(SAT.src,L,xx,ty), dz=0, sx=0, sy=0, sw=S.size;
    if(!t.ok){ // a parent tile already loaded stands in, scaled up
      for(let k=1;k<=4&&!t.ok;k++){ const pt=SAT.img.get(SAT.src+'/'+(L-k)+'/'+(xx>>k)+'/'+(ty>>k)); if(pt&&pt.ok){ t=pt; dz=k; sw=S.size/2**k; sx=(xx-((xx>>k)<<k))*sw; sy=(ty-((ty>>k)<<k))*sw; } } }
    if(!t.ok) continue;
    const a=P(mercLa(ty,n),mercLo(tx,n)), b=P(mercLa(ty,n),mercLo(tx+1,n)), d=P(mercLa(ty+1,n),mercLo(tx,n));
    g.setTransform(dpr*(b[0]-a[0])/sw, dpr*(b[1]-a[1])/sw, dpr*(d[0]-a[0])/sw, dpr*(d[1]-a[1])/sw, dpr*a[0], dpr*a[1]);
    g.drawImage(t.im,sx,sy,sw,sw,-0.5,-0.5,sw+1,sw+1); drew=true; }   // +1: no hairline seams
  g.restore();
  if(fade&&drew){ g.save(); g.setTransform(1,0,0,1,0,0); g.globalCompositeOperation='destination-in'; g.fillStyle='rgba(0,0,0,'+SAT.op+')'; g.fillRect(0,0,g.canvas.width,g.canvas.height); g.restore(); }
  // provider credit, as Esri's terms require
  g.font='500 9px "IBM Plex Sans", sans-serif'; g.textAlign='right'; const tx=S.attr; g.lineWidth=3; g.strokeStyle='rgba(255,255,255,.85)'; g.strokeText(tx,W-4,Hh-4); g.fillStyle='#222'; g.fillText(tx,W-4,Hh-4); g.textAlign='left';
  if(SAT.lastErr&&!drew){ g.font='600 11px "IBM Plex Mono", monospace'; g.fillStyle=cssv('--warn'); g.fillText('Satellite: '+SAT.lastErr,8,18); }
  return drew; }
function satUI(){ $('mapSat').setAttribute('aria-pressed',SAT.on&&!!satVia()); $('satVia').textContent= satVia()==='proxy'? 'Tiles come through your proxy ('+ntUrl().replace(/^https?:\/\//,'')+'), which holds the key: leave the key below empty.' : 'No proxy set: tiles come straight from Esri with the key below.'; $('satKey').value=SAT.key; $('satSrc').value=SAT.src; $('satOp').value=SAT.op; }
// ---------- power lines: Geoscience Australia transmission lines (66 kV+, overhead), tools/powerlines.py -> powerlines.json
// {src, got, l:[[kV, sub, underConstruction, [x0,y0,dx,dy,...] 1e-5 deg lon/lat]]}. Loaded once (the service worker keeps it).
// Drawn with the Wires layer; the warning (Options, default on) works without it.
const PL={on:ls.get('mapWire',false), warn:ls.get('wireWarn',true), d:null, busy:false, err:'', grid:new Map(), hit:null, said:new Map()}, PL_CELL=0.1, PL_AGL=500, PL_AHEAD=2, PL_SAY=300;
function plLoad(){ if(PL.d||PL.busy||PL.err==='none') return; PL.busy=true;
  fetch('powerlines.json').then(r=>r.ok? r.json() : Promise.reject(new Error(r.status===404?'none':'HTTP '+r.status))).then(j=>{
    const L=[]; for(const [kv,sub,uc,d] of j.l||[]){ const xy=new Float64Array(d.length); let x=0,y=0; const b=[1e9,1e9,-1e9,-1e9];
      for(let i=0;i<d.length;i+=2){ x+=d[i]; y+=d[i+1]; const lo=x/1e5, la=y/1e5; xy[i]=lo; xy[i+1]=la; if(lo<b[0])b[0]=lo; if(la<b[1])b[1]=la; if(lo>b[2])b[2]=lo; if(la>b[3])b[3]=la; }
      const k=L.length; L.push({kv,sub,uc,xy,bb:b});
      for(let i=0;i<xy.length-2;i+=2){ const c0=Math.floor(Math.min(xy[i],xy[i+2])/PL_CELL), c1=Math.floor(Math.max(xy[i],xy[i+2])/PL_CELL), r0=Math.floor(Math.min(xy[i+1],xy[i+3])/PL_CELL), r1=Math.floor(Math.max(xy[i+1],xy[i+3])/PL_CELL);
        for(let cx=c0;cx<=c1;cx++) for(let cy=r0;cy<=r1;cy++){ const key=cx+','+cy; let a=PL.grid.get(key); if(!a) PL.grid.set(key,a=[]); a.push(k,i); } } }
    PL.d={src:j.src||'Transpower',got:j.got||'',L}; PL.busy=false; PL.err=''; render(); })
  .catch(e=>{ PL.busy=false; PL.err=e.message==='none'?'none':String(e.message||e); }); }
// first transmission line your track crosses within PL_AHEAD NM, while low (AGL < PL_AGL) and moving: {d NM, kv, k, la, lo, agl}
function plAhead(){ if(!PL.d||!st.pos||st.trk==null||!(st.gs>=20)||st.alt==null) return null;
  const t=terrainFt(st.pos[0],st.pos[1]); if(t==null) return null; const agl=st.alt-t; if(agl>=PL_AGL) return null;
  const la0=st.pos[0], lo0=st.pos[1], cosl=Math.cos(la0*R), ex=Math.sin(st.trk*R)*PL_AHEAD, ey=Math.cos(st.trk*R)*PL_AHEAD;
  const la1=la0+ey/60, lo1=lo0+ex/(60*cosl), seen=new Set(); let best=null;
  for(let cx=Math.floor(Math.min(lo0,lo1)/PL_CELL);cx<=Math.floor(Math.max(lo0,lo1)/PL_CELL);cx++) for(let cy=Math.floor(Math.min(la0,la1)/PL_CELL);cy<=Math.floor(Math.max(la0,la1)/PL_CELL);cy++){
    const a=PL.grid.get(cx+','+cy); if(!a) continue;
    for(let j=0;j<a.length;j+=2){ const k=a[j], i=a[j+1], key=k+':'+i; if(seen.has(key)) continue; seen.add(key); const xy=PL.d.L[k].xy;
      const ax=(xy[i]-lo0)*cosl*60, ay=(xy[i+1]-la0)*60, bx=(xy[i+2]-lo0)*cosl*60, by=(xy[i+3]-la0)*60;
      const den=ex*(by-ay)-ey*(bx-ax); if(Math.abs(den)<1e-12) continue;
      const u=(ax*(by-ay)-ay*(bx-ax))/den, v=(ax*ey-ay*ex)/den;   // u along your track (0..1), v along the line segment
      if(u<0||u>1||v<0||v>1) continue; const d=u*PL_AHEAD;
      if(!best||d<best.d) best={d, kv:PL.d.L[k].kv, k, la:la0+u*ey/60, lo:lo0+u*ex/(60*cosl), agl:Math.round(agl)}; } }
  return best; }
function plUI(){ const box=$('sWires'); if(PL.warn||PL.on) plLoad();
  const h= PL.warn? plAhead() : null; PL.hit=h;
  if(!h){ box.hidden=true; box.innerHTML=''; return; }
  box.hidden=false; box.innerHTML=`<b>WIRES</b><span>${h.d<0.1?'now':h.d.toFixed(1)+' NM ahead'} · ${h.kv?h.kv+' kV ':''}power line · you're ${h.agl.toLocaleString('en-AU')} ft above terrain</span>`;
  const last=PL.said.get(h.k)||0, tX=terrainFt(h.la,h.lo), aglX= tX!=null&&st.alt!=null? st.alt-tX : h.agl;   // height above the ground at the line
  // spoken only when you're low at the line (under PL_SAY, about the height of the towers); the row shows below PL_AGL as before
  // (Michael: "the wires ahead call doesn't need to be spoken when AGL is high")
  if(aglX<PL_SAY&&trVoiceOn()&&'speechSynthesis' in window&&Date.now()-last>90e3){ PL.said.set(h.k,Date.now()); try{ const m=Math.round(h.d), n=h.d<0.75?'half a mile':m+' mile'+(m>1?'s':''); const u=new SpeechSynthesisUtterance(`Wires ahead, ${n}`); u.rate=1.05; speechSynthesis.speak(u); }catch(e){} } }
function drawWires(g,P,C,W,Hh,la,lo,reach,cosl,sc){
  const hit=PL.warn? PL.hit : null; if(!(PL.on||hit)) return;
  if(PL.on&&!PL.d){ plLoad(); if(PL.err){ g.font='600 11px "IBM Plex Mono", monospace'; g.fillStyle=cssv('--warn'); g.textAlign='left'; g.fillText(PL.err==='none'? 'Wires: no data yet (run tools/powerlines.py)' : 'Wires: '+PL.err,8,34); } }
  if(PL.on&&PL.d&&MAP.range<=40){ const vb=[lo-reach/cosl,la-reach,lo+reach/cosl,la+reach], ink=C.ink, bg=C.bg;
    g.save(); g.lineJoin='round'; g.lineCap='round';
    const vis=PL.d.L.filter(l=>!(l.bb[2]<vb[0]||l.bb[0]>vb[2]||l.bb[3]<vb[1]||l.bb[1]>vb[3]));
    for(const pass of [0,1]) for(const l of vis){ const xy=l.xy; g.beginPath();
      for(let i=0;i<xy.length;i+=2){ const [x,y]=P(xy[i+1],xy[i]); i? g.lineTo(x,y) : g.moveTo(x,y); }
      g.setLineDash(l.uc&&pass?[6,5]:[]); g.strokeStyle= pass? ink : bg; g.globalAlpha= pass? .85 : .8; g.lineWidth= pass? (l.kv>=220?2.2:1.6) : (l.kv>=220?5:4); g.stroke(); }
    g.setLineDash([]);
    // pylon ticks across the line every ~24 px (the chart symbol), and the voltage when close in
    g.strokeStyle=ink; g.lineWidth=1.4; g.globalAlpha=.85; g.font='600 9.5px "IBM Plex Mono", monospace'; g.textAlign='center'; g.textBaseline='middle';
    for(const l of vis){ const xy=l.xy; let acc=12, best=null;
      for(let i=0;i<xy.length-2;i+=2){ const [x1,y1]=P(xy[i+1],xy[i]), [x2,y2]=P(xy[i+3],xy[i+2]), dx=x2-x1, dy=y2-y1, L=Math.hypot(dx,dy); if(!L) continue;
        const nx=-dy/L*4, ny=dx/L*4; let s=24-acc; g.beginPath(); while(s<L){ const px=x1+dx*s/L, py=y1+dy*s/L; g.moveTo(px-nx,py-ny); g.lineTo(px+nx,py+ny); s+=24; } g.stroke(); acc=(acc+L)%24;
        if(MAP.range<=10&&l.kv&&(!best||L>best[4])&&x1>20&&x1<W-20&&y1>20&&y1<Hh-20) best=[x1+dx/2,y1+dy/2,dx,dy,L]; }
      if(best&&best[4]>60){ let an=Math.atan2(best[3],best[2]); if(an>Math.PI/2) an-=Math.PI; if(an<-Math.PI/2) an+=Math.PI;
        g.save(); g.translate(best[0],best[1]); g.rotate(an); g.lineWidth=3; g.strokeStyle=bg; g.strokeText(l.kv+' kV',0,-8); g.fillStyle=ink; g.fillText(l.kv+' kV',0,-8); g.restore(); } }
    g.restore(); g.textBaseline='alphabetic'; g.textAlign='left';
    g.font='500 9px "IBM Plex Sans", sans-serif'; g.textAlign='right'; const tx=NZ? 'Power lines: Transpower NZ (CC BY 4.0)' : 'Power lines: Geoscience Australia (CC BY 4.0)', yy=Hh-(SAT.on&&satVia()?16:4);
    g.lineWidth=3; g.strokeStyle='rgba(255,255,255,.85)'; g.strokeText(tx,W-4,yy); g.fillStyle='#222'; g.fillText(tx,W-4,yy); g.textAlign='left'; }
  if(hit){ const [x,y]=P(hit.la,hit.lo), red='#e3161b';   // where your track meets the line
    g.save(); g.lineWidth=5; g.strokeStyle=C.bg; g.beginPath(); g.arc(x,y,9,0,2*Math.PI); g.stroke(); g.strokeStyle=red; g.lineWidth=2.5; g.beginPath(); g.arc(x,y,9,0,2*Math.PI); g.moveTo(x-5,y-5); g.lineTo(x+5,y+5); g.moveTo(x+5,y-5); g.lineTo(x-5,y+5); g.stroke(); g.restore(); } }
$('mapWire').setAttribute('aria-pressed',PL.on);
$('mapWire').onclick=()=>{ PL.on=!PL.on; ls.set('mapWire',PL.on); $('mapWire').setAttribute('aria-pressed',PL.on); if(PL.on){ if(PL.err&&PL.err!=='none') PL.err=''; plLoad(); } render(); };

/* ---------- coastline layer (20 Nov 2026, Michael: "Add coastline as a layer"). The coast-leg tiles (app/coast/<SW corner>.json,
   tools/coast.py: Geoscience Australia GEODATA COAST 100K, land polygons clipped to 1° tiles) drawn as lines. The tile
   clipping adds straight edges along the 1° lines; segments lying on a tile's own edge are left out. Decoded rings are kept
   per tile, full and thinned (a point every ~0.003°, edge points always kept) for ranges over 30 NM. Shown to 160 NM. */
COAST.on=ls.get('mapCoast',false); COAST.dec=new Map();
function coastDec(n){ let d=COAST.dec.get(n); if(d) return d;   // n = 'S38E144' -> {full:[Float64Array lon,lat,..,edge flags], coarse:[..]}
  COAST.dec.set(n,'loading');
  coastTile(n).then(P=>{ const la0=(n[0]==='S'?-1:1)*+n.slice(1,3), lo0=(n[3]==='W'?-1:1)*+n.slice(4,7), X0=lo0*1e4, X1=X0+1e4, Y0=la0*1e4, Y1=Y0+1e4;
      const one=pts=>{ const n_=pts.length/2, e=new Uint8Array(n_);   // e[i]: segment i->i+1 lies on the tile edge
        for(let i=0;i+1<n_;i++){ const x=pts[2*i],y=pts[2*i+1],x2=pts[2*i+2],y2=pts[2*i+3];
          e[i]=(x===x2&&(x===X0||x===X1))||(y===y2&&(y===Y0||y===Y1))?1:0; }
        return {p:pts,e}; };
      const full=[], coarse=[];
      for(const poly of P) for(const r of poly){ if(r.length<4) continue; const pts=[r[0],r[1]]; let x=r[0],y=r[1];
        for(let i=2;i+1<r.length;i+=2){ x+=r[i]; y+=r[i+1]; pts.push(x,y); }
        if(pts[0]!==pts[pts.length-2]||pts[1]!==pts[pts.length-1]) pts.push(pts[0],pts[1]);   // closed
        full.push(one(pts));
        const on=(x,y)=>x===X0||x===X1||y===Y0||y===Y1, c=[pts[0],pts[1]]; let lx=pts[0],ly=pts[1];
        for(let i=2;i<pts.length;i+=2){ const x=pts[i],y=pts[i+1], last=i===pts.length-2;
          if(last||on(x,y)||Math.abs(x-lx)+Math.abs(y-ly)>30){ c.push(x,y); lx=x; ly=y; } }
        if(c.length>=4) coarse.push(one(c)); }
      COAST.dec.set(n,{full,coarse}); if(COAST.on) render(); })
    .catch(e=>{ COAST.dec.delete(n); COAST.err=e.message; COAST.errT=Date.now(); });
  return 'loading'; }
/* ---------- rescue helicopter routes (New Zealand, 1 Jan 2027): AIP NZ ENR 3.4, DATA.hr from tools/nzhems.py. IFR routes, mostly for approved rescue
   operators: shown so a VFR pilot knows where those helicopters may be. They are never points to fly to: not in the search, MAP.hits or plans. ---------- */
const HEMS={on:NZ&&ls.get('mapHems',false)};
const hemsAlt=l=>l[3]? 'min '+[].concat(l[3]).map(v=>v.toLocaleString('en-AU')).join(' / ')+' ft' : 'altitude: see chart';
function hemsNear(la,lo,nm){ const H=NZ&&DATA.hr; if(!H) return [];
  return H.l.map(l=>{ const a=H.w[l[0]], b=H.w[l[1]]; return {l,d:segDist(a[0],a[1],b[0],b[1],la,lo)[0]}; }).filter(q=>q.d<=nm).sort((p,q)=>p.d-q.d); }
function drawHems(g,P,C,W,Hh){ const H=DATA.hr; if(!HEMS.on||!H) return; const col=cssv('--hems'); HEMS.cap='';
  if(MAP.range>80){ HEMS.cap='Rescue routes: zoom in to 80 NM or less'; return; }
  const pt={}; for(const n in H.w) pt[n]=P(H.w[n][0],H.w[n][1]); const L=[];
  for(const l of H.l){ const a=pt[l[0]], b=pt[l[1]]; if(Math.max(a[0],b[0])<0||Math.min(a[0],b[0])>W||Math.max(a[1],b[1])<0||Math.min(a[1],b[1])>Hh) continue; L.push([l,a,b]); }
  if(!L.length) return; g.save(); g.lineCap='butt';
  for(const pass of [0,1]){ g.beginPath(); for(const [,a,b] of L){ g.moveTo(a[0],a[1]); g.lineTo(b[0],b[1]); } g.setLineDash(pass?[9,4,2,4]:[]); g.strokeStyle=pass?col:C.bg; g.globalAlpha=pass?.95:.7; g.lineWidth=pass?2:4.5; g.stroke(); }
  g.setLineDash([]); g.globalAlpha=1;
  if(MAP.range<=40){ g.font='600 9.5px "IBM Plex Mono", monospace'; g.textAlign='center'; g.textBaseline='middle';
    for(const [l,a,b] of L){ const t=(l[2]||'IFR')+' '+hemsAlt(l); let t0=0, t1=1; const dx=b[0]-a[0], dy=b[1]-a[1];   /* the part on screen */
      for(const [p,q] of [[-dx,a[0]-8],[dx,W-8-a[0]],[-dy,a[1]-8],[dy,Hh-8-a[1]]]){ if(!p){ if(q<0) t1=-1; continue; } const k=q/p; if(p<0) t0=Math.max(t0,k); else t1=Math.min(t1,k); }
      if((t1-t0)*Math.hypot(dx,dy)<g.measureText(t).width+14) continue; const m=(t0+t1)/2; let an=Math.atan2(dy,dx); if(an>Math.PI/2) an-=Math.PI; if(an<-Math.PI/2) an+=Math.PI;
      g.save(); g.translate(a[0]+dx*m,a[1]+dy*m); g.rotate(an); g.lineWidth=3.5; g.strokeStyle=C.bg; g.strokeText(t,0,-8); g.fillStyle=col; g.fillText(t,0,-8); g.restore(); } }
  g.restore(); HEMS.cap='Rescue IFR routes: awareness only'; }
/* parachute landing areas (NZANR Part 71): a canopy just above the place, so an aerodrome's own dot stays clear */
function drawPla(g,P,C,W,Hh){ if(MAP.range>40||MAP.hide.has('PLA')) return; const col=cssv('--lfz'); g.save(); g.lineJoin='round';
  for(const p of DATA.pla||[]){ const [x,y0]=P(p[2],p[3]), y=y0-12; if(x<-12||y<-12||x>W+12||y0>Hh+24) continue;
    g.beginPath(); g.arc(x,y-4,7,Math.PI,0); g.closePath(); g.moveTo(x-7,y-4); g.lineTo(x,y+5); g.lineTo(x+7,y-4); g.moveTo(x,y-4); g.lineTo(x,y+5); g.strokeStyle=C.bg; g.lineWidth=4.5; g.stroke(); g.strokeStyle=col; g.lineWidth=1.6; g.stroke(); g.beginPath(); g.arc(x,y-4,7,Math.PI,0); g.closePath(); g.fillStyle=col; g.fill(); }
  g.restore(); }
function hemsCap(g,Hh){ if(!HEMS.on||!HEMS.cap) return; g.save(); g.font='600 11px "IBM Plex Sans", sans-serif'; const w=g.measureText(HEMS.cap).width; g.fillStyle=cssv('--bg'); g.fillRect(7,Hh-68,w+10,18); g.fillStyle=cssv('--hems'); g.textAlign='left'; g.textBaseline='middle'; g.fillText(HEMS.cap,12,Hh-58.5); g.restore(); }   /* over the scale bar, drawn last */
if(NZ){ const b=$('mapHems'); b.setAttribute('aria-pressed',HEMS.on); b.onclick=()=>{ HEMS.on=!HEMS.on; ls.set('mapHems',HEMS.on); b.setAttribute('aria-pressed',HEMS.on); render(); }; }
function drawCoast(g,P,C,W,Hh,inv,sc){ if(!COAST.on) return;
  if(MAP.range>160){ g.font='600 11px "IBM Plex Mono", monospace'; g.fillStyle=cssv('--dim'); g.textAlign='left'; g.fillText('Coast: zoom in to 160 NM or less',8,Hh-8); return; }
  if(!COAST.idx){ if(!COAST.ixP) COAST.ixP=coastIndex().then(()=>{ COAST.ixP=null; render(); },e=>{ COAST.err=e.message; COAST.errT=Date.now(); setTimeout(()=>COAST.ixP=null,30e3); });
    if(COAST.err){ g.font='600 11px "IBM Plex Mono", monospace'; g.fillStyle=cssv('--warn'); g.textAlign='left'; g.fillText('Coast: '+COAST.err.slice(0,70),8,Hh-8); } return; }
  let a=90,b=-90,c=180,d=-180; for(const [x,y] of [[0,0],[W,0],[0,Hh],[W,Hh],[W/2,0],[W/2,Hh],[0,Hh/2],[W,Hh/2]]){ const q=inv(x,y); a=Math.min(a,q[0]); b=Math.max(b,q[0]); c=Math.min(c,q[1]); d=Math.max(d,q[1]); }
  const coarse=MAP.range>30, rings=[];
  for(let la0=Math.floor(a);la0<=Math.floor(b);la0++) for(let lo0=Math.floor(c);lo0<=Math.floor(d);lo0++){
    const n=`${la0<0?'S':'N'}${String(Math.abs(la0)).padStart(2,'0')}${lo0<0?'W':'E'}${String(Math.abs(lo0)).padStart(3,'0')}`;
    if(!COAST.c.has(n)) continue; const t=coastDec(n); if(t==='loading') continue; for(const r of (coarse?t.coarse:t.full)) rings.push(r); }
  if(!rings.length) return;
  const path=new Path2D(), k=1e-4;
  for(const {p,e} of rings){ let pen=false, px=0, py=0;
    for(let i=0;i<p.length;i+=2){ const [x,y]=P(p[i+1]*k,p[i]*k);
      if(!pen){ path.moveTo(x,y); pen=true; px=x; py=y; }
      else if(e[i/2-1]) { path.moveTo(x,y); px=x; py=y; }
      else if(Math.abs(x-px)+Math.abs(y-py)>=0.7||i===p.length-2){ path.lineTo(x,y); px=x; py=y; } } }
  g.save(); g.lineJoin='round'; g.lineCap='round';
  g.strokeStyle=C.bg; g.globalAlpha=.7; g.lineWidth=3.6; g.stroke(path);
  g.strokeStyle=C.coast||cssv('--coast')||'#2a6f78'; g.globalAlpha=.95; g.lineWidth=1.5; g.stroke(path); g.restore(); }
$('mapCoast').setAttribute('aria-pressed',COAST.on);
$('mapCoast').onclick=()=>{ COAST.on=!COAST.on; ls.set('mapCoast',COAST.on); $('mapCoast').setAttribute('aria-pressed',COAST.on); if(COAST.on) COAST.err=''; render(); };
/* ---------- tap a tile to enlarge it (Options → Tiles, on by default; rcnz_tileZoom) ----------
   For reading a small screen: the first tap on a tile scales it up in place (kept inside the screen) until a tap anywhere
   else (Michael: "Keep it large untill clicking outside"); a tap on it while it's big goes through to whatever the tile
   normally does. The handler is on the document's capture phase, so it
   comes before every tile's own click handler. A tile that can't grow by a quarter (a full-width alert row) isn't
   intercepted. Marked with data-zb and an inline transform, not a class: several tiles have their className rewritten.
   On the tablet's full-screen map the tile column clips, so there the tile is lifted out (tzClipped) to pop in front of
   the map. */
const TZ={on:ls.get('tileZoom',true), el:null, t:0};
// a tile in a column that scrolls (the tablet's full-screen map: the tiles are a 300 px column with overflow:auto) would be
// clipped by it, so it's lifted out: position:fixed where it was, with a gap of its size left in the column (TZ.ph)
function tzOff(){ if(TZ.el){ const e=TZ.el; e.removeAttribute('data-zb'); e.style.transform='';
    if(TZ.ph){ for(const k of ['position','left','top','width','height','margin','transformOrigin']) e.style[k]=''; TZ.ph.remove(); TZ.ph=null; }
    TZ.el=null; } }
function tzClipped(el){ for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){ const o=getComputedStyle(p); if(o.overflow!=='visible'||o.overflowX!=='visible'||o.overflowY!=='visible') return true; } return false; }
function tzOn(el){ tzOff(); const r=el.getBoundingClientRect(), vw=innerWidth, vh=innerHeight, m=6; if(!r.width||!r.height) return false;
  const s=Math.min(1.9,(vw-2*m)/r.width,(vh-2*m)/r.height); if(s<1.25) return false;
  const w=r.width*s, h=r.height*s, L=r.left+r.width/2-w/2, T=r.top+r.height/2-h/2;   // grown about its middle, then pushed back inside the screen
  const dx= L<m? m-L : L+w>vw-m? vw-m-(L+w) : 0, dy= T<m? m-T : T+h>vh-m? vh-m-(T+h) : 0;
  if(tzClipped(el)){ const ph=document.createElement('div'), cs=getComputedStyle(el);
    ph.style.cssText=`grid-column:${cs.gridColumn};height:${r.height}px;order:${cs.order};margin:${cs.margin}`; ph.setAttribute('aria-hidden','true'); el.after(ph); TZ.ph=ph;
    Object.assign(el.style,{position:'fixed', left:r.left+'px', top:r.top+'px', width:r.width+'px', height:r.height+'px', margin:'0', transformOrigin:'50% 50%'}); }
  el.setAttribute('data-zb',''); el.style.transform=`translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(${s.toFixed(3)})`; TZ.el=el; return true; }   // big till a tap outside it (or on it: its own action)
document.addEventListener('click',e=>{ if(!TZ.on||!e.target.closest||e.target.closest('#sMbz,#sOut')) return;   /* one tap: MBZ call made, the other app's link */
  const el=e.target.closest('.st');
  if(!el||!el.id||el.id==='fsBarX'||el.closest('#optsTiles')){ tzOff(); return; }   // a tap anywhere else puts it back
  if(TZ.el===el){ tzOff(); return; }   // big already: the tile's own action goes ahead
  if(tzOn(el)){ e.stopPropagation(); e.preventDefault(); } },true);
$('optTileZoom').checked=TZ.on; $('optTileZoom').addEventListener('change',()=>{ TZ.on=$('optTileZoom').checked; ls.set('tileZoom',TZ.on); tzOff(); });
$('optWireWarn').checked=PL.warn; $('optWireWarn').addEventListener('change',()=>{ PL.warn=$('optWireWarn').checked; ls.set('wireWarn',PL.warn); render(); });

// ---------- rain radar: RainViewer public API (personal use; latest of the last 2 h in 10-min steps; zoom 7 at most, about
// 1 km a pixel; 100 requests a minute per IP). Frame list refreshed every 5 min while the layer is on; tiles drawn like Sat.
const RAD={on:ls.get('mapRadar',false), host:'', fr:null, t:0, err:'', img:new Map(), busy:false, op:0.6};
async function radPoll(force){ if(!RAD.on||RAD.busy||!navigator.onLine) return; if(!force&&RAD.fr&&Date.now()-RAD.t<5*60e3) return; RAD.busy=true;
  try{ const ac=new AbortController(), tm=setTimeout(()=>ac.abort(),10000); const r=await fetch('https://api.rainviewer.com/public/weather-maps.json',{cache:'no-store',signal:ac.signal}).finally(()=>clearTimeout(tm));
    const j=await r.json(); const p=j&&j.radar&&j.radar.past; if(!r.ok||!p||!p.length) throw new Error('no radar images'); const f=p[p.length-1];
    if(!RAD.fr||RAD.fr.path!==f.path) RAD.img.clear(); RAD.host=j.host; RAD.fr=f; RAD.t=Date.now(); RAD.err=''; }
  catch(e){ RAD.err= String(e&&e.message||e).slice(0,80); RAD.t=Date.now(); }
  RAD.busy=false; if(MAP.last) drawMap(...MAP.last); }
setInterval(()=>radPoll(),60e3);
function radTile(z,x,y){ const key=z+'/'+x+'/'+y; let t=RAD.img.get(key);
  if(!t){ const im=new Image(); t={im,ok:false}; RAD.img.set(key,t); im.crossOrigin='anonymous';
    const ok=()=>{ t.ok=true; clearTimeout(RAD.rt); RAD.rt=setTimeout(()=>{ if(MAP.last) drawMap(...MAP.last); },150); };
    im.src=`${RAD.host}${RAD.fr.path}/256/${z}/${x}/${y}/2/1_0.png`;   // colour scheme 2 (Universal Blue, the only one left), smoothed, no snow
    im.decode().then(ok,()=>{ if(im.complete&&im.naturalWidth>0) ok(); else setTimeout(()=>RAD.img.delete(key),60e3); }); }   // decoded off the main thread (see satTile)
  return t; }
function drawRadar(g,W,Hh,P,inv,cosl,sc){ if(!RAD.on) return;
  const lab=(tx,warn)=>{ g.font='600 10.5px "IBM Plex Mono", monospace'; g.textAlign='left'; const y=Hh-(MAP.traffic?24:8); g.lineWidth=3; g.strokeStyle=cssv('--bg'); g.strokeText(tx,8,y); g.fillStyle= warn? cssv('--warn') : cssv('--ink'); g.fillText(tx,8,y); };
  if(!RAD.fr){ if(!RAD.err||Date.now()-RAD.t>60e3) radPoll(); lab(RAD.err? 'Radar: '+RAD.err : navigator.onLine? 'Radar: loading…' : 'Radar: offline',!!RAD.err); return; }
  radPoll();
  let z=Math.round(Math.log2(360*60*cosl*sc/256)); z=Math.max(3,Math.min(7,z)); const n=2**z;
  const c=[inv(0,0),inv(W,0),inv(0,Hh),inv(W,Hh)], xs=c.map(q=>mercX(q[1],n)), ys=c.map(q=>mercY(q[0],n));
  const x0=Math.floor(Math.min(...xs)), x1=Math.floor(Math.max(...xs)), y0=Math.max(0,Math.floor(Math.min(...ys))), y1=Math.min(n-1,Math.floor(Math.max(...ys)));
  if((x1-x0+1)*(y1-y0+1)<=40){ const dpr=window.devicePixelRatio||1; g.save(); g.globalAlpha=RAD.op; g.imageSmoothingEnabled=true;
    for(let ty=y0;ty<=y1;ty++) for(let tx=x0;tx<=x1;tx++){ const t=radTile(z,((tx%n)+n)%n,ty); if(!t.ok) continue;
      const a=P(mercLa(ty,n),mercLo(tx,n)), b=P(mercLa(ty,n),mercLo(tx+1,n)), d=P(mercLa(ty+1,n),mercLo(tx,n));
      g.setTransform(dpr*(b[0]-a[0])/256, dpr*(b[1]-a[1])/256, dpr*(d[0]-a[0])/256, dpr*(d[1]-a[1])/256, dpr*a[0], dpr*a[1]); g.drawImage(t.im,-0.5,-0.5,257,257); }
    g.restore(); }
  const age=Math.round((Date.now()-RAD.fr.time*1000)/60e3), hm=new Date(RAD.fr.time*1000).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false});
  lab(`Radar ${hm} (${age} min old) · RainViewer`, age>30); }
$('mapRadar').setAttribute('aria-pressed',RAD.on);
$('mapRadar').onclick=()=>{ RAD.on=!RAD.on; ls.set('mapRadar',RAD.on); $('mapRadar').setAttribute('aria-pressed',RAD.on); if(RAD.on) radPoll(true); render(); };
// Chart underlay. Painting the warped charts (a triangle grid, each with its own clip and affine, two tile levels) costs
// tens of ms, and the map redraws every second and every pan frame. So the charts are painted once into a north-up cache
// canvas around the view (about 1.25× the screen diagonal, so any rotation fits) in the map's own flat projection, and each
// redraw lays that cache on the map with one affine (shift + rotation). It's repainted when the view leaves it, the scale or
// size changes, the chart set changes, or new tiles have arrived (at most every 400 ms).
const CHC={cv:null, key:'', la0:0, lo0:0, cosl0:1, sc0:0, S:0, dc:1, t:0, dirty:false, drew:false, n:0, ni:0, N:4, boxes:null, fresh:null};
/* A cache canvas (chart or terrain picture in the map's projection about the cache's own centre, north up) onto the map.
   About the same centre that's a rotation + scale (one affine). Once the map has moved on (panning, flying) the two
   stereographic projections differ a little, more the further out: at 320 NM one affine was visibly out (the chart
   slid against the airspace while planning). So: one affine when it's within 0.5 px over the screen, else an 8×8 grid of
   triangles over the part on screen, each with its own affine (piecewise linear: well under 0.5 px).
   map(u,v) -> screen css px; probe(px,py) -> cache (u,v); dc = cache device px per css px. */
function drawCache(g0,cv,S,dc,map,probe,W,Hh,dpr){
  const src=[[0,0],[S,0],[0,S]], M=affine3(src,src.map(([u,v])=>map(u,v)));
  const pr=[[0,0],[W/2,0],[W,0],[0,Hh/2],[W/2,Hh/2],[W,Hh/2],[0,Hh],[W/2,Hh],[W,Hh]].map(([x,y])=>probe(x,y)); let err=0;
  for(const [u,v] of pr){ const [x,y]=map(u,v); err=Math.max(err,Math.hypot(x-(M[0]*u+M[2]*v+M[4]),y-(M[1]*u+M[3]*v+M[5]))); }
  DCE.err=err;
  if(err<=0.5||DCE.one){ g0.save(); g0.setTransform(dpr*M[0],dpr*M[1],dpr*M[2],dpr*M[3],dpr*M[4],dpr*M[5]); g0.drawImage(cv,0,0,cv.width,cv.height,0,0,S,S); g0.restore(); DCE.mesh=false; return; }
  let u0=1e9,v0=1e9,u1=-1e9,v1=-1e9; for(const [u,v] of pr){ u0=Math.min(u0,u); v0=Math.min(v0,v); u1=Math.max(u1,u); v1=Math.max(v1,v); }
  u0=Math.max(0,u0-4); v0=Math.max(0,v0-4); u1=Math.min(S,u1+4); v1=Math.min(S,v1+4);
  const N=8, U=k=>u0+(u1-u0)*k/N, V=k=>v0+(v1-v0)*k/N, sp=[]; for(let j=0;j<=N;j++){ const row=[]; for(let i=0;i<=N;i++) row.push(map(U(i),V(j))); sp.push(row); }
  for(let j=0;j<N;j++) for(let i=0;i<N;i++){ const cu0=U(i), cu1=U(i+1), cv0=V(j), cv1=V(j+1);
    for(const tri of [[[i,j],[i+1,j],[i,j+1]],[[i+1,j],[i+1,j+1],[i,j+1]]]){
      const uv=tri.map(([a,b])=>[U(a),V(b)]), xy=tri.map(([a,b])=>sp[b][a]), cx=(xy[0][0]+xy[1][0]+xy[2][0])/3, cy=(xy[0][1]+xy[1][1]+xy[2][1])/3;
      g0.save(); g0.setTransform(dpr,0,0,dpr,0,0); g0.beginPath();
      xy.forEach(([x,y],k)=>{ const dx=x-cx, dy=y-cy, L=Math.hypot(dx,dy)||1, X=x+dx/L*0.7, Y=y+dy/L*0.7; k?g0.lineTo(X,Y):g0.moveTo(X,Y); }); g0.closePath(); g0.clip();   // grown 0.7 px: no hairlines between triangles
      g0.transform(...affine3(uv,xy));
      const a=Math.max(0,cu0-2), b=Math.max(0,cv0-2), w=Math.min(S,cu1+2)-a, h=Math.min(S,cv1+2)-b;
      g0.drawImage(cv,a*dc,b*dc,w*dc,h*dc,a,b,w,h); g0.restore(); } }
  DCE.mesh=true; }
const DCE={err:0,mesh:false};   // the last drawCache: affine error (px) and whether the grid was used (tests, perf panel)
function drawCharts(g0,W,Hh,inv,P){
  if(!CH.on||!CH.idx.length) return false;
  const dpr=window.devicePixelRatio||1, sc=MAP.sc, now=Date.now();
  const S=Math.ceil(Math.hypot(W,Hh)*1.25), key=[sc.toFixed(6),S,CH.idx.map(s=>s.sheet+':'+s.dir).join(','),MAP.range].join('|');
  let [cF,cI]=projMake(CHC.la0,CHC.lo0);   // the cache canvas: the map's projection about its own centre (north up)
  const toC=(la,lo)=>{ const [x,y]=cF(la,lo); return [CHC.S/2+x*CHC.sc0, CHC.S/2-y*CHC.sc0]; };
  const invC=(u,v)=>cI((u-CHC.S/2)/CHC.sc0,(CHC.S/2-v)/CHC.sc0);
  let ok= CHC.cv && CHC.key===key;
  if(ok){ for(const [px,py] of [[0,0],[W,0],[0,Hh],[W,Hh]]){ const [u,v]=toC(...inv(px,py)); if(u<2||v<2||u>CHC.S-2||v>CHC.S-2){ ok=false; break; } } }   // the screen still inside the cache?
  const zoomKeep= !ok&&MAP.zooming&&CHC.cv&&CHC.drew&&CHC.key.split('|').slice(1,3).join('|')===key.split('|').slice(1,3).join('|');   // zooming: keep the picture (stretched), rebuilt when it stops
  // tiles that came in since the picture was painted: drawn into it where they go (CHC.boxes: where each tile is used in
  // the picture), not a whole new picture (70 ms on a desktop, 150+ ms on a phone, every 0.4 s while tiles stream in)
  if(ok&&CHC.dirty&&CHC.fresh&&CHC.fresh.size&&CHC.boxes){ const rs=[];
    for(const k of CHC.fresh){ const b=CHC.boxes.get(k); if(!b) continue; const r=[Math.max(0,Math.floor(b[0]-2)),Math.max(0,Math.floor(b[1]-2)),Math.min(CHC.S,Math.ceil(b[2]+2)),Math.min(CHC.S,Math.ceil(b[3]+2))];
      const o=rs.find(q=>!(r[2]<q[0]||r[0]>q[2]||r[3]<q[1]||r[1]>q[3]));   // overlapping one already listed: one area for both
      if(o){ o[0]=Math.min(o[0],r[0]); o[1]=Math.min(o[1],r[1]); o[2]=Math.max(o[2],r[2]); o[3]=Math.max(o[3],r[3]); } else rs.push(r); }
    CHC.fresh.clear();
    if(!rs.length) CHC.dirty=false;
    else if(rs.reduce((t,r)=>t+(r[2]-r[0])*(r[3]-r[1]),0)<0.6*CHC.S*CHC.S){ const g=CHC.cv.getContext('2d'); g.setTransform(CHC.dc,0,0,CHC.dc,0,0);
      for(const r of rs){ g.save(); g.beginPath(); g.rect(r[0],r[1],r[2]-r[0],r[3]-r[1]); g.clip(); g.clearRect(r[0],r[1],r[2]-r[0],r[3]-r[1]);
        if(chartsPaint(g,CHC.S,CHC.S,invC,CHC.N,CHC.dc,{rect:r, boxes:CHC.boxes})) CHC.drew=true; g.restore(); }
      CHC.dirty=false; CHC.ni=(CHC.ni||0)+1; } }   // else most of the picture is new: a whole new one (below, at most every 0.4 s)
  if(!zoomKeep&&(!ok || (CHC.dirty&&now-CHC.t>400))){
    const [la0,lo0]=inv(W/2,Hh/2); Object.assign(CHC,{key,la0,lo0,cosl0:Math.cos(la0*R),sc0:sc,S,t:now,dirty:false}); CHC.n++; [cF,cI]=projMake(la0,lo0);
    CHC.dc=Math.min(dpr,2,4096/S);   // at most 2 px per CSS px: a 3x cache (3,500 px square in full screen) took ~200 ms to draw each frame at CPU x4; 2x is ~2,300 px
    const cv=CHC.cv||(CHC.cv=document.createElement('canvas')), px=Math.round(S*CHC.dc); if(cv.width!==px||cv.height!==px){ cv.width=px; cv.height=px; }
    const g=cv.getContext('2d'); g.setTransform(CHC.dc,0,0,CHC.dc,0,0); g.clearRect(0,0,S,S);
    const N0= MAP.range>=40? 6 : MAP.range>=15? 4 : 2, N=Math.ceil(N0*S/Math.max(W,Hh));   // same grid density per screen as before
    CHC.N=N; CHC.boxes=new Map(); CHC.fresh=new Set();
    CH.use=new Set(); CHC.drew=chartsPaint(g,S,S,invC,N,CHC.dc,{boxes:CHC.boxes}); CH.keep=CH.use; CH.use=null; }
  if(!CHC.drew) return false;
  // cache css -> screen css (one affine, or a grid of them once the map has moved away from the cache's centre)
  g0.save(); g0.globalAlpha=CH.op; g0.imageSmoothingEnabled=true;
  drawCache(g0,CHC.cv,CHC.S,CHC.dc,(u,v)=>P(...invC(u,v)),(x,y)=>toC(...inv(x,y)),W,Hh,dpr); g0.restore();
  return true; }
// paint the charts warped onto a W×H (css px) context g whose view is given by inv (px -> lat/lon); dens = device px per css px
// opt.boxes: Map tile key -> [x0,y0,x1,y1], the area of g where each tile (or its stand-in) is used (filled in);
// opt.rect: only the triangles that touch this area (an incremental repaint, clipped to it by the caller)
function chartsPaint(g,W,Hh,inv,N,dens,opt){ const BX=opt&&opt.boxes, RC=opt&&opt.rect;
  // The map is a local flat projection and the charts are Lambert conformal: one affine for the whole area is up to
  // ~15 px out at the edges when zoomed out to 80 NM. So it's cut into a grid of triangles, each with its own
  // exact affine from its three corners (piecewise linear, no seams): under 0.5 px at any zoom.
  const GX=[], GY=[]; for(let k=0;k<=N;k++){ GX.push(W*k/N); GY.push(Hh*k/N); }
  const geo=[]; for(let r=0;r<=N;r++){ const row=[]; for(let c=0;c<=N;c++) row.push(inv(GX[c],GY[r])); geo.push(row); }
  const pans=[]; for(const sh of CHART_SHEETS){ const st_=CH.idx.find(s=>s.sheet===sh.sheet); if(st_) for(const p of sh.panels) pans.push([p,sh,st_]); }
  pans.sort((a,b)=>a[0].order-b[0].order);
  let drew=false;
  for(const [pan,sh,stx] of pans){
    const pc=geo.map(row=>row.map(([qa,qo])=>chartPt(pan,qa,qo)));
    let cu0=1e9,cv0=1e9,cu1=-1e9,cv1=-1e9; for(const [u,v] of pan.clip){ cu0=Math.min(cu0,u); cv0=Math.min(cv0,v); cu1=Math.max(cu1,u); cv1=Math.max(cv1,v); }
    let a0c=1e9,b0c=1e9,a1c=-1e9,b1c=-1e9; for(const row of pc) for(const [u,v] of row){ a0c=Math.min(a0c,u); b0c=Math.min(b0c,v); a1c=Math.max(a1c,u); b1c=Math.max(b1c,v); }
    if(Math.max(a0c,cu0)>=Math.min(a1c,cu1)||Math.max(b0c,cv0)>=Math.min(b1c,cv1)) continue;   // panel not in the area
    const M0=affine3([pc[0][0],pc[0][N],pc[N][0]],[[0,0],[W,0],[0,Hh]]);
    const need=Math.hypot(M0[0],M0[1])*dens;   // device px per chart pt
    const levels=stx.levels.map((lv,L)=>{ if(lv.tiles&&!lv.tset) lv.tset=new Set(lv.tiles.map(t=>t[0]+'_'+t[1])); return {...lv,L}; }), lo_=levels[0];
    let hi_=levels.find(l=>l.s>=need*0.7)||levels[levels.length-1];
    { // at most ~60 detailed tiles per panel in one picture (memory, and the tile cache): a coarser level beyond that
      const au=Math.max(a0c,cu0), bu=Math.min(a1c,cu1), av=Math.max(b0c,cv0), bv=Math.min(b1c,cv1), cnt=l=>{ const t=CH_TILE/l.s; return (Math.floor(bu/t)-Math.floor(au/t)+1)*(Math.floor(bv/t)-Math.floor(av/t)+1); };
      while(hi_.L>0&&cnt(hi_)>60) hi_=levels[hi_.L-1]; }
    const tris=[]; for(let r=0;r<N;r++) for(let c=0;c<N;c++){ const A=[c,r],B=[c+1,r],C_=[c,r+1],D=[c+1,r+1]; tris.push([A,B,C_],[B,D,C_]); }
    for(const tri of tris){
      const scr=tri.map(([c,r])=>[GX[c],GY[r]]), chp=tri.map(([c,r])=>pc[r][c]);
      const tb=[Math.min(...scr.map(q=>q[0]))-1,Math.min(...scr.map(q=>q[1]))-1,Math.max(...scr.map(q=>q[0]))+1,Math.max(...scr.map(q=>q[1]))+1];
      if(RC&&(tb[2]<RC[0]||tb[0]>RC[2]||tb[3]<RC[1]||tb[1]>RC[3])) continue;
      const mark=k=>{ if(!BX) return; const b=BX.get(k); if(!b) BX.set(k,tb.slice()); else { b[0]=Math.min(b[0],tb[0]); b[1]=Math.min(b[1],tb[1]); b[2]=Math.max(b[2],tb[2]); b[3]=Math.max(b[3],tb[3]); } };
      let u0=Math.max(cu0,Math.min(...chp.map(q=>q[0]))), u1=Math.min(cu1,Math.max(...chp.map(q=>q[0]))), v0=Math.max(cv0,Math.min(...chp.map(q=>q[1]))), v1=Math.min(cv1,Math.max(...chp.map(q=>q[1])));
      if(u0>=u1||v0>=v1) continue;
      // clip to the triangle, grown by ~0.6 px so neighbours overlap instead of leaving hairlines
      const cx=(scr[0][0]+scr[1][0]+scr[2][0])/3, cy=(scr[0][1]+scr[1][1]+scr[2][1])/3;
      g.save(); g.beginPath(); scr.forEach(([x,y],k)=>{ const dx=x-cx, dy=y-cy, L=Math.hypot(dx,dy)||1, X=x+dx/L*0.9, Y=y+dy/L*0.9; k?g.lineTo(X,Y):g.moveTo(X,Y); }); g.closePath(); g.clip();
      g.transform(...affine3(chp,scr)); g.beginPath(); pan.clip.forEach(([u,v],k)=>k?g.lineTo(u,v):g.moveTo(u,v)); g.closePath(); g.clip();
      // the coarse level only where the detailed tile isn't loaded yet (it used to be drawn under every detailed tile)
      const ts=CH_TILE/hi_.s, tsL=CH_TILE/lo_.s;
      for(let j=Math.max(0,Math.floor(v0/ts)); j<=Math.min(hi_.rows-1,Math.floor(v1/ts)); j++)
        for(let i=Math.max(0,Math.floor(u0/ts)); i<=Math.min(hi_.cols-1,Math.floor(u1/ts)); i++){
          if(hi_.tset && !hi_.tset.has(i+'_'+j)) continue;      // site tiles outside every panel were never made
          mark(stx.dir+'/'+hi_.L+'/'+i+'_'+j); let img=chartTile(stx,hi_.L,i,j);
          if(img){ g.drawImage(img,i*ts,j*ts,img.width/hi_.s,img.height/hi_.s); drew=true; continue; }
          if(hi_===lo_) continue;
          // stand-in: the coarse tile(s) covering this detailed tile's area
          for(let jj=Math.floor(j*ts/tsL); jj<=Math.min(lo_.rows-1,Math.floor(((j+1)*ts-1e-6)/tsL)); jj++) for(let ii=Math.floor(i*ts/tsL); ii<=Math.min(lo_.cols-1,Math.floor(((i+1)*ts-1e-6)/tsL)); ii++){
            if(lo_.tset && !lo_.tset.has(ii+'_'+jj)) continue; mark(stx.dir+'/'+lo_.L+'/'+ii+'_'+jj); const im=chartTile(stx,lo_.L,ii,jj);
            if(im){ g.save(); g.beginPath(); g.rect(i*ts,j*ts,ts,ts); g.clip(); g.drawImage(im,ii*tsL,jj*tsL,im.width/lo_.s,im.height/lo_.s); g.restore(); drew=true; } } }
      g.restore(); }
  }
  return drew; }
function chartUI(){
  const n=CH.idx.length, dl=CH.need&&CH.have<CH.need? ` · downloading ${CH.have}/${CH.need}` : CH.need? ' · stored' : '';
  // a few sheets by name; more than that as a count (the full list is one tap away in the pop-up)
  const mb=(CH.idx.reduce((t,s)=>t+(s.bytes||0),0)/1048576).toFixed(0);
  $('chartSum').textContent= n? (n<=2? CH.idx.map(s=>s.name+(s.ed?' '+s.ed:'')).join(' · ') : `${n} charts · ${mb} MB`)+dl : 'none';
  $('chartAll').hidden=!n; $('chartAllSum').textContent=`${n} chart${n===1?'':'s'} · ${mb} MB${n>4?' · tap to list':''}`; if(n<=4) $('chartAll').open=true;
  $('chartList').innerHTML=CH.idx.map(s=>`<li><span><b>${esc(s.name)}</b> ${esc(s.ed||'')} · ${(s.bytes/1048576).toFixed(1)} MB · ${s.src==='site'?'from the app':'imported on this device'}${s.edT&&s.edT>Date.now()?' · <span class="w">effective '+esc(s.ed)+'</span>':''}</span>${s.src==='site'?'':`<button class="btn" data-del="${s.sheet}">Remove</button>`}</li>`).join('');
  $('mapChart').setAttribute('aria-pressed',CH.on&&n>0); $('chartOp').value=CH.op; }
// ---------- ERSA FAC sheets: tools/facsplit.py splits the ERSA into one PDF per aerodrome, ersa/<cycle>/<ICAO>.pdf, with
// ersa/<cycle>/index.json {ICAO:[first,last ERSA page]}. The cycle is the loaded data set's ERSA date (03 SEP 2026 -> 03SEP2026),
// so the sheets always match the frequencies on screen. The service worker keeps each PDF once fetched (radio-nz-ersa);
// the plan's and Go to aerodromes are fetched in the background while online, so they open offline in flight.
const FAC={cyc:(META.ersa||'').replace(/\s+/g,''), idx:null, zoom:false, pre:''};
const facUrl=i=>`ersa/${FAC.cyc}/${i}.pdf`;
function facLoad(){ if(!FAC.cyc||FAC.idx) return;
  fetch(`ersa/${FAC.cyc}/index.json`).then(r=>r.ok?r.json():{}).then(j=>{ FAC.idx=j||{}; facBtn(); facPrefetch(); }).catch(()=>{ FAC.idx={}; });
  if(window.caches) caches.open('radio-nz-ersa').then(c=>c.keys().then(ks=>{ const keep=(window.__SETS||[]).map(x=>String(x[2]||'').replace(/\s+/g,'')).concat(FAC.cyc);
    for(const k of ks){ const m=/\/ersa\/([^/]+)\//.exec(new URL(k.url).pathname); if(m&&!keep.includes(m[1])) c.delete(k); } })).catch(()=>{}); }   // sheets from an expired cycle
function facBtn(){ const a=st.adShown, b=$('adFac'), r=a&&FAC.idx&&FAC.idx[a.i]; b.hidden=!r; if(!r) return;
  const n=r[1]-r[0]+1; b.textContent=`ERSA FAC ${a.i} · ${n} page${n>1?'s':''}`; b.dataset.i=a.i; }
function facPrefetch(){ if(!FAC.idx||!navigator.onLine) return;
  const want=new Set(); if(FP) for(const p of FP.pts){ const a=fpAd(p); if(a) want.add(a.i); } const g=goTarget(); if(g&&g.ad) want.add(g.ad.i);
  const L=[...want].filter(i=>FAC.idx[i]).sort(), key=L.join(); if(key===FAC.pre) return; FAC.pre=key;
  for(const i of L) fetch(facUrl(i)).catch(()=>{}); }   // the service worker stores them
async function facOpen(i){ const d=$('facDlg'), r=FAC.idx&&FAC.idx[i], a=DATA.ap.find(x=>x.i===i); if(!r) return;
  FAC.open=i; $('facTitle').textContent=`ERSA FAC ${i}${a?' · '+titleCase(a.n):''}`; $('facExt').href=facUrl(i); $('facBody').innerHTML='';
  $('facStat').textContent=`ERSA ${META.ersa} · FAC pages ${r[0]}–${r[1]} of the ERSA. Loading…`; if(!d.open) d.showModal();
  try{ if(!window.pdfjsLib){ await loadScript('../app/lib/pdfjs/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc='../app/lib/pdfjs/pdf.worker.min.js'; }
    const res=await fetch(facUrl(i)); if(!res.ok) throw new Error('HTTP '+res.status);
    FAC.pdf=await pdfjsLib.getDocument({data:await res.arrayBuffer()}).promise; if(FAC.open!==i) return;
    $('facStat').textContent=`ERSA ${META.ersa} · ERSA pages ${r[0]}–${r[1]}. A page shared with the entry before or after is shown whole.`;
    await facDraw(i, true);
  }catch(e){ $('facStat').textContent=navigator.onLine? `Couldn't load the FAC sheet (${e.message}).` : `Not saved on this device yet: it's stored the first time you open it with signal (your plan and Go to aerodromes are stored automatically).`; } }
async function facDraw(i,toHead){ const B=$('facBody'), pdf=FAC.pdf; if(!pdf) return; B.innerHTML='';
  const w=Math.max(280,B.clientWidth-4)*(FAC.zoom?2:1), dpr=Math.min(3,window.devicePixelRatio||1);
  for(let n=1;n<=pdf.numPages;n++){ if(FAC.open!==i) return; const page=await pdf.getPage(n), v1=page.getViewport({scale:1}), vp=page.getViewport({scale:w/v1.width*dpr});
    const c=document.createElement('canvas'); c.width=Math.round(vp.width); c.height=Math.round(vp.height); c.style.width=w+'px'; B.appendChild(c);
    await page.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;
    if(n===1&&toHead){   // the entry often starts part way down its first page: scroll to its name line (3 lines above the ICAO)
      try{ const tc=await page.getTextContent(), it=tc.items.find(t=>t.str.trim()===i); if(it){ const y=vp.convertToViewportPoint(it.transform[4],it.transform[5])[1]/dpr, lh=(it.height||8)*w/v1.width;
        toHead=Math.max(1,y-lh*4.2); } }catch(e){} } }
  if(typeof toHead==='number'&&FAC.open===i) B.scrollTop=toHead; }   // after every page is in: scrollTop is clamped to the content so far
$('adFac').onclick=()=>facOpen($('adFac').dataset.i);
$('facClose').onclick=()=>{ FAC.open=null; $('facDlg').close(); };
$('facDlg').addEventListener('close',()=>{ FAC.open=null; FAC.pdf=null; $('facBody').innerHTML=''; });
$('facZoom').onclick=()=>{ FAC.zoom=!FAC.zoom; $('facZoom').setAttribute('aria-pressed',FAC.zoom); if(FAC.open) facDraw(FAC.open); };
// ---------- render timing (Options -> Render timing): pfStart/pfMark/pfEnd around render() and drawMap(); each stage's ms
// (time since the previous mark), smoothed average, last, worst of the last 60 s. A stack, since render() calls drawMap().
const PF={on:ls.get('perfOn',false), min:ls.get('perfMin',false), all:false, st:new Map(), stack:[], ev:{render:[],map:[]}, long:[], shown:0, t0:Date.now()};
function pfStart(tag){ const t=performance.now(); PF.stack.push({tag,t0:t,last:t}); }
function pfMark(name){ if(!PF.on) return; const f=PF.stack[PF.stack.length-1]; if(!f) return; const t=performance.now(); pfAdd(f.tag,name,t-f.last); f.last=performance.now(); }
function pfEnd(){ const f=PF.stack.pop(); if(!f) return; const t=performance.now(); if(t-f.last>0.05) pfAdd(f.tag,'(rest)',t-f.last); pfAdd(f.tag,'TOTAL',t-f.t0);
  const e=PF.ev[f.tag]; if(e){ e.push(Date.now()); while(e.length&&e[0]<Date.now()-10e3) e.shift(); }
  if(!PF.stack.length) pfShow(); }
function pfAdd(tag,name,ms){ const k=tag+'\u0001'+name, now=Date.now(); let s=PF.st.get(k); if(!s){ s={tag,name,n:0,avg:ms,last:ms,max:ms,maxT:now,ord:PF.st.size}; PF.st.set(k,s); }
  s.n++; s.last=ms; s.avg=s.n<5? (s.avg*(s.n-1)+ms)/s.n : s.avg*0.9+ms*0.1; if(ms>=s.max||now-s.maxT>60e3){ s.max=ms; s.maxT=now; } }
try{ new PerformanceObserver(l=>{ for(const e of l.getEntries()) PF.long.push([Date.now(),e.duration]); }).observe({type:'longtask',buffered:false}); }catch(e){}
function pfRows(){ const now=Date.now(); PF.long=PF.long.filter(x=>x[0]>now-60e3);
  const rate=t=>{ const e=PF.ev[t]; return e.length>1? (e.length-1)/((e[e.length-1]-e[0])/1000||1) : 0; };
  const grp=t=>[...PF.st.values()].filter(s=>s.tag===t), tot=t=>grp(t).find(s=>s.name==='TOTAL'), parts=t=>grp(t).filter(s=>s.name!=='TOTAL').sort((a,b)=>b.avg-a.avg);
  return {rate, tot, parts, long:PF.long}; }
function pfShow(force){ const box=$('perfBox'); if(!PF.on){ box.hidden=true; return; } const now=Date.now(); if(!force&&now-PF.shown<500) return; PF.shown=now;
  const R=pfRows(), f=v=>v<10? v.toFixed(1) : String(Math.round(v)), cv=$('map');
  const sec=(t,title)=>{ const T=R.tot(t); if(!T) return ''; return `<tr class="h"><td>${title}</td><td class="n">${f(T.avg)}</td><td class="n">${f(T.last)}</td><td class="n">${f(T.max)}</td><td class="n">${R.rate(t).toFixed(1)}/s</td></tr>`+
    R.parts(t).filter(s=>PF.all||s.avg>=0.3||s.max>=2).map(s=>`<tr class="${s.avg>=8?'w':''}"><td>${esc(s.name)}</td><td class="n">${f(s.avg)}</td><td class="n">${f(s.last)}</td><td class="n">${f(s.max)}</td><td></td></tr>`).join(''); };
  box.hidden=false; const Tr=R.tot('render'), Tm=R.tot('map'), hid=t=>PF.all?0:R.parts(t).filter(s=>!(s.avg>=0.3||s.max>=2)).length;
  if(PF.min){ box.innerHTML=`<div class="pb"><b>render ${Tr?f(Tr.avg):'-'} · map ${Tm?f(Tm.avg):'-'} ms${Tm&&R.parts('map')[0]?' · '+esc(R.parts('map')[0].name)+' '+f(R.parts('map')[0].avg):''}</b><button type="button" data-pf="max">+</button><button type="button" data-pf="off">✕</button></div>`; return; }
  box.innerHTML=`<div class="pb"><b>Render timing, ms</b><button type="button" data-pf="bench"${BN.on?' disabled':''}>${BN.on?'Running…':'Benchmark'}</button><button type="button" data-pf="copy">Copy</button><button type="button" data-pf="min">–</button><button type="button" data-pf="reset">Reset</button><button type="button" data-pf="off">✕</button></div>`+
    `<table><tr><td></td><td class="n">avg</td><td class="n">last</td><td class="n">max 60s</td><td class="n">rate</td></tr>${sec('render','Screen update (render)')}${sec('map','Map drawing (drawMap)')}</table>`+
    (hid('render')+hid('map')? `<div><button type="button" data-pf="all">Show ${hid('render')+hid('map')} more under 0.3 ms</button></div>` : PF.all? `<div><button type="button" data-pf="all">Hide parts under 0.3 ms</button></div>` : '')+
    (BN.msg? `<div class="bn">${esc(BN.msg)}</div>` : '')+(BN.res&&!BN.on? `<pre class="bn">${esc(BN.res)}</pre>` : '')+
    `<div>Long tasks (over 50 ms) in the last minute: ${R.long.length}${R.long.length?' · worst '+Math.round(Math.max(...R.long.map(x=>x[1])))+' ms':''} · canvas ${cv?cv.width+'×'+cv.height:'-'} @${(window.devicePixelRatio||1).toFixed(2)}</div><div id="pfMem">${esc(memLine())}</div>`; }
function pfText(){ const R=pfRows(), f=v=>v.toFixed(1), L=[];
  L.push(`Radio Calls NZ render timing · ${new Date().toISOString()} · build ${APP_BUILT?new Date(APP_BUILT).toISOString().slice(0,16):'?'}`);
  L.push(`${navigator.userAgent}`); L.push(`viewport ${innerWidth}x${innerHeight} @${window.devicePixelRatio} · canvas ${$('map').width}x${$('map').height} · full screen ${document.body.classList.contains('fsm')}`);
  if(CH.on) L.push(`charts: picture rebuilt ${CHC.n}×, tiles added in place ${CHC.ni}× · ${CH.keep?CH.keep.size:0} tiles in it · ${[...CH.imgs.values()].filter(v=>v&&typeof v!=='string').length} in memory, ${[...CH.imgs.values()].filter(v=>v==='loading').length} loading`);
  L.push(`map range ${MAP.range} NM · up ${MAP.up} · layers: ${[['ctaf',MAP.ctaf],['terrain',MAP.ter],['sat',SAT.on],['charts',CH.on],['wires',PL.on],['radar',RAD.on],['traffic',MAP.traffic],['log',MAP.log],['lead',MAP.lead]].filter(x=>x[1]).map(x=>x[0]).join(', ')||'none'} · sim ${!!st.sim} · GS ${st.gs!=null?Math.round(st.gs):'-'}`);
  for(const [t,title] of [['render','render'],['map','drawMap']]){ const T=R.tot(t); if(!T) continue; L.push(''); L.push(`${title}: avg ${f(T.avg)} last ${f(T.last)} max60 ${f(T.max)} ms · ${R.rate(t).toFixed(1)}/s · n ${T.n}`);
    for(const s of R.parts(t)) L.push(`  ${s.name.padEnd(26)} avg ${f(s.avg).padStart(6)}  last ${f(s.last).padStart(6)}  max60 ${f(s.max).padStart(6)}`); }
  L.push(''); L.push(memLine()); L.push(`long tasks 60s: ${R.long.length}${R.long.length?' (ms: '+R.long.map(x=>Math.round(x[1])).join(', ')+')':''}`);
  if(BN.res){ L.push(''); L.push(BN.res); }
  return L.join('\n'); }
$('perfBox').addEventListener('click',e=>{ const b=e.target.closest('[data-pf]'); if(!b) return; const k=b.dataset.pf;
  if(k==='min'||k==='max'){ PF.min=k==='min'; ls.set('perfMin',PF.min); pfShow(true); }
  else if(k==='all'){ PF.all=!PF.all; pfShow(true); }
  else if(k==='reset'){ PF.st.clear(); PF.long=[]; PF.ev={render:[],map:[]}; pfShow(true); }
  else if(k==='bench'){ if(!BN.on) benchRun(); }
  else if(k==='off'){ if(BN.on) return; PF.on=false; ls.set('perfOn',false); $('optPerf').checked=false; pfShow(true); }
  else if(k==='copy'){ const t=pfText(); (navigator.clipboard&&navigator.clipboard.writeText? navigator.clipboard.writeText(t) : Promise.reject()).then(()=>{ b.textContent='Copied'; setTimeout(()=>b.textContent='Copy',1500); }).catch(()=>{ dlFile('render-timing.txt',t,'text/plain'); }); } });
/* Map benchmark (Benchmark on the render timing panel, about two minutes): what each layer costs on this device, to decide
   what's worth moving to WebGL. The live 1 Hz map drawing pauses (BN.on) while it runs; the layers, range and view are put
   back afterwards. For each layer set and range (10, 40, 320 NM):
     fly  : drawMap with the position moved a little (the chart/terrain pictures reused): the 1 Hz update in flight
     pan  : a drag animation for 1.5 s, one drawMap per frame: frames per second (the real smoothness, GPU work included)
            and drawMap's own ms per frame (JavaScript and drawing calls; the GPU's part shows only in the frame rate)
     zoom : the range changes each frame, so every cached picture is rebuilt: the worst case (a zoom step)
   It won't start while moving (over 5 kt, outside the simulator) and stops if you start to: traffic is off while it runs.
   Then a WebGL probe: the chart picture drawn as a textured 9×9 mesh panning in WebGL for 1.5 s (frames per second and ms
   per frame) against the same picture through the 2D canvas (drawCache, mesh forced), and the texture upload's cost.
   Nothing is read back from the map canvas (Chrome stops using the GPU for a canvas that's read often). */
const BN={on:false, msg:'', res:''};
async function benchRun(){
  const sleep=t=>new Promise(r=>setTimeout(r,t)), raf=()=>new Promise(r=>requestAnimationFrame(r)), med=a=>{ const q=[...a].sort((x,y)=>x-y); return q.length? q[Math.floor(q.length/2)] : 0; };
  const show=m=>{ BN.msg=m; pfShow(true); };
  if(!MAP.last){ show('Benchmark: the map has not been drawn yet'); return; }
  // not in flight: for two minutes the live map isn't drawn and traffic (and its alerts) is off
  const moving=()=>!st.sim&&st.gs!=null&&st.gs>5;
  if(moving()){ show('Benchmark: not while moving (it stops the live map and traffic alerts for about two minutes). Run it on the ground or in the simulator.'); return; }
  const S0={range:MAP.range, pan:MAP.pan, ter:MAP.ter, ch:CH.on, sat:SAT.on, op:SAT.op, ctaf:MAP.ctaf, rad:RAD.on, tr:MAP.traffic, wire:PL.on, last:MAP.last.slice()};
  BN.on=true; BN.res=''; const L=[], f1=v=>v.toFixed(1);
  L.push(`Map benchmark · ${new Date().toISOString()} · build ${APP_BUILT?new Date(APP_BUILT).toISOString().slice(0,16):'?'}`); L.push(navigator.userAgent);
  L.push(`viewport ${innerWidth}x${innerHeight} @${window.devicePixelRatio} · map canvas ${$('map').width}x${$('map').height} · full screen ${document.body.classList.contains('fsm')}`);
  // display refresh rate: frames in half a second of doing nothing
  { let n=0; const t0=performance.now(); while(performance.now()-t0<500){ await raf(); n++; } L.push(`display ~${Math.round(n/((performance.now()-t0)/1000))} frames/s when idle`); }
  const sets=[['map only',{}],['+CTAF',{ctaf:1}],['+charts',{ch:1}],['+terrain',{ter:1}]];
  if(satVia()) sets.push(['+satellite',{sat:1,op:1}],['+sat faded',{sat:1,op:0.5}]);
  if(!CH.idx.length) L.push('(no chart sheets ticked: +charts is the map only)');
  L.push(''); L.push('set          range  fly ms  pan fps  pan ms  zoom ms   top parts (pan, ms per frame)');
  try{
    let k=0; const total=sets.length*3;
    for(const [nm,o] of sets) for(const rg of [10,40,320]){
      if(moving()) throw new Error('you started moving: the live map and traffic are back on');
      show(`Benchmark ${++k}/${total}: ${nm}, ${rg} NM…`);
      Object.assign(MAP,{range:rg, pan:null, ctaf:!!o.ctaf, ter:!!o.ter, traffic:false}); CH.on=!!o.ch; SAT.on=!!o.sat; SAT.op=o.op||S0.op; RAD.on=false; PL.on=false; CHC.key='';
      MAP.last=S0.last.slice(); drawMap(...MAP.last);
      for(let i=0;i<16;i++){ await sleep(400);   // tiles, terrain and charts for this view
        const busy=(CH.on&&[...CH.imgs.values()].includes('loading'))||(SAT.on&&[...SAT.img.values()].some(t=>!t.ok&&!t.bad))||(MAP.ter&&TER.busy.size>TER.tiles.size);
        drawMap(...MAP.last); if(!busy&&i>=1) break; }
      await raf(); await raf();
      const fly=[]; for(let i=0;i<6;i++){ MAP.last=[S0.last[0]+i*0.0003,S0.last[1]+i*0.0003,...S0.last.slice(2)]; const t=performance.now(); drawMap(...MAP.last); fly.push(performance.now()-t); await raf(); }
      MAP.last=S0.last.slice();
      // pan: about a quarter of the range per second, diagonally
      PF.st.clear(); const pj=[], c0=[S0.last[0],S0.last[1]]; let fr=0; const t0=performance.now();
      while(performance.now()-t0<1500){ const el=(performance.now()-t0)/1000, d=rg/60*0.25*el; MAP.pan=[c0[0]-d*0.7,c0[1]+d/Math.cos(c0[0]*R)];
        const t=performance.now(); drawMap(...MAP.last); pj.push(performance.now()-t); fr++; await raf(); }
      const fps=fr/((performance.now()-t0)/1000);
      const parts=[...PF.st.values()].filter(q=>q.tag==='map'&&q.name!=='TOTAL').sort((a,b)=>b.avg-a.avg).slice(0,3).map(q=>q.name+' '+f1(q.avg)).join(', ');
      MAP.pan=null; const zm=[]; for(let i=0;i<4;i++){ MAP.range= i%2? rg : rg*1.25; const t=performance.now(); drawMap(...MAP.last); zm.push(performance.now()-t); await raf(); } MAP.range=rg;
      L.push(`${nm.padEnd(12)} ${String(rg).padStart(4)}  ${f1(med(fly)).padStart(6)}  ${f1(fps).padStart(7)}  ${f1(med(pj)).padStart(6)}  ${f1(med(zm)).padStart(7)}   ${parts}`);
    }
    // WebGL probe on the chart picture (or the map itself when there are no charts)
    show('Benchmark: WebGL probe…'); L.push('');
    Object.assign(MAP,{range:40, pan:null, ctaf:false, ter:false}); CH.on=CH.idx.length>0; SAT.on=false; CHC.key=''; MAP.last=S0.last.slice(); drawMap(...MAP.last);
    for(let i=0;i<10&&CH.on&&[...CH.imgs.values()].includes('loading');i++){ await sleep(400); drawMap(...MAP.last); }
    CHC.key=''; drawMap(...MAP.last);
    const src= CH.on&&CHC.drew? CHC.cv : $('map');
    L.push(`WebGL probe · picture ${src.width}x${src.height} (${src===$('map')?'the map, no charts ticked':'the chart picture'})`);
    L.push(...await benchGl(src,raf));
  }catch(e){ L.push('stopped: '+(e&&e.message||e)); }
  finally{
    Object.assign(MAP,{range:S0.range, pan:S0.pan, ter:S0.ter, ctaf:S0.ctaf, traffic:S0.tr}); if(MAP.traffic){ TR.t=0; trPoll(); }   // traffic back on, with fresh data
    CH.on=S0.ch; SAT.on=S0.sat; SAT.op=S0.op; RAD.on=S0.rad; PL.on=S0.wire; CHC.key=''; MAP.last=S0.last;
    BN.on=false; BN.msg=''; BN.res=L.join('\n'); PF.st.clear(); render(); pfShow(true); }
}
// The WebGL side of the probe: the picture as a texture on a 9×9 grid (the shape drawCache uses when it has to bend the
// picture), panned for 1.5 s on a WebGL canvas over the map; and the same picture through the 2D canvas, mesh forced, for 1.5 s.
async function benchGl(src,raf){ const out=[], f1=v=>v.toFixed(1), W=MAP.W, Hh=MAP.H, dpr=window.devicePixelRatio||1, map=$('map');
  const run=async(draw)=>{ const js=[]; let fr=0; const t0=performance.now(); while(performance.now()-t0<1500){ const t=performance.now(); draw((performance.now()-t0)/1500); js.push(performance.now()-t); fr++; await raf(); }
    js.sort((a,b)=>a-b); return [fr/((performance.now()-t0)/1000), js[Math.floor(js.length/2)]]; };
  // 2D: the picture onto the map canvas through drawCache with the grid forced
  { const g=map.getContext('2d'), S=src.width/(CHC.dc||1), [a,b]=await run(p=>{ g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,map.width,map.height);
      const sh=p*40, ang=0.3*p; drawCache(g,src,S,src.width/S,(u,v)=>{ const x=u-S/2, y=v-S/2, k=1+0.02*Math.sin((u+v)/S*6); return [W/2+(x*Math.cos(ang)-y*Math.sin(ang))*k-sh, Hh/2+(x*Math.sin(ang)+y*Math.cos(ang))*k-sh]; },
        (x,y)=>[x+S/2-W/2+sh, y+S/2-Hh/2+sh],W,Hh,dpr); });
    out.push(`2D canvas (drawCache, ${DCE.mesh?'8×8 grid':'one affine'}): ${f1(a)} frames/s, ${f1(b)} ms per frame`); }
  // WebGL
  const cv=document.createElement('canvas'); cv.width=map.width; cv.height=map.height; Object.assign(cv.style,{position:'fixed',left:'0',top:'0',width:W+'px',height:Hh+'px',pointerEvents:'none',zIndex:9998});
  const gl=cv.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true});
  if(!gl){ out.push('WebGL: not available on this device'); return out; }
  try{ document.body.appendChild(cv);
    const sh=(t,c)=>{ const o=gl.createShader(t); gl.shaderSource(o,c); gl.compileShader(o); return o; }, pr=gl.createProgram();
    gl.attachShader(pr,sh(gl.VERTEX_SHADER,'attribute vec2 p;attribute vec2 t;varying vec2 v;void main(){v=t;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,'precision mediump float;varying vec2 v;uniform sampler2D s;uniform float a;void main(){gl_FragColor=texture2D(s,v)*a;}'));
    gl.linkProgram(pr); gl.useProgram(pr);
    const tex=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,tex); [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]].forEach(([k,v])=>gl.texParameteri(gl.TEXTURE_2D,k,v));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    const up=[]; for(let i=0;i<3;i++){ const t=performance.now(); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,src); gl.finish(); up.push(performance.now()-t); }
    out.push(`WebGL texture upload of the picture: ${f1(Math.min(...up))} ms (needed each time the picture is rebuilt)`);
    const N=8, idx=[]; for(let j=0;j<N;j++) for(let i=0;i<N;i++){ const q=j*(N+1)+i; idx.push(q,q+1,q+N+1,q+1,q+N+2,q+N+1); }
    const ib=gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(idx),gl.STATIC_DRAW);
    const vb=gl.createBuffer(), pa=gl.getAttribLocation(pr,'p'), ta=gl.getAttribLocation(pr,'t'), vtx=new Float32Array((N+1)*(N+1)*4);
    gl.bindBuffer(gl.ARRAY_BUFFER,vb); gl.enableVertexAttribArray(pa); gl.enableVertexAttribArray(ta); gl.vertexAttribPointer(pa,2,gl.FLOAT,false,16,0); gl.vertexAttribPointer(ta,2,gl.FLOAT,false,16,8);
    gl.uniform1f(gl.getUniformLocation(pr,'a'),0.7); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA); gl.viewport(0,0,cv.width,cv.height);
    const S=src.width/(CHC.dc||1);
    const [a,b]=await run(p=>{ const sft=p*40, ang=0.3*p; let o=0;
      for(let j=0;j<=N;j++) for(let i=0;i<=N;i++){ const u=S*i/N, v=S*j/N, x=u-S/2, y=v-S/2, k=1+0.02*Math.sin((u+v)/S*6), X=W/2+(x*Math.cos(ang)-y*Math.sin(ang))*k-sft, Y=Hh/2+(x*Math.sin(ang)+y*Math.cos(ang))*k-sft;
        vtx[o++]=X/W*2-1; vtx[o++]=1-Y/Hh*2; vtx[o++]=i/N; vtx[o++]=j/N; }
      gl.bufferData(gl.ARRAY_BUFFER,vtx,gl.DYNAMIC_DRAW); gl.clearColor(0,0,0,0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_SHORT,0); });
    out.push(`WebGL (8×8 textured grid): ${f1(a)} frames/s, ${f1(b)} ms per frame`);
    const dbg=gl.getExtension('WEBGL_debug_renderer_info'); out.push('GPU: '+(dbg? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)));
    gl.deleteTexture(tex); gl.deleteBuffer(vb); gl.deleteBuffer(ib); const lose=gl.getExtension('WEBGL_lose_context'); if(lose) lose.loseContext();
  } finally{ cv.remove(); }
  return out; }
$('optPerf').checked=PF.on; $('optPerf').addEventListener('change',()=>{ PF.on=$('optPerf').checked; ls.set('perfOn',PF.on); PF.st.clear(); PF.stack=[]; pfShow(true); render(); });
// a new version took over while the app was open (the page itself is still the old one): offer a reload; and check for an
// update whenever the app comes back to the front (a tablet left open for days otherwise keeps the old version)
if('serviceWorker' in navigator){ const had=!!navigator.serviceWorker.controller;
  const mine=(([...document.scripts].map(x=>x.src).find(x=>/app\.js\?v=/.test(x))||'').match(/v=([0-9a-f]+)/)||[])[1];
  navigator.serviceWorker.addEventListener('controllerchange',()=>{ if(!had||!mine) return;   // only if this page's code isn't the one now published
    fetch('index.html',{cache:'no-store'}).then(r=>r.text()).then(t=>{ const v=(t.match(/app\.js\?v=([0-9a-f]+)/)||[])[1]; if(v&&v!==mine) $('updBar').hidden=false; }).catch(()=>{}); });
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden) navigator.serviceWorker.getRegistration().then(r=>r&&r.update()).catch(()=>{}); }); }
$('updBar').onclick=()=>location.reload();
// aerodrome header: one line once the card has scrolled well past the top (130 px, more than the 106 px it shrinks by, so the
// scroll anchoring that follows can't flip it straight back), full size again when the card's top is back (within 10 px)
{ const head=document.querySelector('.ad-head'), card=$('adCard'); let raf=0;
  const chk=()=>{ raf=0; if(!head||!card) return; const fs=document.body.classList.contains('fsm')&&$('fsBody')&&$('fsBody').contains(card);
    const top=card.getBoundingClientRect().top-(fs? $('fsBody').getBoundingClientRect().top : 0), stick=parseFloat(getComputedStyle(head).top)||0;
    if(!head.classList.contains('cx')&&top<stick-130) head.classList.add('cx'); else if(head.classList.contains('cx')&&top>stick-10) head.classList.remove('cx'); };
  const on=()=>{ if(!raf) raf=requestAnimationFrame(chk); };
  window.addEventListener('scroll',on,{passive:true}); document.addEventListener('scroll',on,{passive:true,capture:true}); window.addEventListener('resize',on);
  head&&head.addEventListener('click',e=>{ if(!head.classList.contains('cx')||e.target.closest('button')) return;
    const fs=document.body.classList.contains('fsm')&&$('fsBody')&&$('fsBody').contains(card), stick=parseFloat(getComputedStyle(head).top)||0;
    if(fs){ const b=$('fsBody'); b.scrollTo({top:b.scrollTop+card.getBoundingClientRect().top-b.getBoundingClientRect().top-stick,behavior:'smooth'}); }
    else window.scrollTo({top:scrollY+card.getBoundingClientRect().top-stick,behavior:'smooth'}); }); }
function loadScript(src){ return new Promise((ok,no)=>{ const s=document.createElement('script'); s.src=src; s.onload=ok; s.onerror=()=>no(new Error('could not load '+src)); document.head.appendChild(s); }); }
async function chartImport(files){
  if(CH.busy) return; CH.busy=true; const prog=$('chartProg'); prog.hidden=false;
  const say=t=>{ prog.textContent=t; };
  try{
    if(!window.pdfjsLib){ say('Loading the PDF renderer…'); await loadScript('../app/lib/pdfjs/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc='../app/lib/pdfjs/pdf.worker.min.js'; }
    try{ navigator.storage&&navigator.storage.persist&&navigator.storage.persist(); }catch(e){}
    for(const f of files){
      say('Opening '+f.name+'…');
      const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise, page=await pdf.getPage(1), vp=page.getViewport({scale:1});
      let title=''; try{ const md=await pdf.getMetadata(); title=(md.info&&md.info.Title)||''; }catch(e){}
      const key=(f.name+' '+title).toLowerCase();
      const sh=CHART_SHEETS.find(s=>Math.abs(vp.width-s.page[0])<2&&Math.abs(vp.height-s.page[1])<2&&key.includes(s.kind.toLowerCase())&&new RegExp(s.re,'i').test(key))
             || CHART_SHEETS.find(s=>Math.abs(vp.width-s.page[0])<2&&Math.abs(vp.height-s.page[1])<2&&new RegExp(s.re,'i').test(key));
      if(!sh){ say(f.name+': not a chart this app is calibrated for (Melbourne VTC or VNC). Nothing stored.'); continue; }
      const em=key.match(/(\d{2})\s?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s?(\d{4})/i), ed=em?(em[1]+' '+em[2].toUpperCase()+' '+em[3]):'';
      const c=await caches.open(CH_CACHE); let bytes=0; const levels=[];
      const dir=sh.sheet+'-local';
      for(const k of (await c.keys())) if(new URL(k.url).pathname.includes('/charts/'+dir+'/')) await c.delete(k);
      for(let L=0;L<sh.levels.length;L++){
        const s=sh.levels[L], Wp=Math.ceil(vp.width*s), Hp=Math.ceil(vp.height*s), B=2048, cols=Math.ceil(Wp/CH_TILE), rows=Math.ceil(Hp/CH_TILE);
        levels.push({s,cols,rows});
        const nb=Math.ceil(Wp/B)*Math.ceil(Hp/B); let done=0;
        for(let by=0;by<Hp;by+=B) for(let bx=0;bx<Wp;bx+=B){
          say(`${sh.name}: rendering ${L?'detail':'overview'} ${++done}/${nb}…`);
          const bw=Math.min(B,Wp-bx), bh=Math.min(B,Hp-by), cv=document.createElement('canvas'); cv.width=bw; cv.height=bh;
          const ctx=cv.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,bw,bh);
          await page.render({canvasContext:ctx, viewport:page.getViewport({scale:s, offsetX:-bx, offsetY:-by})}).promise;
          for(let ty=0;ty<bh;ty+=CH_TILE) for(let tx=0;tx<bw;tx+=CH_TILE){
            const tw=Math.min(CH_TILE,bw-tx), th=Math.min(CH_TILE,bh-ty), t=document.createElement('canvas'); t.width=tw; t.height=th;
            t.getContext('2d').drawImage(cv,tx,ty,tw,th,0,0,tw,th);
            const blob=await new Promise(r=>t.toBlob(r,'image/jpeg',0.82)); bytes+=blob.size;
            await c.put(`charts/${dir}/${L}/${(bx+tx)/CH_TILE}_${(by+ty)/CH_TILE}.jpg`, new Response(blob,{headers:{'Content-Type':'image/jpeg'}}));
          }
          cv.width=cv.height=0;
        }
      }
      const edT=ed? Date.parse(ed+' 00:00 UTC')-8*3600e3 : 0;
      CH.local=CH.local.filter(s=>s.sheet!==sh.sheet).concat([{sheet:sh.sheet,name:sh.name,ed,edT,bytes,levels,dir,src:'local'}]);
      for(const k of [...CH.imgs.keys()]) if(k.startsWith(dir+'/')) CH.imgs.delete(k);
      await chartIndexSave(); CH.on=true; ls.set('mapCharts',true);
      say(`${sh.name} ${ed} stored (${(bytes/1048576).toFixed(1)} MB). Works offline.`);
      pdf.destroy();
    }
  }catch(e){ say('Import failed: '+(e.message||e)); }
  CH.busy=false; chartUI(); render();
}
$('chartFile').addEventListener('change',e=>{ const fs=[...e.target.files]; e.target.value=''; if(fs.length) chartImport(fs); });
$('chartList').addEventListener('click',async e=>{ const b=e.target.closest('[data-del]'); if(!b) return; const sh=b.dataset.del;
  const dir=sh+'-local', c=await caches.open(CH_CACHE); for(const k of (await c.keys())) if(new URL(k.url).pathname.includes('/charts/'+dir+'/')) await c.delete(k);
  CH.local=CH.local.filter(s=>s.sheet!==sh); for(const k of [...CH.imgs.keys()]) if(k.startsWith(dir+'/')) CH.imgs.delete(k); await chartIndexSave(); chartUI(); render(); chartsPrecache(); });
{ const gp=$('sAcc'), set=()=>{ const t=gp.textContent; $('gpsTile').title='GPS '+(t==='—'?'not started':/^±/.test(t)?'fix, accuracy '+t:t==='SIM'?'simulator':t); $('gpsTile').classList.toggle('gsim',t==='SIM'); $('gpsTile').setAttribute('aria-label',$('gpsTile').title); };
  new MutationObserver(set).observe(gp,{childList:true,characterData:true,subtree:true}); set(); }   // icon-only GPS tile: what it means goes in the tooltip
// GPS age: a fix that stops updating must not look healthy. Orange after 5 s without a new fix, red after 15 s, the age
// in the tooltip (and a small number under the icon); back to the accuracy colour on the next fix
setInterval(()=>{ if(st.sim||!st.fixT) return; const age=(Date.now()-st.fixT)/1000, d=$('gpsDot'), tile=$('gpsTile');
  if(age<5){ if(tile.dataset.stale){ delete tile.dataset.stale; d.className='dot '+(st.fixClass||'ok'); $('sAcc').textContent=$('sAcc').textContent; $('gpsAge').textContent=''; } return; }
  tile.dataset.stale='1'; d.className='dot '+(age<15?'warn':'bad'); const a=age<90?Math.round(age)+'s':Math.round(age/60)+'m';
  $('gpsAge').textContent=a; tile.title=`GPS: no new fix for ${a} (last accuracy ${$('sAcc').textContent})`; tile.setAttribute('aria-label',tile.title); },1000);
if(window.ResizeObserver){ const sb=document.querySelector('.status'); new ResizeObserver(()=>document.documentElement.style.setProperty('--stickH',sb.offsetHeight+'px')).observe(sb); }   // height of the sticky top bar (landscape)
if(window.ResizeObserver){ let rz=0; new ResizeObserver(e=>{ const r=e[0].contentRect; MAP.W=r.width; MAP.H=r.height; if(rz) return; rz=requestAnimationFrame(()=>{ rz=0; if(MAP.last) drawMap(...MAP.last); }); }).observe($('map')); }
$('chartClose').onclick=()=>{ $('chartBox').open=false; };
$('map').addEventListener('pointerdown',()=>{ if($('chartBox').open) $('chartBox').open=false; });   // the pop-up sits over the map: touching the map closes it
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&$('chartBox').open) $('chartBox').open=false; });
$('chartBox').addEventListener('toggle',()=>{ if($('chartBox').open) $('mapSec').scrollIntoView({block:'nearest'}); });
$('chartOp').addEventListener('input',()=>{ CH.op=+$('chartOp').value; ls.set('chartOp',CH.op); if(MAP.last) drawMap(...MAP.last); });
$('mapSat').onclick=()=>{ if(!satVia()){ $('bOpts').click(); setTimeout(()=>{ $('satKey').scrollIntoView({block:'center'}); $('satKey').focus(); },150); return; } SAT.on=!SAT.on; ls.set('mapSat',SAT.on); satUI(); render(); };
$('satKey').addEventListener('change',()=>{ SAT.key=$('satKey').value.trim(); ls.set('satKey',SAT.key); SAT.img.clear(); SAT.lastErr=''; if(satVia()&&!ls.get('mapSat',null)){ SAT.on=true; ls.set('mapSat',true); } satUI(); render(); });
$('satSrc').addEventListener('change',()=>{ SAT.src=$('satSrc').value; ls.set('satSrc',SAT.src); SAT.lastErr=''; render(); });
$('satOp').addEventListener('input',()=>{ SAT.op=+$('satOp').value; ls.set('satOp',SAT.op); render(); });
$('satTest').onclick=()=>{ const k=$('satKey').value.trim(), px=satVia()==='proxy'&&!k; if(!k&&!px){ $('satStat').textContent='set the proxy or enter a key first'; return; } $('satStat').textContent='checking'+(px?' the proxy':'')+'…';
  const res={}; let n=0; const done=()=>{ if(++n<2) return; const ok=Object.keys(res).filter(s=>res[s]);
    $('satStat').textContent= ok.length? 'works: '+ok.map(s=>s==='wi'?'World Imagery':'imagery with labels').join(' and ') : 'no tiles: check the key and its basemap privileges';
    if(ok.length&&!ok.includes($('satSrc').value)){ $('satSrc').value=ok[0]; $('satSrc').dispatchEvent(new Event('change')); } };
  for(const s_ of ['wi','st']){ const im=new Image(), [z,y,x]= s_==='wi'? [8,158,230] : [7,79,115];   // Melbourne
    im.onload=()=>{ res[s_]=true; done(); }; im.onerror=()=>{ res[s_]=false; done(); }; if(px) im.crossOrigin='anonymous'; im.src= px? satUrl(s_,z,y,x) : SAT_SRC[s_].url(z,y,x,k); } };
satUI();
$('mapChart').onclick=()=>{ if(!CH.idx.length){ $('chartBox').open=true; fsShow($('chartBox'),{block:'nearest'}); return; } CH.on=!CH.on; ls.set('mapCharts',CH.on); chartUI(); render(); };
if(window.caches) chartIndexLoad();

/* Your aircraft on the map (Options → Map → Your aircraft): arrow, a 2-blade helicopter or a fixed wing, at a size
   (OWN, rcnz_ownIcon / rcnz_ownSize). Drawn in the aircraft's frame (forward is -y), about the GPS position; outlined in the
   map background so it shows on any chart. */
const OWN={icon:ls.get('ownIcon','arrow'), size:+ls.get('ownSize',1)||1};
function ownIcon(g,fr,bg,icon,k){ g.save(); g.scale(k,k); g.lineJoin='round'; g.lineCap='round';
  const body=new Path2D(); let rotor=null;
  if(icon==='heli'){ body.ellipse(0,-1,4.6,7,0,0,2*Math.PI); body.rect(-1.1,4,2.2,11); body.rect(-3.6,13.6,7.2,2);   // cabin, tail boom, tail rotor
    rotor=new Path2D(); rotor.moveTo(-13,-1); rotor.lineTo(13,-1); }   // two blades across
  else if(icon==='fw'){ body.moveTo(0,-12); body.bezierCurveTo(1.8,-11,1.8,-8,1.8,-5); body.lineTo(1.4,9); body.lineTo(-1.4,9); body.lineTo(-1.8,-5); body.bezierCurveTo(-1.8,-8,-1.8,-11,0,-12); body.closePath();   // fuselage
    body.moveTo(-13,-2.5); body.lineTo(13,-2.5); body.lineTo(12.5,1.5); body.lineTo(-12.5,1.5); body.closePath();   // wings
    body.moveTo(-5.5,7); body.lineTo(5.5,7); body.lineTo(5,9.6); body.lineTo(-5,9.6); body.closePath(); }   // tailplane
  else { body.moveTo(0,-11); body.lineTo(7,8); body.lineTo(0,4); body.lineTo(-7,8); body.closePath(); }
  g.strokeStyle=bg; g.lineWidth=icon==='arrow'?2:3; g.stroke(body); g.fillStyle=fr; g.fill(body);
  if(rotor){ g.lineWidth=4.5; g.strokeStyle=bg; g.stroke(rotor); g.lineWidth=2; g.strokeStyle=fr; g.stroke(rotor); g.beginPath(); g.arc(0,-1,1.6,0,2*Math.PI); g.fillStyle=bg; g.fill(); }
  g.restore(); }
$('optOwnIcon').value=OWN.icon; $('optOwnSize').value=String(OWN.size);
$('optOwnIcon').addEventListener('change',()=>{ OWN.icon=$('optOwnIcon').value; ls.set('ownIcon',OWN.icon); render(); });
$('optOwnSize').addEventListener('change',()=>{ OWN.size=+$('optOwnSize').value; ls.set('ownSize',OWN.size); render(); });
function drawLead(g,sc,C){   // in the ownship frame: forward is -y, 1 NM = sc px. Orange dashed, a cross line each NM, every 2nd numbered
  const L=10*sc, halo=C.bg, acc=C.acc;
  g.lineCap='round';
  const line=(w,col,dash)=>{ g.setLineDash(dash||[]); g.lineWidth=w; g.strokeStyle=col; g.beginPath(); g.moveTo(0,-14); g.lineTo(0,-L); g.stroke(); };
  const tick=(k,w,col)=>{ g.lineWidth=w; g.strokeStyle=col; g.beginPath(); g.moveTo(-6,-k*sc); g.lineTo(6,-k*sc); g.stroke(); };
  line(4.5,halo); line(2,acc,[6,5]); g.setLineDash([]);
  g.font='700 10px "IBM Plex Mono", monospace'; g.textAlign='left'; g.textBaseline='middle';
  for(let k=1;k<=10;k++){ tick(k,4.5,halo); tick(k,2,acc);
    if(k%2===0){ g.lineWidth=3; g.strokeStyle=halo; g.strokeText(String(k),10,-k*sc); g.fillStyle=acc; g.fillText(String(k),10,-k*sc); } }
  g.lineCap='butt'; g.textBaseline='alphabetic';
}
// Log track colour by altitude: blue (surface) through green, yellow and orange to red at 6,000 ft and above
function logAltCol(ft){ const f=Math.max(0,Math.min(1,(ft||0)/6000)); return `hsl(${Math.round(230-230*f)},85%,${f<.3?45:42}%)`; }
function drawTrail(g,P,C,W,Hh){ // flight log on the map: fixes joined where they're under 60 s and 1.5 NM apart; older is fainter
  const now=Date.now(), fx=TLOG.pts.filter(p=>p[1]!=='ev'), runs=[[fx,1]];
  if(st.sim&&SIMT.length) runs.push([SIMT,0]);
  for(const [pts,real] of runs){ if(pts.length<2) continue;
    let prev=null, path=null; const segs=[];
    for(const p of pts){ const xy=P(p[1],p[2]);
      if(!prev || p[0]-prev[0]>60e3 || Math.abs(p[1]-prev[1])>0.025 || Math.abs(p[2]-prev[2])>0.032){ path=[]; segs.push(path); }
      path.push([xy[0],xy[1],p[0],p[3]]); prev=p; }
    g.lineJoin='round'; g.lineCap='round';
    for(const halo of [1,0]) for(const sg of segs){ if(sg.length<2) continue;
      // one path per run of points with the same fade step (every ~20 min), so joins don't double up
      let k=0; while(k<sg.length-1){ const step=real? Math.min(17,Math.floor((now-sg[k][2])/(20*60e3))) : 0; let j=k+1;
        while(j<sg.length-1 && (real? Math.min(17,Math.floor((now-sg[j][2])/(20*60e3))) : 0)===step) j++;
        g.globalAlpha= halo? .55 : real? .95-.6*step/17 : .85; g.lineWidth= halo? 4.5 : 2.4;
        if(halo){ g.strokeStyle=C.bg; g.beginPath(); g.moveTo(sg[k][0],sg[k][1]); for(let q=k+1;q<=j;q++) g.lineTo(sg[q][0],sg[q][1]); g.stroke(); }
        else for(let q=k+1;q<=j;q++){ const a1=sg[q-1][3], a2=sg[q][3]; g.strokeStyle= a1!=null||a2!=null? logAltCol(((a1??a2)+(a2??a1))/2) : (real?C.ink:C.dim); g.beginPath(); g.moveTo(sg[q-1][0],sg[q-1][1]); g.lineTo(sg[q][0],sg[q][1]); g.stroke(); }
        k=j; } }
    g.globalAlpha=1; g.lineCap='butt'; }
  // waypoint sequencing events: a ring at the nearest fix, labelled with the new waypoint number
  g.font='700 9.5px "IBM Plex Mono", monospace'; g.textAlign='left';
  for(const e of TLOG.pts){ if(e[1]!=='ev') continue; let f=null, dt=1e18; for(const p of fx){ const d=Math.abs(p[0]-e[0]); if(d<dt){ dt=d; f=p; } } if(!f||dt>120e3) continue;
    const [x,y]=P(f[1],f[2]); if(x<-10||y<-10||x>W+10||y>Hh+10) continue;
    g.beginPath(); g.arc(x,y,4,0,2*Math.PI); g.fillStyle=C.bg; g.fill(); g.strokeStyle=C.ink; g.lineWidth=1.5; g.stroke();
    g.fillStyle=C.ink; g.fillText('→'+(e[4]+1),x+6,y+3); }
}
/* terrain layer cache: the 6 px cells are worked out in a north-up canvas 1.25x the screen diagonal, centred where it was built,
   and drawn rotated/shifted onto the map each frame (like the chart underlay). The heights of the cells are kept, so a change of
   altitude (20 ft steps) only repaints; moving more than the margin, zooming, new terrain tiles or the theme rebuild it. */
const TRC={cv:null, gkey:'', key:'', la0:0, lo0:0, cosl0:1, sc0:0, S:0, dc:1, hts:null, nx:0, ny:0, n:0, np:0};
function drawTerrain(g0,W,Hh,inv,P,sc,altFt,chartsShown,dpr,T=TRC,elev=false){
  const step=6, S=Math.ceil(Math.hypot(W,Hh)*1.25), rb=ls.get('terRainbow',true), alt=elev? null : st.alt!=null? Math.round(altFt/20)*20 : null;
  let [tF,tI]=projMake(T.la0,T.lo0);   // the cache canvas: the map's projection about its own centre (north up)
  const toC=(la,lo)=>{ const [x,y]=tF(la,lo); return [T.S/2+x*T.sc0, T.S/2-y*T.sc0]; };
  const invC=(u,v)=>tI((u-T.S/2)/T.sc0,(T.S/2-v)/T.sc0);
  const gkey=[sc.toFixed(6),S,TER.ver||0,TER.sea.size].join('|');
  let ok= T.hts && T.gkey===gkey;
  if(!ok&&MAP.zooming&&T.hts&&T.gkey.split('|').slice(1).join('|')===gkey.split('|').slice(1).join('|')) ok='zoom';   // zooming: only the scale changed, keep it (stretched)
  if(ok===true){ for(const [px,py] of [[0,0],[W,0],[0,Hh],[W,Hh]]){ const [u,v]=toC(...inv(px,py)); if(u<0||v<0||u>T.S||v>T.S){ ok=false; break; } } }
  if(!ok){ const [la0,lo0]=inv(W/2,Hh/2); Object.assign(T,{gkey,la0,lo0,cosl0:Math.cos(la0*R),sc0:sc,S,key:''}); T.n++; [tF,tI]=projMake(la0,lo0);
    const nx=Math.ceil(S/step), ny=nx, hts=new Float32Array(nx*ny);
    for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){ const [qa,qo]=invC(i*step+step/2,j*step+step/2), t=terrainFt(qa,qo); hts[j*nx+i]= t==null? NaN : t; }
    Object.assign(T,{hts,nx,ny}); }
  const key=[T.gkey,T.la0,T.lo0,alt,rb,!!chartsShown,themeKey(),elev].join('|');
  if(T.key!==key){ T.key=key; T.np++;
    const dc=Math.min(dpr,1.5,4096/T.S), cw=Math.ceil(T.S*dc);
    if(!T.cv) T.cv=document.createElement('canvas');
    if(T.cv.width!==cw){ T.cv.width=cw; T.cv.height=cw; } T.dc=dc;
    const g=T.cv.getContext('2d'); g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cw,cw); g.setTransform(dc,0,0,dc,0,0);
    const red=cssv('--warn'), amb=cssv('--accent'), rel=cssv('--ink'), {hts,nx,ny}=T;
    if(elev){ elevPaint(g,T,step,chartsShown); g.globalAlpha=1; }
    else { const hz=[], hw=[];   // rainbow mode: cells at/above you (and within 500 ft) get a hatch over the colour
    for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){
      const t=hts[j*nx+i]; if(!(t>0)) continue; const px=i*step, py=j*step;
      const hi=alt!=null&&t>=alt-100, near=!hi&&alt!=null&&t>=alt-500;
      if(rb){ if(chartsShown&&!hi&&!near) continue; g.fillStyle=terRainbow(t); g.globalAlpha=chartsShown?.35:.5; g.fillRect(px,py,step,step); if(hi) hz.push(px,py); else if(near) hw.push(px,py); continue; }
      if(hi){ g.fillStyle=red; g.globalAlpha=.42; }
      else if(near){ g.fillStyle=amb; g.globalAlpha=.32; }
      else { if(chartsShown) continue; g.fillStyle=rel; g.globalAlpha=Math.min(.16,t/12000); }
      g.fillRect(px,py,step,step);
    }
    if(rb){ g.lineWidth=1.6; for(const [arr,col,a] of [[hz,red,.9],[hw,amb,.8]]){ if(!arr.length) continue; g.strokeStyle=col; g.globalAlpha=a; g.beginPath();
      for(let k=0;k<arr.length;k+=2){ const x=arr[k], y=arr[k+1]; g.moveTo(x,y+step); g.lineTo(x+step,y); if(arr===hz){ g.moveTo(x,y); g.lineTo(x+step,y+step); } }   // red: cross-hatch; orange: single hatch
      g.stroke(); } }
    g.globalAlpha=1; } }
  drawCache(g0,T.cv,T.S,T.cv.width/T.S,(u,v)=>P(...invC(u,v)),(x,y)=>toC(...inv(x,y)),W,Hh,dpr);
}
/* elevation layer (map button Elev, ls mapElev; 9 Dec 2026, Michael: "Add a terrain mode that just shows elevation, no altitude
   filtering, as a map layer"): the terrain colour ramp (TER_RB) by height alone, with a hill shade (light from the north-west,
   heights x3) so ridges and valleys read; your altitude plays no part. Over a chart or imagery it's fainter. With Terrain on as
   well, Terrain draws only its warnings (red at or above you, orange within 500 ft) on top. Its own cache, ELC. */
const ELC={cv:null, gkey:'', key:'', la0:0, lo0:0, cosl0:1, sc0:0, S:0, dc:1, hts:null, nx:0, ny:0, n:0, np:0};
function elevPaint(g,T,step,over){ const {hts,nx,ny}=T, cell=step/T.sc0*6076.1, ex=3, L=[-0.5,0.5,0.7071], flat=0.7071;
  for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){ const t=hts[j*nx+i]; if(!(t>0)) continue; const px=i*step, py=j*step;
    g.fillStyle=terRainbow(t); g.globalAlpha=over?.4:.62; g.fillRect(px,py,step,step);
    const h=(a,b)=>{ const v=hts[Math.min(ny-1,Math.max(0,b))*nx+Math.min(nx-1,Math.max(0,a))]; return v>0? v : 0; };
    const dzx=(h(i+1,j)-h(i-1,j))/(2*cell)*ex, dzy=(h(i,j-1)-h(i,j+1))/(2*cell)*ex;   // east, north slopes
    const n=Math.hypot(dzx,dzy,1), il=(-dzx*L[0]-dzy*L[1]+L[2])/n, d=il-flat;
    if(d<-0.02){ g.fillStyle='#000'; g.globalAlpha=Math.min(.3,-d*0.8); g.fillRect(px,py,step,step); }
    else if(d>0.02){ g.fillStyle='#fff'; g.globalAlpha=Math.min(.2,d*0.7); g.fillRect(px,py,step,step); } } }
/* ---------- map projection ----------
   Stereographic (conformal, exact at the centre) centred on the middle of the map: NM east (x) / north (y) of the centre
   on the same sphere as distBrg (R = 3440 NM). Scale error ≈ (d/2R)²: 0.01% at 80 NM, 0.2% at 320 NM (the old local
   equirectangular map was ~2% out in E-W scale 80 NM north or south of the centre). rcnz_mapProj 'flat' = the old one.
   projMake(la0, lo0) -> [fwd(la, lo) -> [x, y], inv(x, y) -> [la, lo]], constants precomputed (fwd runs for every point drawn). */
const RE_NM=NM;   // the same sphere as distBrg, so on-screen distances match the app's
MAP.proj=ls.get('mapProj','stereo')==='flat'? 'flat' : 'stereo';
function projMake(la0,lo0){
  if(MAP.proj==='flat'){ const c=Math.cos(la0*R); return [(la,lo)=>[(lo-lo0)*c*60,(la-la0)*60], (x,y)=>[la0+y/60, lo0+x/(60*c)]]; }
  const f0=la0*R, s0=Math.sin(f0), c0=Math.cos(f0), D=2*RE_NM;
  const fwd=(la,lo)=>{ const f=la*R, dl=(lo-lo0)*R, s=Math.sin(f), c=Math.cos(f), cd=Math.cos(dl), k=D/(1+s0*s+c0*c*cd); return [k*c*Math.sin(dl), k*(c0*s-s0*c*cd)]; };
  const inv=(x,y)=>{ const rho=Math.hypot(x,y); if(rho<1e-9) return [la0,lo0]; const cc=2*Math.atan(rho/D), sc=Math.sin(cc), cs=Math.cos(cc);
    return [Math.asin(Math.max(-1,Math.min(1,cs*s0+y*sc*c0/rho)))/R, lo0+Math.atan2(x*sc, rho*c0*cs-y*s0*sc)/R]; };
  return [fwd,inv]; }
function drawMap(...a){ if(!PF.on) return drawMap0(...a); pfStart('map'); try{ return drawMap0(...a); } finally{ pfEnd(); } }
// where a w × h label fits inside a screen polygon sp (and on screen, 6 px in): a grid over the visible part of its box, each
// point inside with the whole label box inside, scored by its distance to the nearest edge; the best one, else null
function sigLabelAt(sp,W,Hh,w,h,sw=w,sh=h){ const n=sp.length; if(n<3) return null;   // sw/sh: the label's size for keeping it on screen (w/h: what must be inside)
  const pip=(x,y)=>{ let c=false; for(let i=0,j=n-1;i<n;j=i++){ const [xi,yi]=sp[i],[xj,yj]=sp[j]; if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi) c=!c; } return c; };
  const edge=(x,y)=>{ let m=Infinity; for(let i=0,j=n-1;i<n;j=i++){ const [ax,ay]=sp[j],[bx,by]=sp[i], dx=bx-ax, dy=by-ay, L=dx*dx+dy*dy, t=L? Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/L)) : 0; m=Math.min(m,Math.hypot(x-ax-dx*t,y-ay-dy*t)); } return m; };
  const xs=sp.map(q=>q[0]), ys=sp.map(q=>q[1]), x0=Math.max(6+sw/2,Math.min(...xs)), x1=Math.min(W-6-sw/2,Math.max(...xs)), y0=Math.max(6+sh/2,Math.min(...ys)), y1=Math.min(Hh-6-sh/2,Math.max(...ys));
  if(x0>x1||y0>y1) return null; let best=null, bs=-1;
  const N=w||h? 16 : 40;   // the deepest-point search needs a finer grid to find a thin band
  for(let i=0;i<=N;i++) for(let j=0;j<=N;j++){ const x=x0+(x1-x0)*i/N, y=y0+(y1-y0)*j/N;
    if(!pip(x,y)||![[x-w/2,y-h/2],[x+w/2,y-h/2],[x-w/2,y+h/2],[x+w/2,y+h/2],[x-w/2,y],[x+w/2,y]].every(q=>pip(q[0],q[1]))) continue;
    const e=edge(x,y); if(e>bs){ bs=e; best=[x,y]; } }
  return best; }
// a "227°/5NM" box on a line at (x,y), turned along it (never upside down), with a drawn arrowhead pointing the way the line
// goes (ang = direction of travel on screen). Used on the line to the selected aerodrome and on each flight-plan leg.
function brgBox(g,x,y,ang,lab,col,C,bold){
  g.save(); g.font='700 10.5px "IBM Plex Mono", monospace'; g.textAlign='center'; g.textBaseline='middle'; g.lineJoin='round';
  let a=ang, fl=false; if(a>Math.PI/2){ a-=Math.PI; fl=true; } else if(a<-Math.PI/2){ a+=Math.PI; fl=true; }
  const tw=g.measureText(lab).width+23, dir=fl?-1:1;   // a drawn arrowhead at the far end of the box (the font's arrows are too small)
  g.translate(x,y); g.rotate(a);
  g.fillStyle=C.bg; g.globalAlpha=.92; g.beginPath(); g.roundRect? g.roundRect(-tw/2,-8,tw,16,5) : g.rect(-tw/2,-8,tw,16); g.fill(); g.globalAlpha=1;
  g.strokeStyle=col; g.lineWidth=bold?2:1.2; g.stroke(); g.fillStyle=col; g.fillText(lab,-dir*6,0.5);
  const ax=dir*(tw/2-8); g.beginPath(); g.moveTo(ax+dir*4.5,0); g.lineTo(ax-dir*3.5,-4.5); g.lineTo(ax-dir*3.5,4.5); g.closePath(); g.fill();
  g.restore(); return tw; }
// flight-plan legs: magnetic track (at the leg's start) and distance in a box at the middle of the part of the leg on screen,
// arrow along the leg (21 Nov 2026, Michael: "Add the same distance and bearing box like on closest aerodrome to each flight
// plan leg"). A coast leg (its turn points) gets one box, "coast" and its whole length, on its longest visible piece. Legs whose
// visible part is too short for the box are left without one; the active leg's box has a thicker edge.
function legBoxes(g,P,W,Hh,C,wp){ const n=FP.pts.length; if(n<2) return; const pts=FP.pts.map(p=>P(p.la,p.lo)), m=8;
  const clip=(a,b)=>{ let t0=0,t1=1; const dx=b[0]-a[0], dy=b[1]-a[1];   // Liang–Barsky against the screen inset m
    for(const [p,q] of [[-dx,a[0]-m],[dx,W-m-a[0]],[-dy,a[1]-m],[dy,Hh-m-a[1]]]){ if(p===0){ if(q<0) return null; continue; } const r=q/p; if(p<0){ if(r>t1) return null; if(r>t0) t0=r; } else { if(r<t0) return null; if(r<t1) t1=r; } }
    return [t0,t1]; };
  const fmtD=d=>d<9.95? d.toFixed(1) : String(Math.round(d));
  let a=0; const boxes=[];
  while(a<n-1){ let b=a+1; while(b<n-1&&FP.pts[b].cg) b++;   // a..b: one leg (b-a>1: a coast leg through its turn points)
    let D=0, best=null;
    for(let k=a;k<b;k++){ const p=FP.pts[k], q=FP.pts[k+1], d=distBrg(p.la,p.lo,q.la,q.lo); D+=d[0];
      const c=clip(pts[k],pts[k+1]); if(!c) continue; const L=Math.hypot(pts[k+1][0]-pts[k][0],pts[k+1][1]-pts[k][1])*(c[1]-c[0]);
      if(!best||L>best.L) best={k,L,c,brg:d[1],la:p.la,lo:p.lo}; }
    g.font='700 10.5px "IBM Plex Mono", monospace';
    if(best&&b-a===1){ const k=best.k, A=pts[k], B=pts[k+1], t=(best.c[0]+best.c[1])/2, x=A[0]+(B[0]-A[0])*t, y=A[1]+(B[1]-A[1])*t;
      const lab=`${fmt3(best.brg-variation(best.la,best.lo))}°/${fmtD(D)}NM`, tw=g.measureText(lab).width+23;
      if(best.L>=tw+12&&!boxes.some(o=>Math.hypot(o[0]-x,o[1]-y)<tw*0.7)){ boxes.push([x,y]); brgBox(g,x,y,Math.atan2(B[1]-A[1],B[0]-A[0]),lab,wp,C,FP.i>a&&FP.i<=b); } }
    else if(best){   // a coast leg: many short pieces; the box goes at the middle of its visible path, turned with the path there
      const lab=`coast/${fmtD(D)}NM`, tw=g.measureText(lab).width+23, seg=[]; let tot=0;
      for(let k=a;k<b;k++){ const c=clip(pts[k],pts[k+1]); if(!c) continue; const A=pts[k], B=pts[k+1], dx=B[0]-A[0], dy=B[1]-A[1];
        const p0=[A[0]+dx*c[0],A[1]+dy*c[0]], p1=[A[0]+dx*c[1],A[1]+dy*c[1]], L=Math.hypot(p1[0]-p0[0],p1[1]-p0[1]); if(L>0){ seg.push([p0,p1,tot,L]); tot+=L; } }
      const at=d=>{ for(const [p0,p1,s0,L] of seg) if(d<=s0+L){ const t=Math.max(0,(d-s0)/L); return [p0[0]+(p1[0]-p0[0])*t, p0[1]+(p1[1]-p0[1])*t]; } const z=seg[seg.length-1]; return z? z[1] : null; };
      if(tot>=tw+12){ const m=at(tot/2), u=at(Math.max(0,tot/2-tw/2)), v=at(Math.min(tot,tot/2+tw/2));
        if(m&&u&&v&&!boxes.some(o=>Math.hypot(o[0]-m[0],o[1]-m[1])<tw*0.7)){ boxes.push(m); brgBox(g,m[0],m[1],Math.atan2(v[1]-u[1],v[0]-u[0]),lab,wp,C,FP.i>a&&FP.i<=b); } } }
    a=b; } }
function drawMap0(la,lo,h,pick,AS,altFt){
  const cv=$('map'); if(!cv) return;
  MAP.last=[la,lo,h,pick,AS,altFt];
  // panned: the view is centred on MAP.pan (a fixed lat/lon) and holds the orientation it had (track up: the rotation when
  // the pan began, MAP.hold, not following your track); otherwise centred on you
  const own=[la,lo]; if(MAP.pan){ la=MAP.pan[0]; lo=MAP.pan[1]; if(MAP.up==='trk'&&MAP.hold==null) MAP.hold=MAP.rotNow||0; } else MAP.hold=null;
  // zooming (a range change within 0.4 s of the last: a pinch, the wheel, taps in a row): the terrain and chart pictures
  // keep the ones they have, stretched to the new range, and are rebuilt once it stops (0.38 s after the last change).
  // A single change still rebuilds at once. (Desktop render timing: terrain took 130-160 ms per zoom step.)
  // MAP.zoomT is when the previous zoomed frame finished (set at the end of this function), so a slow rebuild doesn't make
  // the next step look like a new zoom; a pinch or the wheel (MAP.gestT, zoomTo) counts as zooming from its first step
  let zoomed=false;
  if(MAP.range!==MAP.rLast){ const t=performance.now(); MAP.zooming= MAP.rLast!=null&&(t-(MAP.zoomT||-1e9)<400||t-(MAP.gestT||-1e9)<400); MAP.rLast=MAP.range; zoomed=true;
    if(MAP.zooming){ clearTimeout(MAP.zoomLater); MAP.zoomLater=setTimeout(()=>{ MAP.zooming=false; if(MAP.last) drawMap(...MAP.last); },380); } }
  $('mapHome').hidden=!MAP.pan;
  // size from the ResizeObserver below (reading clientWidth here forced a layout of the page HTML render() had just written)
  if(MAP.W==null){ MAP.W=cv.clientWidth; MAP.H=cv.clientHeight; }
  const W=MAP.W, Hh=MAP.H, dpr=window.devicePixelRatio||1;
  if(!W||!Hh) return;   // map not laid out (hidden tab/pane): nothing to draw
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(Hh*dpr)){ cv.width=Math.round(W*dpr); cv.height=Math.round(Hh*dpr); }
  const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,Hh);
  // orientation: north up; track (or heading) up; or turned by hand with two fingers (free: MAP.rotF, kept)
  const trkUp=MAP.up==='trk'&&(MAP.pan? true : !!h);
  const rot = MAP.up==='free'? MAP.rotF : MAP.up==='trk'? (MAP.pan? MAP.hold : h? h.deg : 0) : 0; MAP.rotNow=rot;
  const cx=W/2, cy= trkUp ? Hh*0.62 : MAP.up==='free'? Hh*MAP.cyF : Hh/2;
  const sc=Math.min(W,Hh)*0.46/MAP.range, cosl=Math.cos(la*R), cr=Math.cos(rot*R), sr=Math.sin(rot*R);   // +rot: your heading ends up pointing up the screen
  const [pF,pI]=projMake(la,lo);
  const P=(pla,plo)=>{ const [x,y]=pF(pla,plo); return [cx+(x*cr-y*sr)*sc, cy-(x*sr+y*cr)*sc]; };
  const [ox,oy]=P(own[0],own[1]); MAP.sc=sc; MAP.cosl=cosl; MAP.cx=cx; MAP.cy=cy;
  const reach=MAP.range*1.6/60, bbHit=bb=>!(bb[1]<la-reach||bb[0]>la+reach||bb[3]<lo-reach/cosl||bb[2]>lo+reach/cosl);
  const C={C:cssv('--as-c'),D:cssv('--as-d'),E:cssv('--as-e'),CTR:cssv('--as-d'),A:cssv('--as-c'),R:cssv('--as-r'),Q:cssv('--as-q'),FIA:cssv('--as-fia'),EF:cssv('--as-e'),ink:cssv('--ink'),dim:cssv('--dim'),bg:cssv('--panel'),acc:cssv('--accent'),fr:cssv('--freq')};
  const curSet=new Set(AS.bands.filter(b=>altFt>=b.L-50&&altFt<b.H).map(b=>b.n));
  const invPx=(px,py)=>{ const dx=(px-cx)/sc, dy=(cy-py)/sc; const x=dx*cr+dy*sr, y=-dx*sr+dy*cr; return pI(x,y); };
  MAP.inv=invPx; MAP.P=P;
  pfMark('setup');
  const satShown=drawSat(g,W,Hh,P,invPx,la,cosl,sc); pfMark('satellite');
  const chartsShown=drawCharts(g,W,Hh,invPx,P)||satShown; pfMark('charts');   // over imagery, terrain draws only its warnings, as over a chart
  // terrain relative to you (SRTM): red at or above you, amber within 500 ft below, grey relief otherwise (not over a chart)
  if(TER.ok && MAP.elev){ drawTerrain(g,W,Hh,invPx,P,sc,altFt,chartsShown,dpr,ELC,true); pfMark('elevation'); }
  if(TER.ok && MAP.ter) drawTerrain(g,W,Hh,invPx,P,sc,altFt,chartsShown||MAP.elev,dpr);
  pfMark('terrain');
  drawRadar(g,W,Hh,P,invPx,cosl,sc); pfMark('radar');
  drawWires(g,P,C,W,Hh,la,lo,reach,cosl,sc); pfMark('power lines');
  drawCoast(g,P,C,W,Hh,invPx,sc); pfMark('coastline'); if(NZ){ drawPla(g,P,C,W,Hh); drawHems(g,P,C,W,Hh); pfMark('rescue routes'); }
  // CTAF layer (drawCtaf: cached picture of the merged 10 NM areas per frequency)
  let ctafAt=[];
  if(MAP.ctaf && MAP.range>80) $('ctafLeg').innerHTML='<span>CTAF areas show at 80 NM and closer</span>';   // hundreds of aerodromes: too slow to draw further out
  else if(MAP.ctaf) ctafAt=drawCtaf(g,W,Hh,invPx,P,sc,dpr);
  $('ctafLeg').hidden=!MAP.ctaf; pfMark('CTAF layer');
  const ceil=Math.max(12500, altFt+5000);
  const LEGK={C:'C',A:'C',D:'D',CTR:'D',E:'E',R:'R',P:'R',Q:'Q',FIA:'FIA'};   // legend item that hides each class
  if(NZ){ C.BA=C.fr; C.I=C.dim; LEGK.BA='BA'; LEGK.I='I'; C.LFZ=cssv('--lfz'); }
  const vis=ASP.filter(x=>bbHit(x.bb) && !(x.x.z==='LFZ'&&(MAP.range>40||MAP.hide.has('LFZ'))) && !MAP.hide.has(x.x.z==='LFZ'?'LFZ':LEGK[x.k]) && x.k!=='EF' && x.k!=='A' && (x.k==='FIA' || (x.lok==='AGL'?x.lo:(x.lo||0))<ceil) && !((x.k==='R'||x.k==='Q') && (x.lo||0)>=10000));
  const order={FIA:0,E:1,C:2,A:2,D:3,CTR:4,Q:5,R:6}; if(NZ){ order.I=0; order.BA=1; }
  vis.sort((a,b)=>order[a.k]-order[b.k]);
  const labels=[[ox-16,oy-16,32,32],[W-34,2,32,32]], drawL=[];
  // aerodrome labels take their room first, then the airspace labels look for space round them (7 Dec 2026, Michael: "Use
  // anticollision on airport and class notifications. Eg YMMB. On the main map"). The CTAF boxes (below right of each dot) are
  // fixed and reserve theirs; then each code (and the selected aerodrome's name) tries right of the dot, left, above, below,
  // selected first, then plan / Go to aerodromes, then by distance from you. One with no free spot loses its label (the dot
  // stays), except the selected one. ADL: aerodrome -> where its label goes (drawn in the aerodrome loop below).
  // where an aerodrome's label may go, nearest first: beside the dot (right, left), then a line up / down on each side, then two,
  // then above / below the dot
  const ADSPOTS=(x,y,rd)=>{ const o=[['l',x+rd+4,y+3],['r',x-rd-4,y+3]]; for(const dy of [-13,13,-26,26]) o.push(['l',x+rd+4,y+3+dy],['r',x-rd-4,y+3+dy]); o.push(['c',x,y-rd-5],['c',x,y+rd+13]); return o; };
  const ADL=new Map(), boxHit=bx=>labels.some(b=>!(bx[0]>b[0]+b[2]||bx[0]+bx[2]<b[0]||bx[1]>b[1]+b[3]||bx[1]+bx[3]<b[1]));
  // the symbols themselves (aerodrome dots, VFR waypoint diamonds, navaids) first, so no label covers one
  const wpOn=MAP.range<=20&&!MAP.hide.has('VFR'), naOn=MAP.range<=20&&MAP.vor, onScr=(x,y,m)=>!(x<-m||y<-m||x>W+m||y>Hh+m);
  for(const ad of DATA.ap){ if(ad.t==='H'&&!st.heli) continue; if(Math.abs(ad.la-la)>reach||Math.abs(ad.lo-lo)>reach/cosl) continue; const [x,y]=P(ad.la,ad.lo); if(!onScr(x,y,10)) continue;
    const rd=(ad===pick.a?7:MAP.range>80?2.5:MAP.range>40?3.5:4.5)+1.5; labels.push([x-rd,y-rd,2*rd,2*rd,'s']); }
  if(wpOn) for(const q of VW){ if(Math.abs(q.la-la)>reach||Math.abs(q.lo-lo)>reach/cosl) continue; const [x,y]=P(q.la,q.lo); if(onScr(x,y,8)) labels.push([x-6,y-6,12,12,'s']); }
  if(naOn) for(const q of NA){ if(Math.abs(q.la-la)>reach||Math.abs(q.lo-lo)>reach/cosl) continue; const [x,y]=P(q.la,q.lo); if(onScr(x,y,8)) labels.push([x-7,y-7,14,14,'s']); }   /* 's', 'c': fixed boxes (symbols, CTAF boxes); a test checks only that no placed label overlaps anything */
  if(MAP.ctaf&&MAP.range<=40){ g.font='700 10px "IBM Plex Mono", monospace';
    for(const [ad,x,y,f,lab] of ctafAt){ if(x<-10||y<-10||x>W+10||y>Hh+10) continue; if(f==='126.7'&&MAP.range>10&&ad!==pick.a) continue; labels.push([x+6,y+6,g.measureText(lab).width+4,12,'c']); } }
  // aerodrome, VFR waypoint and navaid labels in one pass, in this order: the selected aerodrome, anything on your plan or your
  // Go to, then the rest nearest you first (aerodromes and waypoints mixed: near you a reporting point matters as much as a field).
  // Each takes the first free spot round its symbol, else goes without a label (the symbol stays); the selected aerodrome's is
  // placed where it overlaps least ('f'). ADL: aerodrome -> label place; WPL: waypoint / navaid -> [x, baseline y].
  const WPL=new Map();
  { const cand=[], fA='600 10px "IBM Plex Mono", monospace', fW='600 9.5px "IBM Plex Mono", monospace', onPlan=c=>(GO&&GO.c===c)||(FP&&FP.pts.some(q=>(q.c||'').toUpperCase()===c));
    for(const ad of DATA.ap){ if(ad.t==='H'&&!st.heli) continue; if(Math.abs(ad.la-la)>reach||Math.abs(ad.lo-lo)>reach/cosl) continue;
      const sel=ad===pick.a; if(!(sel||MAP.range<=20)) continue; const [x,y]=P(ad.la,ad.lo); if(x<-10||y<-10||x>W+10||y>Hh+10) continue;
      cand.push({k:'ad',ad,x,y,sel,pri: sel? 0 : onPlan(ad.i)? 1 : 2}); }
    if(wpOn) for(const q of VW){ if(Math.abs(q.la-la)>reach||Math.abs(q.lo-lo)>reach/cosl) continue; const [x,y]=P(q.la,q.lo); if(onScr(x,y,8)) cand.push({k:'wp',q,x,y,t:q.c,pri:onPlan(q.c)?1:2}); }
    if(naOn) for(const q of NA){ if(Math.abs(q.la-la)>reach||Math.abs(q.lo-lo)>reach/cosl) continue; const [x,y]=P(q.la,q.lo); if(onScr(x,y,8)) cand.push({k:'na',q,x,y,t:q.c+(q.f&&MAP.range<=10?' '+q.f:''),pri:3}); }
    for(const c of cand) c.d=(c.x-ox)**2+(c.y-oy)**2;
    cand.sort((a,b)=>a.pri-b.pri||a.d-b.d);
    for(const c of cand){
      if(c.k==='ad'){ g.font=fA; const rd=c.sel?7:MAP.range>80?2.5:MAP.range>40?3.5:4.5, w=g.measureText(c.ad.i).width; let nm=null, nw=0;
        if(c.sel){ nm=callName(c.ad.n,c.ad.i); if(nm&&nm.toUpperCase()!==c.ad.i){ g.font=fA.replace(/\d+(\.\d+)?px/,'11px'); nw=g.measureText(nm).width+5; g.font=fA; } else nm=null; }
        const tw=w+nw, box=(al,tx,ty,f)=>{ const x0= al==='l'? tx : al==='r'? tx-tw : tx-tw/2; return {x0,ty,bx: f? [x0-2,ty-10,tw+4,13,'f'] : [x0-2,ty-10,tw+4,13]}; };
        let L=null; for(const [al,tx,ty] of ADSPOTS(c.x,c.y,rd)){ const b=box(al,tx,ty); if(!boxHit(b.bx)){ L=b; break; } }
        if(!L&&c.sel){ let n0=1e9; for(const [al,tx,ty] of ADSPOTS(c.x,c.y,rd)){ const b=box(al,tx,ty,1), n=labels.filter(q=>!(b.bx[0]>q[0]+q[2]||b.bx[0]+b.bx[2]<q[0]||b.bx[1]>q[1]+q[3]||b.bx[1]+b.bx[3]<q[1])).length; if(n<n0){ n0=n; L=b; } } }
        if(L){ labels.push(L.bx); ADL.set(c.ad,{x0:L.x0,ty:L.ty,w,nm}); } }
      else { g.font=fW; const w=g.measureText(c.t).width, x=c.x, y=c.y;
        const spots= c.k==='na'? [[x+9,y+10],[x+9,y-4],[x-9-w,y+10],[x-9-w,y-4]] : [[x+8,y-5],[x+8,y+13],[x-8-w,y-5],[x-8-w,y+13]];   // clear of the point's own symbol box (diamond 12 px, navaid 14 px)
        for(const [tx,ty] of spots){ const bx=[tx-1,ty-9,w+2,11]; if(!boxHit(bx)){ labels.push(bx); WPL.set(c.q,[tx,ty]); break; } } } } }
  // screen polygons up front: label placement needs the others to keep each label inside its own step
  const SPX=new Map(); for(const x of vis){ const sp=x.p.map(q=>P(q[0],q[1])); let a=1e9,b=1e9,c=-1e9,d=-1e9; for(const q of sp){ a=Math.min(a,q[0]); b=Math.min(b,q[1]); c=Math.max(c,q[0]); d=Math.max(d,q[1]); } SPX.set(x,{sp,bb:[a,b,c,d]}); }
  const CTLK=new Set(['C','D','CTR','E']), baseOf=x=>x.lok==='AGL'?x.lo:(x.lo||0);
  g.lineJoin='round';
  for(const x of vis){
    const sp=SPX.get(x).sp;
    g.beginPath(); sp.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.closePath();
    const lfz=NZ&&x.x.z==='LFZ', col=lfz?C.LFZ:C[x.k]||C.dim;
    if(lfz){ g.globalAlpha=.1; g.fillStyle=col; g.fill(); g.globalAlpha=1; g.setLineDash(x.x.ap?[2,4]:[6,3]); g.lineWidth=1.6; g.strokeStyle=col; g.stroke(); g.setLineDash([]); }
    else if(NZ&&(x.k==='BA'||x.k==='I')){ g.setLineDash(x.k==='I'?[1,4]:x.x.z==='MBZ'?[8,3]:[3,4]); g.lineWidth=x.k==='I'?1:x.x.z==='MBZ'?1.8:1.3; g.strokeStyle=col; g.stroke(); g.setLineDash([]); }
    else if(x.k==='FIA'){ g.setLineDash([2,4]); g.lineWidth=1.2; g.strokeStyle=col; g.stroke(); g.setLineDash([]); }
    else{
      const here=curSet.has(x.n), ss=(x.k==='R'||x.k==='Q'||x.k==='P')? suaStatus(x.n.split(' ')[0]) : null;   // briefing status: ACT strong, OFF grey
      if(ss&&ss.s==='off'){ g.setLineDash([5,4]); g.lineWidth=1.2; g.strokeStyle=C.dim; g.globalAlpha=.7; g.stroke(); g.globalAlpha=1; g.setLineDash([]); }
      else{
        if(here||x.k==='R'||(ss&&ss.s==='act')){ g.globalAlpha= here?0.18:ss&&ss.s==='act'?0.16:0.06; g.fillStyle=col; g.fill(); g.globalAlpha=1; }
        g.setLineDash(x.k==='D'||x.k==='CTR'?[6,3]:x.k==='Q'&&!(ss&&ss.s==='act')?[3,3]:[]);
        g.lineWidth= here?2.4:ss&&ss.s==='act'?2.4:(x.k==='E'?1:1.6); g.strokeStyle=col; g.stroke(); g.setLineDash([]); }
    }
    // label: the whole box must sit inside the visible part of this airspace and, for controlled airspace, where no
    // lower controlled airspace overlaps (otherwise e.g. a C A045 label lands inside the A025 step or a CTR)
    const cl=clipRect(sp,W,Hh); if(cl.length<3) continue;
    const c=polyCentroid(cl); if(!c||c[2]<900) continue;
    let lines;
    if(x.k==='FIA'){ if(!x.f) continue; const stacked=(x.lo||0)>0||(x.hik==='AMSL'&&x.hi!=null);   // another area frequency above or below: say where this one starts
      lines=[x.f+(stacked?' '+((x.lo||0)<=0?'SFC':limTxt(x.lo)):'')]; }
    else if(NZ&&x.x.z==='LFZ') lines=['LFZ','500 AGL','SFC'];
    else if(NZ&&(x.k==='BA'||x.k==='I')) lines=[(x.k==='BA'?x.x.z:x.x.z==='T'?'TRANSIT':'GAA')+(x.f?' '+x.f:'')+(x.x.tm?' TM':''), x.x.uh?(/^base of/.test(x.x.ht||'')?'CTA base':'top: chart'):limTxt(x.hi), x.x.lt?'CTA base':limTxt(x.lo||0)];
    else{
      const gnd=0, top=x.hik==='NOTAM'?'NOTAM':x.hik==='BCTA'?'BCTA':limTxt(limFt(x.hi,x.hik,gnd,0)), bot=x.lok==='AGL'?x.lo+' AGL':x.lok==='NOTAM'?'NOTAM':limTxt(limFt(x.lo,x.lok,gnd,0));
      const cls=x.k==='CTR'?(NZ&&x.x.cc||(x.n.match(/\(([A-Z])\)/)||[])[1]||'D'):x.k==='Q'?'D':x.k;
      lines=[(x.k==='R'||x.k==='Q'?x.n.split(' ')[0]+' ':'')+cls, top, bot];
      if(x.k==='R'||x.k==='Q'||x.k==='P'){ const ss=suaStatus(x.n.split(' ')[0]);   // short status line under the name: "ACT →0600Z" / "OFF"
        if(ss&&ss.s==='off') lines=[x.n.split(' ')[0]+' '+cls,'OFF'];
        else if(ss&&ss.s==='act'){ if(ss.lo!=null&&ss.hi!=null) lines=[lines[0], ss.hi>=99900?'UNL':ss.agl?ss.hi+'AGL':limTxt(ss.hi), ss.lo<=0?'SFC':ss.agl?ss.lo+'AGL':limTxt(ss.lo)]; lines.push(suaShort(ss)); } }
    }
    g.font='600 10.5px "IBM Plex Mono", ui-monospace, monospace';
    const w=Math.max(...lines.map(t=>g.measureText(t).width))+8, hh=lines.length*12+4;
    const lower=CTLK.has(x.k)? vis.filter(o=>o!==x&&CTLK.has(o.k)&&baseOf(o)<baseOf(x)).map(o=>SPX.get(o)) : [];
    const okPt=(px,py)=>inScreenPoly(px,py,cl) && !lower.some(o=>px>=o.bb[0]&&px<=o.bb[2]&&py>=o.bb[1]&&py<=o.bb[3]&&inScreenPoly(px,py,o.sp));
    const S9=[[0,0],[-w/2,-hh/2],[w/2,-hh/2],[-w/2,hh/2],[w/2,hh/2],[0,-hh/2],[0,hh/2],[-w/2,0],[w/2,0]];
    const fits=(px,py)=>!labels.some(b=>!(px-w/2>b[0]+b[2]+2||px+w/2<b[0]-2||py-hh/2>b[1]+b[3]+2||py+hh/2<b[1]-2)) && S9.every(([dx,dy])=>okPt(px+dx,py+dy));   // the cheap overlap test first
    let lx=null, ly=null;
    // the search for a spot was most of this stage (thousands of point-in-polygon tests per label, every frame). Where the middle
    // doesn't fit, the spot found last time (kept as lat/lon, per zoom) is tried before searching again, and a label with no room
    // is looked for again at most once a second
    const LC=MAP.lab||(MAP.lab=new Map()), lc=LC.get(x), now=performance.now();
    if(fits(c[0],c[1])){ lx=c[0]; ly=c[1]; LC.delete(x); }
    else if(lc&&lc.r===MAP.range&&lc.ll&&(()=>{ const q=P(lc.ll[0],lc.ll[1]); return fits(q[0],q[1])&&((lx=q[0]),(ly=q[1]),true); })()){}
    else if(lc&&lc.r===MAP.range&&!lc.ll&&now-lc.t<1000){}
    else { let bx0=1e9,by0=1e9,bx1=-1e9,by1=-1e9; for(const q of cl){ bx0=Math.min(bx0,q[0]); by0=Math.min(by0,q[1]); bx1=Math.max(bx1,q[0]); by1=Math.max(by1,q[1]); }
      const cand=[]; for(let py=by0+hh/2;py<=by1-hh/2;py+=14) for(let px=bx0+w/2;px<=bx1-w/2;px+=14) cand.push([px,py,(px-c[0])**2+(py-c[1])**2]);
      cand.sort((a,b)=>a[2]-b[2]); for(const [px,py] of cand){ if(fits(px,py)){ lx=px; ly=py; break; } }
      if(LC.size>400) LC.clear(); LC.set(x,{r:MAP.range, t:now, ll: lx==null? null : invPx(lx,ly)}); }
    if(lx==null) continue;
    const box=[lx-w/2,ly-hh/2,w,hh];
    if(labels.some(b=>!(box[0]>b[0]+b[2]+2||box[0]+box[2]<b[0]-2||box[1]>b[1]+b[3]+2||box[1]+box[3]<b[1]-2))) continue;
    labels.push(box);
    drawL.push(()=>{
      g.font='600 10.5px "IBM Plex Mono", ui-monospace, monospace';
      g.globalAlpha=.9; g.fillStyle=C.bg; g.fillRect(...box); g.globalAlpha=1;
      g.fillStyle=col; g.textAlign='center'; g.textBaseline='middle';
      lines.forEach((t,i)=>g.fillText(t,lx,box[1]+8+i*12));
      if(lines.length===3){ g.strokeStyle=col; g.lineWidth=1; g.beginPath(); g.moveTo(lx-w/2+4,box[1]+26); g.lineTo(lx+w/2-4,box[1]+26); g.stroke(); }
      g.textBaseline='alphabetic';
    });
  }
  MAP.labs=labels; MAP.adl=ADL; MAP.wpl=WPL;   // placed label boxes (tests check that none overlap)
  pfMark('airspace');
  // range rings
  g.strokeStyle=C.dim; g.globalAlpha=.5; g.lineWidth=1; g.setLineDash([1,3]);
  for(const r of [MAP.range/2,MAP.range]){ g.beginPath(); g.arc(ox,oy,r*sc,0,2*Math.PI); g.stroke(); }
  g.setLineDash([]); g.globalAlpha=1;
  g.fillStyle=C.dim; g.font='500 10px "IBM Plex Mono", monospace'; g.textAlign='left';
  g.fillText(rngTxt(MAP.range),ox+MAP.range*sc*0.707+3,oy-MAP.range*sc*0.707);
  if(MAP.chHi&&Date.now()-MAP.chHi.t<10e3){ g.save(); g.strokeStyle=C.acc; g.lineWidth=3; g.setLineDash([9,5]);   // Options → a chart's Show on the map
    for(const pn of sheetPans(MAP.chHi.id)){ g.beginPath(); panLL(pn).forEach(([a,o],i)=>{ const [x,y]=P(a,o); if(i) g.lineTo(x,y); else g.moveTo(x,y); }); g.closePath(); g.stroke(); }
    g.setLineDash([]); g.restore(); }
  // aerodromes
  g.font='600 10px "IBM Plex Mono", monospace';
  const wxOn=MAP.wx&&NTN&&NTN.met, wxE=wxOn&&st.pos? wxEtas(st.pos[0],st.pos[1]) : new Map(); let wxN=0, wxEt=0;
  for(const ad of DATA.ap){
    if(ad.t==='H'&&!st.heli) continue;
    if(Math.abs(ad.la-la)>reach||Math.abs(ad.lo-lo)>reach/cosl) continue;
    const [x,y]=P(ad.la,ad.lo); if(x<-10||y<-10||x>W+10||y>Hh+10) continue;
    const sel=ad===pick.a;
    // dots (12 Nov 2026, Michael: "make the aerodrome dots larger": about 1.5x, outlined in the map background so they show
    // on charts and satellite); smaller zoomed far out
    const rd=sel?7:MAP.range>80?2.5:MAP.range>40?3.5:4.5;
    if(wxOn&&NTN.met[ad.i]){ const et=wxE.get(ad.i), r=wxCatAt(ad.i,et||Date.now());   // weather: flight category ring (ETA for plan aerodromes)
      if(r){ wxN++; if(et) wxEt++; g.lineWidth=3.5; g.strokeStyle=WX_COL[r.c]; g.beginPath(); g.arc(x,y,rd+4.5,0,2*Math.PI); g.stroke();
        if(r.tmp){ g.lineWidth=2; g.setLineDash([3,2.5]); g.strokeStyle=WX_COL[r.tmp]; g.beginPath(); g.arc(x,y,rd+8.5,0,2*Math.PI); g.stroke(); g.setLineDash([]); } } }
    g.beginPath(); g.arc(x,y,rd,0,2*Math.PI); g.fillStyle=sel?C.acc:C.ink; g.lineWidth=1.5; g.strokeStyle=C.bg; g.stroke(); g.fill();
    if(FLY.on&&FDB){ const F=FDB.items[ad.i]; if(F&&F.f.length&&(!FLY.jet||F.f.includes('JET A1'))) fuelBadges(g,F,x,y,rd); }
    const AL=ADL.get(ad);   // its label's place, chosen before the airspace labels (anticollision)
    if(AL){ g.fillStyle=sel?C.acc:C.dim; g.textAlign='left'; g.fillText(ad.i,AL.x0,AL.ty);
      if(sel){ const nm=AL.nm, y=AL.ty-3; if(nm){ const f0=g.font, x0=AL.x0+AL.w+5; g.font=f0.replace(/\d+(\.\d+)?px/,'11px'); const tw=g.measureText(nm).width;
          /* the selected aerodrome's name (26 Nov 2026, Michael: "when clicking YOLA, the airport name doesnt show"), on the code's line after it:
             under the code it sat on the CTAF frequency box (30 Nov 2026, Michael: "De conflict the name vs ctaf frequency") */
          g.globalAlpha=.85; g.fillStyle=C.bg; g.fillRect(x0-2,y-7,tw+4,13); g.globalAlpha=1; g.fillStyle=C.acc; g.fillText(nm,x0,y+3); g.font=f0; } } }
  }
  { const L=$('wxLeg'); if(L){ L.hidden=!wxN; $('wxLegT').textContent= wxEt? '· plan aerodromes at ETA' : ''; } MAP.wxN=wxN; }
  if(MAP.ctaf && MAP.range<=40){ // frequency under each aerodrome, in its group colour
    g.font='700 10px "IBM Plex Mono", monospace'; g.textAlign='left';
    for(const [ad,x,y,f,lab] of ctafAt){ if(x<-10||y<-10||x>W+10||y>Hh+10) continue; if(f==='126.7' && MAP.range>10 && ad!==pick.a) continue;
      const tw=g.measureText(lab).width; g.globalAlpha=.85; g.fillStyle=C.bg; g.fillRect(x+6,y+6,tw+4,12); g.globalAlpha=1;
      g.fillStyle=ctafColour(f); g.fillText(lab,x+8,y+16); }
  }
  if(MAP.range<=5){ // runways at close range
    g.lineCap='butt';
    for(const ad of DATA.ap){ if(!ad.rw) continue; if(Math.abs(ad.la-la)>reach||Math.abs(ad.lo-lo)>reach/cosl) continue;
      for(const r of ad.rw){ const p=P(r[2],r[3]), q=P(r[4],r[5]);
        g.strokeStyle=r[10]?C.dim:C.ink; g.lineWidth=Math.max(3,(r[8]||20)*sc/1852*1.6); if(r[10]) g.setLineDash([5,3]);
        g.beginPath(); g.moveTo(p[0],p[1]); g.lineTo(q[0],q[1]); g.stroke(); g.setLineDash([]);
        if(MAP.range<=2.5){ g.font='700 9px "IBM Plex Mono", monospace'; g.fillStyle=C.dim; g.textAlign='center';
          const dx=q[0]-p[0], dy=q[1]-p[1], L=Math.hypot(dx,dy)||1; g.fillText(r[0],p[0]-dx/L*10,p[1]-dy/L*10+3); g.fillText(r[1],q[0]+dx/L*10,q[1]+dy/L*10+3); } } }
  }
  drawL.forEach(f=>f());
  pfMark('rings + aerodromes');
  // navigation points (VFR waypoints like the VTC, navaids), within 20 NM range
  MAP.hits=[];
  for(const ad of DATA.ap){ if(ad.t==='H'&&!st.heli) continue; if(Math.abs(ad.la-la)>reach||Math.abs(ad.lo-lo)>reach/cosl) continue; const [x,y]=P(ad.la,ad.lo); if(x>=0&&y>=0&&x<=W&&y<=Hh) MAP.hits.push({x,y,p:{k:'AD',c:ad.i,n:ad.n,la:ad.la,lo:ad.lo}}); }
  if(MAP.range<=20){
    const wpC=cssv('--wp');
    g.font='600 9.5px "IBM Plex Mono", monospace'; g.textAlign='left';
    for(const p of (MAP.hide.has('VFR')?[]:VW)){ if(Math.abs(p.la-la)>reach||Math.abs(p.lo-lo)>reach/cosl) continue;
      const [x,y]=P(p.la,p.lo); if(x<-8||y<-8||x>W+8||y>Hh+8) continue; MAP.hits.push({x,y,p});
      const go=GO&&GO.c===p.c;
      g.save(); g.translate(x,y); g.rotate(Math.PI/4); g.fillStyle=go?C.acc:wpC; g.fillRect(-4,-4,8,8); g.fillStyle=C.bg; g.fillRect(-1.6,-1.6,3.2,3.2); g.restore();
      const wl=WPL.get(p); if(wl){ g.fillStyle=go?C.acc:wpC; g.fillText(p.c,wl[0],wl[1]); } }   // no room: no label (anticollision, 7 Dec 2026)
    for(const p of NA){ if(Math.abs(p.la-la)>reach||Math.abs(p.lo-lo)>reach/cosl) continue; if(!MAP.vor) continue;   // navaids (NDB, VOR, DME, VOR/DME, TACAN) only when on in the legend (ls mapVor)
      const [x,y]=P(p.la,p.lo); if(x<-8||y<-8||x>W+8||y>Hh+8) continue; MAP.hits.push({x,y,p});
      g.strokeStyle=C.ink; g.fillStyle=C.ink; g.lineWidth=1.3;
      if(p.t==='NDB'){ g.setLineDash([1.5,2]); g.beginPath(); g.arc(x,y,6,0,2*Math.PI); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(x,y,1.6,0,2*Math.PI); g.fill(); }
      else { g.beginPath(); for(let i=0;i<6;i++){ const an=Math.PI/3*i; i?g.lineTo(x+6*Math.cos(an),y+6*Math.sin(an)):g.moveTo(x+6,y); } g.closePath(); g.stroke();
        if(p.t.includes('DME')||p.t==='TAC') g.strokeRect(x-6,y-5.2,12,10.4); g.beginPath(); g.arc(x,y,1.4,0,2*Math.PI); g.fill(); }
      const nl=WPL.get(p); if(nl){ g.fillStyle=C.dim; g.fillText(p.c+(p.f&&MAP.range<=10?' '+p.f:''),nl[0],nl[1]); } }
  }
  // your own waypoints (★), to 80 NM; names to 40 NM
  if(WPTS.length&&MAP.range<=80){ const wpC=cssv('--wp'); g.font='700 9.5px "IBM Plex Mono", monospace'; g.textAlign='left';
    for(const w of WPTS){ if(Math.abs(w.la-la)>reach||Math.abs(w.lo-lo)>reach/cosl) continue;
      const [x,y]=P(w.la,w.lo); if(x<-8||y<-8||x>W+8||y>Hh+8) continue; MAP.hits.push({x,y,p:wpPt(w)});
      const go=GO&&GO.uw===w.id; g.beginPath(); for(let i=0;i<10;i++){ const an=-Math.PI/2+Math.PI/5*i, r=i%2?3:7; i? g.lineTo(x+r*Math.cos(an),y+r*Math.sin(an)) : g.moveTo(x+r*Math.cos(an),y+r*Math.sin(an)); } g.closePath();
      g.lineWidth=2.5; g.strokeStyle=C.bg; g.stroke(); g.fillStyle=go?C.acc:wpC; g.fill();
      if(MAP.range<=40){ g.lineWidth=3; g.strokeStyle=C.bg; g.strokeText(w.n,x+9,y-5); g.fillText(w.n,x+9,y-5); } } }
  pfMark('nav points');
  // towns (ABS urban centres; localities, then suburbs, as you zoom in; towns are listed first so they win label space) — the chart already names them when it's showing
  if(!chartsShown && MAP.range<=20){ g.font='italic 500 10.5px '+cssv('--f-body'); g.fillStyle=C.dim; g.textAlign='center';
    const tb=labels.slice(); tb.push([ox-14,oy-14,28,28]); { const rx=ox+MAP.range*sc*0.707+3, ry=oy-MAP.range*sc*0.707; tb.push([rx,ry-11,52,14]); }   // + the range ring label     // keep clear of airspace labels, you, and aerodrome codes
    for(const ad of DATA.ap){ if(ad.t==='H'&&!st.heli) continue; if(Math.abs(ad.la-la)>reach||Math.abs(ad.lo-lo)>reach/cosl) continue; const [x,y]=P(ad.la,ad.lo); tb.push([x-5,y-8,44,14]); }
    for(const p of (MAP.hide.has('VFR')?[]:VW)){ if(Math.abs(p.la-la)>reach||Math.abs(p.lo-lo)>reach/cosl) continue; const [x,y]=P(p.la,p.lo); tb.push([x-7,y-12,48,22]); }
    for(const t of TOWNS){ if(t.t==='L'&&MAP.range>10||t.t==='S'&&MAP.range>5) continue; if(Math.abs(t.la-la)>reach||Math.abs(t.lo-lo)>reach/cosl) continue;
      const [x0,y0]=P(t.la,t.lo); if(x0<0||y0<8||x0>W||y0>Hh) continue; const w=g.measureText(t.n).width;
      for(const [dx,dy] of [[0,0],[0,14],[0,-14],[w/2+12,0],[-w/2-12,0]]){ const x=x0+dx, y=y0+dy, bx=[x-w/2-2,y-9,w+4,12];
        if(bx[0]<0||bx[0]+bx[2]>W||bx[1]<0||bx[1]+bx[3]>Hh) continue;
        if(tb.some(b=>!(bx[0]>b[0]+b[2]||bx[0]+bx[2]<b[0]||bx[1]>b[1]+b[3]||bx[1]+bx[3]<b[1]))) continue; tb.push(bx); g.fillText(t.n,x,y); break; } }
    g.textAlign='left'; }
  pfMark('towns');
  // flight plan route
  if(FP && FP.pts.length>1){ const wp=cssv('--wp'); const pts=FP.pts.map(p=>P(p.la,p.lo));
    g.lineWidth=3; g.strokeStyle=wp; g.globalAlpha=.75; g.beginPath(); pts.forEach((q,k)=>k?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.stroke(); g.globalAlpha=1;
    g.font='700 10px "IBM Plex Mono", monospace'; g.textAlign='left';
    FP.pts.forEach((p,k)=>{ const [x,y]=pts[k]; if(x<-20||y<-20||x>W+20||y>Hh+20) return;
      if(p.cg&&k!==FP.i) return;   // a coast leg's turn points: the line shows them
      g.beginPath(); g.arc(x,y,k===FP.i?5.5:3.5,0,2*Math.PI); g.fillStyle=k===FP.i?wp:C.bg; g.fill(); g.strokeStyle=wp; g.lineWidth=2; g.stroke();
      const t=p.c||p.n; const tw=g.measureText(t).width; g.fillStyle=C.bg; g.globalAlpha=.85; g.fillRect(x+6,y-14,tw+4,12); g.globalAlpha=1; g.fillStyle=wp; g.fillText(t,x+8,y-4); });
    legBoxes(g,P,W,Hh,C,wp); }
  if(MAP.log) drawTrail(g,P,C,W,Hh);
  pfMark('plan + log');
  { MAP.trHits=[]; MAP.trBox=null; MAP.trWarn=null; const T= MAP.traffic&&ntUrl()? drawTraffic(g,P,C,W,Hh,sc) : []; trAlert(T); } pfMark('traffic');
  // NOTAM areas (Q-line circles of airspace / warning NOTAMs: R area activations, PJE, UA ops, ...): dashed
  if(ntHave()&&MAP.range<=80){ const now=Date.now(); g.font='700 9.5px "IBM Plex Mono", monospace'; g.textAlign='center';
    for(const n of ntAllItems()){ if(n.r==null||n.la==null||n.r>60||n.r<0.3||/^Q(M|F|L|C|N|I|P|S|A)/.test(n.q||'')||!ntActive(n,now)) continue;
      const [x,y]=P(n.la,n.lon), rr=n.r*sc; if(x+rr<0||y+rr<0||x-rr>W||y-rr>Hh) continue;
      g.strokeStyle=C.R; g.globalAlpha=.85; g.lineWidth=1.6; g.setLineDash([3,3]); g.beginPath(); g.arc(x,y,rr,0,2*Math.PI); g.stroke(); g.setLineDash([]); g.globalAlpha=1;
      if(MAP.range<=40&&rr>14){ const t='NOTAM '+n.id, ty=y+rr-5; g.lineWidth=3; g.strokeStyle=C.bg; g.strokeText(t,x,ty); g.fillStyle=C.R; g.fillText(t,x,ty); } }
    for(const n of ntAllItems()){ const poly=ntPoly(n); if(!poly||!ntActive(n,now,3*3600e3)) continue;   // temporary zones by coordinates (also 3 h before they start: dimmer)
      const sp=poly.map(q=>P(q[0],q[1])), on=ntActive(n,now)&&schOn(n.sch,now,poly[0][0],poly[0][1])!==false;
      g.beginPath(); sp.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.closePath();
      g.globalAlpha=on?.14:.05; g.fillStyle=C.R; g.fill(); g.globalAlpha=on?.95:.6; g.strokeStyle=C.R; g.lineWidth=2; g.setLineDash([7,3]); g.stroke(); g.setLineDash([]); g.globalAlpha=1;
      if(MAP.range<=40){ let cx=0,cy=0; sp.forEach(q=>{ cx+=q[0]; cy+=q[1]; }); cx/=sp.length; cy/=sp.length;
        const l1='NOTAM '+n.id, l2=(n.lo!=null&&n.hi!=null? `${n.lo<=0?'SFC':n.agl?n.lo+'AGL':limTxt(n.lo)}–${n.hi>=99900?'UNL':n.agl?n.hi+'AGL':limTxt(n.hi)}` : '')+(on?'':' from '+hhmmZ(ntTime(n.from)));
        g.lineWidth=3; g.strokeStyle=C.bg; g.fillStyle=C.R; for(const [t,dy] of [[l1,-2],[l2,9]]){ if(!t) continue; g.strokeText(t,cx,cy+dy); g.fillText(t,cx,cy+dy); } } }
    g.textAlign='left'; }
  // SIGMET / AIRMET areas from the briefing (current only): amber long dashes, label at the middle
  if(NTN&&NTN.sig&&NTN.sig.length){ const Z=sigCur(); g.font='700 9.5px "IBM Plex Mono", monospace'; g.textAlign='center';
    for(const z of Z){ if(!z.poly) continue; const sp=z.poly.map(q=>P(q[0],q[1]));
      const xs=sp.map(q=>q[0]), ys=sp.map(q=>q[1]); if(Math.max(...xs)<0||Math.max(...ys)<0||Math.min(...xs)>W||Math.min(...ys)>Hh) continue;
      g.beginPath(); sp.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.closePath();
      g.globalAlpha=.08; g.fillStyle=C.Q; g.fill(); g.globalAlpha=.9; g.strokeStyle=C.Q; g.lineWidth=2; g.setLineDash([12,5]); g.stroke(); g.setLineDash([]); g.globalAlpha=1;
      // the label goes where it fits inside the polygon's visible part (it was the corners' average, which can lie outside an
      // L-shaped or half-off-screen area: 22 Nov 2026, Michael "Sigmets text is outside the polygon"); else the name alone; else none
      const L1=z.name, L2=z.wx+(sigLim(z)?' '+sigLim(z):''), w2=Math.max(g.measureText(L1).width,g.measureText(L2).width)+8, w1=g.measureText(L1).width+8;
      // a thin band (Michael's screenshot: a narrow chevron) fits neither: then both lines at its deepest point, centred on the band
      const at=sigLabelAt(sp,W,Hh,w2,26)||null, at1= at? null : sigLabelAt(sp,W,Hh,w1,14), at0= at||at1? null : sigLabelAt(sp,W,Hh,0,0,w2,26);
      g.lineWidth=3; g.strokeStyle=C.bg; g.fillStyle=C.Q;
      if(at) for(const [t,dy] of [[L1,-2],[L2,9]]){ g.strokeText(t,at[0],at[1]+dy); g.fillText(t,at[0],at[1]+dy); }
      else if(at1){ g.strokeText(L1,at1[0],at1[1]+3); g.fillText(L1,at1[0],at1[1]+3); }
      else if(at0) for(const [t,dy] of [[L1,-2],[L2,9]]){ g.strokeText(t,at0[0],at0[1]+dy); g.fillText(t,at0[0],at0[1]+dy); } }
    g.textAlign='left'; }
  // briefing obstacles: a tower symbol with its top (ft AMSL); red when the top is within 300 ft below you or higher
  if(ntHave()&&MAP.range<=20){ const O=ntObstacles(), seen=[]; g.font='700 9.5px "IBM Plex Mono", monospace'; g.textAlign='center';
    for(const o of O){ const [x,y]=P(o.la,o.lo); if(x<-10||y<-10||x>W+10||y>Hh+10) continue;
      if(seen.some(q=>Math.abs(q[0]-x)<6&&Math.abs(q[1]-y)<6)) continue; seen.push([x,y]);   // clusters (Bendigo's trees): one symbol
      const hot= o.ft!=null && o.ft>=altFt-300, col= hot? C.R : cssv('--ink');
      g.strokeStyle=col; g.fillStyle=col; g.lineWidth=1.8; g.beginPath(); g.moveTo(x-5,y+4); g.lineTo(x,y-7); g.lineTo(x+5,y+4); g.stroke(); g.beginPath(); g.arc(x,y+1,1.6,0,2*Math.PI); g.fill();
      if(o.lit){ g.beginPath(); g.arc(x,y-9,1.6,0,2*Math.PI); g.fill(); }
      if(MAP.range<=10&&o.ft!=null){ const t=String(o.ft); g.lineWidth=3; g.strokeStyle=C.bg; g.strokeText(t,x,y+15); g.fillText(t,x,y+15); } }
    g.textAlign='left'; }
  pfMark('NOTAM areas + obstacles');
  // measure: the tapped points and legs, each labelled with distance and magnetic bearing at its middle
  if(MEAS.on&&MEAS.pts.length){ const Q=MEAS.pts.map(q=>P(q.la,q.lo)), col=cssv('--ink'), {L}=measLegs(); g.save();
    g.lineWidth=4; g.strokeStyle=C.bg; g.beginPath(); Q.forEach(([x,y],k)=>k?g.lineTo(x,y):g.moveTo(x,y)); g.stroke();
    g.lineWidth=2; g.strokeStyle=col; g.setLineDash([10,5]); g.stroke(); g.setLineDash([]);
    for(const [x,y] of Q){ g.beginPath(); g.arc(x,y,5,0,2*Math.PI); g.fillStyle=C.bg; g.fill(); g.lineWidth=2.2; g.strokeStyle=col; g.stroke(); }
    g.font='700 11px "IBM Plex Mono", monospace'; g.textAlign='center'; g.lineWidth=3.5;
    L.forEach((l,k)=>{ const [x1,y1]=Q[k], [x2,y2]=Q[k+1], t=`${l.d<100?l.d.toFixed(1):Math.round(l.d)} NM ${measM(l.m)}`; let a=Math.atan2(y2-y1,x2-x1); if(a>Math.PI/2) a-=Math.PI; if(a<-Math.PI/2) a+=Math.PI;
      if(Math.hypot(x2-x1,y2-y1)<g.measureText(t).width+16) return; g.save(); g.translate((x1+x2)/2,(y1+y2)/2); g.rotate(a); g.strokeStyle=C.bg; g.fillStyle=col; g.strokeText(t,0,-6); g.fillText(t,0,-6); g.restore(); });
    g.restore(); }
  // range circle (fuel timer): to the reserve at your groundspeed (solid), out and back (dashed), round you
  if(ls.get('rangeRing',false)){ const S=fuState(); let rnShown=false; if(S&&S.rangeNM>0){ const W_=S.wind&&S.wind.kt<S.wind.tas*0.8? S.wind : null, hrs=S.endMin/60;
      g.save(); g.strokeStyle=C.acc; g.lineWidth=2.2; g.globalAlpha=.9; let lab;
      if(W_){ // with a wind the range isn't a circle: further downwind, less into it. One way: TAS × time, carried downwind.
        // Out and back: on each bearing, the distance you can fly out and still get home (slower one way than the other).
        const cl=Math.cos(own[0]*R), at=(b,d)=>P(own[0]+d*Math.cos(b*R)/60, own[1]+d*Math.sin(b*R)/(60*cl)), one=[], ob=[]; let a0=1e9,a1=0,b0=1e9,b1=0;
        for(let b=0;b<360;b+=5){ const g1=windTri(b,W_.tas,W_.dir,W_.kt).gs||0, g2=windTri(b+180,W_.tas,W_.dir,W_.kt).gs||0, d1=g1*hrs, d2= g1+g2>0? hrs*g1*g2/(g1+g2) : 0;
          one.push(at(b,d1)); ob.push(at(b,d2)); a0=Math.min(a0,d1); a1=Math.max(a1,d1); b0=Math.min(b0,d2); b1=Math.max(b1,d2); }
        const path=L=>{ g.beginPath(); L.forEach((q,i)=>i?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.closePath(); g.stroke(); };
        path(one); g.setLineDash([8,6]); g.lineWidth=1.6; path(ob); g.setLineDash([]);
        const top=L=>L.reduce((m,q)=>q[1]<m[1]?q:m), bot=L=>L.reduce((m,q)=>q[1]>m[1]?q:m), t1=bot(one), t2=top(ob);   /* the range label under the ring: its top is usually behind the tiles */
        lab=[[`RANGE ${Math.round(a0)}–${Math.round(a1)} NM · wind ${fmt3(W_.dir)}°T/${Math.round(W_.kt)} ${W_.src} · ${fuHM(S.endMin)} to reserve`,t1[0],t1[1]+14,top(one)[1]-6],[`OUT & BACK ${Math.round(b0)}–${Math.round(b1)} NM`,t2[0],t2[1]-6]]; }
      else { const rr=S.rangeNM*sc, hr=rr/2;
        g.beginPath(); g.arc(ox,oy,rr,0,2*Math.PI); g.stroke(); g.setLineDash([8,6]); g.lineWidth=1.6; g.beginPath(); g.arc(ox,oy,hr,0,2*Math.PI); g.stroke(); g.setLineDash([]);
        lab=[[`RANGE ${Math.round(S.rangeNM)} NM · ${fuHM(S.endMin)} to reserve`,ox,oy+rr+14,oy-rr-6],[`OUT & BACK ${Math.round(S.rangeNM/2)} NM`,ox,oy-hr-6]]; }
      g.font='700 10.5px "IBM Plex Mono", monospace'; g.textAlign='center'; g.lineWidth=3; g.strokeStyle=C.bg; g.fillStyle=C.acc; g.globalAlpha=1;
      for(let [t,x,y,y2] of lab){ if(!(y<Hh-4)&&y2!=null) y=y2; if(!(y>12&&y<Hh-4)) continue; rnShown=true; const hw=g.measureText(t).width/2+4, xx=Math.max(hw,Math.min(W-hw,x)); g.strokeText(t,xx,y); g.fillText(t,xx,y); }
      g.restore(); }
    if(!rnShown){ const t= !S? 'RANGE: set the fuel (More → Fuel timer)' : !(S.rangeNM>0)? 'RANGE: at or below your reserve' : `RANGE ${Math.round(S.rangeNM)} NM · off the map, zoom out`;
      g.save(); g.font='700 10.5px "IBM Plex Mono", monospace'; g.textAlign='center'; g.lineWidth=3; g.strokeStyle=C.bg; g.fillStyle= S&&S.rangeNM>0? C.acc : C.warn||C.acc;
      const hw=g.measureText(t).width/2+4, xx=Math.max(hw,Math.min(W-hw,ox)), yy=Math.min(Hh-8,oy+40); g.strokeText(t,xx,yy); g.fillText(t,xx,yy); g.restore(); } }
  // the area you're in, highlighted: the control zone you're inside (below its top), else the CTAF area of the aerodrome on the
  // CTAF tile, cut by the same halfway lines as the split CTAF areas; a marker at its nearest edge with the distance to it
  if(ZHI.on&&!MAP.pan){ const edge=[]; let drew=false;
    const t0=terrainFt(own[0],own[1]);
    for(const z of ASP){ if(z.k!=='CTR'||!z.p||!inAsp(z,own[0],own[1])) continue; if(altFt!=null&&altFt>=limFt(z.hi,z.hik,t0!=null?t0:0,0)) continue;
      const pp=z.p.map(q=>P(q[0],q[1])), col=cssv('--as-'+String(z.ctrCls||'d').toLowerCase())||C.acc;
      g.beginPath(); pp.forEach((q,k)=>k?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.closePath();
      g.globalAlpha=.25; g.lineWidth=9; g.strokeStyle=col; g.stroke(); g.globalAlpha=1; g.lineWidth=3; g.stroke();
      for(let k=0;k<pp.length;k++){ const A=pp[k], B=pp[(k+1)%pp.length], vx=B[0]-A[0], vy=B[1]-A[1], L2=vx*vx+vy*vy||1, u=Math.max(0,Math.min(1,((ox-A[0])*vx+(oy-A[1])*vy)/L2));
        edge.push([A[0]+vx*u, A[1]+vy*u, col]); }
      drew=true; break; }
    if(NZ&&!drew&&st.nzNow&&st.nzNow.z){ const pp=st.nzNow.z.p.map(q=>P(q[0],q[1])); drew=true; g.beginPath(); pp.forEach((q,k)=>k?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.closePath(); g.globalAlpha=.22; g.lineWidth=9; g.strokeStyle=C.fr; g.stroke(); g.globalAlpha=1; g.lineWidth=2.6; g.stroke();
      for(let k=0;k<pp.length;k++){ const A=pp[k], B=pp[(k+1)%pp.length], vx=B[0]-A[0], vy=B[1]-A[1], L2=vx*vx+vy*vy||1, u=Math.max(0,Math.min(1,((ox-A[0])*vx+(oy-A[1])*vy)/L2)); edge.push([A[0]+vx*u, A[1]+vy*u, C.fr]); } }
    const a=!NZ&&!drew&&st.ctafTileAd;
    if(a){ const [ax,ay]=P(a.la,a.lo), R0=CTAF_NM*sc, col=cssv('--freq'), cuts=[];
      for(const b of DATA.ap){ if(b===a||Math.abs(b.la-a.la)>0.34||Math.abs(b.lo-a.lo)>0.45) continue; if(b.t==='H'&&!st.heli) continue; if(!st.all&&b.s!=='E'&&b.t!=='H') continue;
        if(!(b.x&&b.x.some(y=>y[0]==='TWR'))&&ctafSplitPair(a,b)){ const [bx,by]=P(b.la,b.lo); cuts.push([(ax+bx)/2,(ay+by)/2,ax-bx,ay-by]); } }   // tower fields: their zone (not a halfway line) bounds the CTAF areas
      // control zones at your level (towers have priority over CTAF areas on the map): cut out of the ring, and their edge counts
      const zs=ASP.filter(z=>z.k==='CTR'&&z.p&&z.p.some(q=>distBrg(a.la,a.lo,q[0],q[1])[0]<CTAF_NM+3)&&!(altFt!=null&&altFt>=limFt(z.hi,z.hik,t0!=null?t0:0,0))).map(z=>z.p.map(q=>P(q[0],q[1])));
      g.save(); for(const pp of zs){ g.beginPath(); g.rect(-5000,-5000,W+10000,Hh+10000); pp.forEach((q,k)=>k?g.lineTo(q[0],q[1]):g.moveTo(q[0],q[1])); g.closePath(); g.clip('evenodd'); }
      for(const [mx,my,nx,ny] of cuts){ const n=Math.hypot(nx,ny)||1, ux=nx/n, uy=ny/n, vx=-uy, vy=ux, Lb=5000;
        g.beginPath(); g.moveTo(mx+vx*Lb,my+vy*Lb); g.lineTo(mx+vx*Lb+ux*Lb,my+vy*Lb+uy*Lb); g.lineTo(mx-vx*Lb+ux*Lb,my-vy*Lb+uy*Lb); g.lineTo(mx-vx*Lb,my-vy*Lb); g.closePath(); g.clip(); }
      g.beginPath(); g.arc(ax,ay,R0,0,2*Math.PI); g.globalAlpha=.22; g.lineWidth=9; g.strokeStyle=col; g.stroke(); g.globalAlpha=1; g.lineWidth=2.6; g.stroke(); g.restore();
      const dx=ox-ax, dy=oy-ay, dd=Math.hypot(dx,dy)||1; if(dd<=R0) edge.push([ax+dx/dd*R0, ay+dy/dd*R0, col]);
      for(const [mx,my,nx,ny] of cuts){ const n=Math.hypot(nx,ny)||1, ux=nx/n, uy=ny/n, s_=(ox-mx)*ux+(oy-my)*uy; if(s_>0) edge.push([ox-ux*s_, oy-uy*s_, col]); }
      for(const pp of zs) for(let k=0;k<pp.length;k++){ const A=pp[k], B=pp[(k+1)%pp.length], vx=B[0]-A[0], vy=B[1]-A[1], L2=vx*vx+vy*vy||1, u=Math.max(0,Math.min(1,((ox-A[0])*vx+(oy-A[1])*vy)/L2)), ex=A[0]+vx*u, ey=A[1]+vy*u;
        if(Math.hypot(ex-ax,ey-ay)<=R0) edge.push([ex,ey,col]); } }
    if(edge.length){ const [ex,ey,col]=edge.reduce((m,e)=>Math.hypot(e[0]-ox,e[1]-oy)<Math.hypot(m[0]-ox,m[1]-oy)?e:m), dn=Math.hypot(ex-ox,ey-oy)/sc;
      g.fillStyle=col; g.beginPath(); g.arc(ex,ey,4.5,0,2*Math.PI); g.fill(); g.strokeStyle=C.bg; g.lineWidth=1.5; g.stroke();
      const lab=`edge ${dn<10?dn.toFixed(1):Math.round(dn)} NM`; g.font='700 10.5px "IBM Plex Mono", monospace'; g.textBaseline='middle';
      const tw=g.measureText(lab).width+8, lx=Math.max(4,Math.min(W-tw-4,ex+8)), ly=Math.max(10,Math.min(Hh-10,ey));
      g.fillStyle=C.bg; g.globalAlpha=.9; g.fillRect(lx,ly-8,tw,16); g.globalAlpha=1; g.strokeStyle=col; g.lineWidth=1; g.strokeRect(lx,ly-8,tw,16); g.fillStyle=col; g.textAlign='left'; g.fillText(lab,lx+4,ly+0.5); g.textBaseline='alphabetic'; } }
  pfMark('zone highlight');
  // pressed point (map menu open): a crosshair
  if(MAP.press && !$('mapMenu').hidden){ const [x,y]=P(MAP.press[0],MAP.press[1]); g.strokeStyle=cssv('--wp'); g.lineWidth=2;
    g.beginPath(); g.arc(x,y,7,0,2*Math.PI); g.moveTo(x-12,y); g.lineTo(x-4,y); g.moveTo(x+4,y); g.lineTo(x+12,y); g.moveTo(x,y-12); g.lineTo(x,y-4); g.moveTo(x,y+4); g.lineTo(x,y+12); g.stroke(); }
  // go-to line
  if(GO){ const [gx,gy]=P(GO.la,GO.lo), wp=cssv('--wp'); g.strokeStyle=wp; g.lineWidth=2; g.setLineDash([2,4]); g.beginPath(); g.moveTo(ox,oy); g.lineTo(gx,gy); g.stroke(); g.setLineDash([]);
    // the Go to point: a target (two rings, crosshair ticks, centre dot) with a light halo so it shows on any chart; off the
    // map, a pointer at the edge along the line with the name and distance
    const ring=(x,y,r)=>{ g.beginPath(); g.arc(x,y,r,0,2*Math.PI); };
    const target=(x,y,k)=>{ for(const [lw,col] of [[5.5,C.bg],[2.5,wp]]){ g.strokeStyle=col; g.lineWidth=lw;
        ring(x,y,14*k); g.stroke(); ring(x,y,7*k); g.stroke();
        g.beginPath(); for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ g.moveTo(x+dx*11*k,y+dy*11*k); g.lineTo(x+dx*21*k,y+dy*21*k); } g.stroke(); }
      g.fillStyle=wp; ring(x,y,2.5*k); g.fill(); };
    if(gx>-4&&gy>-4&&gx<W+4&&gy<Hh+4){ target(gx,gy,1); const lab=GO.c||GO.n||''; if(lab){ g.font='700 11px "IBM Plex Mono", monospace'; g.textAlign='center'; g.textBaseline='top'; g.lineJoin='round';
        g.lineWidth=3.5; g.strokeStyle=C.bg; g.strokeText(lab,gx,gy+24); g.fillStyle=wp; g.fillText(lab,gx,gy+24); g.textAlign='left'; g.textBaseline='alphabetic'; } }
    else { const m=22, dx=gx-ox, dy=gy-oy; let t=1;   // where the line leaves the map (inset)
      if(dx) t=Math.min(t, dx>0? (W-m-ox)/dx : (m-ox)/dx); if(dy) t=Math.min(t, dy>0? (Hh-m-oy)/dy : (m-oy)/dy);
      if(t>0){ const ex=ox+dx*t, ey=oy+dy*t, an=Math.atan2(dy,dx);
        target(ex,ey,0.6);
        g.save(); g.translate(ex,ey); g.rotate(an); g.fillStyle=wp; g.strokeStyle=C.bg; g.lineWidth=2; g.beginPath(); g.moveTo(22,0); g.lineTo(13,-6); g.lineTo(13,6); g.closePath(); g.stroke(); g.fill(); g.restore();
        if(st.pos){ const d=distBrg(st.pos[0],st.pos[1],GO.la,GO.lo)[0], lab=`${GO.c||GO.n||'GO'} ${d<10?d.toFixed(1):Math.round(d)} NM`;
          g.font='700 11px "IBM Plex Mono", monospace'; g.textBaseline='middle'; const tw=g.measureText(lab).width;
          const lx=Math.max(4,Math.min(W-tw-4, ex+(Math.cos(an)>0? -tw-16 : 16))), ly=Math.max(10,Math.min(Hh-10, ey+(Math.sin(an)>0? -18 : 18)));
          g.textAlign='left'; g.lineJoin='round'; g.lineWidth=3.5; g.strokeStyle=C.bg; g.strokeText(lab,lx,ly); g.fillStyle=wp; g.fillText(lab,lx,ly); g.textBaseline='alphabetic'; } } } }
  // line to selected aerodrome
  const [sx,sy]=P(pick.a.la,pick.a.lo);
  g.strokeStyle=C.acc; g.lineWidth=1.5; g.setLineDash([5,4]); g.beginPath(); g.moveTo(ox,oy); g.lineTo(sx,sy); g.stroke(); g.setLineDash([]);
  // lead line: 10 NM out along your track/heading, a cross line every 1 NM
  { const hd=heading(); if(hd&&MAP.lead){ g.save(); g.translate(ox,oy); g.rotate((hd.deg-rot)*R); drawLead(g,sc,C); g.restore(); } }
  // ownship
  { const hd=heading(); g.save(); g.translate(ox,oy); g.rotate(((hd?hd.deg:0)-rot)*R); ownIcon(g,C.fr,C.bg,OWN.icon,OWN.size); g.restore(); }
  // its magnetic bearing and distance from you, on the line (up to 95 px out from your arrow, so it clears the tiles and buttons over the map; drawn over the lead line)
  if(st.pos&&pick.d!=null&&pick.b!=null&&Math.hypot(sx-ox,sy-oy)>60){ const W_=g.canvas.clientWidth||g.canvas.width, H_=g.canvas.clientHeight||g.canvas.height;
    const t0=0; let t1=1;
    const ex=(t)=>[ox+(sx-ox)*t, oy+(sy-oy)*t], inside=([x,y])=>x>8&&y>8&&x<W_-8&&y<H_-8;
    while(t1>0.1&&!inside(ex(t1))) t1-=0.05;   // the aerodrome may be off screen: label the part you can see
    const Lv=Math.hypot(sx-ox,sy-oy)*(t1-t0), [mx,my]=ex(Math.min(0.6*Lv,95)/Math.hypot(sx-ox,sy-oy)), lab=`${st.pin&&pick.a&&pick.a.i===st.pin?'SELECTED':pick.why?'PLAN':'NEAREST'} ${fmt3(pick.b-variation(st.pos[0],st.pos[1]))}°/${Math.round(pick.d)}NM`;   // short: magnetic bearing / whole NM; what the line is to, so it isn't taken for the Go to (5 Dec 2026, Michael: "Label the selected aerodrome line as Selected to prevent confusion")
    brgBox(g,mx,my,Math.atan2(sy-oy,sx-ox),lab,C.acc,C); }
  pfMark('go to, lead, ownship');
  hdgArcDraw(g,P,ox,oy,own[0],own[1],W,Hh,C); pfMark('heading arc');
  if(MAP.chHi&&Date.now()-MAP.chHi.t<10e3){ g.save(); g.font='700 13px '+cssv('--f-label'); const t=MAP.chHi.name+' area', tw=g.measureText(t).width;   // its name, on top of everything
    g.fillStyle=C.bg; g.globalAlpha=.92; g.fillRect(W/2-tw/2-9,Hh-34,tw+18,24); g.globalAlpha=1; g.strokeStyle=C.acc; g.lineWidth=1.5; g.strokeRect(W/2-tw/2-9,Hh-34,tw+18,24); g.fillStyle=C.acc; g.textAlign='center'; g.fillText(t,W/2,Hh-17); g.restore(); }
  if(MAP.traffic&&MAP.trWarn) MAP.trWarn();
  if(MAP.traffic&&MAP.trBox) MAP.trBox();   // selected traffic details, on top
  scaleBar(g,W,Hh,sc,C); if(NZ) hemsCap(g,Hh);
  // north pointer
  g.save(); g.translate(W-18,18); g.rotate(-rot*R); g.fillStyle=C.ink; g.font='700 11px "Barlow Condensed", sans-serif'; g.textAlign='center';
  g.beginPath(); g.moveTo(0,-11); g.lineTo(4,-3); g.lineTo(-4,-3); g.closePath(); g.fill(); g.fillText('N',0,8); g.restore();
  { const hd=heading(); icoLbl('mapUp', MAP.up==='free'? `${String(Math.round(norm(rot))%360).padStart(3,'0')}° up` : MAP.up==='trk'&&(h||MAP.pan) ? ((hd&&hd.src!=='TRK')?'Heading up':'Track up') : 'North up');
    $('mapUp').title= MAP.up==='free'? 'Turned with two fingers: tap for north up' : MAP.pan&&MAP.up==='trk'? 'Track up, held while the map is moved off your position: tap for north up' : 'Tap to switch between north up and track up; turn the map with two fingers'; }
  $('mapRng').textContent=rngTxt(MAP.range);
  if(zoomed) MAP.zoomT=performance.now();
  $('terLeg').hidden=!TER.ok;
}

/* scale bar, bottom left of the map (9 Dec 2026, Michael: "Add a scale bar down the bottom left of the map"): the longest of
   SCALE_NM that fits in about a quarter of the map's width (40-130 px), in NM at the map centre's scale (the stereographic map is
   true to scale there; 0.1% out at 380 NM). Above the line where the ADS-B / radar / coast notes go (Hh-8), so they don't clash. */
const SCALE_NM=[0.1,0.2,0.25,0.5,1,2,5,10,20,25,50,100,200,500];
function scaleBar(g,W,Hh,sc,C){ if(!(sc>0)) return; const maxPx=Math.max(40,Math.min(130,W*0.26));
  let nm=SCALE_NM[0]; for(const v of SCALE_NM) if(v*sc<=maxPx) nm=v; const L=nm*sc; if(L<12) return;
  const x0=10, y=Hh-24, lab=(nm<1? String(nm).replace(/^0/,'') : nm)+' NM';
  g.save(); g.lineCap='butt';
  const path=()=>{ g.beginPath(); g.moveTo(x0,y-6); g.lineTo(x0,y); g.lineTo(x0+L,y); g.lineTo(x0+L,y-6); g.moveTo(x0+L/2,y); g.lineTo(x0+L/2,y-4); };
  path(); g.strokeStyle=C.bg; g.lineWidth=5; g.lineJoin='round'; g.stroke();
  path(); g.strokeStyle=C.ink; g.lineWidth=1.8; g.lineJoin='miter'; g.stroke();
  g.font='700 11px "IBM Plex Mono", monospace'; g.textAlign='left'; g.lineWidth=3; g.strokeStyle=C.bg; g.strokeText(lab,x0+3,y-8); g.fillStyle=C.ink; g.fillText(lab,x0+3,y-8);
  g.restore(); MAP.scale={nm,px:L}; }

/* ---------- aerodrome selection ---------- */
function candidates(){
  const [la,lo]=st.pos; const out=[];
  const coslat=Math.cos(la*R);
  for(const a of DATA.ap){
    if(a.t==='H' && !st.heli) continue;
    if(!st.all && a.s!=='E' && a.t!=='H') continue;
    // quick reject > ~150 NM
    if(Math.abs(a.la-la)>2.6 || Math.abs(a.lo-lo)*coslat>2.6) continue;
    const [d,b]=distBrg(la,lo,a.la,a.lo); out.push({a,d,b});
  }
  if(out.length<8){ // remote: widen search
    for(const a of DATA.ap){ if(a.t==='H'&&!st.heli) continue; if(out.find(o=>o.a===a)) continue;
      const [d,b]=distBrg(la,lo,a.la,a.lo); out.push({a,d,b}); }
  }
  out.sort((x,y)=>x.d-y.d);
  return out.slice(0,40);
}
/* Compass alignment. A phone in a cradle rarely points exactly along the aircraft, and the airframe bends the
   compass too, so the raw compass can be well off the aircraft's heading. While you fly straight and steady at
   20 kt or more, the difference between GPS track and compass is averaged (about a 30 s time constant) and then
   added to the compass whenever the app falls back to it (slow, hovering, on the ground). The learnt offset also
   takes in the wind correction angle at the time, so it's best learnt into wind or in light wind. Kept on the
   phone until reset (the cradle usually stays put).
   Each GPS fix is compared with the compass averaged over the time since the previous fix (all the readings, as a
   vector mean), not one reading, so vibration doesn't throw samples out; a fix counts when the track and that average
   each moved less than about 3°/s, and the readings in between agreed (spread under about 25°). While it isn't
   aligned the button says what it's waiting for (CMP.why). */
const CMP_MIN=20;   // samples (about 20 s of fixes) before the offset is used
const CMP=Object.assign({off:0,n:0,s:0,c:0}, ls.get('cmp',{}), {why:''});
let cmpPrev=null;
const CMPA={s:0,c:0,n:0};   // compass readings since the last fix (onOri), magnetic or true as the sensor gives
function cmpTrue(){ const v=st.pos?variation(st.pos[0],st.pos[1]):0; return st.compassMag? st.compass+v : st.compass; }
function cmpLearn(){
  const now=performance.now(), A={...CMPA}; CMPA.s=CMPA.c=CMPA.n=0;
  const why= st.sim? 'not in simulation' : st.compass==null? cmpNoneWhy()
    : now-(st.compassT||0)>2000? 'compass paused (Android sends it only to the app in front: not in split screen)'
    : st.trk==null? 'waiting for a GPS track' : !(st.gs>=20)? 'waiting for 20 kt or more' : '';
  if(why){ cmpPrev=null; cmpWhy(why); return; }
  const v=st.pos?variation(st.pos[0],st.pos[1]):0, mean=A.n? Math.atan2(A.s,A.c)/R : st.compass, spread=A.n>1? Math.hypot(A.s,A.c)/A.n : 1;
  const raw=norm(mean+(st.compassMag?v:0)), d=((st.trk-raw+540)%360)-180;
  // steady: track and (averaged) compass each changed less than about 3 deg/s since the last fix, and the readings agreed
  const dt=cmpPrev? (now-cmpPrev.t)/1000 : 0;
  const ok=cmpPrev && dt<5 && Math.abs(((st.trk-cmpPrev.trk+540)%360)-180)<3*dt+3
    && Math.abs(((raw-cmpPrev.raw+540)%360)-180)<3*dt+6 && spread>0.9;   // 0.9: readings within about ±25°
  if(cmpPrev&&!ok) cmpWhy(spread<=0.9? 'compass unsteady (vibration or a magnetic source near the phone?)' : 'waiting for straight, steady flight');
  cmpPrev={t:now,trk:st.trk,raw};
  if(!ok) return; CMP.why='';
  const a=1/Math.min(30,CMP.n+1);   // running mean at first, then a 30-sample EMA
  CMP.s=CMP.s*(1-a)+Math.sin(d*R)*a; CMP.c=CMP.c*(1-a)+Math.cos(d*R)*a; CMP.n++;
  CMP.off=Math.atan2(CMP.s,CMP.c)/R;
  if(CMP.n%10===0||CMP.n===CMP_MIN) ls.set('cmp',CMP);
  cmpSync(); }
const CMP_SHORT=[[/blocks the sensors/,'sensors blocked'],[/tilt but not north/,'browser has no compass'],[/^no compass/,'no compass'],[/^compass paused/,'compass paused'],[/^waiting for a GPS/,'no GPS track'],[/20 kt/,'under 20 kt'],[/^compass unsteady/,'compass unsteady'],[/straight/,'not steady'],[/simulation/,'simulation']];
function cmpWhy(w){ if(CMP.why===w) return; CMP.why=w; cmpSync(); }
function cmpSync(){ const b=$('bCmp'); if(!b) return;
  b.textContent= CMP.n>=CMP_MIN? `Compass aligned ${CMP.off>=0?'+':'−'}${Math.abs(Math.round(CMP.off))}°` : (CMP.n? `Compass: aligning ${Math.round(100*CMP.n/CMP_MIN)}%` : 'Compass: not aligned')+(CMP.why? ` · ${CMP_SHORT.find(([re])=>re.test(CMP.why))?.[1]||''}`:'');
  b.title= (CMP.n<CMP_MIN&&CMP.why? 'Now: '+CMP.why+'. ' : '')+'The compass is lined up with your GPS track automatically while you fly straight at 20 kt or more, so the heading is right when you slow down or hover. Tap to reset.';
  b.setAttribute('aria-pressed', CMP.n>=CMP_MIN); }
const unitShort=u=>titleCase(u||'').replace(/\s*\(E Frequency\)/i,' E').replace(/\s*\([^)]*\)/g,'').replace(/ Centre$/,' Ctr').replace(/ Approach$/,' App').replace(/ Departures?$/,' Dep').replace(/ Tower$/,' Twr').replace(/ Ground$/,' Gnd');
/* Expected next CTAF and area frequency, with the distance to where each changes. The path ahead is the rest of
   the flight plan (to the active waypoint, then on), or else a straight line along your track while you're moving
   (GS over 5 kt); up to 80 NM, sampled every 0.5 NM at your current altitude. Next CTAF: the first point on the path
   within 10 NM of an ERSA aerodrome (the CTAF call distance; private strips and HLS are left out) whose CTAF differs from the one on screen. Next area
   frequency: the first point where the band at your altitude has a different frequency (DAH, as in the stack). */
const NX={key:'',ctaf:null,area:null};
// ---- highest terrain / NOTAM obstacle in a corridor (halfW NM either side of a polyline [[la,lo],...], first maxD NM).
// Terrain is the SRTM 30" grid sampled every 0.25 NM along and 0.5 NM across; unk counts samples whose tile isn't loaded.
function segDist(a0,o0,a1,o1,la,lo){ const c=Math.cos(a0*R), bx=(o1-o0)*60*c, by=(a1-a0)*60, px=(lo-o0)*60*c, py=(la-a0)*60, L2=bx*bx+by*by;
  const u=L2? Math.max(0,Math.min(1,(px*bx+py*by)/L2)) : 0; return [Math.hypot(px-u*bx,py-u*by), u*Math.sqrt(L2)]; }
function corridorHigh(pts,halfW,maxD=Infinity){ let best=null, unk=0, n_=0, D0=0; const lat=[]; for(let w=-halfW;w<=halfW+1e-9;w+=0.5) lat.push(w);
  for(let k=1;k<pts.length&&D0<=maxD;k++){ const [a0,o0]=pts[k-1],[a1,o1]=pts[k], [L,B]=distBrg(a0,o0,a1,o1), n=Math.max(1,Math.ceil(L/0.25)), pb=(B+90)*R;
    for(let j=(k===1?0:1);j<=n;j++){ const D=D0+L*j/n; if(D>maxD) break; const la=a0+(a1-a0)*j/n, lo=o0+(o1-o0)*j/n, c=Math.cos(la*R);
      for(const w of lat){ const pa=la+w/60*Math.cos(pb), po=lo+w/60*Math.sin(pb)/c, t=terrainFt(pa,po); n_++; if(t==null){ unk++; continue; } if(!best||t>best.ft) best={ft:t,la:pa,lo:po,D,what:'terrain'}; } }
    D0+=L; }
  for(const o of ntObstacles()){ if(o.ft==null) continue; let D1=0;
    for(let k=1;k<pts.length;k++){ const [a0,o0]=pts[k-1],[a1,o1]=pts[k], L=distBrg(a0,o0,a1,o1)[0], [d,al]=segDist(a0,o0,a1,o1,o.la,o.lo);
      if(d<=halfW&&D1+al<=maxD){ if(!best||o.ft>best.ft) best={ft:o.ft,la:o.la,lo:o.lo,D:D1+al,what:o.what+(o.n&&o.n.id?' NOTAM '+o.n.id:''),obs:o}; break; } D1+=L; } }
  return {best,unk,n:n_}; }
const lsaltOf=ft=>Math.ceil((ft+1000)/100)*100;
// AHEAD row: LSALT for the next 10 NM along the plan (or your track) within 2 NM, highest point and where it is. Amber when
// the highest point is within 500 ft below you, red when it's at or above you. Hidden when stationary with no plan.
function aheadUI(){ const box=$('sAhead'); if(!st.pos){ box.hidden=true; return; }
  const P=nxPath(st.pos[0],st.pos[1]).filter(p=>p[2]<=10.01); if(!P.length){ box.hidden=true; return; }
  const r=corridorHigh([[st.pos[0],st.pos[1]],...P.map(p=>[p[0],p[1]])],2,10), b=r.best;
  if(!b){ box.hidden=false; box.classList.remove('amber','warn'); box.innerHTML='<small>LSALT</small><span>terrain not loaded yet</span>'; return; }
  const alt=st.alt, cls= alt==null? '' : b.ft>=alt-50? ' warn' : b.ft>=alt-500? ' amber' : '';
  box.hidden=false; box.classList.remove('amber','warn'); if(cls) box.classList.add(cls.trim());
  box.innerHTML=`<small>LSALT</small><b>${lsaltOf(b.ft).toLocaleString('en-AU')}</b><span>highest ${Math.round(b.ft).toLocaleString('en-AU')} ft ${esc(b.what)} in ${b.D<10?b.D.toFixed(1):Math.round(b.D)} NM${r.unk>r.n*0.2?' · terrain partly loaded':''} · 10 NM ahead ±2 NM</span>`; }
setInterval(()=>{ try{ aheadUI(); }catch(e){} },3000);

// ---- Plan check: the whole flight plan sampled every 0.5 NM at a planned altitude, GS and departure time: waypoints,
// CTAF / tower (tower hours at ETA, split side), area / ATC changes, class changes, R/D/P areas (status at ETA), NOTAM
// zones, obstacles within 1 NM, LSALT per leg (±2 NM, +1000 ft), last light; NOTAMs along the route listed after
const PC={rows:[],text:''};
function planCheck(alt0,gs,dep,tAt){ let alt=alt0, smpWp=null; const pcMem={};   /* tAt(D): ms to reach D NM along the route (wind by leg); else D at gs */   // smpWp: the waypoint the sampled leg goes to (CARR -> Moorabbin West)
  const P_=FP.pts, ev=[], seenA=new Set(), seenZ=new Set(), seenS=new Set(), sqSeen=new Set(), legs=[]; let D0=0, prevC=null, prevA=null, unk=0;
  const eta=D=>dep+(tAt? tAt(D) : D/gs*3600e3), add=(D,k,html,txt,cl='')=>ev.push({D,k,html,txt,cl,t:eta(D)});
  const ads=DATA.ap.filter(a=>(st.all||a.s==='E')&&(a.t!=='H'||st.heli));
  for(let k=0;k<P_.length;k++){ const p=P_[k];
    if(k>0){ const q=P_[k-1], [L]=distBrg(q.la,q.lo,p.la,p.lo), n=Math.max(1,Math.ceil(L/0.5)); alt= p.alt!=null? p.alt : alt0;   // the leg's own altitude, when set in the plan
      const ch=corridorHigh([[q.la,q.lo],[p.la,p.lo]],2); unk+=ch.unk; legs.push({k,from:q,to:p,L,hi:ch.best,D:D0,unk:ch.unk>ch.n*0.02,alt,set:p.alt!=null});
      smpWp=p.c||p.n||null; for(let j=1;j<=n;j++) sample(q.la+(p.la-q.la)*j/n, q.lo+(p.lo-q.lo)*j/n, D0+L*j/n);
      D0+=L; } else sample(p.la,p.lo,0);
    if(!p.cg) add(D0,'WP',`<b>${esc(p.c||p.n||'WP'+(k+1))}</b>${p.n&&p.c&&p.n!==p.c?' '+esc(titleCase(p.n)):''}`,(p.c||p.n||'WP'+(k+1)),'wp'); }
  function sample(la,lo,D){ const t=eta(D);
    // CTAF / TWR of the nearest aerodrome within 10 NM
    let ad=null, dA=0; for(const x of ads){ if(Math.abs(x.la-la)>0.17||Math.abs(x.lo-lo)>0.25) continue; const d=distBrg(la,lo,x.la,x.lo)[0]; if(d<=10&&(!ad||d<dA)){ ad=x; dA=d; } }
    let c=null;
    if(NZ){ const q=nzAt(la,lo,alt); c= q.lab==='FIS'||q.lab==='ATC'? {key:q.lab,quiet:true} : {key:q.key,lab:q.lab,f:q.f||'—',who:(q.z? nzZN(q.z)+' '+nzLim(q.z)+(q.z.x.tm?', '+nzTm(q.z):'')+(q.z.x.int?`, report every ${q.z.x.int} min`:'') : q.cn)+(q.src==='CAA NZ'?'':q.src==='AIP'?' (default: check Vol 4)':' (OurAirports, unofficial)'),ad:q.ad}; }
    else if(ad){ const tw=(ad.x||[]).filter(x=>x[0]==='TWR'), ts=tw.length?twrStatus(ad,new Date(t)):null, open=tw.length&&(ts?ts.on:true), cn=callName(ad.n,ad.i);
      if(open){ let w=tw[0]; if(tw.some(x=>x[4])) w=twrSideAt(ad,la,lo,smpWp,pcMem)||w;
        c={key:'T'+w[2]+ad.i, lab:'TWR'+(w[4]?' '+w[4][0]:''), f:w[2], who:cn+' Tower', ad}; }
      else { const CI=ctafInfo(ad); c={key:'C'+(CI.f||'')+ad.i, lab:'CTAF', f:CI.f||'—', who:cn+' traffic'+(CI.src!=='ERSA'?' ('+CI.src+')':''), ad}; } }
    else { const ba=baAt(la,lo); c= ba&&ba.f? {key:'B'+ba.f, lab:'CTAF', f:ba.f, who:titleCase(ba.n)+' broadcast area'} : {key:'-',quiet:true}; }   // no aerodrome within 10 NM: no row
    // squawk for a towered aerodrome you land at (ENR 1.6 / ERSA): on its first tower row, once
    if(c.quiet) prevC=c; else if(!prevC||prevC.key!==c.key){ const sq= c.lab.startsWith('TWR')&&c.ad&&adStop(c.ad)&&!sqSeen.has(c.ad.i)? sqkOf(c.ad) : null; if(sq) sqSeen.add(c.ad.i);
      add(D,c.lab,`<b class="f">${c.f}</b> ${esc(c.who)}${c.ad?` <small>${c.ad.i}</small>`:''}${sq?` · <b>squawk ${sq.code}</b>`:''}`,`${c.lab} ${c.f} ${c.who}${c.ad?' '+c.ad.i:''}${sq?' squawk '+sq.code:''}`); prevC=c; }
    // area / ATC band at the planned altitude
    const tr=terrainFt(la,lo), AS=airStack(la,lo,tr!=null?tr:0), b=AS.bands.find(q=>alt>=q.L-50&&alt<q.H);
    if(b&&b.out){ if(!prevA||prevA.key!=='out'){ prevA={key:'out'}; add(D,'NO DATA','<b>outside this app\'s airspace data</b>','outside this app\'s airspace data','w'); } }
    else if(b){ const kk=b.k==='CTR'?b.ctrCls:b.k, g=kk==='G'||kk==='E'; let f=b.f||'—', who=b.unit?unitShort(b.unit):'';
      const sp=!g&&b.f? splitTwr(b.f,la,lo,la,lo,smpWp,pcMem) : null; if(sp){ f=sp[2]; who=unitShort(sp[1]||b.unit)+' '+sp[4][0]; }
      const key=kk+'|'+f+'|'+who;
      if(!prevA||prevA.key!==key){ const lim=`${b.L<=0?'SFC':limTxt(b.L)}–${limTxt(b.H)}`;
        const zad= b.k==='CTR'? ctrApp(b).ad : null, at= zad&&zad.a? ` · ATIS ${zad.a[0]}` : '';
        const sq= zad&&adStop(zad)&&!sqSeen.has(zad.i)? sqkOf(zad) : null, sqH= sq? ` · <b>squawk ${sq.code}</b>` : '', sqT= sq? ` squawk ${sq.code}` : '';
        if(sq) sqSeen.add(zad.i);
        add(D,g?'AREA':'ATC '+kk,`<b class="f">${f}</b> ${esc(who)} · class ${kk} ${lim}${at}${g?'':' · <b>clearance required</b>'}${sqH}`,`${g?'AREA':'ATC'} ${f} ${who} class ${kk} ${lim}${at}${g?'':' clearance required'}${sqT}`, g?'':'w'); prevA={key}; } }
    // restricted / prohibited / danger areas at the planned altitude
    for(const q of AS.prd){ if(!(alt>=q.L-50&&alt<q.H)) continue; const id=q.n.split(' ')[0]; if(seenA.has(id)) continue; seenA.add(id);
      const S=(DATA.sua&&DATA.sua.areas||{})[id], ss=suaStatus(id,t), R_=q.k==='R'||q.k==='P';
      const stt= ss? (ss.s==='act'?'ACTIVE'+(ss.until?' →'+hhmmZ(ss.until):''):ss.s==='off'?'OFF':'') : 'check status';
      add(D,q.k==='P'?'PROHIB':R_?'RESTR':'DANGER',`<b>${esc(id)}</b> ${limTxt(q.L)}–${limTxt(q.H)}${S&&S.act?' · '+esc(S.act.toLowerCase()):''}${S&&S.st?' · '+S.st:''} · ${stt}`,`${id} ${limTxt(q.L)}-${limTxt(q.H)}${S&&S.act?' '+S.act.toLowerCase():''} ${stt}`, ss&&ss.s==='off'?'':R_?'w':'a'); }
    for(const z of ntZonesAt(la,lo,alt,tr||0,t)){ if(seenZ.has(z.id)) continue; seenZ.add(z.id);
      add(D,'NOTAM',`<b>${esc(z.id)}</b> ${esc((z.text||'').slice(0,90))}`,`NOTAM ${z.id} ${(z.text||'').slice(0,90)}`,'w'); }
    for(const z of sigAt(la,lo,t)){ if(seenS.has(z.name)||(z.lo!=null&&z.hi!=null&&!(alt>=z.lo-50&&alt<z.hi))) continue; seenS.add(z.name);   // SIGMET / AIRMET at the planned level at ETA
      add(D,z.kind,`<b>${esc(z.name.split(' ')[1])}</b> ${esc(sigLine(z))}`,`${z.name} ${sigLine(z)}`,'w'); } }
  // obstacles within 1 NM of the route
  for(const o of ntObstacles()){ let D1=0; for(let k=1;k<P_.length;k++){ const a=P_[k-1], b=P_[k], L=distBrg(a.la,a.lo,b.la,b.lo)[0], [d,al]=segDist(a.la,a.lo,b.la,b.lo,o.la,o.lo);
      if(d<=1){ add(D1+al,'OBST',`<b>${o.ft!=null?o.ft+' ft':'?'}</b> ${esc(o.what)}${o.hAgl!=null?' '+o.hAgl+' AGL':''}${o.lit?' lit':''} · ${d.toFixed(1)} NM off track · NOTAM ${esc(o.n.id)}`,`OBST ${o.ft} ft ${o.what} ${d.toFixed(1)} NM off track NOTAM ${o.n.id}`, o.ft!=null&&o.ft>=(b.alt!=null?b.alt:alt0)-300?'w':'a'); break; } D1+=L; } }
  // last light along the route
  const end=P_[P_.length-1], ll=lastLight(end.la,end.lo,dep);
  if(ll&&!ll.night&&ll.ll<eta(D0)){ const Dl=Math.max(0,(ll.ll-dep)/Math.max(1,eta(D0)-dep)*D0);   /* how far along you are at last light, by the plan's average speed */ add(Math.min(Dl,D0),'LAST LT',`<b>last light ${hhmmZ(ll.ll)}</b> — the plan ends after last light`,`LAST LIGHT ${hhmmZ(ll.ll)} plan ends after last light`,'w'); }
  else if(ll&&ll.night) add(0,'NIGHT',`<b>departure after last light</b>${ll.fl?' · first light '+hhmmZ(ll.fl):''}`,'NIGHT departure after last light','w');
  ev.sort((x,y)=>x.D-y.D||(x.k==='WP'?(x.D<0.01?-1:1):0)-(y.k==='WP'?(y.D<0.01?-1:1):0));   // the departure point first, other waypoints after the calls at the same spot
  return {ev,legs,D:D0,unk,ll}; }
function ntByLeg(N){ const P_=FP.pts, groups=new Map(), nLeg=e=>P_.slice(1,e+1).filter(p=>!p.cg).length, lab=k=>{ const [s,e]=legSpan(k); return `Leg ${nLeg(e)}: ${P_[s].c||P_[s].n||''} → ${P_[e].c||P_[e].n||''}${e-s>1?' (coast)':''}`; };   // each NOTAM under the first leg it touches (aerodrome: the leg arriving there, or the first)
  for(const n of N){ let k=0; const ai=P_.findIndex(p=>(p.c||'').toUpperCase()===n.loc); if(ai>=0) k=Math.max(1,ai);
    if(!k&&n.la!=null) for(let j=1;j<P_.length&&!k;j++){ const a=P_[j-1], b=P_[j], [L]=distBrg(a.la,a.lo,b.la,b.lo), steps=Math.max(1,Math.ceil(L/2)); for(let q=0;q<=steps;q++){ const f=q/steps; if(ntIn(n,a.la+(b.la-a.la)*f,a.lo+(b.lo-a.lo)*f,1)){ k=j; break; } } }
    const key=k? lab(k) : 'Other'; if(!groups.has(key)) groups.set(key,[]); groups.get(key).push(n); }
  return [...groups.entries()].sort((a,b)=>(parseInt(a[0].slice(4))||99)-(parseInt(b[0].slice(4))||99)); }
/* ---------- pre-flight brief (top of Plan check): briefing, weather at the plan's aerodromes at ETA, area QNH ---------- */
function tafAtTxt(M,t){ if(!M||!M.taf) return ''; let D; try{ D=tafDecode(M.taf.raw,M.taf.t); }catch(e){ return ''; } if(!D) return '';
  if(D.nil) return 'TAF NIL'; if(D.to&&t>D.to) return 'TAF ends before ETA'; const a=tafAt(D,t), c=a.s, w=c.spd!=null? `${c.vrb?'VRB':String(c.dir).padStart(3,'0')+'°T'} ${c.spd}${c.gust?'G'+c.gust:''} kt` : '';
  const tm=a.tmp.map(g=>`${g.k}${g.k==='PROB'&&g.prob?g.prob:''} ${tafCat(g.c)} ${tafWxTxt(g.c)}`).join('; ');
  return `<b class="${TAF_RANK[tafCat(c)]>=2?'w':''}">${tafCat(c)}</b> ${[w,tafWxTxt(c)].filter(Boolean).join(' · ')}${tm?` · <span class="${a.tmp.some(g=>TAF_RANK[tafCat(g.c)]>=2)?'w':''}">${esc(tm)}</span>`:''}`; }
function pcBrief(dep,gs,r,tAt){ let h=''; const P_=FP.pts, tm=D=>tAt? tAt(D) : D/gs*3600e3, arr=dep+tm(r.D), cum=[0];
  for(let k=1;k<P_.length;k++) cum.push(cum[k-1]+distBrg(P_[k-1].la,P_[k-1].lo,P_[k].la,P_[k].lo)[0]);
  const ads=[], seen=new Set(); P_.forEach((p,k)=>{ const c=(p.c||'').toUpperCase(), a=DATA.ap.find(x=>x.i===c); if(a&&!seen.has(c)){ seen.add(c); ads.push({a, t:dep+tm(cum[k]), k}); } });
  // the briefing itself
  h+='<div class="pc-sec">Briefing</div>';
  if(!NTN) h+='<div class="vnote w">No NOTAMs or weather in this app yet: get a briefing before flight (NOTAMs, weather, SIGMETs).</div>';
  else { const age=(Date.now()-NTN.issued)/3600e3, exp=NTN.validTo&&NTN.validTo<arr, codes=ads.map(x=>x.a.i);
    const known=new Set([...NTN.items.map(n=>n.loc),...NTN.none,...Object.keys(NTN.met||{})]), miss=codes.filter(c=>!known.has(c));
    h+=`<div class="vnote">${esc(NTN.title)} issued ${hhmmZ(NTN.issued)} (<span class="${age>6?'w':''}">${age<1?Math.round(age*60)+' min':age.toFixed(1)+' h'} ago</span>)${NTN.validTo?`, valid to ${hhmmZ(NTN.validTo)}`:''}${exp?' · <span class="w">ends before you arrive</span>':''}${miss.length?` · <span class="w">not in it: ${miss.map(esc).join(', ')}</span>`:''}.</div>`; }
  // weather at each aerodrome on the plan, at its ETA
  if(NTN&&ads.length){ const rows=ads.map(({a,t,k})=>{ const M=NTN.met&&NTN.met[a.i], A=NTN.atis&&NTN.atis[a.i], d=M&&M.metar? metDecode(M.metar.raw) : null;
      const role= k===0? 'dep' : k===P_.length-1? 'arr' : 'enr';
      const met= d? `METAR ${hhmmZ(M.metar.t)}: ${d.spd!=null?(d.vrb?'VRB':String(d.dir).padStart(3,'0')+'°T')+' '+d.spd+(d.gust?'G'+d.gust:'')+' kt':''}${d.qnh?' · Q'+d.qnh:''}${d.temp!=null?' · '+d.temp+'°C':''}` : '';
      const atis= A? `ATIS ${esc(A.info)} ${hhmmZ(A.t)}${atisAge(A)>3*3600e3?' (old)':''}: ${A.fields.filter(f=>f.v&&/^(RWY|WIND|WND|QNH|CLD|OPR INFO|)$/.test(f.k)).map(f=>esc((f.k?(ATIS_K[f.k]||f.k)+' ':'')+f.v)).join(' · ')}` : '';
      const taf=tafAtTxt(M,t);
      return `<tr><td class="k">${esc(a.i)}<br><small>${role} ${new Date(t).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false})}</small></td><td>${[taf?'TAF at ETA: '+taf:(M?'':'<span class="dim">no TAF/METAR in the briefing</span>'),met,atis].filter(Boolean).join('<br>')}</td></tr>`; });
    h+='<div class="pc-sec">Weather at the plan\'s aerodromes (at ETA)</div><table class="pc-t"><tbody>'+rows.join('')+'</tbody></table>'; }
  if(NTN&&NTN.aq&&NTN.aq.length) h+=`<div class="vnote"><b>Area QNH</b> ${NTN.aq.map(q=>esc(aqTxt(q).replace(/^Area (\S+) QNH /,'area $1: '))).join('; ')}</div>`;
  { const S=[...new Set(r.ev.filter(e=>e.k==='SIGMET'||e.k==='AIRMET').map(e=>e.txt))]; if(NTN&&NTN.sig&&NTN.sig.length) h+=`<div class="vnote">${S.length?`<span class="w"><b>${S.length} SIGMET/AIRMET</b> on the route at your level</span> (in the list below)`:'No SIGMET/AIRMET on the route at your level'} · ${sigCur().length} current in the briefing.</div>`; }
  return h; }
/* ---------- offline readiness for a route: app + AIP data, terrain tiles, chart tiles of the ticked sheets the route crosses
   (centre line and 3 NM either side, both levels), the NAIPS briefing. Also names site sheets the route crosses that aren't
   ticked for download. -> {ok, html, txt} */
// points along a route: every NM on the legs, and 3 NM either side
function routeSamples(P_){ const S=[]; for(let k=1;k<P_.length;k++){ const a=P_[k-1], b=P_[k], [L,br]=distBrg(a.la,a.lo,b.la,b.lo), n=Math.max(1,Math.ceil(L));
    for(let j=0;j<=n;j++){ const f=j/n, la=a.la+(b.la-a.la)*f, lo=a.lo+(b.lo-a.lo)*f; S.push([la,lo]);
      for(const off of [-3,3]){ const bb=(br+90)*R, d=off/60; S.push([la+d*Math.cos(bb), lo+d*Math.sin(bb)/Math.cos(la*R)]); } } }
  return S; }
async function routeReady(P_,t0,t1){ const out=[], ok_=(y,txt,fix)=>out.push({y,txt,fix});
  const S=routeSamples(P_);
  // app and AIP data
  let app=false; try{ for(const k of (await caches.keys()).filter(k=>/^radio-nz-[0-9a-f]{10}$/.test(k))){ const c=await caches.open(k); if(await c.match('data.json',{ignoreSearch:true})&&await c.match('app.js',{ignoreSearch:true})) app=true; } }catch(e){}
  ok_(app, app?'App and airspace data stored':'App not stored for offline use yet', 'open the app once online over https');
  // terrain
  if(TER.ok){ const need=[...new Set(S.map(([la,lo])=>tName(Math.floor(la),Math.floor(lo))))].filter(n=>TER.have.has(n)); let have=0;
    try{ const c=await caches.open('radio-nz-terrain'); for(const n of need) if(await c.match('terrain/'+n+'.bin.z',{ignoreSearch:true})) have++; }catch(e){}
    ok_(have>=need.length, `Terrain: ${have}/${need.length} tiles along the route`, 'open the map along the route with signal (or Plan check again online)'); }
  // charts
  try{ const c=await caches.open(CH_CACHE), keys=new Set((await c.keys()).map(k=>{ const p=new URL(k.url).pathname; return p.slice(p.indexOf('/charts/')+1); }));
    const per=[], unticked=new Set();
    for(const sh of CHART_SHEETS){ const e=CH.idx.find(x=>x.sheet===sh.sheet), site=CH.site.find(x=>x.sheet===sh.sheet), stx=e||site; if(!stx) continue;
      const need=new Set();
      for(const pan of sh.panels) for(const [la,lo] of S){ const [u,v]=chartPt(pan,la,lo); if(!inRing(u,v,pan.clip)) continue;
        stx.levels.forEach((lv,L)=>{ const i=Math.floor(u*lv.s/CH_TILE), j=Math.floor(v*lv.s/CH_TILE); if(!lv.tiles||lv.tiles.some(q=>q[0]===i&&q[1]===j)) need.add(`charts/${stx.dir}/${L}/${i}_${j}.jpg`); }); }
      if(!need.size) continue;
      if(!e){ unticked.add(sh.name||sh.sheet); continue; }
      per.push({n:sh.name||sh.sheet, need:need.size, have:[...need].filter(u=>keys.has(u)).length}); }
    for(const x of per) ok_(x.have>=x.need, `Chart ${x.n}: ${x.have}/${x.need} tiles along the route`, 'download it (Options) with signal');
    if(!per.length&&!unticked.size) ok_(true,'Charts: none on this route (no sheet covers it)','');
    if(unticked.size) out.push({y:null, txt:`Not downloaded (not ticked in Options): ${[...unticked].join(', ')}`, fix:'tick them in Options → Chart downloads if you want them', btn:'<button type="button" class="btn" data-chplan="1">Tick them</button>'}); }
  catch(e){ ok_(false,'Charts: couldn\'t check the stored tiles','' ); }
  // coast legs: their turn points are in the plan; the coastline is only needed to change them
  if(P_.some(p=>p.via==='coast')){ try{ await coastIndex(); const need=[...coastLegTiles(P_)], have=(await coastStored()).have, h=need.filter(n=>have.has(n)).length;
      out.push({y:true, txt:'Coast legs: turn points stored with the plan'});
      if(h<need.length) out.push({y:null, txt:`Coastline round the coast legs: ${h}/${need.length} areas stored`, fix:'only needed to change a coast leg without signal: Store all under ≈ Coast legs (Edit)'}); }
    catch(e){ out.push({y:true, txt:'Coast legs: turn points stored with the plan'}); } }
  // briefing
  if(!NTN) ok_(false,'No NOTAMs or weather in this app','load one before you lose signal');
  else { const age=(Date.now()-NTN.issued)/3600e3; ok_(age<=6&&(!NTN.validTo||NTN.validTo>=t1), `NAIPS briefing ${age.toFixed(1)} h old${NTN.validTo?', valid to '+hhmmZ(NTN.validTo):''}`, NTN.validTo&&NTN.validTo<t1? 'it ends before you arrive: get a new one' : 'get a fresh one'); }
  const bad=out.filter(x=>x.y===false), ok=!bad.length;
  const html=`<div class="pc-ready ${ok?'ok':'bad'}"><b>${ok?'Ready to fly without signal.':bad.length+' thing'+(bad.length>1?'s':'')+' to fix before you lose signal:'}</b>`+
    out.map(x=>`<div>${x.y===true?'✓':x.y===false?'✗':'·'} ${esc(x.txt)}${x.y===false&&x.fix?` <small>(${esc(x.fix)})</small>`:''}${x.y===null&&x.fix?` <small>(${esc(x.fix)})</small>`:''}${x.btn||''}</div>`).join('')+'</div>';
  return {ok, out, html, txt:(ok?'READY OFFLINE':'OFFLINE: '+bad.length+' to fix')+'\n'+out.map(x=>(x.y===true?'ok ':x.y===false?'NO ':'-  ')+x.txt).join('\n')}; }
// Plan check by leg, with a coast leg as one leg (24 Nov 2026, Michael: "Consolidate the cst WPs from the plan check, treat it
// as one item not per cst point"): planCheck's legs (LSALT) and planLegs' (wind, time) are per segment, aligned by index; the
// segments from a coast leg's start through its turn points to its end are merged: distances and times added, the highest
// terrain kept, the end's altitude, track/heading shown as "along the coast".
function legSpan(k){ const P_=FP.pts; let e=k; while(e<P_.length-1&&P_[e].cg) e++; let s=k-1; while(s>0&&P_[s].cg) s--; return [s,e]; }
function pcLegGroups(R,W){ const out=[]; R.forEach((l,i)=>{ const w=W[i]||{}, [s,e]=legSpan(l.k), last=out[out.length-1];
    if(last&&last.k===e){ last.L+=l.L; last.ms+=(w.ms!=null?w.ms:0); last.unk=last.unk||l.unk; last.bad=last.bad||!!w.bad; last.n++;
      if(l.hi&&(!last.hi||l.hi.ft>last.hi.ft)) last.hi=l.hi; if(e===l.k){ last.alt=l.alt; last.set=l.set; } return; }
    out.push({k:e, s, from:FP.pts[s], to:FP.pts[e], L:l.L, D:l.D, hi:l.hi, unk:l.unk, alt:l.alt, set:l.set, ms:w.ms, trk:w.trk, w:w.w, hdg:w.hdg, wca:w.wca, bad:!!w.bad, n:1}); });
  for(const g of out){ g.coast=g.n>1; g.gs= g.ms? g.L/(g.ms/3600e3) : null; }
  return out; }
const legLab=l=>`${l.from.c||l.from.n||''} → ${l.to.c||l.to.n||''}${l.coast?' (coast)':''}`;
/* ---------- fuel (30 Nov 2026, Michael: "a layer to show fuel available, ie jet a1") ----------
   FDB = tools/fuel.json (tools/ersafuel.py from the ERSA's HANDLING SERVICES AND FACILITIES): {cycle, items: {ICAO: {f: types,
   no: types said not available, h24, txt}}}. The Fuel layer (FLY, ls mapFuel; Jet A1 only: ls fuelJet) puts J / A / M badges by
   each aerodrome; the aerodrome card's fuel box (fuelBox), map menu, arrival card and refuel stops use the same. Only what
   ERSA names: an aerodrome not in FDB is "no fuel listed in ERSA", never "no fuel". */
const FDB=null;
const FLY={on:!!ls.get('mapFuel',false), jet:!!ls.get('fuelJet',false)};
const FUEL_B={'JET A1':['J','#0e8a6a'], 'AVGAS':['A','#2f62c8'], 'AVGAS UL91':['A','#2f62c8'], 'MOGAS':['M','#8a5a12']};
function fuelBadges(g,F,x,y,rd){ const L=[...new Set(F.f.map(t=>t==='AVGAS UL91'?'AVGAS':t))].filter(t=>!FLY.jet||t==='JET A1').map(t=>FUEL_B[t]).filter(Boolean); if(!L.length) return;
  g.save(); g.font='700 9px "IBM Plex Mono", monospace'; g.textAlign='center'; g.textBaseline='middle'; let bx=x-rd-3-11*L.length;
  for(const [ch,col] of L){ g.fillStyle=col; g.globalAlpha=.95; g.beginPath(); if(g.roundRect) g.roundRect(bx,y-6,10,12,2.5); else g.rect(bx,y-6,10,12); g.fill(); g.globalAlpha=1; g.fillStyle='#fff'; g.fillText(ch,bx+5,y+0.5); bx+=11; }
  g.restore(); }
function fuelUI(){ $('mapFuel').setAttribute('aria-pressed',FLY.on); $('fuelLeg').hidden=!FLY.on; $('fuelJetOnly').setAttribute('aria-pressed',FLY.jet); $('fuelJetOnly').classList.toggle('on',FLY.jet);
  $('fuelLegSrc').textContent= FDB? `ERSA ${FDB.cycle}, ${FDB.n} aerodromes` : 'no ERSA fuel data in this build'; }
function fuelTypeOf(t){ return t==='AVGAS UL91'? 'AVGAS (unleaded UL91)' : t; }
function fuelHtml(a){ if(!FDB) return ''; const F=FDB.items[a.i]; if(!F) return 'No fuel listed in ERSA'; if(F.none) return '<span class="no">No fuel at the aerodrome</span> (ERSA: see the note for the nearest)';
  return (F.f.length? F.f.map(t=>`<b class="${t==='JET A1'?'fj':t==='MOGAS'?'fm':'fa'}">${t==='JET A1'?'J':t==='MOGAS'?'M':'A'}</b>${esc(fuelTypeOf(t))}`).join(' ') : 'see ERSA')+(F.h24?' · H24':'')+(F.no&&F.no.length?` · <span class="no">${esc(F.no.join(', '))} not available</span>`:''); }
function fuelBox(a){ const el=$('adFuel'); if(!FDB){ el.hidden=true; return; } const F=FDB.items[a.i], key=a.i+(F?F.txt.length:0); if(el.dataset.k===key) return; el.dataset.k=key; el.hidden=false;
  el.innerHTML=`<summary>Fuel: ${fuelHtml(a)}</summary>`+(F? `<div class="tx">${esc(F.txt)}</div><div class="tx">From the ERSA (${esc(FDB.cycle)}) handling services: check the FAC entry, hours, notice and payment before you rely on it.</div>` : `<div class="tx">The ERSA (${esc(FDB.cycle)}) entry lists no fuel. Check the FAC entry.</div>`); }
// your aircraft's fuel from the W&B profile's density: Jet A1 is about 0.8 kg/L (6.7 lb/USG), AVGAS 0.72 (6.0)
function fuelMine(){ try{ const P=wbCur(); if(!P) return null; const d=+P.dens||WB_U[P.u].dens; return P.u==='lb'? (d>=6.4?'JET A1':'AVGAS') : (d>=0.77?'JET A1':'AVGAS'); }catch(e){ return null; } }
function refuelBrief(){ if(!FP) return ''; const ks=FP.pts.map((p,k)=>k).filter(k=>fpRefuel(k)); if(!ks.length) return ''; const mine=fuelMine();
  return `<div class="pc-sec">Refuel stops (${ks.length})${mine?` · your aircraft: ${esc(mine)} (W&amp;B profile)`:''}</div><table class="pc-t"><tbody>`+ks.map(k=>{ const p=FP.pts[k], a=fpAd(p), F=a&&FDB&&FDB.items[a.i];
      const ok= !mine||!F? null : F.f.some(t=>t===mine||(mine==='AVGAS'&&t==='AVGAS UL91'));
      return `<tr class="${ok===false||(!F&&FDB)?'w':''}"><td class="k">${esc(p.c||p.n)}</td><td>${a? fuelHtml(a) : 'not an aerodrome'}${ok===false?`<br><b>${esc(mine)} not listed in ERSA here</b>`:''}${F?`<br><small>${esc(F.txt.slice(0,180))}${F.txt.length>180?'…':''}</small>`:''}</td></tr>`; }).join('')+'</tbody></table>'; }
$('mapFuel').onclick=()=>{ FLY.on=!FLY.on; ls.set('mapFuel',FLY.on); fuelUI(); render(); };
$('fuelJetOnly').onclick=()=>{ FLY.jet=!FLY.jet; ls.set('fuelJet',FLY.jet); fuelUI(); render(); };
fuelUI();

/* ---------- nav log / PLOG (30 Nov 2026, Michael chose suggestion 11) ----------
   Plan check's numbers (PC.plog from pcRun: legs merged like its tables, wind-corrected headings and groundspeeds, times, fuel by
   sector) as a printable page: header (plan, aircraft, departure, TAS, wind, fuel, reserve), one row per leg with track °M,
   distance, LSALT, planned altitude, wind, heading °M, GS, time, cumulative time, blank ETA and ATA, fuel used and left (refuel
   stops marked), the frequencies for the leg (area at its middle, CTAF/tower at its end), totals, a SARTIME line, and a QR code
   of the plan's share link. Opens in a new window to print (or saves the HTML if pop-ups are blocked). */
function plogFreq(l,alt){ const P_=FP.pts, a=P_[l.k], s=P_[l.s!=null?l.s:Math.max(0,l.k-1)], la=(a.la+s.la)/2, lo=(a.lo+s.lo)/2, out=[];
  try{ const t=terrainFt(la,lo)||0, AS=airStack(la,lo,t), b=AS.bands.find(x=>alt>=x.L&&alt<x.H&&x.f); if(b) out.push(`${b.f} ${(b.u?sayUnit(String(b.u)):'')||''}`.trim()); }catch(e){}
  const ad=fpAd(a); if(ad){ const tw=(ad.x||[]).filter(x=>x[0]==='TWR'), ci=ctafInfo(ad); if(tw.length) out.push(`${ad.i} TWR ${tw.map(x=>x[2]).join('/')}`); if(ci&&ci.f) out.push(`${ad.i} CTAF ${ci.f}`); }
  return out.join('<br>'); }
async function plogOpen(){ const L=PC.plog; if(!L||!FP){ $('pcStat').textContent='Run the check first.'; return; }
  const f0=v=>Math.round(v).toLocaleString('en-AU'), fD=D=>D<10?D.toFixed(1):Math.round(D), mm=ms=>Math.round(ms/60e3), lt=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false});
  let qr=''; try{ if(!window.qrcode) await loadScript('../app/lib/qrcode/qrcode.js'); const q=qrcode(0,'L'); q.addData(planLink(FP.name||'Plan',FP.pts)); q.make(); qr=q.createSvgTag({cellSize:2,margin:2,scalable:true}); }catch(e){}
  let cum=0; const rows=L.RL.map((l,k)=>{ const o=L.fl[k]||{t:l.L/L.gs*3600e3,f:0,rem:0}; cum+=o.t; const la_=l.alt!=null?l.alt:L.alt, w=l.w&&l.w.kt>0? fmt3(l.w.dir)+'/'+l.w.kt : l.w&&l.w.vrb? 'VRB' : '—';
    return `<tr><td class="l">${esc(legLab(l))}</td><td>${l.coast?'coast':fmt3(l.trk-L.varE)}</td><td>${fD(l.L)}</td><td>${l.hi?f0(lsaltOf(l.hi.ft)):''}</td><td>${f0(la_)}</td><td>${w}</td><td>${l.hdg!=null&&!l.coast?fmt3(l.hdg-L.varE):''}</td><td>${l.gs?Math.round(l.gs):Math.round(L.gs)}</td><td>${mm(o.t)}</td><td>${mm(cum)}</td><td class="b"></td><td class="b"></td><td>${L.burn?Math.round(o.f):''}</td><td>${L.fob?Math.round(o.rem)+(o.rf?' → '+L.fob:''):''}</td><td class="fq">${plogFreq(l,la_)}</td></tr>`; }).join('');
  const ty=$('cType').value||'', cs=$('cSign').value||'', refs=FP.pts.map((p,k)=>fpRefuel(k)?(p.c||p.n):null).filter(Boolean);
  const html=`<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Nav log ${esc(FP.name||'')}</title><style>
@page{size:A5 landscape;margin:7mm} body{font:10px/1.25 system-ui,Segoe UI,Roboto,Arial,sans-serif;color:#000;margin:8px} h1{font-size:14px;margin:0 0 4px} .top{display:flex;gap:10px;justify-content:space-between}
.hd{display:grid;grid-template-columns:repeat(4,auto);gap:2px 14px;font-size:10px} .hd b{font-weight:700} table{border-collapse:collapse;width:100%;margin-top:6px} th,td{border:1px solid #444;padding:2px 3px;text-align:center;vertical-align:top}
th{background:#eee;font-size:9px} td.l{text-align:left;white-space:nowrap} td.b{min-width:34px} td.fq{text-align:left;font-size:9px} .tot td{font-weight:700} .qr{width:90px;height:90px} .ft{margin-top:6px;display:flex;gap:18px;flex-wrap:wrap} .ln{display:inline-block;min-width:70px;border-bottom:1px solid #000}
.note{font-size:8px;color:#444;margin-top:4px} @media screen{body{max-width:1100px;margin:12px auto} .pb{margin:8px 0}} @media print{.pb{display:none}}</style></head><body>
<div class="pb"><button onclick="print()">Print</button></div>
<div class="top"><div><h1>Nav log · ${esc(FP.name||'Flight plan')}</h1><div class="hd"><span>Aircraft <b>${esc([cs,ty].filter(Boolean).join(' '))||'<span class="ln"></span>'}</b></span><span>Date <b>${new Date(L.dep).toLocaleDateString('en-AU')}</b></span><span>Departure <b>${lt(L.dep)} (${hhmmZ(L.dep)})</b></span><span>TAS/GS <b>${L.gs} kt</b></span>
<span>Wind <b>${esc(L.wsrc)}</b></span><span>Distance <b>${fD(L.D)} NM</b></span><span>Time <b>${hmm(L.T)}</b></span><span>Fuel <b>${L.fob?L.fob+' L on board':'—'}${L.burn?', '+L.burn+' L/h':''}</b></span>
<span>Reserve <b>${esc(L.RS.txt)}${L.burn?' = '+Math.round(L.resv)+' L':''}</b></span><span>Refuel <b>${refs.length?esc(refs.join(', ')):'none'}</b></span><span>Planned <b>${f0(L.alt)} ft</b></span><span>SARTIME <span class="ln"></span></span></div></div>${qr?`<div class="qr">${qr}</div>`:''}</div>
<table><thead><tr><th>Leg</th><th>Trk °M</th><th>NM</th><th>LSALT</th><th>Alt</th><th>W/V °T</th><th>Hdg °M</th><th>GS</th><th>Min</th><th>Σ</th><th>ETA</th><th>ATA</th><th>Fuel</th><th>Left</th><th>Frequencies</th></tr></thead><tbody>${rows}
<tr class="tot"><td class="l">Total</td><td></td><td>${fD(L.D)}</td><td></td><td></td><td></td><td></td><td></td><td>${mm(L.T)}</td><td></td><td></td><td></td><td>${L.burn?Math.round(L.fl.reduce((a,o)=>a+o.f,0)):''}</td><td></td><td></td></tr></tbody></table>
<div class="ft"><span>Departure ATIS <span class="ln"></span></span><span>QNH <span class="ln"></span></span><span>Clearance <span class="ln" style="min-width:200px"></span></span><span>Squawk <span class="ln"></span></span></div>
<div class="note">Radio Calls NZ · not an authoritative source: check AIP NZ, the charts, NOTAMs and the weather. Headings and groundspeeds from the wind in Plan check (${esc(L.wsrc)}); LSALT = highest terrain within 2 NM + 1,000 ft (terrain data, awareness only).</div></body></html>`;
  const w=window.open('','_blank'); if(w){ w.document.open(); w.document.write(html); w.document.close(); } else dlFile(`Nav log ${(FP.name||'plan').replace(/[^\w -]+/g,'')}.html`,html,'text/html'); }
$('pcPlog').onclick=plogOpen;

/* ---------- joining diagram on the arrival card (30 Nov 2026, Michael chose suggestion 12) ----------
   The circuit for the runway the wind favours (else the first end), drawn north up: the runway, the circuit on its ERSA side
   (right-hand where ERSA says so, else left-hand, the standard), the legs named, and an arrow from the direction you're arriving
   from. It says whether that's the circuit side or the dead side; the joining options are the standard ones in CASA AC 91-10,
   with no circuit height made up (ERSA's, if the app found one). A tower aerodrome: as ATC instructs. */
function arrJoin(a,R_,best,W){ const r=best||R_[0]; if(!r) return '';
  const vm=variation(a.la,a.lo), hdT=(+r.x.slice(0,2)*10+vm+360)%360, rh=r.rh, tw=(a.x||[]).some(x=>x[0]==='TWR');
  let you=null; if(st.pos){ const [d,b]=distBrg(a.la,a.lo,st.pos[0],st.pos[1]); if(d>0.3) you={d,b}; }
  const S=220, c=S/2, U=v=>[Math.sin(v*R),-Math.cos(v*R)], [ux,uy]=U(hdT), side=rh?1:-1, [px,py]=[-uy*side,ux*side];   // p: towards the circuit side
  const P=(f,s_)=>[c+ux*f+px*s_, c+uy*f+py*s_].map(v=>v.toFixed(1)).join(','), RW=34, CW=52, CL=62;
  let g=`<svg viewBox="0 0 ${S} ${S}" width="${S}" height="${S}" class="arrjoin" role="img" aria-label="Circuit for runway ${esc(r.x)}">`;
  g+=`<circle cx="${c}" cy="${c}" r="${c-4}" fill="none" stroke="var(--rule)"/><text x="${c}" y="14" text-anchor="middle" font-size="10" fill="var(--dim)">N</text>`;
  g+=`<line x1="${P(-RW,0).split(',')[0]}" y1="${P(-RW,0).split(',')[1]}" x2="${P(RW,0).split(',')[0]}" y2="${P(RW,0).split(',')[1]}" stroke="var(--ink)" stroke-width="7" stroke-linecap="butt"/>`;
  const box=[P(-CL,0),P(CL,0),P(CL,CW),P(-CL,CW)];
  g+=`<polygon points="${box.join(' ')}" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-dasharray="5 3"/>`;
  const lab=(f,s_,t)=>{ const [x,y]=P(f,s_).split(','); return `<text x="${x}" y="${y}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--accent)" paint-order="stroke" stroke="var(--bg)" stroke-width="3">${t}</text>`; };
  g+=lab(-CL-12,0,'final')+lab(CL+14,0,'upwind')+lab(CL+8,CW*0.55,'crosswind')+lab(0,CW+12,'downwind')+lab(-CL-8,CW*0.55,'base');
  { const [x,y]=P(-RW-6,-9).split(','); g+=`<text x="${x}" y="${y}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--ink)">${esc(r.x)}</text>`; }
  let txt='';
  if(you){ const [vx,vy]=U(you.b), x0=c+vx*(c-8), y0=c+vy*(c-8), x1=c+vx*(c-40), y1=c+vy*(c-40), sd=Math.sin((you.b-hdT)*R)*side;
    g+=`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="var(--freq)" stroke-width="3"/><circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="4" fill="var(--freq)"/>`;
    g+=`<text x="${(x0+(x0<c?4:-4)).toFixed(1)}" y="${(y0+(y0<c?14:-8)).toFixed(1)}" text-anchor="${x0<c?'start':'end'}" font-size="10" font-weight="700" fill="var(--freq)">you</text>`;
    const cmp=COMP[Math.round(((you.b%360)+360)%360/45)%8];
    txt= tw? `You're arriving from the ${cmp}. Tower aerodrome: join as the tower instructs.` :
      sd>0.2? `You're arriving from the ${cmp}, the circuit side for runway ${esc(r.x)}.` :
      sd<-0.2? `You're arriving from the ${cmp}, the dead side (no circuit) for runway ${esc(r.x)}: the usual choice is to cross over the middle of the aerodrome and join crosswind.` :
      `You're arriving from the ${cmp}, along the runway.`; }
  g+='</svg>';
  const K=a.keys||{}; const ht= K.cct? `ERSA circuit height: ${esc(K.cct)}` : 'The app found no circuit height in the ERSA entry: check it.';
  return `<div class="arr-sec">Joining · runway ${esc(r.x)}${best?' (most headwind)':''} · ${rh?'right':'left'}-hand circuit</div><div class="arrj">${g}<div class="vnote" style="margin:0">${txt}${txt?'<br>':''}Right-hand circuits are from NZANR Part 93; other ends are drawn left-hand. Height and joining procedure are in AIP NZ Vol 4 (standard overhead join when unsure, unless Vol 4 says otherwise). Check NOTAMs and local procedures.</div></div>`; }
/* ---------- power lines and obstacles along a path (25 Nov 2026, Michael chose suggestion 12) ----------
   pathHaz([[la, lo, D NM], ...], halfW) -> {W: power lines crossed [{D, la, lo, kv, k, seg, t (terrain ft)}], O: NOTAM obstacles
   within halfW NM [{D, d, la, lo, ft (AMSL), what, lit, seg, t}]}. The lines' heights aren't in the Geoscience Australia data, so
   a line is a mark at the terrain; an obstacle is drawn up to its height. Used by the side view, the plan's elevation profile
   (hazDraw) and the Pre-flight brief (hazBrief: clearance at your planned altitude). */
function pathHaz(path,halfW=0.5){ const W=[], O=[]; if(!path||path.length<2) return {W,O};
  if(PL.d){ const seen=new Set();
    for(let s=1;s<path.length;s++){ const [a0,o0,D0]=path[s-1], [a1,o1,D1]=path[s], cosl=Math.cos(a0*R), ex=(o1-o0)*cosl*60, ey=(a1-a0)*60;
      for(let cx=Math.floor(Math.min(o0,o1)/PL_CELL);cx<=Math.floor(Math.max(o0,o1)/PL_CELL);cx++) for(let cy=Math.floor(Math.min(a0,a1)/PL_CELL);cy<=Math.floor(Math.max(a0,a1)/PL_CELL);cy++){
        const A=PL.grid.get(cx+','+cy); if(!A) continue;
        for(let j=0;j<A.length;j+=2){ const k=A[j], i=A[j+1], key=s+':'+k+':'+i; if(seen.has(key)) continue; seen.add(key); const xy=PL.d.L[k].xy;
          const ax=(xy[i]-o0)*cosl*60, ay=(xy[i+1]-a0)*60, bx=(xy[i+2]-o0)*cosl*60, by=(xy[i+3]-a0)*60, den=ex*(by-ay)-ey*(bx-ax); if(Math.abs(den)<1e-12) continue;
          const u=(ax*(by-ay)-ay*(bx-ax))/den, v=(ax*ey-ay*ex)/den; if(u<0||u>1||v<0||v>1) continue;
          const la=a0+(a1-a0)*u, lo=o0+(o1-o0)*u; W.push({D:D0+(D1-D0)*u, la, lo, kv:PL.d.L[k].kv, k, seg:s, t:terrainFt(la,lo)}); } } }
    W.sort((a,b)=>a.D-b.D); for(let i=W.length-1;i>0;i--) if(W[i].k===W[i-1].k&&Math.abs(W[i].D-W[i-1].D)<0.05) W.splice(i,1); }
  const seenO=new Set();
  for(const o of ntObstacles()){ const ok=o.la.toFixed(4)+','+o.lo.toFixed(4)+','+o.ft; if(seenO.has(ok)) continue; let best=null;
    for(let s=1;s<path.length;s++){ const [a0,o0,D0]=path[s-1], [a1,o1,D1]=path[s], [d,al]=segDist(a0,o0,a1,o1,o.la,o.lo); if(d<=halfW&&(!best||d<best.d)) best={d, D:D0+Math.min(al,D1-D0), seg:s}; }
    if(best){ seenO.add(ok); O.push({...best, la:o.la, lo:o.lo, ft:o.ft, what:o.what||'obstacle', lit:o.lit, n:o.n, t:terrainFt(o.la,o.lo)}); } }
  O.sort((a,b)=>a.D-b.D); return {W,O}; }
function hazDraw(g,hz,x,y,C,alt){ g.save(); g.font='600 9px '+C.mono; g.textAlign='center'; g.textBaseline='alphabetic';
  for(const w of hz.W){ const X=x(w.D), Yt=y(w.t||0), low= alt!=null&&w.t!=null&&alt-w.t<PL_AGL; g.strokeStyle=low?C.warn:C.ink; g.globalAlpha=low?1:.8; g.lineWidth=1.3;
    g.beginPath(); g.moveTo(X,Yt); g.lineTo(X,Yt-12); g.moveTo(X-4.5,Yt-12); g.lineTo(X+4.5,Yt-12); g.moveTo(X-3,Yt-8); g.lineTo(X+3,Yt-8); g.stroke(); g.globalAlpha=1;
  }   /* no voltage text on the marks (25 Nov 2026, Michael: "dont include the size kv text") */
  for(const o of hz.O){ if(o.ft==null) continue; const X=x(o.D), Yt=y(o.t!=null?o.t:0), Yo=y(o.ft), bad= alt!=null&&o.ft>=alt-300, cl=bad?C.warn:(C.R||C.warn);
    g.strokeStyle=cl; g.lineWidth=1.6; g.beginPath(); g.moveTo(X,Yt); g.lineTo(X,Yo); g.stroke(); g.fillStyle=cl; g.beginPath(); g.moveTo(X,Yo-6); g.lineTo(X-4,Yo+1); g.lineTo(X+4,Yo+1); g.closePath(); g.fill();
    g.fillText(o.ft+'',X,Yo-8); }
  g.restore(); }
function hazBrief(alt){ if(!FP||FP.pts.length<2) return {html:'',txt:''}; const P_=FP.pts, cum=[0]; for(let k=1;k<P_.length;k++) cum.push(cum[k-1]+distBrg(P_[k-1].la,P_[k-1].lo,P_[k].la,P_[k].lo)[0]);
  if(!PL.d) plLoad(); const hz=pathHaz(P_.map((p,k)=>[p.la,p.lo,cum[k]]),0.5), legAlt=s=>{ for(let k=s;k<P_.length;k++){ if(P_[k].alt!=null) return P_[k].alt; if(!P_[k].cg) break; } return alt; }, f0=v=>Math.round(v).toLocaleString('en-AU'), fD=D=>D<10?D.toFixed(1):Math.round(D);
  const rows=[...hz.W.map(w=>({D:w.D, w})), ...hz.O.map(o=>({D:o.D, o}))].sort((a,b)=>a.D-b.D);
  let h=`<div class="pc-sec">Power lines and obstacles along the route (${hz.W.length} line crossing${hz.W.length===1?'':'s'}, ${hz.O.length} NOTAM obstacle${hz.O.length===1?'':'s'} within 0.5 NM)</div>`, txt='';
  if(!PL.d) h+=`<div class="vnote">${PL.err==='none'?'No power line data in this build.':'Power line data not loaded yet: open the brief again in a moment.'}</div>`;
  if(!rows.length) return {html:h+(PL.d?'<div class="vnote">None.</div>':''), txt:''};
  h+='<table class="pc-t"><tbody>'+rows.slice(0,40).map(r=>{ const a=legAlt(r.w?r.w.seg:r.o.seg);
    if(r.w){ const w=r.w, agl= w.t!=null? a-w.t : null; txt+=`${fD(w.D)} NM power line: ${agl!=null?f0(agl)+' ft above the ground at '+f0(a)+' ft':'terrain unknown'}\n`;
      return `<tr class="${agl!=null&&agl<PL_AGL?'a':''}"><td class="m">${fD(w.D)}</td><td class="k">power line</td><td>${agl!=null?`at ${f0(a)} ft you're <b>${f0(agl)} ft</b> above the ground there`:'terrain not loaded'} <small>(the line's height isn't in the data)</small></td></tr>`; }
    const o=r.o, c= o.ft!=null? a-o.ft : null; txt+=`${fD(o.D)} NM ${o.what} ${o.ft!=null?o.ft+' ft AMSL':''}: clearance ${c!=null?f0(c)+' ft':'?'}\n`;
    return `<tr class="${c!=null&&c<0?'w':c!=null&&c<500?'a':''}"><td class="m">${fD(o.D)}</td><td class="k">▲ ${esc(o.what)}${o.lit?' (lit)':''}</td><td>${o.ft!=null?`${f0(o.ft)} ft AMSL · ${c>=0?'<b>'+f0(c)+' ft</b> below you':'<b>'+f0(-c)+' ft above you</b>'} at ${f0(a)} ft`:'height not given'} · ${o.d.toFixed(1)} NM off track</td></tr>`; }).join('')+'</tbody></table>'+
    (rows.length>40?`<div class="vnote">${rows.length-40} more not listed.</div>`:'');
  return {html:h, txt: txt? 'Power lines and obstacles\n'+txt : ''}; }

/* ---------- AIP SUP / AIC (25 Nov 2026, Michael chose suggestion 9) ----------
   SUPS = tools/sups.json (tools/supsum.py from the "Summary of SUP/AIC current" PDF), put in by assemble.py: the titles,
   numbers and dates only, not the SUP text. supLoc places an item: by the ICAO codes in its title, else by restricted/danger
   area idents or quoted names ('Woolgangi') in the DAH airspace, else by a place name (VFR waypoint, town or suburb; the state
   named in the title must agree), else it's general (no place). Dates are local (Canberra): from the start of the effective day
   to the end of the estimated expiry day. Shown: aerodrome card (supBox), Pre-flight brief (supBrief), map menu (supNear). */
const SUPS=null;
const SUPX={loc:new Map()};
const SUP_ST={'western australia':[-36,-13,112,129.1],'queensland':[-29.3,-9,137.9,154],'new south wales':[-37.6,-28,140.9,154],'victoria':[-39.3,-33.9,140.9,150.1],'south australia':[-38.2,-25.9,128.9,141.1],'northern territory':[-26.1,-10.5,128.9,138.1],'tasmania':[-43.8,-39.4,143.7,148.6]};
function supMs(d,end){ if(!d) return null; const [y,m,dd]=d.split('-').map(Number); return Date.UTC(y,m-1,dd+(end?1:0))-10*3600e3; }
function supList(t=Date.now()){ if(!SUPS||!SUPS.items) return []; return SUPS.items.filter(x=>{ const b=supMs(x.exp,true); return b==null||t<b; }).map(x=>Object.assign(x,{on:supMs(x.eff)<=t})); }
function supDate(d){ if(!d) return ''; const [y,m,dd]=d.split('-').map(Number); return `${dd} ${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[m-1]} ${y}`; }
function supLoc(x){ const K=x.k+x.id; if(SUPX.loc.has(K)) return SUPX.loc.get(K); let r=null;
  const ads=(x.icao||[]).map(i=>DATA.ap.find(a=>a.i===i)).filter(Boolean);
  if(ads.length) r={how:'ad', pts:ads.map(a=>[a.la,a.lo]), ads:ads.map(a=>a.i)};
  if(!r){ const ids=[...x.subj.matchAll(/\b([RDP]\d{3}[A-Z]{0,4})\b/g)].map(m=>m[1]), names=[...x.subj.matchAll(/'([^']{3,})'/g)].map(m=>m[1].toUpperCase());
    const A=ASP.filter(a=>{ const id=a.n.split(' ')[0]; return ids.some(i=>id===i||(i.length>5&&id.length>4&&id.slice(0,4)===i.slice(0,4)&&i.slice(4).includes(id.slice(4))))||names.some(n=>a.n.toUpperCase().includes(n)); });
    if(A.length) r={how:'area', pts:A.map(a=>[(a.bb[0]+a.bb[1])/2,(a.bb[2]+a.bb[3])/2]), bb:A.map(a=>a.bb), names:[...new Set(A.map(a=>a.n))]}; }
  if(!r){ const low=x.subj.toLowerCase(), stk=Object.keys(SUP_ST).find(k=>low.includes(k)), sb=stk&&SUP_ST[stk], inSt=(la,lo)=>!sb||(la>=sb[0]&&la<=sb[1]&&lo>=sb[2]&&lo<=sb[3]);
    const cands=[]; const m1=/([A-Z][A-Za-z' ]{2,40}),\s*(?:Western Australia|Queensland|New South Wales|Victoria|South Australia|Northern Territory|Tasmania)/.exec(x.subj); if(m1) cands.push(m1[1].trim());
    const head=x.subj.split(/\s*[,(]\s*|\s+-\s+|\s+(?:Aerodrome|Airport|Wind Farm|Racecourse|VFR|Danger Area|Rocket|Flying|Military|Test|Establishment|Amend|Correction)\b/)[0].trim(); if(head) cands.push(head);
    const STOP=/^(Black|New|Danger|Establishment|Amendments?|Correction|Editorial|Military|Air|Changes?|Classification|Potential|Circling|Gilmour|Sydney Basin|Melbourne|Sydney|Brisbane|Perth)$/i;
    outer: for(const c of cands){ const w=c.split(/\s+/);
      for(let n=w.length;n>=1;n--){ const q=w.slice(0,n).join(' '); if(n===1&&(q.length<5||STOP.test(q))) break; if(STOP.test(q)) continue; const Q=q.toUpperCase();
        const v=VW.filter(p=>p.n&&(p.n.toUpperCase()===Q||p.n.toUpperCase().startsWith(Q+' '))&&inSt(p.la,p.lo));
        const t=TOWNS.filter(p=>p.n&&p.n.toUpperCase()===Q&&inSt(p.la,p.lo));
        const hit= v.length===1? v[0] : t.length===1? t[0] : (v.length||t.length)&&n>1? (v[0]||t[0]) : null;
        if(hit){ r={how:'place', pts:[[hit.la,hit.lo]], place:titleCase(hit.n), approx:true}; break outer; } } } }
  SUPX.loc.set(K,r); return r; }
function supNear(la,lo,rNM){ return supList().filter(x=>{ const L=supLoc(x); if(!L) return false;
  if(L.bb&&L.bb.some(b=>la>=b[0]-rNM/60&&la<=b[1]+rNM/60&&lo>=b[2]-rNM/60/Math.cos(la*R)&&lo<=b[3]+rNM/60/Math.cos(la*R))) return true;
  return L.pts.some(p=>distBrg(la,lo,p[0],p[1])[0]<=rNM); }); }
function supFor(a){ return supList().filter(x=>(x.icao||[]).includes(a.i)).concat(supNear(a.la,a.lo,5).filter(x=>!(x.icao||[]).includes(a.i)&&!(x.icao||[]).length)); }
function supItem(x){ const L=supLoc(x); return `<div class="nt"><div class="h"><b>${x.k} ${esc(x.id)}</b> ${x.on? 'in force since '+supDate(x.eff) : '<span class="w">from '+supDate(x.eff)+'</span>'}${x.exp? ' · expires '+supDate(x.exp)+' (est.)' : ''}</div><div class="tx">${esc(x.subj)}${L&&L.how==='place'?` <small>(placed at ${esc(L.place)}: approximate)</small>`:''}</div></div>`; }
function supMeta(){ return `<div class="meta">From the Airservices summary of SUP/AIC current ${esc(SUPS.summary||'')}: titles and dates only. Read the SUP or AIC itself on the Airservices website (${esc(SUPS.web||'')}). ${esc(SUPS.note||'')}</div>`; }
function supBox(a){ const el=$('adSup'); if(!SUPS){ el.hidden=true; return; } const L=supFor(a);
  if(!L.length){ el.hidden=true; el.innerHTML=''; return; }
  const key=a.i+':'+L.map(x=>x.id).join(); if(el.dataset.k===key) return; el.dataset.k=key;
  el.hidden=false; el.innerHTML=`<summary>AIP SUP / AIC ${esc(a.i)} (${L.length})</summary>`+L.map(supItem).join('')+supMeta(); }
function supBrief(){ if(!SUPS||!FP||FP.pts.length<2) return {html:'',txt:''}; const S=routeSamples(FP.pts), seen=new Set(), out=[];
  const ads=new Set(FP.pts.map(p=>{ const a=fpAd(p); return a&&a.i; }).filter(Boolean));
  for(const x of supList()){ if((x.icao||[]).some(i=>ads.has(i))){ out.push(x); seen.add(x.k+x.id); continue; }
    const L=supLoc(x); if(!L||(x.icao||[]).length) continue;
    if(S.some(([la,lo])=>(L.bb&&L.bb.some(b=>la>=b[0]-0.17&&la<=b[1]+0.17&&lo>=b[2]-0.2&&lo<=b[3]+0.2))||L.pts.some(p=>distBrg(la,lo,p[0],p[1])[0]<=10))){ out.push(x); seen.add(x.k+x.id); } }
  const gen=supList().filter(x=>!seen.has(x.k+x.id)&&!supLoc(x));
  let h=`<div class="pc-sec">AIP Supplements and AICs (summary ${esc(SUPS.summary||'')})</div>`;
  h+= out.length? `<div class="notams sup">${out.map(supItem).join('')}</div>` : '<div class="vnote">None for the plan\'s aerodromes or within 10 NM of the route.</div>';
  if(gen.length) h+=`<details class="notams sup"><summary>General SUPs and AICs, no place (${gen.length})</summary>${gen.map(supItem).join('')}</details>`;
  h+=`<div class="notams sup">${supMeta()}</div>`;
  return {html:h, txt: out.length? 'AIP SUP/AIC\n'+out.map(x=>`${x.k} ${x.id} ${x.subj}`).join('\n')+'\n' : ''}; }

/* ---------- AIRAC changes (25 Nov 2026, Michael chose suggestion 10) ----------
   The app carries two AIP data sets (window.__SETS [effective ms, file, ERSA date], oldest first). airacDiff compares them:
   aerodromes (added, removed; name, elevation, CTAF, ATIS, tower/ground/approach frequencies, runways, ERSA circuit sides and
   height), airspace by class and name (added, removed, limits, frequency, boundary), VFR waypoints (added, removed, moved,
   renamed) and navaids (frequency, moved, added, removed). Filter: near you (50 NM), your plans (current + saved, within
   15 NM of a point), all. A notice (airacNotice) offers it once per pair of cycles. */
const AIRAC={f:'near', d:null, key:'', busy:null};
function airacSets(){ const S=(window.__SETS||[]).slice().sort((a,b)=>a[0]-b[0]); return S.length>=2? [S[0],S[S.length-1]] : null; }
function airacLoad(){ const S=airacSets(); if(!S) return Promise.resolve(null); if(AIRAC.d) return Promise.resolve(AIRAC.d); if(AIRAC.busy) return AIRAC.busy;
  AIRAC.busy=Promise.all(S.map(s=>fetch(s[1]).then(r=>r.json()))).then(([A,B])=>{ AIRAC.d=airacDiff(A,B); AIRAC.d.from=S[0]; AIRAC.d.to=S[1]; AIRAC.busy=null; return AIRAC.d; }).catch(e=>{ AIRAC.busy=null; throw e; });
  return AIRAC.busy; }
function airacDiff(A,B){ const out=[], fq=v=>v==null||v===''?'none':String(v), J=v=>JSON.stringify(v);
  const ap=(D)=>new Map((D.ap||[]).filter(a=>a.i).map(a=>[a.i,a]));
  const twr=a=>(a.x||[]).map(x=>`${x[0]} ${x[2]}${x[4]?' '+x[4]:''}`).sort().join(', ')||'none', rws=a=>(a.rw||[]).map(r=>r[0]+'/'+r[1]).sort().join(' ')||'none';
  const cct=a=>Object.keys(a.cct||{}).sort().map(k=>k+(a.cct[k][0]==='R'?' RH':' LH')).join(' ')||'none';
  const MA=ap(A), MB=ap(B);
  for(const [i,b] of MB){ const a=MA.get(i), ersa=(a&&a.s==='E')||b.s==='E'; if(!ersa) continue;
    if(!a){ out.push({g:'ad', i, n:b.n, la:b.la, lo:b.lo, t:'added', w:['new in ERSA'+(b.c?', CTAF '+b.c:'')]}); continue; }
    const w=[], ch=(lab,x,y)=>{ if(x!==y) w.push(`${lab} ${x} → ${y}`); };
    if(a.n!==b.n) w.push(`name ${a.n} → ${b.n}`); if(a.e!=null&&b.e!=null&&Math.abs(a.e-b.e)>=5) w.push(`elevation ${a.e} → ${b.e} ft`);
    ch('CTAF',fq(a.c),fq(b.c)); ch('ATIS',fq((a.a||[]).join('/')),fq((b.a||[]).join('/'))); ch('ATC',twr(a),twr(b)); ch('runways',rws(a),rws(b)); ch('circuits',cct(a),cct(b));
    ch('circuit height',fq(a.keys&&a.keys.cct),fq(b.keys&&b.keys.cct));
    if(w.length) out.push({g:'ad', i, n:b.n, la:b.la, lo:b.lo, t:'changed', w}); }
  for(const [i,a] of MA) if(!MB.has(i)&&a.s==='E') out.push({g:'ad', i, n:a.n, la:a.la, lo:a.lo, t:'removed', w:['no longer in ERSA']});
  const asp=D=>{ const M=new Map(); for(const x of D.asp||[]){ const k=x[0]+'|'+x[1]; if(!M.has(k)) M.set(k,[]); M.get(k).push(x); } return M; };
  const lim=(v,k)=>k==='SFC'||v===0? 'SFC' : k==='FL'||k==='STD'? 'FL'+String(Math.round(v/100)).padStart(3,'0') : (v!=null? v+' ft'+(k&&k!=='AMSL'?' '+k:'') : '?');
  const bbOf=L=>{ let a=90,b=-90,c=180,d=-180; for(const x of L) for(const q of x[7]||[]){ a=Math.min(a,q[0]); b=Math.max(b,q[0]); c=Math.min(c,q[1]); d=Math.max(d,q[1]); } return [a,b,c,d]; };
  const SA=asp(A), SB=asp(B);
  for(const [k,Lb] of SB){ const La=SA.get(k), [cls,n]=k.split('|'), bb=bbOf(Lb);
    if(!La){ out.push({g:'asp', n, cls, bb, t:'added', w:[`class ${cls} ${lim(Lb[0][2],Lb[0][3])} to ${lim(Lb[0][4],Lb[0][5])}${Lb[0][6]?' · '+Lb[0][6]:''}`]}); continue; }
    const w=[], a=La[0], b=Lb[0];
    if(a[2]!==b[2]||a[3]!==b[3]) w.push(`lower ${lim(a[2],a[3])} → ${lim(b[2],b[3])}`); if(a[4]!==b[4]||a[5]!==b[5]) w.push(`upper ${lim(a[4],a[5])} → ${lim(b[4],b[5])}`);
    if(fq(a[6])!==fq(b[6])) w.push(`frequency ${fq(a[6])} → ${fq(b[6])}`);
    const ba=bbOf(La); if(La.length!==Lb.length||ba.some((v,i)=>Math.abs(v-bb[i])>0.005)||J(La.map(x=>(x[7]||[]).length))!==J(Lb.map(x=>(x[7]||[]).length))) w.push('boundary changed');
    if(w.length) out.push({g:'asp', n, cls, bb, t:'changed', w}); }
  for(const [k,La] of SA) if(!SB.has(k)){ const [cls,n]=k.split('|'); out.push({g:'asp', n, cls, bb:bbOf(La), t:'removed', w:['no longer in the DAH']}); }
  const vw=D=>new Map((D.vw||[]).map(v=>[v[0],v])), VA=vw(A), VB=vw(B);
  for(const [c,b] of VB){ const a=VA.get(c); if(!a){ out.push({g:'vw', i:c, n:b[1], la:b[2], lo:b[3], t:'added', w:['new VFR waypoint']}); continue; }
    const w=[]; if(a[1]!==b[1]) w.push(`name ${a[1]} → ${b[1]}`); const d=distBrg(a[2],a[3],b[2],b[3])[0]; if(d>0.3) w.push(`moved ${d.toFixed(1)} NM`);
    if(w.length) out.push({g:'vw', i:c, n:b[1], la:b[2], lo:b[3], t:'changed', w}); }
  for(const [c,a] of VA) if(!VB.has(c)) out.push({g:'vw', i:c, n:a[1], la:a[2], lo:a[3], t:'removed', w:['removed']});
  const na=D=>new Map((D.na||[]).map(v=>[v[0]+' '+v[1],v])), NA=na(A), NB=na(B);
  for(const [k,b] of NB){ const a=NA.get(k); if(!a){ out.push({g:'na', i:k, n:b[2], la:b[3], lo:b[4], t:'added', w:['new'+(b[5]?' '+b[5]:'')]}); continue; }
    const w=[]; if(fq(a[5])!==fq(b[5])) w.push(`frequency ${fq(a[5])} → ${fq(b[5])}`); const d=distBrg(a[3],a[4],b[3],b[4])[0]; if(d>0.3) w.push(`moved ${d.toFixed(1)} NM`);
    if(w.length) out.push({g:'na', i:k, n:b[2], la:b[3], lo:b[4], t:'changed', w}); }
  for(const [k,a] of NA) if(!NB.has(k)) out.push({g:'na', i:k, n:a[2], la:a[3], lo:a[4], t:'removed', w:['removed']});
  return {items:out, metaA:A.meta||{}, metaB:B.meta||{}}; }
function airacNear(x,pts,r){ return pts.some(([la,lo])=>{ if(x.bb){ const b=x.bb, cl=Math.max(b[0],Math.min(b[1],la)), co=Math.max(b[2],Math.min(b[3],lo)); return distBrg(la,lo,cl,co)[0]<=r; } return distBrg(la,lo,x.la,x.lo)[0]<=r; }); }
function airacFilter(d,f){ if(f==='all') return d.items;
  if(f==='near'){ if(!st.pos) return []; return d.items.filter(x=>airacNear(x,[st.pos],50)); }
  const pts=[]; if(FP) for(const p of FP.pts) if(!p.cg) pts.push([p.la,p.lo]); try{ for(const P of (typeof PLANS!=='undefined'? PLANS : [])) for(const p of P.pts||[]) if(!p.cg) pts.push([p.la,p.lo]); }catch(e){}
  return pts.length? d.items.filter(x=>airacNear(x,pts,15)) : []; }
function airacRender(){ const d=AIRAC.d, B=$('airacBody'); if(!d){ B.innerHTML='<div class="vnote">Comparing the two data sets…</div>'; return; }
  const now=Date.now(), eff=d.to[0], when= now<eff? `takes effect ${new Date(eff).toLocaleString('en-AU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}` : `in effect since ${new Date(eff).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'})}`;
  $('airacHead').innerHTML=`From ERSA ${esc(d.metaA.ersa||d.from[2]||'')} / DAH ${esc(d.metaA.dah||'')} to <b>ERSA ${esc(d.metaB.ersa||d.to[2]||'')} / DAH ${esc(d.metaB.dah||'')}</b> (${when}).`;
  const L=airacFilter(d,AIRAC.f), G={ad:'Aerodromes',asp:'Airspace',vw:'VFR waypoints',na:'Navaids'}, T={added:'new',removed:'removed',changed:''};
  if(!L.length){ B.innerHTML=`<div class="vnote">${AIRAC.f==='near'&&!st.pos?'No position yet.':AIRAC.f==='plans'?'No changes near your flight plan or saved plans (within 15 NM of a point).':AIRAC.f==='near'?'No changes within 50 NM of you.':'No changes.'}</div>`; return; }
  B.innerHTML=Object.keys(G).map(g=>{ const I=L.filter(x=>x.g===g); if(!I.length) return '';
    return `<h4>${G[g]} (${I.length})</h4><ul>`+I.slice(0,150).map(x=>`<li><b>${esc(x.i||x.cls||'')}</b> ${esc(titleCase(x.n||''))}${T[x.t]?` <span class="${x.t==='removed'?'w':'a'}">${T[x.t]}</span>`:''}: ${esc(x.w.join('; '))}</li>`).join('')+(I.length>150?`<li>… ${I.length-150} more</li>`:'')+'</ul>'; }).join('')+
    '<div class="vnote">Compares the AIP data the app carries (ERSA and DAH as parsed). It doesn\'t show changes to procedure text: read the ERSA and DAH amendment notes and the AIP Supplements (e.g. amendments to the DAH).</div>'; }
function airacOpen(){ const d=$('airacDlg'); if(d.showModal) d.showModal(); else d.setAttribute('open','');
  if(!airacSets()){ $('airacHead').textContent='The app carries only one AIRAC data set at the moment, so there is nothing to compare.'; $('airacBody').innerHTML=''; return; }
  airacRender(); airacLoad().then(airacRender).catch(()=>{ $('airacBody').innerHTML='<div class="vnote">Couldn\'t load the data sets (no signal and not stored yet?).</div>'; }); }
function airacNotice(){ const S=airacSets(); if(!S||!st.pos||(navigator.webdriver&&!ls.get('airacTest',false))) return;
  AIRAC.key=S[0][1]+'>'+S[1][1]; if(ls.get('airacSeen','')===AIRAC.key) return;
  airacLoad().then(d=>{ if(!d) return; const n=airacFilter(d,'near').length, p=airacFilter(d,'plans').length; if(!n&&!p) return;
    $('airacGo').textContent=`AIRAC ${d.metaB.ersa||S[1][2]||''}: ${n} change${n===1?'':'s'} near you${p?`, ${p} on your plans`:''} · see what changes`; $('airacBar').hidden=false; }).catch(()=>{}); }

/* ---------- arrival card (25 Nov 2026, Michael chose suggestion 11) ----------
   One screen for the aerodrome you're arriving at: ETA (along the plan, else direct at your GS), the wind (ATIS heard, briefing
   ATIS, METAR under 90 min near now, else the TAF at ETA), each runway end's head/crosswind and circuit side (ERSA right-hand
   circuits, else left-hand: the standard), frequencies in calling order with the call sign (tower at ETA, else CTAF), squawk,
   elevation and ERSA circuit height, NOTAMs, SUPs and hover performance at ETA. Opened from the inbound call row or the
   aerodrome card's Arrival button. */
function arrWind(a,T){ const now=Date.now(); let W=null;
  try{ const x=ATIS[a.i]; if(x&&x.f&&x.f.wind&&now-x.t<90*60e3){ const m=/(\d{3})°\/(\d{1,2})/.exec(x.f.wind); if(m) W={dir:+m[1],kt:+m[2],mag:true,src:`ATIS ${x.l||''} heard ${hhmmZ(x.heard||x.t)}`}; } }catch(e){}
  if(!W&&NTN&&NTN.atis&&NTN.atis[a.i]){ const A=NTN.atis[a.i], f=(A.fields||[]).find(f=>/^(WND|WIND)/i.test(f.k)), m=f&&/(\d{3})\s*\/\s*(\d{1,2})/.exec(f.v); if(m) W={dir:+m[1],kt:+m[2],mag:true,src:`ATIS ${A.info||''} (briefing)`}; }
  const M=NTN&&NTN.met&&NTN.met[a.i];
  if(!W&&M&&M.metar&&now-M.metar.t<90*60e3&&Math.abs(T-now)<90*60e3){ const d=metDecode(M.metar.raw); if(d.spd!=null) W={dir:d.dir,vrb:d.vrb,kt:d.spd,gust:d.gust,mag:false,src:M.metar.kind+' '+hhmmZ(M.metar.t)}; }
  if(!W&&M&&M.taf){ try{ const D=tafDecode(M.taf.raw,M.taf.t), c=tafAt(D,T).s; if(c&&c.spd!=null) W={dir:c.dir,vrb:c.vrb,kt:c.spd,gust:c.gust,mag:false,src:'TAF at '+hhmmZ(T)}; }catch(e){} }
  return W; }
function arrHtml(a){ const now=Date.now(), cn=callName(a.n,a.i), vm=variation(a.la,a.lo), f0=v=>Math.round(v).toLocaleString('en-AU');
  let eta=null, how=''; try{ const pe=planEtaTo(a); if(pe){ eta=pe.t; how='along the plan'; } }catch(e){}
  if(!eta&&st.pos&&st.gs>=20){ const d=distBrg(st.pos[0],st.pos[1],a.la,a.lo)[0]; eta=now+d/st.gs*3600e3; how=`direct, ${d<10?d.toFixed(1):Math.round(d)} NM at ${Math.round(st.gs)} kt`; }
  const T=eta||now, ts=twrStatus(a,new Date(T)), twr=(a.x||[]).filter(x=>x[0]==='TWR'), on=twr.length>0&&(!ts||ts.on!==false), W=arrWind(a,T);
  let h=`<div class="arr-top"><span><b>${esc(a.i)}</b> ${esc(titleCase(a.n))}</span>${a.e!=null?`<span>elevation <b>${f0(a.e)} ft</b></span>`:''}${eta?`<span>ETA <b>${hhmmZ(eta)}</b> <small>(${esc(how)})</small></span>`:'<span>ETA: not moving and not on your plan</span>'}</div>`;
  // frequencies in calling order
  const F=[]; if(a.a&&a.a.length) F.push(['ATIS',a.a[0],'listen first'+(atisOf(a.i)?` (you have ${atisWord(a.i)})`:'')]);
  if(on){ for(const x of twr) F.push(['TWR'+(x[4]?' '+x[4]:''),x[2],`${cn} Tower`]); }
  else { const ci=ctafInfo(a); if(ci&&ci.f) F.push(['CTAF',ci.f,`${cn} traffic`+(twr.length?' (tower closed at your ETA)':'')]); }
  for(const x of (a.x||[]).filter(x=>/^(GND|SMC)$/.test(x[0]))) F.push(['GND',x[2],`${cn} Ground`]);
  h+=`<div class="arr-sec">Frequencies</div><table><tbody>${F.map(f=>`<tr><td class="k">${esc(f[0])}</td><td class="fq">${esc(f[1])}</td><td>${esc(f[2])}</td></tr>`).join('')||'<tr><td>none in the data</td></tr>'}</tbody></table>`;
  if(on){ const q=sqkOf(a); if(q) h+=`<div class="arr-top" style="margin-top:6px"><span>Squawk <b>${esc(q.code)}</b> <small>(${esc(q.src)})</small></span></div>`; }
  // runways for the wind
  const ends=(a.rw||[]).flatMap(r=>[r[0],r[1]]).filter((x,i,A)=>/^\d{2}/.test(x)&&A.indexOf(x)===i);
  const R_=ends.map(x=>{ const hd=+x.slice(0,2)*10, cc=a.cct&&a.cct[x]; let hw=null, xw=null; if(W&&W.dir!=null&&W.kt){ const wm=(W.mag?W.dir:W.dir-vm), r_=(wm-hd)*R; hw=W.kt*Math.cos(r_); xw=W.kt*Math.sin(r_); }
    return {x, hw, xw, rh: cc? cc[0]==='R' : false, why: cc? cc[1] : ''}; });
  const best= W&&W.kt>=3&&!W.vrb&&R_.some(r=>r.hw!=null)? R_.reduce((p,q)=>q.hw>p.hw?q:p) : null; if(best) R_.sort((p,q)=>q.hw-p.hw);   // most headwind first
  h+=`<div class="arr-sec">Runways${W?` · wind ${W.vrb?'VRB':fmt3(W.dir)+'°'+(W.mag?'M':'T')} ${W.kt}${W.gust?'G'+W.gust:''} kt (${esc(W.src)})`:' · no wind: no ATIS, METAR or TAF for it'}</div>`;
  h+= R_.length? `<table><tbody>${R_.map(r=>`<tr class="${r===best?'best':''}"><td class="k">${esc(r.x)}${r===best?' ✓':''}</td><td>${r.hw==null?'':r.hw>=0?`head ${Math.round(r.hw)}`:`<span class="w">tail ${Math.round(-r.hw)}</span>`}${r.xw==null?'':`, cross ${Math.abs(Math.round(r.xw))}${Math.round(r.xw)?(r.xw>0?' R':' L'):''}`}</td><td>${r.rh?'<b>right-hand</b> circuit':'no right-hand circuit listed (NZANR Part 93)'}<br><small>${esc(r.why||'no right-hand circuit listed in NZANR Part 93 for this end: standard left-hand')}</small></td></tr>`).join('')}</tbody></table>`+(W&&(W.vrb||W.kt<3)?'<div class="vnote">Light or variable wind: the ATIS or the traffic in the circuit decide the runway.</div>':best?'<div class="vnote">✓ most headwind. The ATIS (or the traffic in the circuit) decides the runway in use.</div>':'') : '<div class="vnote">No runways in the data.</div>';
  try{ h+=arrJoin(a,R_,best,W); }catch(e){}
  try{ if(FDB) h+=`<div class="arr-sec">Fuel</div><div class="adfuel" style="margin:0">${fuelHtml(a)}</div>`; }catch(e){}
  const K=a.keys||{}; const kk=[]; if(K.cct) kk.push(`circuit ${esc(K.cct)}`); if(K.heli) kk.push(`helicopters ${esc(K.heli)}`); if(K.entry) kk.push(`CTR entry ${esc(K.entry)}`); if(K.rpts) kk.push(`reporting points ${esc(K.rpts)}`);
  h+=`<div class="arr-sec">AIP NZ Vol 4</div><div class="vnote" style="margin-top:0">${kk.length?kk.join(' · '):'This app has no Vol 4 pages yet: read this aerodrome\'s procedures and circuit height there.'}</div>`;
  // NOTAMs and SUPs
  const N=ntFor(a.i); h+=`<div class="arr-sec">NOTAMs (${N.length})</div>`+(N.length? '<ul style="margin:0;padding-left:18px">'+N.slice(0,6).map(n=>`<li>${esc(String(n.text||'').split('\n')[0].slice(0,140))}</li>`).join('')+'</ul>' : `<div class="vnote" style="margin-top:0">${ntHave()?'None current for '+esc(a.i)+'.':'Not in this app: get a briefing.'}</div>`);
  try{ const L=supFor(a); if(L.length) h+=`<div class="arr-sec">AIP SUP / AIC (${L.length})</div><div class="notams sup">${L.map(supItem).join('')}</div>`; }catch(e){}
  // hover performance at the ETA
  try{ const S=wbSummary(); if(S&&$('cCat').value==='H'||S&&(S.P.hige||S.P.hoge)){ const X=hpWx(a.la,a.lo,T); if(X.T!=null&&a.e!=null){ const pa=a.e+(1013.25-X.Q)*30, da=Math.round((pa+118.8*(X.T-(15-1.98*pa/1000)))/10)*10;
      const dep=pcDepMs((ls.get('pcDep',null)||{}).v||''), burn=+ls.get('pcBurn',0)||0, U=WB_U[S.P.u], fw=S.P.u==='lb'? burn/3.785411784*(S.P.dens||U.dens) : burn*(S.P.dens||U.dens), w=S.r.to.w-(dep&&T>dep? fw*(T-dep)/3600e3 : 0);
      const ige=hpMax(hpTable(S.P.hige),da), oge=hpMax(hpTable(S.P.hoge),da), m=(v,l)=>v==null? `<span class="w">${l}: outside your table</span>` : `<span class="${v<w?'w':(v-w)/v<0.05?'a':''}">${l} max ${f0(v)}</span>`;
      h+=`<div class="arr-sec">Hover at ETA</div><div class="vnote" style="margin-top:0">DA <b>${f0(da)} ft</b> (${X.T}°C ${esc(X.Ts)}, QNH ${X.Q} ${esc(X.Qs)}) · weight about ${f0(w)} ${esc(U.w)}${S.P.hige||S.P.hoge?' · '+[S.P.hige?m(ige,'IGE'):'',S.P.hoge?m(oge,'OGE'):''].filter(Boolean).join(' · '):''}</div>`; } } }catch(e){}
  return h; }
function arrOpen(a){ if(!a) return; $('arrTitle').textContent=`Arrival · ${a.i}`; $('arrBody').innerHTML=arrHtml(a); const d=$('arrDlg'); if(!d.open){ if(d.showModal) d.showModal(); else d.setAttribute('open',''); } }
/* ---------- hover performance (25 Nov 2026, Michael chose suggestion 4): for the departure and every point you land at, the
   density altitude at your ETA (temperature: TAF RMK T at ETA, else a METAR under 90 min old when the ETA is within 90 min,
   else Plan check's OAT; QNH: TAF RMK Q, else METAR, else the briefing's lowest area QNH, else 1013 assumed; the station is
   the aerodrome itself or the nearest one in the briefing within 40 NM), your weight there (W&B take-off weight less the
   fuel burnt at Plan check's burn), and the hover ceilings the pilot entered in the W&B profile (P.hige / P.hoge:
   "density altitude ft, max weight" per line, interpolated, never extrapolated). DA = PA + 118.8 x (T - ISA), PA = elevation
   + (1013.25 - QNH) x 30, as the weather card. */
function hpTable(txt){ return wbPoly(txt).map(([a,w])=>({d:a,w})).filter(p=>isFinite(p.d)&&p.w>0).sort((x,y)=>x.d-y.d); }
function hpMax(T,da){ if(T.length<2||da<T[0].d-1e-6||da>T[T.length-1].d+1e-6) return null; for(let i=1;i<T.length;i++){ const a=T[i-1], b=T[i]; if(da<=b.d) return b.d===a.d? Math.min(a.w,b.w) : a.w+(b.w-a.w)*(da-a.d)/(b.d-a.d); } return T[T.length-1].w; }
function hpStation(la,lo){ if(!NTN||!NTN.met) return null; let best=null;
  for(const icao in NTN.met){ const a=DATA.ap.find(x=>x.i===icao); if(!a) continue; const d=distBrg(la,lo,a.la,a.lo)[0]; if(d<=40&&(!best||d<best.d)) best={icao,a,d}; } return best; }
function hpWx(la,lo,t){ const S=hpStation(la,lo), out={T:null, Ts:'', Q:null, Qs:''}; const M=S&&NTN.met[S.icao];
  if(M&&M.taf){ try{ const D=tafDecode(M.taf.raw,M.taf.t), at=k=>{ const a=D.tq[k]; if(!a||!a.length) return null; const f=(t-D.from)/(3*3600e3), i=Math.floor(f); if(f<0||f>a.length-1) return null; return i===a.length-1? a[i] : a[i]+(a[i+1]-a[i])*(f-i); };
      const T=at('T'), Q=at('Q'); if(T!=null){ out.T=Math.round(T); out.Ts='TAF '+S.icao; } if(Q!=null){ out.Q=Math.round(Q); out.Qs='TAF '+S.icao; } }catch(e){} }
  if(M&&M.metar&&(out.T==null||out.Q==null)){ const d=metDecode(M.metar.raw), fresh=M.metar.t&&Date.now()-M.metar.t<90*60e3&&Math.abs(t-Date.now())<90*60e3;
    if(fresh){ if(out.T==null&&d.temp!=null){ out.T=d.temp; out.Ts=M.metar.kind+' '+S.icao; } if(out.Q==null&&d.qnh){ out.Q=d.qnh; out.Qs=M.metar.kind+' '+S.icao; } } }
  if(out.T==null){ const o=ls.get('pcOat',null); if(o!=null&&o!==''){ out.T=+o; out.Ts='OAT entered'; } }
  if(out.Q==null&&NTN&&NTN.aq&&NTN.aq.length){ const qs=NTN.aq.flatMap(a=>a.parts||[]).map(x=>+x.q).filter(q=>q>=900); if(qs.length){ out.Q=Math.min(...qs); out.Qs='area QNH (lowest)'; } }
  if(out.Q==null){ out.Q=1013; out.Qs='assumed'; }
  return out; }
function hpRows(dep,gs,tAt){ const pts=FP.pts, S=wbSummary(), P=S&&S.P, IGE=P? hpTable(P.hige) : [], OGE=P? hpTable(P.hoge) : [];
  const burn=+ls.get('pcBurn',0)||0, U=P&&WB_U[P.u], fuelW=P? (P.u==='lb'? burn/3.785411784*(P.dens||U.dens) : burn*(P.dens||U.dens)) : 0;   // weight burnt per hour
  const rows=[]; let D=0, tR=dep;   // tR: when the tanks were last filled (departure, or the last refuel stop)
  pts.forEach((p,k)=>{ if(k) D+=distBrg(pts[k-1].la,pts[k-1].lo,p.la,p.lo)[0]; if(p.cg) return; if(k&&!(typeof fpLand==='function'? fpLand(k) : k===pts.length-1)) return;
    const t= k? (tAt? tAt(D) : dep+D/gs*3600e3) : dep, a=fpAd(p), elev= a&&a.e!=null? a.e : (typeof terrainFt==='function'? terrainFt(p.la,p.lo) : null);
    const W=hpWx(p.la,p.lo,t), r={k, name:p.c||p.n||'point', t, elev, W};
    if(elev!=null&&W.T!=null){ r.pa=elev+(1013.25-W.Q)*30; r.da=Math.round((r.pa+118.8*(W.T-(15-1.98*r.pa/1000)))/10)*10; }
    if(S){ r.w=S.r.to.w-fuelW*(t-tR)/3600e3; r.u=U.w; }
    if(fpRefuel(k)){ r.refuel=true; tR=t; }
    if(r.da!=null&&r.w!=null){ r.ige=hpMax(IGE,r.da); r.oge=hpMax(OGE,r.da); }
    rows.push(r); });
  return {rows, P, has:IGE.length>=2||OGE.length>=2}; }
function hpHtml(dep,gs,tAt){ if(!FP||FP.pts.length<2) return {html:'',txt:''}; const H=hpRows(dep,gs,tAt), lt=t=>hhmmZ(t), f0=v=>Math.round(v).toLocaleString('en-AU');
  let h=`<div class="pc-sec">Hover performance (density altitude at ETA${H.P? ', '+esc(H.P.name) : ''})</div>`, txt='Hover performance\n';
  if(!H.P) h+='<div class="vnote">No complete W&amp;B profile and load: only density altitude is shown. Set them up in Flight plan → W&amp;B.</div>';
  else if(!H.has) h+='<div class="vnote">Enter Hover ceiling IGE and OGE in your W&amp;B profile (from the flight manual\'s hover charts) to check the weights.</div>';
  h+='<table class="pc-t"><tbody>'+H.rows.map(r=>{ const cm=(m,lab)=>{ if(!H.has) return ''; if(m==null) return `<span class="w">${lab}: outside your table</span>`; const mg=(m-r.w)/m; return `<span class="${mg<0?'w':mg<0.05?'a':''}">${lab} max ${f0(m)} · ${mg<0?'<b>over by '+f0(-mg*m)+'</b>':'margin '+f0(mg*m)+' ('+Math.round(mg*100)+'%)'}</span>`; };
      const worst= !H.has||r.da==null? '' : [r.ige,r.oge].some(m=>m==null||m<r.w)? 'w' : [r.ige,r.oge].some(m=>m!=null&&(m-r.w)/m<0.05)? 'a' : '';
      const wx= r.W.T==null? '<span class="w">no temperature: enter the OAT above</span>' : `${r.W.T}°C (${esc(r.W.Ts)}) · QNH ${r.W.Q} (${esc(r.W.Qs)})`;
      const da= r.da!=null? `PA ${f0(r.pa)} · <b>DA ${f0(r.da)} ft</b>` : r.elev==null? '<span class="w">no elevation</span>' : '';
      const line=[cm(r.ige,'IGE'),cm(r.oge,'OGE')].filter(Boolean).join('<br>');
      txt+=`${r.name} ${lt(r.t)}: ${r.W.T!=null?r.W.T+'C':'no temp'} QNH ${r.W.Q}${r.da!=null?' DA '+r.da+' ft':''}${r.w!=null?' weight '+Math.round(r.w)+' '+r.u:''}${H.has&&r.ige!=null?' IGE max '+Math.round(r.ige):''}${H.has&&r.oge!=null?' OGE max '+Math.round(r.oge):''}\n`;
      return `<tr class="${worst}"><td class="k">${esc(r.name)}<br><small>${r.k?'land':'departure'} ${lt(r.t)}</small></td><td>${da}${da?'<br>':''}<small>${wx}${r.elev!=null?' · elev '+f0(r.elev)+' ft':''}</small>${r.w!=null?`<br>weight ${f0(r.w)} ${esc(r.u)}`:''}${line?'<br>'+line:''}</td></tr>`; }).join('')+'</tbody></table>'+
    '<div class="vnote">Density altitude here is an approximation (pressure altitude + 120 ft per °C above ISA) from the forecast; the flight manual\'s charts at the actual conditions govern.</div>';
  return {html:h, txt}; }
function pcRun(){ if(!FP||FP.pts.length<2){ $('pcOut').innerHTML='<div class="vnote">Load or build a flight plan first.</div>'; return; }
  const alt=+$('pcAlt').value||1500, gs=Math.max(20,+$('pcGs').value||90), tv=$('pcDep').value||'';
  { const o=$('pcOat').value.trim(); ls.set('pcOat', o!==''&&isFinite(+o)? +o : null); }
  const burn=+$('pcBurn').value||0, fob=+$('pcFuel').value||0, resIn=$('pcRes').value.trim(); ls.set('pcRes', resIn!==''&&+resIn>=0? +resIn : null); ls.set('pcAlt',alt); ls.set('pcGs',gs); ls.set('pcBurn',burn||null); ls.set('pcFuel',fob||null);
  ls.set('pcDep',tv?{v:tv,t:Date.now()}:null); const dep=pcDepMs(tv);
  { const src=$('pcWsrc').value, d=+$('pcWdir').value, k=+$('pcWkt').value; ls.set('pcWsrc',src); if(src==='set') ls.set('pcWind', $('pcWdir').value!==''&&k>0&&d>=0&&d<=360? {dir:d%360,kt:Math.min(99,k)} : null); pcWindUI(); }
  const PL=planLegs(gs,dep), Ttot=PL.T, varE=variation(FP.pts[0].la,FP.pts[0].lo);
  const r=planCheck(alt,gs,dep,PL.wind?PL.tAt:null), RL=pcLegGroups(r.legs,PL.legs), lt=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false});
  const fmtD=D=>D<10?D.toFixed(1):Math.round(D);
  let h=`<div class="pc-sec">${esc(FP.name||'Flight plan')} · ${fmtD(r.D)} NM · ${hmm(Ttot)} at ${gs} kt${PL.wind?' TAS':''} · ${alt.toLocaleString('en-AU')} ft · dep ${lt(dep)} (${hhmmZ(dep)})</div>`;
  h+=pcBrief(dep,gs,r,PL.wind?PL.tAt:null);
  if(PL.wind){ const W=pcWind(), noW=RL.filter(l=>!l.w).length, f1=v=>v<10?v.toFixed(1):Math.round(v);   // heading, ground speed and time by leg
    h+=`<div class="pc-sec">Wind by leg (${W.src==='set'? `${fmt3(W.dir)}°T / ${W.kt} kt entered, whole route` : 'surface wind from the nearest TAF'}, TAS ${gs} kt)</div>`+
      (W.src==='taf'? `<div class="vnote">TAF winds are surface winds at the aerodrome, not the wind at your altitude: read the grid point wind chart and enter it for a better figure.${!NTN?' <span class="w">There are no TAFs in this app yet.</span>':noW?` <span class="w">${noW} leg${noW>1?'s have':' has'} no TAF within 40 NM: no wind applied there.</span>`:''}</div>` : '')+
      '<table class="pc-t"><tbody>'+RL.map(l=>{ const hw=!l.coast&&l.w&&l.w.kt>0? l.w.kt*Math.cos((l.w.dir-l.trk)*R) : 0;
        const wt= l.w? (l.w.vrb? 'VRB' : l.w.kt>0? fmt3(l.w.dir)+'°T/'+l.w.kt+(l.w.gust?'G'+l.w.gust:'') : 'calm')+(l.w.src!=='entered'? ' '+esc(l.w.src.replace('TAF ','')) : '') : 'no wind';
        return `<tr class="${l.bad?'w':''}"><td class="k">${esc(legLab(l))}<br><small>${l.coast?'track along the coast':'track '+fmt3(l.trk-varE)+'°M'} · ${wt}${Math.abs(hw)>=1&&!l.bad? ` · ${Math.round(Math.abs(hw))} kt ${hw>0?'head':'tail'}` : ''}</small></td><td class="f"><b>${l.bad?'—':l.coast?'HDG varies':'HDG '+fmt3(l.hdg-varE)+'°M'}</b></td><td class="f">${l.bad? 'wind too strong' : (l.coast?'GS avg ':'GS ')+Math.round(l.gs)}</td><td class="f">${hmm(l.ms)}</td></tr>`; }).join('')+'</tbody></table>'; }
  h+='<div class="pc-sec">Along the route</div><table class="pc-t"><tbody>'+r.ev.map(e=>`<tr class="${e.cl}"><td class="m">${fmtD(e.D)}</td><td class="m">${lt(e.t)}</td><td class="k">${e.k}</td><td>${e.html}</td></tr>`).join('')+'</tbody></table>';
  // refuel stops (30 Nov 2026): the fuel left goes back to the fuel on board after each one; each sector is checked on its own
  let rem=fob, tot=0, sec=0; const secs=[]; const fl=RL.map((l,k)=>{ const t=l.ms!=null? l.ms : l.L/gs*3600e3, f=burn? t/3600e3*burn : 0; tot+=f; rem-=f; sec+=f;
    const rf=fpRefuel(l.k)&&k<RL.length-1, o={t,f,rem,rf}; if(rf){ secs.push(sec); sec=0; rem=fob; } return o; }); secs.push(sec);
  const RS=reserveFuel(FP.pts[0],FP.pts[FP.pts.length-1],dep,dep+Ttot), resv=burn*RS.min/60;
  if(burn) h+=`<div class="pc-sec">Time and fuel by leg (${burn} L/h${fob?', '+fob+' L on board, reserve '+RS.txt+' = '+Math.round(resv)+' L':', reserve '+RS.txt})</div><table class="pc-t"><tbody>`+RL.map((l,k)=>`<tr class="${fob&&fl[k].rem<resv?'low':''}"><td class="k">${esc(legLab(l))}</td><td class="f">${fmtD(l.L)} NM</td><td class="f">${hmm(fl[k].t)}</td><td class="f">${Math.round(fl[k].f)} L</td><td class="f">${fob?Math.round(fl[k].rem)+' L left'+(fl[k].rf?`<br><b>refuel to ${fob} L</b>`:''):(fl[k].rf?'<b>refuel</b>':'')}</td></tr>`).join('')+`<tr><td class="k">Total</td><td class="f">${fmtD(r.D)} NM</td><td class="f">${hmm(Ttot)}</td><td class="f">${Math.round(tot)} L</td><td class="f">${fob?Math.round(fl.length?fl[fl.length-1].rem:fob)+' L left':''}</td></tr></tbody></table>`;
  if(burn&&secs.length>1) h+=`<div class="vnote">${secs.length} sectors: ${secs.map((f,i)=>`${Math.round(f)} L${fob?(fob-f<resv?' <span class="w">(under the reserve)</span>':''):''}`).join(' · ')}${fob?` · each needs ${Math.round(Math.max(...secs)+resv)} L at most with the reserve`:''}.</div>`;
  try{ h+=refuelBrief(); }catch(e){}
  PC.plog={dep, gs, alt, burn, fob, resv, RS, RL, fl, varE, wsrc:PL.wind? (PL.src==='set'?'entered':'TAF surface') : 'none', T:Ttot, D:r.D};
  h+='<div class="pc-sec">LSALT by leg (highest terrain within 2 NM, +1000 ft)</div><table class="pc-t"><tbody>'+RL.map(l=>{ const b=l.hi, la_=l.alt!=null?l.alt:alt, w=b&&b.ft>=la_-500;
    return `<tr class="${b&&b.ft>=la_-50?'w':w?'a':''}"><td class="k">${esc(legLab(l))}</td><td class="m">${fmtD(l.L)} NM${l.set?'<br>'+la_.toLocaleString('en-AU')+' ft':''}</td><td>${b?`<b>LSALT ${lsaltOf(b.ft).toLocaleString('en-AU')}</b> · highest ${Math.round(b.ft).toLocaleString('en-AU')} ft ${esc(b.what)} ${fmtD(b.D-l.D>=0?b.D-l.D:b.D)} NM into the leg`:'terrain not loaded'}${l.unk?' <i>(terrain partly loaded)</i>':''}</td></tr>`; }).join('')+'</tbody></table>';
  const N=ntRoute(), NL=ntByLeg(N); h+=`<div class="pc-sec">NOTAMs along the route (${N.length}), by leg</div>`+(N.length? '<table class="pc-t"><tbody>'+NL.map(([lab,ns])=>`<tr class="wp"><td class="k" colspan="2">${esc(lab)}</td></tr>`+ns.map(n=>`<tr><td class="k">${esc(n.loc||'')} ${esc(n.id||'')}</td><td>${esc((n.text||'').slice(0,240))}</td></tr>`).join('')).join('')+'</tbody></table>' : `<div class="vnote">${ntHave()?'None in the loaded briefing.':'This app has no New Zealand NOTAMs: get a briefing.'}</div>`);
  { const S=wbSummary(); if(S){ const {P,r}=S, f=p=>`${wbFmtW(P,p.w)} CG ${wbFmtA(P,p.a)}`;   // weight and balance from your profile and load
    h+=`<div class="pc-sec">Weight and balance (${esc(P.name)})</div><table class="pc-t"><tbody><tr class="${r.ok?'':'w'}"><td class="k">${r.ok?'OK':'OUT'}</td><td>Take-off ${f(r.to)}${r.ld?' · landing '+f(r.ld):''} · zero fuel ${f(r.zf)}${r.ok?'':' · <span class="w">'+r.why.map(esc).join(' · ')+'</span>'}${r.pf?` · fuel ${Math.round(r.F)} ${WB_U[P.u].f} on board, ${Math.ceil(r.pf.need)} needed with ${r.pf.res} min reserve${r.F<r.pf.need?' <span class="w">(short)</span>':''}`:''}</td></tr></tbody></table>`; } }
  let HPT=''; try{ const X=hpHtml(dep,gs,PL.wind?PL.tAt:null); h+=X.html; HPT=X.txt; }catch(e){}
  try{ const X=hazBrief(alt); h+=X.html; if(X.txt) HPT+=X.txt; }catch(e){}
  try{ const X=supBrief(); h+=X.html; if(X.txt) HPT+=X.txt; }catch(e){}
  h+='<div class="pc-sec">Ready to fly without signal?</div><div id="pcOff" class="vnote">Checking what\'s stored on this device…</div>';
  PC.offTxt=''; $('pcOut').innerHTML=h; routeReady(FP.pts,dep,dep+Ttot).then(R_=>{ const el=$('pcOff'); if(el) el.outerHTML=R_.html; PC.offTxt=R_.txt; });
  $('pcStat').textContent= r.legs.some(l=>l.unk)? 'Some terrain along the route isn\'t loaded yet: checking again…' : 'Planned altitude, GS and departure are kept on this device. Tower hours and area status are at your ETA; check the ATIS, NOTAMs, AIP NZ and the chart before flight.';
  PC.text=`PLAN CHECK ${FP.name||''} ${fmtD(r.D)} NM ${alt} ft ${gs} kt${PL.wind?' TAS':''} dep ${lt(dep)}\n`+(PL.wind? 'Wind by leg ('+(PL.src==='set'?'entered':'nearest TAF, surface')+')\n'+RL.map(l=>`${legLab(l).replace(' → ',' -> ')}: TR ${l.coast?'along the coast':fmt3(l.trk-varE)+'M'} wind ${l.w? (l.w.kt>0? fmt3(l.w.dir)+'T/'+l.w.kt : 'calm') : 'none'} HDG ${l.bad?'-':l.coast?'varies':fmt3(l.hdg-varE)+'M'} GS ${l.bad?'-':Math.round(l.gs)} ${hmm(l.ms)}`).join('\n')+'\n\n' : '')+r.ev.map(e=>`${String(fmtD(e.D)).padStart(5)} NM ${lt(e.t)}  ${e.k.padEnd(8)} ${e.txt}`).join('\n')+'\n\nLSALT by leg\n'+RL.map(l=>`${legLab(l).replace(' → ',' -> ')}: ${l.hi?'LSALT '+lsaltOf(l.hi.ft)+' (highest '+Math.round(l.hi.ft)+' ft '+l.hi.what+')':'terrain not loaded'}${l.unk?' (terrain partly loaded)':''}`).join('\n')+(burn?'\n\nTime and fuel\n'+RL.map((l,k)=>`${legLab(l).replace(' → ',' -> ')}: ${hmm(fl[k].t)} ${Math.round(fl[k].f)} L${fob?' ('+Math.round(fl[k].rem)+' L left)':''}`).join('\n'):'')+'\n\nNOTAMs along the route\n'+NL.map(([lab,ns])=>lab+'\n'+ns.map(n=>`  ${n.loc||''} ${n.id||''}: ${n.text||''}`).join('\n')).join('\n')+'\n';
  if(HPT) PC.text+=String.fromCharCode(10)+HPT;
  if(r.legs.some(l=>l.unk)&&TER.ok&&(PC.retry=(PC.retry||0)+1)<=12&&$('pcDlg').open) setTimeout(pcRun,2000); else { PC.retry=0; if(r.legs.some(l=>l.unk)) $('pcStat').textContent='Terrain isn\'t available for part of the route (not downloaded, or offline): those legs\' LSALT may be low.'; } }
$('fpCheck').onclick=()=>{ { const v=ls.get('pcRes',null); $('pcRes').value= v==null? '' : v; } { const v=ls.get('pcOat',null); $('pcOat').value= v==null? '' : v; } $('pcAlt').value=ls.get('pcAlt',st.alt!=null&&st.gs>30?Math.round(st.alt/100)*100:1500); $('pcGs').value=ls.get('pcGs',90); $('pcBurn').value=ls.get('pcBurn','')||''; $('pcFuel').value=ls.get('pcFuel','')||'';
  { const w=ls.get('pcWind',null); $('pcWsrc').value=ls.get('pcWsrc','none'); $('pcWdir').value= w? w.dir : ''; $('pcWkt').value= w? w.kt : ''; pcWindUI(); }
  if(!$('pcDep').value){ const d=new Date(); $('pcDep').value=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
  if(FP) for(const p of FP.pts) terPrefetch(p.la,p.lo);
  const d=$('pcDlg'); if(d.showModal) d.showModal(); else d.setAttribute('open',''); PC.retry=0; pcRun(); };
/* ---------- weight and balance (your aircraft: numbers from your POH / weighing report, kept on this device) ----------
   Profile: {id, name, u:'kg'|'lb' (kg·mm·L or lb·in·USG), maxW, ew, ea, el (empty weight, arm, lateral arm), dens (fuel
   kg/L or lb/USG), st:[{n, k:'seat'|'bag'|'fuel', a, l, max}] (fuel max = tank capacity in L/USG), env 'arm,weight' per
   line (the longitudinal CG envelope, corners in order), lenv 'lateral arm,weight' per line (optional)}.
   Load per profile: one value per station (kg/lb, or L/USG for fuel). Points: take-off, landing (after the plan's burn,
   from Plan check's GS and burn), zero fuel. As fuel burns the CG moves along a straight line, so the whole line from
   take-off to zero fuel is checked, not only its ends. */
const WB_U={kg:{w:'kg',a:'mm',f:'L',dens:0.72,ad:0},lb:{w:'lb',a:'in',f:'USG',dens:6.0,ad:1}};
let WB=ls.get('wb',null)||{profiles:[],cur:null,load:{}};
function wbSave(){ ls.set('wb',WB); }
// load entry units (Weights in lb/kg, Fuel in USG/L), independent of the profile's units: what you type is converted to the
// profile's units, which the limits and the stored load use. WB.eu = {w, f}; empty = the profile's own units.
const WB_KGLB=2.20462262, WB_LUSG=3.78541178;
function wbEU(P){ const U=WB_U[P.u], e=WB.eu||{}; return {w:e.w||U.w, f:e.f||U.f}; }
function wbToE(P,s,v){ if(v==null||v==='') return v; const E=wbEU(P), U=WB_U[P.u]; if(E.f==='gauge') E.f='L';   // profile units -> entry units (a gauge reading shows as litres)
  if(s.k==='fuel') return E.f===U.f? v : E.f==='L'? v*WB_LUSG : v/WB_LUSG;
  return E.w===U.w? v : E.w==='kg'? v/WB_KGLB : v*WB_KGLB; }
function wbFromE(P,s,v){ if(v==null) return v; const E=wbEU(P), U=WB_U[P.u]; if(E.f==='gauge') E.f='L';        // entry units -> profile units
  if(s.k==='fuel') return E.f===U.f? v : E.f==='L'? v/WB_LUSG : v*WB_LUSG;
  return E.w===U.w? v : E.w==='kg'? v*WB_KGLB : v/WB_KGLB; }
const wbR1=v=>v==null||v===''? '' : String(Math.round(v*10)/10);
function wbCal(P){ return String(P.fcal||'').split(/\n|;/).map(l=>l.trim().split(/\s*[,\t]\s*|\s+/)).filter(r=>r.length>=2&&r[0]&&isFinite(+r[1])).map(r=>({ind:r[0].toUpperCase(),L:+r[1]})); }
function wbNew(name){ const id='p'+Date.now().toString(36); return {id,name:name||'My aircraft',u:'kg',maxW:null,ew:null,ea:null,el:null,dens:0.72,
  st:[{n:'Pilot',k:'seat',a:null,l:null,max:null},{n:'Front passenger',k:'seat',a:null,l:null,max:null},{n:'Rear seats',k:'seat',a:null,l:null,max:null},{n:'Baggage',k:'bag',a:null,l:null,max:null},{n:'Fuel',k:'fuel',a:null,l:null,max:null}],
  env:'',lenv:''}; }
// built-in starting profiles. Bell 206: BHT-206A/B-SERIES-MM-2 chapter 8 (Rev. 3, 12 Jul 2004), Fig. 8-4 weight record and
// Table 8-2: pilot FS 65.0 BL +14.0 (right seat), fwd passenger FS 65.0 BL -11.0, aft passengers (3) FS 104.0 BL 0, engine oil
// 12.3 lb at FS 179.0 (MIL-PRF-23699), fuel FS 118.0 (91 gal cell, 206B-3 S/N 3567+) or FS 116.0 (76 gal, S/N 4-3566), Jet A
// 6.8 lb/gal, MGTOW 3200 lb (3350 lb with STC SR09397RC). Weight empty from the aircraft's own weighing record. BHT-206B-FM-1
// (206B JetRanger II): longitudinal CG 106.0 to 114.2 in, aft limit 114.2 up to 2350 lb then straight to 111.4 at 3200 lb (doors on;
// the chart starts at 2000 lb, the text gives 106.0-114.2 at any weight, so the envelope runs down to 1500 lb); lateral 3.0 in left,
// 4.0 in right; front seat minimum 150 lb; baggage 250 lb (structural). Baggage compartment FS 131.0, 250 lb (Michael, 2 Nov 2026).
const WB_TPL={
  // A weighed Bell 206B JetRanger II (the owner's aircraft): its weighing summary / load data sheet (June 2026):
  // empty 834.3 kg, arm 2945.1 mm, lateral +5.8 mm, datum 1401 mm fwd of the front jack pads (= Bell's 55.16 in),
  // MTOW 1451.0 kg; empty-weight configuration "unusable fuel, full oils, 5 seats, nil ballast" (so no engine-oil item).
  // Fuel: its fuel gauge calibration placard, full 360 L; arm 118.0 in (2997.2 mm, the 91 gal cell's), Bell Jet A 0.815 kg/L.
  // Stations and limits from the Bell MM/FM converted to mm/kg (x25.4, /2.20462); FM chart mm values 2692.4 / 2829.6 / 2900.7.
  b206bw:{name:'Bell 206B (weighed)',u:'kg',maxW:1451.0,dens:0.815,ew:834.3,ea:2945.1,el:5.8,minFront:68.0,
    src:"the aircraft's weighing record (June 2026) and fuel gauge placard, BHT-206B-FM-1 and BHT-206A/B-SERIES-MM-2",
    st:[{n:'Pilot (right)',k:'seat',a:1651.0,l:355.6,max:null},{n:'Fwd passenger (left)',k:'seat',a:1651.0,l:-279.4,max:null},{n:'Aft passengers (3)',k:'seat',a:2641.6,l:0,max:null},{n:'Baggage',k:'bag',a:3327.4,l:0,max:113.4},{n:'Fuel',k:'fuel',a:2997.2,l:0,max:360}],
    env:'2692.4,680.4\n2692.4,1451.0\n2829.6,1451.0\n2900.7,1065.9\n2900.7,680.4', lenv:'-76.2,680.4\n-76.2,1451.0\n101.6,1451.0\n101.6,680.4',
    fcal:'E,0\n5,26\n10,50\n15,74\n20,96\n25,110\n30,120\n35,136\n40,157\n45,170\n50,200\n55,213\n60,225\n65,244\n70,260\n75,279\nFULL,360'},
  b206b3:{name:'Bell 206B-3 (91 gal)',u:'lb',maxW:3200,dens:6.8,src:'BHT-206A/B-SERIES-MM-2 ch 8 and BHT-206B-FM-1 sections 1 and 4',env:'106.0,1500\n106.0,3200\n111.4,3200\n114.2,2350\n114.2,1500', lenv:'-3.0,1500\n-3.0,3200\n4.0,3200\n4.0,1500', minFront:150,
    st:[{n:'Pilot (right)',k:'seat',a:65.0,l:14.0,max:null},{n:'Fwd passenger (left)',k:'seat',a:65.0,l:-11.0,max:null},{n:'Aft passengers (3)',k:'seat',a:104.0,l:0,max:null},{n:'Baggage',k:'bag',a:131.0,l:0,max:250},{n:'Engine oil',k:'fixed',a:179.0,l:0,max:12.3},{n:'Fuel (91 gal)',k:'fuel',a:118.0,l:0,max:91}]},
  b206ab76:{name:'Bell 206A/B (76 gal)',u:'lb',maxW:3200,dens:6.8,src:'BHT-206A/B-SERIES-MM-2 ch 8 and BHT-206B-FM-1 sections 1 and 4',env:'106.0,1500\n106.0,3200\n111.4,3200\n114.2,2350\n114.2,1500', lenv:'-3.0,1500\n-3.0,3200\n4.0,3200\n4.0,1500', minFront:150,
    st:[{n:'Pilot (right)',k:'seat',a:65.0,l:14.0,max:null},{n:'Fwd passenger (left)',k:'seat',a:65.0,l:-11.0,max:null},{n:'Aft passengers (3)',k:'seat',a:104.0,l:0,max:null},{n:'Baggage',k:'bag',a:131.0,l:0,max:250},{n:'Engine oil',k:'fixed',a:179.0,l:0,max:12.3},{n:'Fuel (76 gal)',k:'fuel',a:116.0,l:0,max:76}]}};
// a Bell profile made before the Flight Manual limits were added (2 Nov 2026): fill what's still empty, keep what you typed
for(const P of WB.profiles) if(/^BHT-206A\/B-SERIES-MM-2 ch 8$/.test(P.src||'')){ const T=WB_TPL[/76/.test(P.name)?'b206ab76':'b206b3'];
  if(!wbPoly(P.env).length) P.env=T.env; if(!wbPoly(P.lenv).length) P.lenv=T.lenv; if(P.minFront==null) P.minFront=T.minFront; P.src=T.src;
  for(const s of P.st) if(s.k==='bag'&&/baggage/i.test(s.n)&&s.max==null) s.max=250; wbSave(); }
// ... and before the baggage arm was known: FS 131.0 when still empty
for(const P of WB.profiles) if(/^BHT-206/.test(P.src||'')) for(const s of P.st) if(s.k==='bag'&&/baggage/i.test(s.n)&&(s.a==null||!isFinite(s.a))){ s.a=131.0; wbSave(); }
if(WB.profiles.length&&!(WB.added||{}).b206bw){ const p=wbFromTpl('b206bw'); WB.profiles.unshift(p); WB.cur=p.id; WB.added={...(WB.added||{}),b206bw:1}; wbSave(); }   // once (2 Nov 2026)
function wbFromTpl(key){ const T=WB_TPL[key]; if(!T) return wbNew(); const p=wbNew(T.name); Object.assign(p,JSON.parse(JSON.stringify(T)),{id:p.id}); if(T.ew==null) Object.assign(p,{ew:null,ea:null,el:null}); return p; }
function wbCur(){ return WB.profiles.find(p=>p.id===WB.cur)||WB.profiles[0]||null; }
function wbPoly(txt){ return String(txt||'').split(/\n|;/).map(l=>l.trim().split(/[\s,]+/).map(Number)).filter(r=>r.length>=2&&isFinite(r[0])&&isFinite(r[1])).map(r=>[r[0],r[1]]); }
function wbIn(poly,x,y){ if(poly.length<3) return true; let c=false;   // ray casting; on the edge counts as inside (1e-6 slack)
  for(let i=0,j=poly.length-1;i<poly.length;j=i++){ const [xi,yi]=poly[i],[xj,yj]=poly[j];
    if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi)) c=!c;
    const dx=xj-xi, dy=yj-yi, L2=dx*dx+dy*dy; if(L2){ const t=Math.max(0,Math.min(1,((x-xi)*dx+(y-yi)*dy)/L2)), ex=xi+t*dx-x, ey=yi+t*dy-y; if(ex*ex+ey*ey<1e-6) return true; } }
  return c; }
function wbReady(P){ const miss=[]; if(!P) return ['a profile'];
  if(!(P.ew>0)) miss.push('empty weight'); if(P.ea==null||!isFinite(P.ea)) miss.push('empty arm'); if(!(P.maxW>0)) miss.push('max take-off weight');
  if(wbPoly(P.env).length<3) miss.push('CG envelope (3+ corners)'); P.st.forEach(s=>{ if(s.k!=='bag'&&(s.a==null||!isFinite(s.a))) miss.push(`${s.n||'station'} arm`); });   // a bag station without an arm just can't be loaded
  return miss; }
const wbW=(P,s,v)=>s.k==='fuel'? v*(P.dens||WB_U[P.u].dens) : v;   // a station's weight: fuel litres/gallons × density
function wbSum(P,vals){ let w=P.ew, m=P.ew*P.ea, ml=P.ew*(P.el||0);
  P.st.forEach((s,k)=>{ if(s.a==null||!isFinite(s.a)) return; const x= s.k==='fixed'? (+s.max||0) : wbW(P,s,+vals[k]||0); w+=x; m+=x*s.a; ml+=x*(s.l||0); });   // fixed: always carried (e.g. engine oil), weight in its max field
  return {w, a:m/w, l:ml/w}; }
function wbFuelSet(P,vals,f){ const v=vals.slice(); let r=f;   // f fuel units filled into the tanks in listed order
  P.st.forEach((s,k)=>{ if(s.k!=='fuel') return; const c=s.max>0? s.max : Infinity, x=Math.max(0,Math.min(c,r)); v[k]=x; r-=x; }); return v; }
function wbFuelTot(P,vals){ return P.st.reduce((t,s,k)=>t+(s.k==='fuel'?+vals[k]||0:0),0); }
function wbFuelCap(P){ return P.st.reduce((t,s)=>t+(s.k==='fuel'?(s.max>0?s.max:0):0),0); }
function wbBurnScale(P,vals,frac){ return vals.map((v,k)=>P.st[k].k==='fuel'? (+v||0)*frac : v); }   // tanks burn down together (proportionally)
// final reserve fuel, CASA Part 91 MOS 19.02 (Table 19.02(2)), private / aerial work VFR: helicopter 20 min by day, 30 by
// night; aeroplane 30 min by day, 45 by night (piston and turboprop). Night = the departure or arrival is outside first to
// last light at that end. Category from Radio calls (Aeroplane / Helicopter). {min, heli, night, txt}
// Plan check's Reserve min (ls pcRes) overrides it when set
function reserveFuel(dep,arr,t0,t1){ const heli=$('cCat').value==='H', own=ls.get('pcRes',null);
  const dark=(p,t)=>{ try{ return !!(p&&lastLight(p.la,p.lo,t).night); }catch(e){ return false; } }, night=dark(dep,t0)||dark(arr,t1);
  const casa= heli? (night&&!NZ?30:20) : (night?45:30), what=`${heli?'helicopter':'aeroplane'}, VFR ${night?'night':'day'}`;
  if(own!=null&&own>=0) return {min:+own, heli, night, own:true, casa, txt:`${+own} min (your setting${+own<casa?`; below the CAA ${casa} min for ${what}`:''})`};
  return {min:casa, heli, night, casa, txt:`${casa} min (${what}, CAA rule 91.305)`}; }
// Plan check's departure time (local HH:MM, today or tomorrow if more than an hour past), else now. Without an argument:
// the one last used in Plan check, if within 12 h
/* ---------- wind on the plan ----------
   Plan check's speed is TAS once a wind is chosen (rcnz_pcWsrc): 'set' = one wind for the route, typed in (rcnz_pcWind {dir °T
   from, kt}), as read off the grid point wind and temperature chart; 'taf' = for each leg the surface wind forecast by the
   nearest aerodrome TAF in the loaded NAIPS briefing (within 40 NM of the leg's middle) at the time you'd be on it. The
   NAIPS text briefing has no winds aloft (the GPWT is a chart), so a TAF wind is the surface wind, not the wind at altitude. */
// wind triangle: track °T, TAS, wind from dir °T at kt -> {gs, hdg °T, wca}; gs null when that wind can't be held on the track
function windTri(trk,tas,dir,kt){ const a=(dir-trk)*R, x=kt*Math.sin(a)/tas; if(!(Math.abs(x)<1)) return {gs:null,hdg:trk,wca:0};
  const wca=Math.asin(x), gs=tas*Math.cos(wca)-kt*Math.cos(a); return {gs:gs>5?gs:null, wca:wca/R, hdg:((trk+wca/R)%360+360)%360}; }
function tafWindNear(la,lo,t){ if(!NTN||!NTN.met) return null; let best=null;
  for(const [icao,M] of Object.entries(NTN.met)){ if(!M||!M.taf) continue; const a=DATA.ap.find(x=>x.i===icao); if(!a||Math.abs(a.la-la)>0.8) continue;
    const d=distBrg(la,lo,a.la,a.lo)[0]; if(d>40||(best&&d>=best.d)) continue;
    let D; try{ D=tafDecode(M.taf.raw,M.taf.t); }catch(e){ continue; } if(!D||D.nil||D.cnl||(D.from&&t<D.from-3600e3)||(D.to&&t>D.to)) continue;
    const c=tafAt(D,t).s; if(c.spd==null) continue; best={d, dir:c.vrb? 0 : c.dir, kt:c.vrb? 0 : c.spd, gust:c.gust||null, vrb:!!c.vrb, src:'TAF '+icao, icao}; }
  return best; }
const pcWind=()=>{ const src=ls.get('pcWsrc','none'), w=ls.get('pcWind',null); return src==='set'&&w&&w.kt>0&&w.dir!=null? {src:'set',dir:w.dir,kt:w.kt} : src==='taf'? {src:'taf'} : null; };
// the plan's legs at this TAS with the chosen wind -> {legs:[{L, trk, w, gs, hdg, wca, t0, ms, bad}], T (ms), tAt(D) ms, wind: on?}
function planLegs(tas,dep=Date.now()){ const P_=FP.pts, W=pcWind(), legs=[]; let t=0, D=0;
  for(let k=1;k<P_.length;k++){ const a=P_[k-1], b=P_[k], [L,trk]=distBrg(a.la,a.lo,b.la,b.lo);
    const w= !W? null : W.src==='set'? {dir:W.dir,kt:W.kt,src:'entered'} : tafWindNear((a.la+b.la)/2,(a.lo+b.lo)/2,dep+t);
    const tri= w&&w.kt>0? windTri(trk,tas,w.dir,w.kt) : {gs:tas,hdg:trk,wca:0}, bad=tri.gs==null, gs=bad? Math.max(5,tas*0.1) : tri.gs, ms=L/gs*3600e3;
    legs.push({k,L,D0:D,trk,w,gs,hdg:tri.hdg,wca:tri.wca,t0:t,ms,bad}); t+=ms; D+=L; }
  const tAt=d=>{ for(const l of legs) if(d<=l.D0+l.L+1e-9) return l.t0+(l.L>0? (d-l.D0)/l.L*l.ms : 0); return t; };
  return {legs,T:t,D,tAt,wind:!!W,src:W&&W.src}; }
function pcWindUI(){ const src=$('pcWsrc').value; $('pcWdirL').hidden=$('pcWktL').hidden= src!=='set'; $('pcGsLbl').textContent= src==='none'? 'GS kt' : 'TAS kt'; }
function pcDepMs(tv){ if(tv===undefined){ const o=ls.get('pcDep',null); tv= o&&o.v&&Date.now()-o.t<12*3600e3? o.v : ''; } if(!/^\d\d:\d\d$/.test(tv||'')) return Date.now(); const d=new Date(); d.setHours(+tv.slice(0,2),+tv.slice(3),0,0); if(d.getTime()<Date.now()-3600e3) d.setDate(d.getDate()+1); return d.getTime(); }
function wbPlanFuel(P){   // the loaded plan: time at Plan check's GS, fuel at its burn (L/h; USG/h for lb profiles)
  const burnL=+ls.get('pcBurn',0)||0, gs=+ls.get('pcGs',90)||90; if(!FP||FP.pts.length<2||!burnL) return null;
  let D=0; for(let k=1;k<FP.pts.length;k++) D+=distBrg(FP.pts[k-1].la,FP.pts[k-1].lo,FP.pts[k].la,FP.pts[k].lo)[0];
  const t0=pcDepMs(), PLg=planLegs(gs,t0), burn=P.u==='lb'? burnL/3.785 : burnL;
  // with refuel stops the fuel you carry only has to cover the longest sector (30 Nov 2026)
  let cur=0, mx=0, nS=1; PLg.legs.forEach((l,i)=>{ cur+=l.ms||0; if(fpRefuel(i+1)){ mx=Math.max(mx,cur); cur=0; nS++; } }); mx=Math.max(mx,cur);
  const h=mx/3600e3, rs=reserveFuel(FP.pts[0],FP.pts[FP.pts.length-1],t0,t0+PLg.T);
  return {D, h, burn, res:rs.min, resTxt:rs.txt, trip:h*burn, need:(h+rs.min/60)*burn, sectors:nS}; }
// check one loading: take-off, landing, zero fuel, and the burn line between them
const WBPC=new Map(), wbPolyC=t=>{ t=String(t||''); let v=WBPC.get(t); if(!v){ if(WBPC.size>50) WBPC.clear(); v=wbPoly(t); WBPC.set(t,v); } return v; };
let WBPF=null; function wbPlanFuelC(P){ const k=P.id+'|'+(FP?(FP.rev||0)+':'+FP.pts.length+':'+FP.i:'-')+'|'+ls.get('pcGs',0)+'|'+ls.get('pcBurn',0)+'|'+ls.get('pcRes',null)+'|'+JSON.stringify(ls.get('pcWind',null));
  if(WBPF&&WBPF.k===k&&Date.now()-WBPF.t<2000) return WBPF.v; WBPF={k, t:Date.now(), v:wbPlanFuel(P)}; return WBPF.v; }
/* o.fast: only ok is wanted (the fuel and fix searches run this hundreds of times): no messages are written (number formatting was
   most of the 1.6 s it took to open W&B on a phone, 26 Nov 2026, Michael: "clicking weight and balance causes a long pause") */
function wbCheck(P,vals,o={}){ const fast=!!o.fast, env=wbPolyC(P.env), lenv=wbPolyC(P.lenv), pf=wbPlanFuelC(P), F=wbFuelTot(P,vals), why=[], no=f=>{ why.push(fast? 1 : f()); };
  const to=wbSum(P,vals), zf=wbSum(P,wbBurnScale(P,vals,0));
  const ldF= pf&&F>0? Math.max(0,F-pf.trip) : null, ld= ldF!=null? wbSum(P,wbBurnScale(P,vals,ldF/F)) : null;
  const okP=p=>wbIn(env,p.a,p.w)&&(lenv.length<3||wbIn(lenv,p.l,p.w));
  if(to.w>P.maxW+1e-6) no(()=>`take-off weight ${wbFmtW(P,to.w)} is over the maximum ${wbFmtW(P,P.maxW)}`);
  for(const [nm,p] of [['take-off',to],['landing',ld],['zero fuel',zf]]){ if(!p) continue;
    if(!wbIn(env,p.a,p.w)) no(()=>`${nm} CG ${wbFmtA(P,p.a)} at ${wbFmtW(P,p.w)} is outside the envelope`);
    else if(lenv.length>=3&&!wbIn(lenv,p.l,p.w)) no(()=>`${nm} lateral CG ${wbFmtA(P,p.l)} is outside the lateral limits`); }
  if(F>0&&!why.length) for(let i=1;i<20;i++){ const p=wbSum(P,wbBurnScale(P,vals,i/20)); if(!okP(p)){ no(()=>`the CG leaves the envelope as fuel burns (at ${Math.round(F*i/20)} ${WB_U[P.u].f} left)`); break; } }
  if(P.minFront>0&&!o.noFront){ const sts=P.st.map((s,k)=>({s,k})).filter(x=>x.s.k==='seat'), a0=sts.length?Math.min(...sts.map(x=>x.s.a)):null, fr=sts.filter(x=>x.s.a===a0).reduce((t,x)=>t+(+vals[x.k]||0),0);   // the front row: seats at the most forward arm
    if(sts.length&&fr<P.minFront) no(()=>`front seats ${Math.round(fr)} ${WB_U[P.u].w}: the minimum is ${P.minFront} ${WB_U[P.u].w}`); }
  P.st.forEach((s,k)=>{ if(s.k==='fixed') return; const v=+vals[k]||0; if(s.max>0&&v>s.max+1e-6) no(()=>`${s.n}: ${v} is over its ${s.k==='fuel'?'capacity':'limit'} ${s.max} ${s.k==='fuel'?WB_U[P.u].f:WB_U[P.u].w}`); });
  return {ok:!why.length, why, to, ld, zf, ldF, F, pf}; }
const wbFmtW=(P,w)=>Math.round(w).toLocaleString('en-AU')+' '+WB_U[P.u].w;
const wbFmtA=(P,a)=>(WB_U[P.u].ad?a.toFixed(1):Math.round(a).toLocaleString('en-AU'))+' '+WB_U[P.u].a;
// the most fuel you can carry with these people and bags: every point and the burn line inside the limits
function wbMaxFuel(P,vals){ const cap=wbFuelCap(P), step=P.u==='lb'?0.5:1; if(!cap) return null;
  for(let f=cap;f>=0;f-=step){ const v=wbFuelSet(P,vals,f), r=wbCheck(P,v,{noFront:1,fast:1}); if(r.ok) return f; } return -1; }
// smallest changes that make the loading fit: less fuel, move / leave out bags, swap passengers, add weight on the other side;
// if one change isn't enough, the same with only the plan's fuel (+ final reserve, reserveFuel); last, how much to offload
function wbFixes(P,vals){ const out=[], U=WB_U[P.u], F=wbFuelTot(P,vals), pf=wbPlanFuel(P), stepW=P.u==='lb'?2:1;
  { const sts=P.st.map((s,k)=>({s,k})).filter(x=>x.s.k==='seat'), a0=sts.length?Math.min(...sts.map(x=>x.s.a)):null, fr=sts.filter(x=>x.s.a===a0).reduce((t,x)=>t+(+vals[x.k]||0),0);
    if(P.minFront>0&&sts.length&&fr<P.minFront) out.push({cost:-1, planOk:true, txt:`Front seats need ${Math.ceil(P.minFront-fr)} ${U.w} more (minimum ${P.minFront} ${U.w}): a front passenger, or ballast as the Flight Manual allows`});
    if(wbCheck(P,vals,{noFront:1,fast:1}).ok) return out; }   // only the front-seat minimum is short
  const mf=wbMaxFuel(P,vals);
  if(mf!=null&&mf>=0&&F>mf){ const less=F-mf; out.push({cost:less*(P.dens||U.dens), planOk:!pf||mf>=pf.need, txt:`Carry ${Math.ceil(less)} ${U.f} less fuel (at most ${Math.floor(mf)} ${U.f})`+(pf? (mf>=pf.need? `: still enough for the plan plus ${pf.res} min reserve (${Math.ceil(pf.need)} ${U.f})` : ` <span class="w">: not enough for the plan plus ${pf.res} min reserve (${Math.ceil(pf.need)} ${U.f})</span>`) : '')}); }
  const ix=P.st.map((s,k)=>({s,k})), bags=ix.filter(x=>x.s.k==='bag'), seats=ix.filter(x=>x.s.k==='seat'), pax=seats.filter(x=>!/pilot|^p1\b/i.test(x.s.n));
  const single=(v,pre)=>{ const r=[];
    for(const A of bags){ const have=+v[A.k]||0; if(!have) continue;
      for(const B of bags){ if(A===B) continue; const room=B.s.max>0? B.s.max-(+v[B.k]||0) : Infinity;
        for(let m=stepW;m<=Math.min(have,room);m+=stepW){ const w=v.slice(); w[A.k]=have-m; w[B.k]=(+w[B.k]||0)+m; if(wbCheck(P,w,{noFront:1,fast:1}).ok){ r.push({cost:m*0.5, txt:pre+`move ${m} ${U.w} of bags from ${esc(A.s.n)} to ${esc(B.s.n)}`}); break; } } }
      for(let m=stepW;m<=have;m+=stepW){ const w=v.slice(); w[A.k]=have-m; if(wbCheck(P,w,{noFront:1,fast:1}).ok){ r.push({cost:m, txt:pre+`leave ${m} ${U.w} of bags out of ${esc(A.s.n)}`}); break; } } }
    for(let i=0;i<pax.length;i++) for(let j=i+1;j<pax.length;j++){ const a=pax[i], b=pax[j], va=+v[a.k]||0, vb=+v[b.k]||0; if(va===vb) continue;   // passengers only: the pilot stays in the pilot's seat
      if(a.s.max>0&&vb>a.s.max||b.s.max>0&&va>b.s.max) continue; const w=v.slice(); w[a.k]=vb; w[b.k]=va; if(wbCheck(P,w,{noFront:1,fast:1}).ok) r.push({cost:0.1, txt:pre+`swap ${esc(a.s.n)} (${va} ${U.w}) and ${esc(b.s.n)} (${vb} ${U.w})`}); }
    for(const A of [...pax,...bags]){ const room=A.s.max>0? A.s.max-(+v[A.k]||0) : 100; if(room<=0) continue;   // weight on the other side (a passenger, bags, or ballast as the POH allows)
      for(let m=stepW;m<=room;m+=stepW){ const w=v.slice(); w[A.k]=(+w[A.k]||0)+m; if(wbCheck(P,w,{noFront:1,fast:1}).ok){ r.push({cost:m*1.5, txt:pre+`add ${m} ${U.w} in ${esc(A.s.n)} (passenger, bags or ballast as the POH allows)`}); break; } } }
    return r; };
  const cap=t=>t.charAt(0).toUpperCase()+t.slice(1);
  out.push(...single(vals,'').map(f=>({...f,planOk:true,txt:cap(f.txt)})));
  if(!out.some(f=>f.planOk)&&pf&&F>pf.need){ const v=wbFuelSet(P,vals,pf.need);   // only the fuel the plan needs, then one more change
    if(wbCheck(P,v,{noFront:1,fast:1}).ok) out.push({cost:0,txt:`Carry only the plan fuel plus ${pf.res} min reserve, ${Math.ceil(pf.need)} ${U.f}`});
    else out.push(...single(v,`Carry ${Math.ceil(pf.need)} ${U.f} (plan + ${pf.res} min) and `).map(f=>({...f,planOk:true,cost:f.cost+1000}))); }
  if(!out.some(f=>f.planOk)){ const v= pf&&F>pf.need? wbFuelSet(P,vals,pf.need) : vals, r=wbSum(P,v), over=r.w-P.maxW;
    out.push({cost:9e9, txt: over>0? `<span class="w">Too heavy by ${Math.ceil(over)} ${U.w}${v!==vals?` even with only the plan fuel (${Math.ceil(pf.need)} ${U.f})`:''}: offload people or bags</span>` : `<span class="w">The CG is outside the envelope with this load: rearrange or offload people or bags</span>`}); }
  return out.sort((x,y)=>(y.planOk?1:0)-(x.planOk?1:0)||x.cost-y.cost).slice(0,4); }
// how much more a station can take with everything else as loaded: every point and the burn line inside the limits
// (fuel in L/USG). Adding weight at one station moves the CG along a straight line, so the allowed amounts are one range: bisect.
function wbRoom(P,vals,k){ const s=P.st[k], ok=v=>wbCheck(P,v,{noFront:1,fast:1}).ok; if(!ok(vals)) return null;
  const cur=+vals[k]||0, per=s.k==='fuel'? (P.dens||WB_U[P.u].dens) : 1, tw=wbSum(P,vals).w;
  let hi=Math.max(0,(P.maxW-tw)/per); if(s.max>0) hi=Math.min(hi,s.max-cur); if(hi<=0) return 0;
  const at=m=>{ const v=vals.slice(); v[k]=cur+m; return v; };
  if(ok(at(hi))) return hi; let lo=0; for(let i=0;i<24;i++){ const mid=(lo+hi)/2; if(ok(at(mid))) lo=mid; else hi=mid; } return lo; }
// the loading path for the plot: empty weight (+ fixed items), then each loaded station in turn, ending at take-off
function wbPath(P,vals){ let w=P.ew, m=P.ew*P.ea, ml=P.ew*(P.el||0); const out=[];
  P.st.forEach(s=>{ if(s.k==='fixed'&&s.a!=null){ const x=+s.max||0; w+=x; m+=x*s.a; ml+=x*(s.l||0); } });
  out.push({n:'Empty',w,a:m/w,l:ml/w});
  P.st.forEach((s,k)=>{ if(s.k==='fixed'||s.a==null) return; const x=wbW(P,s,+vals[k]||0); if(!x) return; w+=x; m+=x*s.a; ml+=x*(s.l||0); out.push({n:s.n.replace(/\s*\(.*\)$/,''),w,a:m/w,l:ml/w}); });
  return out; }
function wbDraw(cv,P,r,lat){ const g=cv.getContext('2d'), dpr=devicePixelRatio||1, W=cv.clientWidth, H=cv.clientHeight; cv.width=W*dpr; cv.height=H*dpr; g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  const env=wbPoly(lat?P.lenv:P.env), pts=[r.to,r.ld,r.zf,...(r.path||[])].filter(Boolean), X=p=>lat?p.l:p.a; if(env.length<3) return;
  let x0=Math.min(...env.map(e=>e[0]),...pts.map(X)), x1=Math.max(...env.map(e=>e[0]),...pts.map(X)), y0=Math.min(...env.map(e=>e[1]),...pts.map(p=>p.w)), y1=Math.max(...env.map(e=>e[1]),...pts.map(p=>p.w),P.maxW||0);
  const px=(x1-x0)*0.08||1, py=(y1-y0)*0.08||1; x0-=px; x1+=px; y0-=py; y1+=py;
  const L=46,R=10,T=18,B=26, x=v=>L+(v-x0)/(x1-x0)*(W-L-R), y=v=>H-B-(v-y0)/(y1-y0)*(H-T-B), C={ink:cssv('--ink'),dim:cssv('--dim'),ok:cssv('--ok'),w:cssv('--warn'),wp:cssv('--wp'),rule:cssv('--rule')};
  g.font='10px '+cssv('--f-mono'); g.fillStyle=C.dim; g.strokeStyle=C.rule; g.lineWidth=1;
  const nice=r=>{ const e=10**Math.floor(Math.log10(r/4)), f=r/4/e; return (f<1.5?1:f<3.5?2:f<7.5?5:10)*e; }, sy=nice(y1-y0), sx=nice(x1-x0);   // round tick steps
  for(let vy=Math.ceil(y0/sy)*sy;vy<=y1;vy+=sy){ g.beginPath(); g.moveTo(L,y(vy)); g.lineTo(W-R,y(vy)); g.stroke(); g.textAlign='right'; g.fillText(Math.round(vy),L-4,y(vy)+3); }
  for(let vx=Math.ceil(x0/sx)*sx;vx<=x1;vx+=sx){ g.textAlign='center'; g.fillText(sx<1?vx.toFixed(1):Math.round(vx),x(vx),H-B+13); }
  g.textAlign='left'; g.fillText((lat?'lateral arm ':'arm ')+WB_U[P.u].a,L,H-2); g.fillText(WB_U[P.u].w,4,11);
  g.beginPath(); env.forEach((e,k)=>k?g.lineTo(x(e[0]),y(e[1])):g.moveTo(x(e[0]),y(e[1]))); g.closePath(); g.fillStyle=C.ok+'22'; g.fill(); g.strokeStyle=C.ok; g.lineWidth=2; g.stroke();
  if(!lat&&P.maxW){ g.setLineDash([4,3]); g.strokeStyle=C.w; g.lineWidth=1; g.beginPath(); g.moveTo(L,y(P.maxW)); g.lineTo(W-R,y(P.maxW)); g.stroke(); g.setLineDash([]); }
  if(r.path&&r.path.length>1){ const pal=[cssv('--freq')||'#0a7',cssv('--accent')||'#c60',cssv('--wp')||'#739',cssv('--ok')||'#2a6','#3a7bd5','#b5651d'];   // loading path: one coloured step per station
    g.lineWidth=2.5; g.font='600 10px '+cssv('--f-label'); const lab=[r.to,r.ld,r.zf].filter(Boolean).map(q=>[x(X(q))+8,y(q.w)+4]);   // keep clear of the TO / LDG / ZF labels
    for(let i=1;i<r.path.length;i++){ const a=r.path[i-1], b_=r.path[i], col=pal[(i-1)%pal.length]; g.strokeStyle=col; g.beginPath(); g.moveTo(x(X(a)),y(a.w)); g.lineTo(x(X(b_)),y(b_.w)); g.stroke();
      g.fillStyle=col; g.beginPath(); g.arc(x(X(b_)),y(b_.w),3,0,7); g.fill();
      if(lat) continue;   // the lateral chart: colours only, the labels are on the main chart
      const tw=g.measureText(b_.n).width; let lx=(x(X(a))+x(X(b_)))/2+6, ly=(y(a.w)+y(b_.w))/2+3; if(lx+tw>W-R) lx=W-R-tw;
      while(lab.some(q=>Math.abs(q[1]-ly)<11&&lx<q[0]+60&&q[0]<lx+tw+4)) ly+=11; lab.push([lx,ly]); g.textAlign='left'; g.fillText(b_.n,lx,ly); }
    const e=r.path[0], ew_=g.measureText('Empty').width; g.fillStyle=C.dim; g.beginPath(); g.arc(x(X(e)),y(e.w),4,0,7); g.fill(); if(!lat) g.fillText('Empty',Math.min(x(X(e))+6,W-R-ew_),y(e.w)+14); }
  g.strokeStyle=C.ink; g.lineWidth=1.5; g.setLineDash([3,3]); g.beginPath(); g.moveTo(x(X(r.to)),y(r.to.w)); g.lineTo(x(X(r.zf)),y(r.zf.w)); g.stroke(); g.setLineDash([]);
  const used=[]; for(const [p,lb] of [[r.to,'TO'],[r.ld,'LDG'],[r.zf,'ZF']]){ if(!p) continue; const ok=wbIn(env,X(p),p.w)&&(lat||p.w<=P.maxW+1e-6), px_=x(X(p)), py_=y(p.w); g.fillStyle=ok?C.wp:C.w; g.beginPath(); g.arc(px_,py_,5,0,7); g.fill();
    g.fillStyle=C.ink; g.font='600 10px '+cssv('--f-label'); let lx=px_+8, ly=py_+4; const wTxt=g.measureText(lb).width; if(lx+wTxt>W-R) lx=px_-8-wTxt;
    while(used.some(u=>Math.abs(u[0]-lx)<wTxt+4&&Math.abs(u[1]-ly)<11)) ly+=11; used.push([lx,ly]); g.textAlign='left'; g.fillText(lb,lx,ly); } }
function wbRender(){ const P=wbCur(), box=$('wbOut'); $('wbProfSel').innerHTML=WB.profiles.map(p=>`<option value="${p.id}"${p===P?' selected':''}>${esc(p.name)}</option>`).join('');
  $('wbDel').disabled=!P; $('wbCopy').disabled=!P;
  if(!P){ $('wbEd').innerHTML=''; $('wbLoad').innerHTML=''; box.innerHTML='<div class="vnote">Add your aircraft: New profile.</div>'; return; }
  const U=WB_U[P.u], vals=(WB.load[P.id]||[]).slice(0,P.st.length);
  // profile editor
  const num=(f,v,ph,st='any')=>`<input data-f="${f}" type="number" inputmode="decimal" step="${st}" value="${v==null?'':v}" placeholder="${ph||''}">`;
  if(!$('wbEd').contains(document.activeElement)) $('wbEd').innerHTML=`<div class="pc-in"><label>Name <input data-f="name" value="${esc(P.name)}" style="width:160px"></label><label>Units <select data-f="u"><option value="kg"${P.u==='kg'?' selected':''}>kg · mm · L</option><option value="lb"${P.u==='lb'?' selected':''}>lb · in · USG</option></select></label><label>Fuel ${U.w}/${U.f} ${num('dens',P.dens,U.dens)}</label></div>
   ${P.src?`<div class="vnote">Started from ${esc(P.src)}: check every value against your aircraft's weighing record and Flight Manual.</div>`:''}<div class="pc-in"><label>Empty weight ${U.w} ${num('ew',P.ew,'weighing report')}</label><label>Empty arm ${U.a} ${num('ea',P.ea,'')}</label><label>Empty lateral ${U.a} ${num('el',P.el,'0')}</label><label>Max take-off ${U.w} ${num('maxW',P.maxW,'POH')}</label><label>Front seats min ${U.w} ${num('minFront',P.minFront,'none')}</label></div>
   <div class="wb-stw"><table class="pc-t wb-st"><tbody><tr><td class="k">Station</td><td class="k">Kind</td><td class="k">Arm ${U.a}</td><td class="k">Lateral</td><td class="k">Max ${U.w} · tank ${U.f} · fixed ${U.w}</td><td></td></tr>${P.st.map((s,k)=>`<tr data-k="${k}"><td><input data-s="n" value="${esc(s.n)}"></td><td><select data-s="k"><option value="seat"${s.k==='seat'?' selected':''}>seat</option><option value="bag"${s.k==='bag'?' selected':''}>baggage</option><option value="fuel"${s.k==='fuel'?' selected':''}>fuel tank</option><option value="fixed"${s.k==='fixed'?' selected':''}>fixed (always on)</option></select></td><td><input data-s="a" type="number" inputmode="decimal" step="any" value="${s.a==null?'':s.a}"></td><td><input data-s="l" type="number" inputmode="decimal" step="any" value="${s.l==null?'':s.l}" placeholder="0"></td><td><input data-s="max" type="number" inputmode="decimal" step="any" value="${s.max==null?'':s.max}"></td><td><button class="btn" data-s="del" aria-label="Remove ${esc(s.n)}">✕</button></td></tr>`).join('')}</tbody></table></div>
   <div class="ctl"><button class="btn" id="wbAddSt">Add station</button></div>
   <label class="wb-ta">CG envelope: one corner per line, "arm, weight", in order around the shape (POH)<textarea data-f="env" rows="5" spellcheck="false" placeholder="e.g.\n2340, 680\n2340, 1000\n2480, 1135\n2550, 1135\n2550, 680">${esc(P.env||'')}</textarea></label>
   <label class="wb-ta">Fuel gauge calibration (optional): "indicated, litres" per line, from the placard<textarea data-f="fcal" rows="3" spellcheck="false" placeholder="e.g.\nE, 0\n10, 50\nFULL, 360">${esc(P.fcal||'')}</textarea></label>
   <label class="wb-ta">Lateral CG limits (optional): "lateral arm, weight" per line<textarea data-f="lenv" rows="3" spellcheck="false" placeholder="e.g.\n-76, 680\n-76, 1135\n76, 1135\n76, 680">${esc(P.lenv||'')}</textarea></label>
   <label class="wb-ta">Hover ceiling IGE (optional, from your flight manual's hover chart): "density altitude ft, max weight ${U.w}" per line<textarea data-f="hige" rows="3" spellcheck="false" placeholder="density altitude, max weight">${esc(P.hige||'')}</textarea></label>
   <label class="wb-ta">Hover ceiling OGE (optional, from your flight manual's hover chart): "density altitude ft, max weight ${U.w}" per line<textarea data-f="hoge" rows="3" spellcheck="false" placeholder="density altitude, max weight">${esc(P.hoge||'')}</textarea></label>
   <div class="vnote">The hover ceilings feed the Pre-flight brief's hover performance check. Nothing is built in: copy the points off the flight manual charts (at the configuration you fly). The app interpolates between your points and doesn't extrapolate.</div>`;
  // load sheet
  const miss=wbReady(P);
  // load sheet: one row per station (weight box, arm, moment, how much more fits); the boxes are built once, the numbers update in place
  const EU=wbEU(P), cal=wbCal(P); $('wbEuW').value=EU.w; $('wbEuF').value=EU.f; $('wbEuF').querySelector('[value=gauge]').hidden=!cal.length; if(EU.f==='gauge'&&!cal.length) $('wbEuF').value='L';
  if(!$('wbLoad').contains(document.activeElement)) $('wbLoad').innerHTML= miss.length? '' : `<table class="pc-t wb-ls"><tbody><tr><td class="k">Station</td><td class="k">Load</td><td class="k">Arm</td><td class="k">Moment</td><td class="k">Can add</td></tr>
    <tr class="wb-e"><td>Empty weight</td><td class="m">${wbFmtW(P,P.ew)}</td><td class="m">${wbFmtA(P,P.ea)}</td><td class="m" data-c="em"></td><td></td></tr>
    ${P.st.map((s,k)=>s.k==='fixed'?`<tr class="wb-e"><td>${esc(s.n)}</td><td class="m">${wbFmtW(P,+s.max||0)}</td><td class="m">${s.a==null?'—':wbFmtA(P,s.a)}</td><td class="m" data-c="m${k}"></td><td class="m">fixed</td></tr>`
      :`<tr><td>${esc(s.n)}${s.max>0?`<br><small>max ${Math.round(wbToE(P,s,s.max))} ${s.k==='fuel'?(EU.f==='gauge'?'L':EU.f):EU.w}</small>`:''}</td><td><span class="wb-in">${s.k==='fuel'&&EU.f==='gauge'&&cal.length? (()=>{ const cur=vals[k]==null?null:wbToE(P,s,vals[k]); let best=null; for(const c of cal) if(cur!=null&&(best==null||Math.abs(c.L-cur)<Math.abs(best.L-cur))) best=c;
        return `<select data-v="${k}" class="wb-gauge"><option value="">—</option>${cal.map(c=>`<option value="${c.L}"${best===c?' selected':''}>${esc(c.ind)} · ${c.L} L</option>`).join('')}</select>`; })() : `<input data-v="${k}" type="number" inputmode="decimal" step="any" min="0" value="${vals[k]==null||s.a==null?'':wbR1(wbToE(P,s,vals[k]))}" placeholder="${s.a==null?'set its arm':'0'}"${s.a==null?' disabled title="Set this station\'s arm in the Aircraft profile first"':''}>`}<small>${s.k==='fuel'?(EU.f==='gauge'&&cal.length?'':EU.f==='gauge'?'L':EU.f):EU.w}</small></span></td><td class="m">${s.a==null?'—':wbFmtA(P,s.a)}</td><td class="m" data-c="m${k}"></td><td class="m" data-c="r${k}"></td></tr>`).join('')}
    <tr class="wb-tot"><td><b>Take-off</b></td><td class="m" data-c="tw"></td><td class="m" data-c="ta"></td><td class="m" data-c="tm"></td><td></td></tr></tbody></table>`;
  if(miss.length){ box.innerHTML=`<div class="vnote">To work out weight and balance, fill in: <b>${miss.map(esc).join(', ')}</b> (Aircraft profile, above). Use the numbers from your POH and the aircraft's current weighing report.</div>`; $('wbProf').open=true; return; }
  const r=wbCheck(P,vals), lenv=wbPoly(P.lenv).length>=3, mf=wbMaxFuel(P,vals), pf=r.pf;
  { const mom=v=>Math.round(v).toLocaleString('en-AU'), set=(c,t)=>{ const e=$('wbLoad').querySelector(`[data-c="${c}"]`); if(e) e.innerHTML=t; };
    set('em',mom(P.ew*P.ea));
    P.st.forEach((s,k)=>{ if(s.a==null) return; const w= s.k==='fixed'? (+s.max||0) : wbW(P,s,+vals[k]||0); set('m'+k, w?mom(w*s.a):'—');
      if(s.k!=='fixed'){ const rm=wbRoom(P,vals,k); set('r'+k, rm==null? '<span class="w">—</span>' : rm<=0? '<span class="w">0</span>' : (s.k==='fuel'? Math.floor(wbToE(P,s,rm))+' '+(EU.f==='gauge'?'L':EU.f) : Math.floor(wbToE(P,s,rm))+' '+EU.w)); } });
    set('tw',wbFmtW(P,r.to.w)+(EU.w!==U.w?`<br><small>${Math.round(wbToE(P,{k:'seat'},r.to.w)).toLocaleString('en-AU')} ${EU.w}</small>`:'')); set('ta',wbFmtA(P,r.to.a)); set('tm',mom(r.to.w*r.to.a)); }
  r.path=wbPath(P,vals);
  let h=`<div class="wb-res ${r.ok?'ok':'bad'}"><b>${r.ok?'Within limits':'Out of limits'}</b>${r.ok?'':' · '+r.why.map(esc).join(' · ')}</div>`;
  h+=`<table class="pc-t"><tbody><tr><td class="k"></td><td class="k">Weight</td><td class="k">CG</td>${lenv?'<td class="k">Lateral</td>':''}<td class="k">Fuel</td></tr>`+
    [['Take-off',r.to,r.F],['Landing',r.ld,r.ldF],['Zero fuel',r.zf,0]].filter(x=>x[1]).map(([n,p,f])=>`<tr><td class="k">${n}</td><td class="m">${wbFmtW(P,p.w)}</td><td class="m">${wbFmtA(P,p.a)}</td>${lenv?`<td class="m">${wbFmtA(P,p.l)}</td>`:''}<td class="m">${f==null?'—':Math.round(f)+' '+U.f}</td></tr>`).join('')+'</tbody></table>';
  h+='<canvas class="wb-cv" id="wbCv"></canvas>'+(lenv?'<canvas class="wb-cv lat" id="wbCvL"></canvas>':'');
  h+='<div class="pc-sec">Suggestions</div><ul class="wb-sug">';
  const cap=wbFuelCap(P);
  if(mf!=null) h+= mf<0? `<li class="w">No fuel load fits with these people and bags: see the fixes below.</li>` : `<li>Most fuel you can carry: <b>${Math.floor(mf)} ${U.f}</b>${cap&&mf>=cap?' (full tanks)':''} (${wbFmtW(P,mf*(P.dens||U.dens))})${pf&&pf.burn?`, about <b>${hmm(Math.max(0,mf/pf.burn)*3600e3)}</b> at ${Math.round(pf.burn*10)/10} ${U.f}/h`:''}.</li>`;
  else h+='<li>Add a fuel tank station with its capacity to see the most fuel you can carry.</li>';
  if(pf){ const enough=r.F>=pf.need-1e-6; h+=`<li>Flight plan: ${pf.D<10?pf.D.toFixed(1):Math.round(pf.D)} NM, ${hmm(pf.h*3600e3)} at ${ls.get('pcGs',90)} kt: trip <b>${Math.ceil(pf.trip)} ${U.f}</b>, with ${esc(pf.resTxt)} reserve <b>${Math.ceil(pf.need)} ${U.f}</b>. ${enough?`On board ${Math.round(r.F)} ${U.f}: enough.`:`<span class="w">On board ${Math.round(r.F)} ${U.f}: ${Math.ceil(pf.need-r.F)} ${U.f} short</span>${mf!=null&&mf>=pf.need?` (up to ${Math.floor(mf)} ${U.f} fits)`:mf!=null&&mf>=0?' <span class="w">and the plan fuel doesn\'t fit with this load</span>':''}.`}</li>`; }
  else h+=`<li>${FP&&FP.pts.length>1?'Set the burn rate in Plan check':'Load a flight plan and set the burn rate in Plan check'} to see the fuel for the flight and the landing CG.</li>`;
  if(!r.ok){ const fx=wbFixes(P,vals); h+= fx.length? fx.map(f=>`<li class="fix">${f.txt}</li>`).join('') : '<li class="w">No single change found: reduce the load or check the profile.</li>'; }
  h+='</ul><div class="vnote">From the profile you entered: check it against the POH and the current weighing report. Fuel burns from all tanks together; the CG is checked all the way from take-off to zero fuel.</div>';
  box.innerHTML=h; requestAnimationFrame(()=>{ const c=$('wbCv'); if(c) wbDraw(c,P,r,false); const cl=$('wbCvL'); if(cl) wbDraw(cl,P,r,true); }); }
function wbSummary(){ const P=wbCur(); if(!P||wbReady(P).length) return null; const r=wbCheck(P,WB.load[P.id]||[]); return {P,r}; }
// events
$('fpWb').onclick=()=>{ if(!WB.profiles.length){ const p=wbFromTpl('b206bw'); WB.profiles.push(p); WB.cur=p.id; wbSave(); }
  wbRender(); const d=$('wbDlg'); if(d.showModal) d.showModal(); else d.setAttribute('open',''); };
$('wbClose').onclick=()=>$('wbDlg').close();
$('wbProfSel').onchange=()=>{ WB.cur=$('wbProfSel').value; wbSave(); $('wbEd').innerHTML=''; $('wbLoad').innerHTML=''; wbRender(); };
$('wbNewP').onclick=()=>{ const t=$('wbTpl').value, p= t? wbFromTpl(t) : wbNew('Aircraft '+(WB.profiles.length+1)); WB.profiles.push(p); WB.cur=p.id; wbSave(); $('wbEd').innerHTML=''; $('wbLoad').innerHTML=''; $('wbProf').open=true; wbRender(); };
$('wbCopy').onclick=()=>{ const P=wbCur(); if(!P) return; const p=JSON.parse(JSON.stringify(P)); p.id='p'+Date.now().toString(36); p.name=P.name+' (copy)'; WB.profiles.push(p); WB.cur=p.id; WB.load[p.id]=(WB.load[P.id]||[]).slice(); wbSave(); $('wbEd').innerHTML=''; $('wbLoad').innerHTML=''; wbRender(); };
$('wbDel').onclick=()=>{ const P=wbCur(); if(!P||!confirmDel(P)) return; WB.profiles=WB.profiles.filter(p=>p!==P); delete WB.load[P.id]; WB.cur=WB.profiles[0]?WB.profiles[0].id:null; wbSave(); $('wbEd').innerHTML=''; $('wbLoad').innerHTML=''; wbRender(); };
function confirmDel(P){ const b=$('wbDel'); if(b.dataset.arm===P.id){ delete b.dataset.arm; b.textContent='Delete'; return true; } b.dataset.arm=P.id; b.textContent='Tap again to delete'; setTimeout(()=>{ if(b.dataset.arm){ delete b.dataset.arm; b.textContent='Delete'; } },4000); return false; }   // no browser confirm(): a second tap
$('wbEd').addEventListener('input',e=>{ const P=wbCur(); if(!P) return; const t=e.target, f=t.dataset.f, sk=t.dataset.s, tr=t.closest('tr[data-k]');
  const nv=v=>v===''?null:+v;
  if(f){ if(f==='name'||f==='env'||f==='lenv'||f==='fcal'||f==='hige'||f==='hoge') P[f]=t.value; else if(f==='u'){ P.u=t.value; P.dens=WB_U[P.u].dens; $('wbEd').innerHTML=''; } else P[f]=nv(t.value); }
  else if(sk&&tr&&sk!=='del'){ const s=P.st[+tr.dataset.k]; if(sk==='n'||sk==='k') s[sk]=t.value; else s[sk]=nv(t.value); if(sk==='k') $('wbLoad').innerHTML=''; }
  wbSave(); if(f==='name'){ const o=$('wbProfSel').selectedOptions[0]; if(o) o.textContent=P.name; } wbRenderSoon(); });
$('wbEd').addEventListener('change',e=>{ if(e.target.tagName==='SELECT'){ $('wbEd').innerHTML=''; $('wbLoad').innerHTML=''; wbRender(); } });
$('wbEd').addEventListener('click',e=>{ const P=wbCur(); if(!P) return;
  if(e.target.id==='wbAddSt'){ P.st.push({n:'Station '+(P.st.length+1),k:'bag',a:null,l:null,max:null}); }
  else { const b=e.target.closest('[data-s="del"]'); if(!b) return; const k=+b.closest('tr').dataset.k; P.st.splice(k,1); if(WB.load[P.id]) WB.load[P.id].splice(k,1); }
  wbSave(); $('wbEd').innerHTML=''; $('wbLoad').innerHTML=''; wbRender(); });
$('wbLoad').addEventListener('input',e=>{ const P=wbCur(), k=e.target.dataset.v; if(!P||k==null) return; const L=WB.load[P.id]=WB.load[P.id]||[]; L[+k]=e.target.value===''?null:wbFromE(P,P.st[+k],+e.target.value); wbSave(); wbRenderSoon(); });
for(const [id,key] of [['wbEuW','w'],['wbEuF','f']]) $(id).addEventListener('change',()=>{ WB.eu=WB.eu||{}; WB.eu[key]=$(id).value; wbSave(); $('wbLoad').innerHTML=''; wbRender(); });
let wbT=null; function wbRenderSoon(){ clearTimeout(wbT); wbT=setTimeout(wbRender,150); }
addEventListener('resize',()=>{ if($('wbDlg').open) wbRenderSoon(); });

// ---------- emergency page (SOS on the map): MAYDAY / PAN PAN call with the live position, who to call, the nearest places to land ----------
// Call order as in the AIP / VFRG: MAYDAY x3 (PAN PAN x3), station, callsign and type, nature, intentions, position, level, heading, POB.
const SOS={kind:'MAYDAY', t:null};
function sosPlace(la,lo){ // "5 miles north-east of Geelong" from the nearest aerodrome (with a CTAF/ATC) or VFR waypoint within 25 NM
  let best=null; const cand=[];
  for(const a of DATA.ap){ if(Math.abs(a.la-la)>0.45||Math.abs(a.lo-lo)>0.55) continue; if(NZ? a.t==='H' : a.s!=='E'&&a.t!=='H') continue; cand.push({n:callName(a.n,a.i),la:a.la,lo:a.lo}); }
  const nv=nearestVFR(la,lo,25); if(nv) cand.push({n:titleCase(nv.p.n),la:nv.p.la,lo:nv.p.lo});
  for(const c of cand){ const [d,b]=distBrg(c.la,c.lo,la,lo); if(!best||d<best.d) best={...c,d,b}; }
  if(!best) return null; const nm=Math.round(best.d);
  const nm_=sosTidy(best.n); return nm<1? `overhead ${nm_}` : `${nm} mile${nm===1?'':'s'} ${PTS[Math.round(norm(best.b)/45)%8]} of ${nm_}`; }
// the unit as spoken: an aerodrome's ATC entry with that frequency within 60 NM (ERSA name, e.g. 133.55 AVALON APPROACH), else the
// airspace unit without the app's short forms ("Melbourne Centre", not "Melb Ctr" / "Avalon (E frequency)")
function sosUnit(f,unit,la,lo){ if(f) for(const a of DATA.ap){ if(Math.abs(a.la-la)>1||Math.abs(a.lo-lo)>1.25) continue;
    const x=(a.x||[]).find(x=>/^(APP|DEP|TWR|CTR)$/.test(x[0])&&x[2]===f&&x[1]); if(x) return titleCase(x[1]); }
  return String(unit||'').replace(/\s*\([^)]*\)\s*/g,' ').trim(); }
const sosTidy=t=>t.replace(/\bCbd\b/g,'CBD').replace(/\bRaaf\b/g,'RAAF');
function sosDMS(v,ns){ const a=Math.abs(v), d=Math.floor(a), m=(a-d)*60; return `${d}°${m.toFixed(2).padStart(5,'0')}′${v<0?ns[1]:ns[0]}`; }
function sosNearest(la,lo){ const out=[];
  for(const a of DATA.ap){ if(Math.abs(a.la-la)>0.6||Math.abs(a.lo-lo)>0.75) continue; if(a.t==='H'||NZ?false:a.s!=='E') continue;
    const [d,b]=distBrg(la,lo,a.la,a.lo); out.push({a,d,b}); }
  return out.sort((x,y)=>x.d-y.d).slice(0,8); }
function sosRender(){ if(!$('sosDlg').open) return; const la=st.pos&&st.pos[0], lo=st.pos&&st.pos[1], have=!!st.pos;
  const cs=sayCallsign($('cSign').value)||'[callsign]', ty=$('cType').value.trim()||'[type]', pob=+ls.get('sosPob',1)||1; $('sosPob').textContent=pob;
  const b=st.curBand, ctl=b&&/^(A|C|D|CTR)$/.test(b.k)&&!(b.k==='CTR'&&/^(G|E)$/.test(b.ctrCls||''));
  let unit=b&&(b.unit||b.f)? sosUnit(b.f,b.unit,la,lo) : '', f=b&&b.f||'';
  if(b&&b.k==='CTR'){ const ca=ctrApp(b); if(ca.ad){ const tw=(ca.ad.x||[]).find(x=>x[0]==='TWR'); if(tw){ unit=callName(ca.ad.n,ca.ad.i)+' Tower'; f=tw[2]; } } }
  if(!unit&&st.hereCtaf){ unit='all stations'; f=st.hereCtaf; }
  $('sosFreq').innerHTML= f? `Call <b>${esc(unit||'ATC')}</b> on <b class="f">${esc(f)}</b>${ctl?' (you\'re in controlled airspace)':''} · or 121.5` : 'Call on the frequency you\'re using, or <b class="f">121.5</b>';
  const nat=$('sosNat').value||'<i>[nature of emergency]</i>';
  let int=$('sosInt').value; if(int==='divert'){ const med=/medical/.test($('sosNat').value), n=have&&sosNearest(la,lo).find(x=>med||x.a.t!=='H');   // a hospital helipad only for a medical emergency
    int= n? `diverting to ${sosTidy(callName(n.a.n,n.a.i))}` : 'diverting'; } if(!int) int='<i>[intentions]</i>';
  const pos= have? (sosPlace(la,lo)||`${sosDMS(la,'NS')} ${sosDMS(lo,'EW')}`) : '<i>[position]</i>';
  const hdg= st.trk!=null&&st.gs>15? `heading ${fmt3(st.trk-variation(la,lo))}` : '';
  const k=SOS.kind, K=k==='MAYDAY'?'MAYDAY MAYDAY MAYDAY':'PAN PAN, PAN PAN, PAN PAN';
  $('sosCall').innerHTML=`${K}, ${esc(unit&&unit!=='all stations'?unit:'all stations')}, ${esc(ty)} ${esc(cs)}, ${nat}, ${int}, ${pos}, ${sayLevel(st.alt)}${hdg?', '+hdg:''}, ${pob} POB.`;
  $('sosPos').innerHTML= have? `${sosDMS(la,'NS')} ${sosDMS(lo,'EW')}<br>${st.alt!=null?Math.round(st.alt).toLocaleString('en-AU')+' ft GPS':''}${st.trk!=null?' · track '+fmt3(st.trk-variation(la,lo))+'°M':''}${st.gs!=null?' · '+Math.round(st.gs)+' kt':''} · ${hhmmZ(Date.now())}` : 'No GPS position yet: tap Start GPS.';
  $('sosNear').querySelector('tbody').innerHTML= have? sosNearest(la,lo).map(({a,d,b})=>{ const ci=ctafInfo(a), tw=(a.x||[]).find(x=>x[0]==='TWR');
    return `<tr data-i="${a.i}"><td class="k">${esc(a.i)}</td><td>${esc(titleCase(a.n||''))}${a.t==='H'?' <small>(helipad)</small>':''}</td><td class="m">${fmt3(b-variation(la,lo))}°M ${d<10?d.toFixed(1):Math.round(d)} NM</td><td class="m">${tw?'TWR '+tw[2]:ci&&ci.f?'CTAF '+ci.f:''}</td></tr>`; }).join('') : '';
}
$('sosBtn').onclick=()=>{ const d=$('sosDlg'); if(d.showModal) d.showModal(); else d.setAttribute('open',''); sosRender(); clearInterval(SOS.t); SOS.t=setInterval(sosRender,2000); };
$('sosClose').onclick=()=>$('sosDlg').close(); $('sosDlg').addEventListener('close',()=>{ clearInterval(SOS.t); SOS.t=null; });
$('sosDlg').querySelector('.sos-kind').addEventListener('click',e=>{ const bt=e.target.closest('[data-k]'); if(!bt) return; SOS.kind=bt.dataset.k; for(const x of $('sosDlg').querySelectorAll('.sos-kind .btn')) x.setAttribute('aria-pressed',x===bt); sosRender(); });
for(const id of ['sosNat','sosInt']) $(id).addEventListener('change',sosRender);
$('sosPobM').onclick=()=>{ ls.set('sosPob',Math.max(1,(+ls.get('sosPob',1)||1)-1)); sosRender(); }; $('sosPobP').onclick=()=>{ ls.set('sosPob',Math.min(9,(+ls.get('sosPob',1)||1)+1)); sosRender(); };
$('sosNear').addEventListener('click',e=>{ const tr=e.target.closest('tr[data-i]'); if(!tr) return; const a=DATA.ap.find(x=>x.i===tr.dataset.i); if(!a) return; setGo({k:'AD',c:a.i,n:a.n,la:a.la,lo:a.lo}); $('sosDlg').close(); render(); });
$('pcRun').onclick=()=>{ PC.retry=0; pcRun(); }; $('pcWsrc').onchange=()=>{ pcWindUI(); PC.retry=0; pcRun(); }; $('pcClose').onclick=()=>$('pcDlg').close();
$('pcCopy').onclick=async()=>{ const t=PC.text+(PC.offTxt?'\n\n'+PC.offTxt:''); try{ await navigator.clipboard.writeText(t); $('pcStat').textContent='Copied.'; }catch(e){ dlFile('plan-check.txt',t,'text/plain'); } };
$('pcPrint').onclick=()=>{ const w=window.open('','_blank'); if(!w){ dlFile('plan-check.txt',PC.text,'text/plain'); return; }
  w.document.write(`<!doctype html><meta charset="utf-8"><title>Plan check</title><style>body{font:12px system-ui,sans-serif;margin:16px;color:#111} table{width:100%;border-collapse:collapse} td{padding:4px;border-bottom:1px solid #ccc;vertical-align:top} td.m{font-family:monospace;white-space:nowrap} td.k{font-weight:700;white-space:nowrap} tr.w td.k{color:#b00} tr.wp td{background:#f3eef7} .pc-sec{font-weight:700;margin:12px 0 4px;text-transform:uppercase;font-size:11px}</style>${$('pcOut').innerHTML}`);
  w.document.close(); w.focus(); setTimeout(()=>w.print(),300); };
function nxAway(la,lo,t){ if(!t||st.trk==null||!(st.gs>=20)) return false; const brg=distBrg(la,lo,t[0],t[1])[1]; return Math.abs(((st.trk-brg)%360+540)%360-180)>90; }
function nxTgt(){ return FP&&FP.dct&&GO? [GO.la,GO.lo] : FP&&FP.pts[FP.i]? [FP.pts[FP.i].la,FP.pts[FP.i].lo] : null; }   // the first point of the plan / direct-to path
function nxPath(la,lo){
  const pts=[[la,lo]], MAX=80;
  if(FP&&FP.dct&&GO) pts.push([GO.la,GO.lo]);   // direct-to: straight to the point
  else if(FP&&FP.pts[FP.i]){ for(let k=FP.i;k<FP.pts.length;k++) pts.push([FP.pts[k].la,FP.pts[k].lo]); }
  // flying away from the plan / direct-to point (more than 90° off the bearing to it, at 20 kt+): the path is your track, not the
  // plan behind you (5 Dec 2026, Michael: heading 275° off Point Nepean with a direct-to point 25 NM east, "next" gave Tyabb 128.0
  // ahead of the point instead of Barwon Heads 119.0 ahead of the aircraft)
  if(pts.length>1&&nxAway(la,lo,pts[1])) pts.length=1;
  if(pts.length>1){}   /* the plan or direct-to path */
  // no plan: along your track while moving; stopped, along your heading (the compass, or the simulator's track), so turning on the
  // ground shows what's ahead each way (7 Dec 2026, Michael: "Show it even when stopped. That way I can change the heading and
  // validate the next value")
  else if((st.trk!=null && st.gs>5) || heading()){ const d=MAX/60*R, b=(st.trk!=null&&st.gs>5? st.trk : heading().deg)*R, p1=la*R, l1=lo*R;
    const p2=Math.asin(Math.sin(p1)*Math.cos(d)+Math.cos(p1)*Math.sin(d)*Math.cos(b));
    pts.push([p2/R,(l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(p1),Math.cos(d)-Math.sin(p1)*Math.sin(p2)))/R]); }
  else return [];
  const out=[]; let D=0;
  for(let k=1;k<pts.length&&D<MAX;k++){ const [a0,o0]=pts[k-1],[a1,o1]=pts[k], L=distBrg(a0,o0,a1,o1)[0], n=Math.max(1,Math.ceil(L/0.5));
    for(let j=1;j<=n&&D+L*j/n<=MAX+0.01;j++) out.push([a0+(a1-a0)*j/n, o0+(o1-o0)*j/n, D+L*j/n]);
    D+=L; }
  return out; }
// class at your altitude at a point: band class (CTR -> its class) plus any restricted/danger area you'd be inside
function splitTwr(f,la,lo,cla=la,clo=lo,wp,mem){ // la/lo: you (which side); cla/clo: where to look for the aerodrome // a split tower (East/West) whose frequencies include f: the one for your side of it
  const T=st.twrTile; if(T&&T.tp.split&&T.tp.side&&T.tp.twrs.some(t=>t[2]===f)) return T.tp.tw;   // the aerodrome on screen: its own rules (CARR etc.)
  for(const a of DATA.ap){ if(Math.abs(a.la-cla)>0.5||Math.abs(a.lo-clo)>0.6) continue; const tw=(a.x||[]).filter(x=>x[0]==='TWR'); if(!tw.some(t=>t[4])||!tw.some(t=>t[2]===f)) continue;
    return twrSideAt(a,la,lo,wp,mem); }
  return null; }
function clsKey(b,prd){ const k=b?(b.k==='CTR'?b.ctrCls:b.k):'?'; return {k, prd:prd||null, key:k+(prd?'|'+prd.n:'')}; }
const clsCol=k=>k==='G'?'var(--ink)':`var(--as-${k==='A'?'c':String(k).toLowerCase()})`;
// the tower aerodrome of a control zone band, and the approach unit for a transit of it (towerApp: null when the field is
// your plan / Go to, i.e. you're landing there, or ERSA has no APP for it -> the tower)
function ctrApp(b){ const ad= b&&b.k==='CTR'? DATA.ap.find(x=>x.x&&x.x.some(y=>y[0]==='TWR')&&b.n.toUpperCase().startsWith(callName(x.n,x.i).toUpperCase())) : null;
  return {ad, app: ad? towerApp(ad) : null}; }
/* outside this app's data (New Zealand in the Australian app, and the other way round): say so on the map, with a link to the other
   app. No airspace, frequency or nearest aerodrome shown here can be right (29 Dec 2026, Michael flying in New Zealand) */
const inNZ=(la,lo)=>nzCovers(la,lo), inAU=(la,lo)=>la>-44.5&&la<-9&&lo>112&&lo<154.5;
function outUI(la,lo){ const b=$('sOut'); if(!st.out){ if(!b.hidden) b.hidden=true; return; }
  const to= NZ? (inAU(la,lo)? ['Open the Australian app','../app/'] : null) : inNZ(la,lo)? ['Open the New Zealand app','../nz/'] : null, k=to?to[1]:'-'; b.hidden=false;
  if(b.dataset.k===k) return; b.dataset.k=k;
  b.innerHTML=`<small>NO DATA HERE</small><b>Outside ${NZ?'New Zealand':'Australia'}</b><span>This app has only ${NZ?'New Zealand':'Australian'} airspace, frequencies and aerodromes. Don't use what it shows here.${to?` <a class="btn" href="${to[1]}">${to[0]}</a>`:''}</span>`; }
function clsNext(dd){   // alert row: controlled (A/C/D) or restricted airspace ahead within 10 NM at your altitude
  const n=NX.cls, box=$('sNxCls'); if(!n){ box.hidden=true; box.innerHTML=''; return; }
  const R_=!!n.prd, tgt=R_? n.prd.n.split(' ')[0] : n.k, lim=R_? `${limTxt(n.prd.L)}–${n.prd.hik==='NOTAM'?'NOTAM':limTxt(n.prd.H)}` : n.b?`${limTxt(n.b.L)}–${limTxt(n.b.H)}`:'';
  let f=n.b&&n.b.f, who=n.b&&n.b.unit?unitShort(n.b.unit):'';
  const ca=!R_&&st.pos? ctrApp(n.b) : {};
  if(ca.app){ f=ca.app[2]; who=unitShort(ca.app[1]||ca.ad.i+' APP'); }   // a transit: approach, as the clearance-request call
  else { const sp=!R_&&f&&st.pos? splitTwr(f,st.pos[0],st.pos[1]) : null;   // Moorabbin from the west: 123.0, as the tiles will say
    if(sp){ f=sp[2]; who=unitShort(sp[1]||n.b.unit)+' '+sp[4][0]; } }
  const atisAd= !R_&&n.b? (ca&&ca.ad || (n.b.k==='CTR'? ctrApp(n.b).ad : null)) : null, atis= atisAd&&atisAd.a&&atisAd.a[0]? ` · ATIS ${atisAd.a[0]}${atisOf(atisAd.i)?' ('+atisOf(atisAd.i)+')':''}` : '';   // the zone's aerodrome ATIS, to listen to before calling
  box.hidden=false;
  box.innerHTML=`<small>NEXT CLASS</small><b style="color:${R_?'var(--as-r)':clsCol(n.k)}">${esc(tgt)}</b><span>${lim} in <b style="font:inherit;font-weight:700">${dd(n.d)} NM</b>${R_?(()=>{ const s_=suaStatus(n.prd.n.split(' ')[0]); return s_&&s_.s==='act'? ' · ACTIVE'+(s_.until?' →'+hhmmZ(s_.until):'')+' · clearance' : ' · restricted, check status'; })():(who?' · '+esc(who):'')+(f?' '+f:'')+atis+' · clearance'}</span>`;
  if(SAY.cls){ const nm=Math.max(1,Math.round(n.d));
    say('cls|'+(R_?n.prd.n:n.key), `${R_?'Restricted area '+sayCode(tgt):'Class '+n.k} ahead, ${nm} mile${nm>1?'s':''}${!R_&&f?', '+sayUnit(who)+', '+sayFreq(f):''}`, 10*60e3); } }
/* next frequencies for a control zone ahead, as the tiles will show it on arrival (15 Dec 2026, Michael: heading north for the
   Avalon zone, "Why is next ctaf not Avalon approach?"): a towered aerodrome counts only while its tower is open at your ETA, and
   only from inside its zone (below the zone's top), as the CTAF tile does; strips inside an open tower's zone (YAVE) don't count.
   Inside the zone: its tower if you land there (or are within 3 NM of the field), else its approach (by sector when it has several;
   the tower when it has none). nxOpen(a,eta), nxZone(a,la,lo,alt) -> the CTR or null, nxUnit(a,la,lo,alt) -> ERSA entry [svc, unit, f]. */
let TWRADS_=null; const TWRADSg=()=>TWRADS_||(TWRADS_=DATA.ap.filter(a=>(a.x||[]).some(x=>x[0]==='TWR')));
const nxOpen=(a,eta)=>{ if(!(a.x||[]).some(x=>x[0]==='TWR')) return false; const ts=twrStatus(a,new Date(eta)); return ts? ts.on : true; };
function nxZone(a,la,lo,alt){ const t=terrainFt(la,lo); return aspNear(la,lo).find(z=>z.k==='CTR'&&inAsp(z,la,lo)&&inAsp(z,a.la,a.lo)&&alt<limFt(z.hi,z.hik,t!=null?t:0,0))||null; }
function nxUnit(a,la,lo,alt,viaRp){ const tw=(a.x||[]).filter(x=>x[0]==='TWR'), apps=(a.x||[]).filter(x=>x[0]==='APP');
  const land=adStop(a)||adPlanned(a)||distBrg(la,lo,a.la,a.lo)[0]<3;
  if(!land&&apps.length){ if(apps.length>1){ const fs=sectorsAt(la,lo,alt).map(x=>x.f); const m=apps.find(x=>fs.includes(x[2])); if(m) return m; } return apps[0]; }
  if(tw.some(t=>t[4])){ const t=twrSideAt(a,la,lo,viaRp); if(t) return t; } return tw[0]||null; }
function nextFreqs(la,lo,altFt,ctafNow,adNow,cur,clsNow){
  const key=[NTN?NTN.t:0,Math.floor(Date.now()/300e3),la.toFixed(2),lo.toFixed(2),Math.round(altFt/100),FP?FP.i+':'+FP.pts.length+':'+FP.name+':'+FP.pts[FP.pts.length-1].la+':'+(FP.rev||0):'-',TER.tiles.size,FP&&FP.dct&&GO?GO.la+','+GO.lo:'',GO?'g'+GO.c+GO.la:'',FP&&!nxAway(la,lo,nxTgt())?'':(st.gs>5? Math.round((st.trk||0)/5)+'m' : 'h'+(heading()? Math.round(heading().deg/5) : '-')),ctafNow,adNow.i,cur&&cur.f,clsNow,st.heli,st.all].join('|');
  if(key!==NX.key){ NX.key=key; NX.ctaf=null; NX.ctaf2=null; NX.area=null; NX.cls=null;
    const path=nxPath(la,lo); NX.has=path.length>0;
    // the NEXT CLASS alert (and its spoken warning) only on a plan / direct-to or moving: stopped, the path is just your heading,
    // there to check the next frequencies, and an alert for the class C step you happen to face on the ground would be noise
    const clsOk= st.gs>5 || !!(FP&&(FP.dct||FP.pts[FP.i])&&!nxAway(la,lo,nxTgt()));
    if(NZ){ NX.mbz=null; const q0=st.nzNow; for(const [pa,po,D] of path){ const t=terrainFt(pa,po), AS=airStack(pa,po,t!=null?t:0), q=nzAt(pa,po,altFt,AS);
        if(!NX.mbz&&q.z&&q.z.x.z==='MBZ'&&!(q0&&q0.z&&q0.z.n===q.z.n&&q0.z.f===q.z.f)) NX.mbz={z:q.z,d:D};
        if(!NX.ctaf){ if(!q0||q.key!==q0.key&&!(q.f&&q.f===q0.f)) NX.ctaf={f:q.f,lab:q.lab,u:q.z?titleCase(q.z.n):q.who,d:D,key:q.key}; }
        else if(!NX.ctaf2&&q.f&&q.f!==NX.ctaf.f&&q.key!==NX.ctaf.key) NX.ctaf2={f:q.f,lab:q.lab,u:q.z?titleCase(q.z.n):q.who,d:D};
        const bx=AS.bands.find(b=>altFt>=b.L-50&&altFt<b.H);
        if(!NX.cls&&clsOk&&D<=10&&bx&&!bx.out){ const ck=clsKey(bx,AS.prd.find(p=>altFt>=p.L-50&&altFt<p.H&&p.k==='R')); if(ck.key!==clsNow&&(ck.prd||/^(A|C|D)$/.test(ck.k))) NX.cls={...ck,b:bx,d:D}; }
        if(!NX.area&&bx&&bx.k==='G'&&bx.f&&bx.f!==(cur&&cur.f)) NX.area={f:bx.f,k:'G',unit:bx.unit,d:D};
        if(D>10&&NX.ctaf&&NX.ctaf2&&NX.area) break; } }
    else if(path.length){
      let la0=90,la1=-90,lo0=360,lo1=-360; for(const [a,o] of path){ la0=Math.min(la0,a); la1=Math.max(la1,a); lo0=Math.min(lo0,o); lo1=Math.max(lo1,o); }
      const pad=10/60, padl=pad/Math.cos(la*R);
      const ads=DATA.ap.filter(a=>(st.all||a.s==='E') && (a.t!=='H'||st.heli) && a.la>la0-pad&&a.la<la1+pad&&a.lo>lo0-padl&&a.lo<lo1+padl);
      // arrival reporting points (CARR) near the path: once the path has passed within 2 NM of one, a split tower answers by its rule
      const RPS=[]; for(const a of ads) for(const r of twrRules(a)){ const P=VWby.get(r.rp); if(P&&!RPS.some(q=>q.c===r.rp)) RPS.push({c:r.rp,la:P.la,lo:P.lo}); }
      let viaRp=null;
      for(const [pa,po,D] of path){
        for(const q of RPS) if(!viaRp&&Math.abs(q.la-pa)<0.05&&distBrg(pa,po,q.la,q.lo)[0]<2) viaRp=q.c;
        if(!NX.ctaf||(!NX.ctaf.a&&!NX.ctaf2)){ let best=null; const eta=Date.now()+(st.gs>20? D/st.gs*3600e3 : 0), zoneHere=new Map();
          const zone=a=>{ if(!zoneHere.has(a)) zoneHere.set(a,nxZone(a,pa,po,altFt)); return zoneHere.get(a); };
          for(const a of ads){ if(Math.abs(a.la-pa)>0.17) continue; const d=distBrg(pa,po,a.la,a.lo)[0]; if(d>10) continue;
            if(nxOpen(a,eta)){ if(!zone(a)) continue; if(!best||!best.z||d<best.d) best={a,d,z:1}; continue; }   // an open tower counts only from inside its zone (the tile ignores it outside), and there it wins, as on the tile
            else if(TWRADSg().some(t=>t!==a&&Math.abs(t.la-a.la)<0.25&&nxOpen(t,eta)&&aspNear(a.la,a.lo).some(z=>z.k==='CTR'&&inAsp(z,a.la,a.lo)&&inAsp(z,t.la,t.lo)))) continue;   // a strip inside an open tower's zone
            if(!best||(!best.z&&d<best.d)) best={a,d}; }
          if(best&&(best.a!==adNow||NX.ctaf)){ let f=ctafInfo(best.a).f, lab='', u='';
            if(nxOpen(best.a,eta)){ const e=nxUnit(best.a,pa,po,altFt,viaRp); if(e){ f=e[2]; lab=e[0]==='APP'?'APP':'TWR'; u=e[1]||''; } }
            else { const tw=(best.a.x||[]).filter(x=>x[0]==='TWR'); if(tw.some(t=>t[4])&&tw.some(t=>t[2]===f)){ const t=twrSideAt(best.a,pa,po,viaRp); if(t) f=t[2]; } }
            if(NX.ctaf){ if(f&&f!==NX.ctaf.f) NX.ctaf2={f,a:best.a,d:D,lab}; } else if(f&&f!==ctafNow) NX.ctaf={f,a:best.a,d:D,lab,u}; }
          // after a stretch with no aerodrome (NX.ctaf far), the next aerodrome's CTAF is shown as well: "then 128.0 YTYA"
          // no aerodrome within 10 NM there: the tile will read the broadcast area, else the area frequency at your level (as
          // ctafTile's far case), so that's the next value (8 Dec 2026, Michael: leaving Modewarre southbound said "no change ahead")
          else if(!best&&!NX.ctaf){ const ba=baAt(pa,po); let f, lab='CTAF', u='';
            if(ba&&ba.f){ f=ba.f; u=titleCase(ba.n)+' BA'; }
            else { const t=terrainFt(pa,po), AS=airStack(pa,po,t!=null?t:0), b=AS.bands.find(q=>altFt>=q.L-50&&altFt<q.H)||AS.bands[AS.bands.length-1];
              f=b&&b.f; lab= b&&!(b.k==='G'||b.k==='E')? 'ATC' : 'AREA'; u=b&&b.unit? unitShort(b.unit) : 'area'; }
            if(f&&f!==ctafNow) NX.ctaf={f,a:null,lab,u,d:D}; } }
        if(!NX.area||!NX.cls){ const t=terrainFt(pa,po), AS=airStack(pa,po,t!=null?t:0), b=AS.bands.find(b=>altFt>=b.L-50&&altFt<b.H)||AS.bands[AS.bands.length-1];
          if(!NX.area && b&&b.f){ let f=b.f, unit=b.unit; const sp=splitTwr(b.f,pa,po,pa,po,viaRp); if(sp){ f=sp[2]; unit=(sp[1]||b.unit)+' '+sp[4]; }
            if(b.k==='CTR'){ const za=TWRADSg().find(x=>b.n.toUpperCase().startsWith(callName(x.n,x.i).toUpperCase())); if(za&&nxOpen(za,Date.now()+(st.gs>20? D/st.gs*3600e3 : 0))){ const e=nxUnit(za,pa,po,altFt,viaRp); if(e){ f=e[2]; unit=e[1]||unit; } } }
            if(f!==(cur&&cur.f)) NX.area={f,k:b.k==='CTR'?b.ctrCls:b.k,unit,d:D}; }
          const bx=AS.bands.find(q=>altFt>=q.L-50&&altFt<q.H);   // no fallback band here: a gap in the data is not a class change
          const eta=Date.now()+(st.gs>20? D/st.gs*3600e3 : 0);   // an R area counts if it's on when you'd get there
          if(!NX.cls && clsOk && D<=10 && bx){ const ck=clsKey(bx,AS.prd.find(q=>altFt>=q.L-50&&altFt<q.H&&q.k==='R'&&suaOn(q.n.split(' ')[0],eta))); if(ck.key!==clsNow && (ck.prd||/^(A|C|D)$/.test(ck.k))) NX.cls={...ck,b:bx,d:D}; } }
        if(NX.ctaf&&(NX.ctaf.a||NX.ctaf2)&&NX.area&&NX.cls) break; } } }
  const dd=d=>d<10?d.toFixed(1):Math.round(d);
  clsNext(dd);
  // distance before the name, so a narrow tile cuts the name, not the distance
  // a path but nothing changes on it (out to 80 NM): say so, so a blank line isn't taken for "not working" (7 Dec 2026)
  if(NZ){ const o=q=>`${q.lab} ${q.f?`<b>${q.f}</b>`:q.lab==='FIS'?'no reliable cover':'(chart)'} in ${dd(q.d)} NM${q.lab==='FIS'&&!q.f?'':' · '+esc(q.u)}`;
    $('sCtafNx').innerHTML= NX.ctaf? 'next '+o(NX.ctaf)+(NX.ctaf2?' · then '+o(NX.ctaf2):'') : NX.has? 'no change ahead' : ''; $('sAreaNx').innerHTML= NX.area&&!(NX.ctaf&&NX.ctaf.f===NX.area.f)&&!(NX.ctaf2&&NX.ctaf2.f===NX.area.f)? `next <b>${NX.area.f}</b> in ${dd(NX.area.d)} NM · ${esc(unitShort(NX.area.unit))}` : NX.has&&!NX.area? 'no change ahead' : ''; return; }
  $('sCtafNx').innerHTML= NX.ctaf? (NX.ctaf.a? `next ${NX.ctaf.lab?NX.ctaf.lab+' ':''}<b>${NX.ctaf.f}</b> in ${dd(NX.ctaf.d)} NM · ${esc(NX.ctaf.u? unitShort(NX.ctaf.u) : NX.ctaf.a.i)}` : `next ${NX.ctaf.lab==='CTAF'?'':NX.ctaf.lab+' '}<b>${NX.ctaf.f}</b> in ${dd(NX.ctaf.d)} NM · ${esc(NX.ctaf.u)}`+(NX.ctaf2? ` · then ${NX.ctaf2.lab?NX.ctaf2.lab+' ':''}<b>${NX.ctaf2.f}</b> ${esc(NX.ctaf2.a.i)} in ${dd(NX.ctaf2.d)}` : '')) : NX.has? 'no change ahead' : '';
  $('sAreaNx').innerHTML= NX.area? `next ${NX.area.k&&NX.area.k!=='G'&&NX.area.k!=='E'?'ATC ':''}<b>${NX.area.f}</b> in ${dd(NX.area.d)} NM · ${esc(unitShort(NX.area.unit))}` : NX.has? 'no change ahead' : '';
}
function heading(){ // returns {deg(true), src}
  if(st.trk!=null && (st.sim || (st.gs!=null && st.gs>5))) return {deg:st.trk, src:'TRK'};
  if(st.compass!=null) return {deg: norm(cmpTrue()+(CMP.n>=CMP_MIN?CMP.off:0)), src:'HDG'};
  return null;
}
function ctafSplitPair(a,b){ // would the map (split on) cut between these two aerodromes' CTAF circles?
  if(!ls.get('ctafSplit',true)) return false;
  const fa=ctafInfo(a).f||'TWR '+a.i, fb=ctafInfo(b).f||'TWR '+b.i; if(fa===fb) return false;
  if(!ls.get('ctafSplit127',false)&&(fa==='126.7'||fb==='126.7')) return false;
  const inCtr=x=>!(x.x&&x.x.some(y=>y[0]==='TWR'))&&aspNear(x.la,x.lo).some(z=>z.k==='CTR'&&inAsp(z,x.la,x.lo));
  return !inCtr(a)&&!inCtr(b)&&distBrg(a.la,a.lo,b.la,b.lo)[0]<20; }
function score(c,h){
  if(!st.ahead||!h) return c.d;
  const rel=Math.abs(((c.b-h.deg+540)%360)-180);
  return c.d*(1+Math.max(0,rel-20)/45) + (rel>100?8:0);
}

/* ---------- rendering ---------- */
const arrowSvg=deg=>`<svg viewBox="0 0 24 24" style="transform:rotate(${deg}deg)"><path d="M12 2 20 21 12 16.5 4 21Z"/></svg>`;
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function titleCase(s){return s.toLowerCase().replace(/(^|[^a-z0-9'’])([a-z])/g,(m,p,c)=>p+c.toUpperCase())}   // not after an apostrophe (Children's)

function freqRow(k,v,who,cls=''){
  return `<div class="fr ${cls}"><div class="k">${k}</div><div class="who">${who||''}</div><div class="v ${v?'':'none'}">${v||'—'}</div></div>`;
}

// last light (end of evening civil twilight) and first light at your position: "last 0839Z" under GS, and a warning row
// from 30 min before (red from 10 min) to first light. lastLight(la,lo,t) -> {ll, fl} ms of the coming/current twilights
function lastLight(la,lo,t=Date.now()){
  const D=[-1,0,1].map(o=>sunUTC(la,lo,t+o*864e5,-6)).filter(Boolean);   // [first light, last light] per UTC day
  const day=D.find(([f,l])=>f<=t&&t<l); if(day) return {ll:day[1], night:false};
  return {ll:Math.max(...D.map(d=>d[1]).filter(v=>v<=t)), fl:Math.min(...D.map(d=>d[0]).filter(v=>v>t)), night:true}; }
// set a top-bar row's classes without losing 'off' (the row is turned off in Options → Top bar tiles; tilesLayout sets it)
/* ---------- nav row: HDG (compass), →HDG (heading to steer, wind-corrected), GS, TOT (time over the next point and the destination) ----------
   Wind: the GPS estimate (under 20 min old, with its TAS), else Plan check's wind (entered, or the nearest TAF) at Plan check's
   speed as TAS. Next point = the active plan waypoint (Go to point when direct or without a plan); destination = the plan's
   last point (the Go to point when direct). */
function navWind(la,lo){ const t=Date.now();
  if(WIND.est&&t-WIND.est.t<20*60e3&&WIND.est.spd>=2) return {dir:WIND.est.from, kt:WIND.est.spd, tas:WIND.est.tas, src:'GPS'};
  const W=pcWind(), tas=+ls.get('pcGs',90)||90; if(!W) return null;
  if(W.src==='set') return {dir:W.dir, kt:W.kt, tas, src:'entered'};
  const w=tafWindNear(la,lo,t); return w&&w.kt>0? {dir:w.dir, kt:w.kt, tas, src:w.src} : null; }
const navLR=d=>(d<0?'L':'R')+Math.round(Math.abs(d));
const navMin=ms=>{ const m=Math.max(0,Math.round(ms/60e3)); return m<60? m+' min' : Math.floor(m/60)+' h '+String(m%60).padStart(2,'0'); };
/* ---------- heading arc (round your aircraft on the map) and heading tape (nav tiles), both optional (rcnz_hdgArc, rcnz_hdgTape) ----------
   COG = your GPS track (°M), the compass heading when you're slow; NAVB (set by navUI): true bearing and heading to steer to the
   next point. Filled magenta bug = heading to steer, hollow = straight bearing. */
const HDGO={mode:ls.get('hdgMode','A')}; if(!/^(A|C|D|AC|CD|off)$/.test(HDGO.mode)) HDGO.mode='A';   // A = tape under the tiles (default), C = arc, D = tape in the nav tiles
const hdgOn=k=>HDGO.mode!=='off'&&HDGO.mode.includes(k);
let NAVB=null;
const HDG_MAG='#b03fd6';
function hdgCog(){ const h=heading(); return h? {deg:h.deg, src:h.src} : null; }   // true
function hdgTapeDraw(varE){ const onD=hdgOn('D'), onA=hdgOn('A');
  $('nTape').hidden=!onD; $('sNav').classList.toggle('tapeon',onD||onA); $('sTapeA').hidden=!onA;
  const k=(onA?1:0)+(onD?2:0); if(k!==HDGO.lastK){ HDGO.lastK=k; tilesLayout(); }   // TRK on or off with the tapes   // either tape shows track, steer and bearing: no HDG / →HDG tiles beside it
  if(onD) hdgTape1($('nTapeCv'),$('nTapeS'),varE); if(onA) hdgTape1($('tapeACv'),$('tapeAS'),varE,true); }
function hdgTape1(cv,lineEl,varE,wide){
  const W=cv.clientWidth, H=cv.clientHeight; if(!W||!H) return; const dpr=window.devicePixelRatio||1;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){ cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); }
  const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  const C=hdgCog(), ink=cssv('--ink'), dim=cssv('--dim'), acc=cssv('--accent'), mono=cssv('--f-mono');
  if(!C){ g.fillStyle=dim; g.font='600 11px '+mono; g.textAlign='center'; g.fillText('no track or compass',W/2,H/2+4); lineEl.textContent=''; return; }
  const cog=C.deg-varE, span=W<200? 70 : 80, px=W/span, X=m=>W/2+((((m-cog)%360)+540)%360-180)*px;
  for(let m=Math.floor((cog-span/2)/5)*5;m<=cog+span/2+5;m+=5){ const x=X(m), maj=m%10===0, n=((m%360)+360)%360;
    g.strokeStyle=ink; g.lineWidth=maj?1.5:1; g.beginPath(); g.moveTo(x,H); g.lineTo(x,H-(maj?11:6)); g.stroke();
    if(maj&&(W>=200||m%20===0)){ const card={0:'N',90:'E',180:'S',270:'W'}[n]; g.fillStyle=card?acc:ink; g.font='600 10.5px '+mono; g.textAlign='center'; g.fillText(card||String(n).padStart(3,'0').slice(0,2),x,H-14); } }
  g.strokeStyle='#d22'; g.lineWidth=2.5; g.beginPath(); g.moveTo(W/2,H); g.lineTo(W/2,H-18); g.stroke();
    const t=fmt3(C.deg-varE); g.font='700 13px '+mono; const bw=g.measureText(t).width+12; g.fillStyle=ink; g.beginPath(); g.roundRect? g.roundRect(W/2-bw/2,13,bw,17,4) : g.rect(W/2-bw/2,13,bw,17); g.fill();
  g.fillStyle=cssv('--panel'); g.textAlign='center'; g.fillText(t,W/2,26);
  if(NAVB){ const xb=X(NAVB.brg-varE), xs=X(NAVB.steer-varE);   // the bugs last, in their own band above the box: never hidden by it (Michael: "The magenta arrow disappears under the black box")
    // off the end of the tape: an arrow at that edge pointing the way to turn (Michael), the steer heading beside it
    const off=x=>x<7||x>W-7, edge=(x,fill,val)=>{ const L=x<W/2, e=L?2:W-2, k=L?1:-1; g.beginPath(); g.moveTo(e,6); g.lineTo(e+12*k,0); g.lineTo(e+12*k,12); g.closePath();
      if(fill){ g.fillStyle=HDG_MAG; g.fill(); g.strokeStyle='#fff'; g.lineWidth=1; g.stroke(); } else { g.strokeStyle=HDG_MAG; g.lineWidth=2; g.stroke(); }
      if(val!=null){ g.font='700 11px '+mono; g.textAlign=L?'left':'right'; g.lineWidth=3; g.strokeStyle=cssv('--panel'); const tx=e+15*k; g.strokeText(fmt3(val),tx,10); g.fillStyle=HDG_MAG; g.fillText(fmt3(val),tx,10); } };
    if(off(xb)) edge(xb,false,null); else { g.strokeStyle=HDG_MAG; g.lineWidth=2; g.beginPath(); g.moveTo(xb-6,1); g.lineTo(xb+6,1); g.lineTo(xb,9); g.closePath(); g.stroke(); }
    if(off(xs)) edge(xs,true,NAVB.steer-varE); else { g.fillStyle=HDG_MAG; g.strokeStyle='#fff'; g.lineWidth=1; g.beginPath(); g.moveTo(xs-7,0); g.lineTo(xs+7,0); g.lineTo(xs+7,5); g.lineTo(xs,11); g.lineTo(xs-7,5); g.closePath(); g.fill(); g.stroke(); } }
  if(C.src!=='TRK'){ g.font='600 9px '+mono; g.fillStyle=dim; g.textAlign='left'; g.fillText('HDG',2,24); }
  const turn= NAVB? ((((NAVB.steer-C.deg)%360)+540)%360-180) : null;
  lineEl.textContent= NAVB? (wide&&W>360? `STEER ${fmt3(NAVB.steer-varE)} · ${Math.abs(turn)<2?'on heading':(turn<0?'turn left ':'turn right ')+Math.round(Math.abs(turn))+'°'}  →  ${NAVB.c||''} ${NAVB.d!=null?(NAVB.d<10?NAVB.d.toFixed(1):Math.round(NAVB.d))+' NM':''}${NAVB.w?'':' · no wind'}` : `STEER ${fmt3(NAVB.steer-varE)} ${Math.abs(turn)<2?'on heading':navLR(turn)+'°'} · ${String(NAVB.c||'').slice(0,8)}${NAVB.d!=null?' '+(NAVB.d<10?NAVB.d.toFixed(1):Math.round(NAVB.d)):''}${NAVB.w?'':' · no wind'}`) : 'no waypoint / Go to'; }
// the arc, in drawMap0 after your aircraft: ticks every 5° (°M), labels every 30°, the track box at the top
function hdgArcDraw(g,P,ox,oy,la,lo,W,Hh,C){ if(!hdgOn('C')) return; const Cg=hdgCog(); if(!Cg||ox<-20||oy<-20||ox>W+20||oy>Hh+20) return;
  const varE=variation(la,lo), r=Math.round(Math.max(60,Math.min(90,Math.min(W,Hh)*0.21))), [o0,o1]=P(la,lo);
  const dir=t=>{ const [a,b]=gcDest(la,lo,t,1), [x,y]=P(a,b); const dx=x-o0, dy=y-o1, n=Math.hypot(dx,dy)||1; return [dx/n,dy/n]; };   // screen direction of a true bearing
  const at=(t,rr)=>{ const [ux,uy]=dir(t); return [ox+ux*rr, oy+uy*rr]; };
  const cogM=Cg.deg-varE, A0=Cg.deg-55, A1=Cg.deg+55;
  g.save(); g.lineCap='round';
  const arcPath=()=>{ g.beginPath(); for(let t=A0;t<=A1+0.01;t+=5){ const [x,y]=at(t,r); if(t===A0) g.moveTo(x,y); else g.lineTo(x,y); } };
  arcPath(); g.strokeStyle=C.bg; g.globalAlpha=.8; g.lineWidth=10; g.stroke(); g.globalAlpha=1; arcPath(); g.strokeStyle=C.ink; g.lineWidth=1.5; g.stroke();
  g.font='700 11px "IBM Plex Mono", monospace'; g.textAlign='center'; g.textBaseline='middle';
  for(let m=Math.ceil((cogM-50)/5)*5;m<=cogM+50;m+=5){ const t=m+varE, maj=m%10===0, [x1,y1]=at(t,r), [x2,y2]=at(t,r-(maj?10:6)); g.strokeStyle=C.ink; g.lineWidth=maj?1.6:1; g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2); g.stroke();
    const n=((m%360)+360)%360; if(n%30===0&&Math.abs(m-cogM)>7){ const [lx,ly]=at(t,r+13), card={0:'N',90:'E',180:'S',270:'W'}[n], s_=card||String(n).padStart(3,'0').slice(0,2);
      g.lineWidth=3; g.strokeStyle=C.bg; g.strokeText(s_,lx,ly); g.fillStyle=card?C.acc:C.ink; g.fillText(s_,lx,ly); } }
  const bug=(t,fill)=>{ const [ux,uy]=dir(t), [x,y]=[ox+ux*(r+1),oy+uy*(r+1)], a=Math.atan2(ux,-uy); g.save(); g.translate(x,y); g.rotate(a); g.beginPath(); g.moveTo(-8,-9); g.lineTo(8,-9); g.lineTo(8,-4); g.lineTo(0,3); g.lineTo(-8,-4); g.closePath();
    if(fill){ g.fillStyle=HDG_MAG; g.fill(); g.strokeStyle='#fff'; g.lineWidth=1; g.stroke(); } else { g.strokeStyle=HDG_MAG; g.lineWidth=2; g.stroke(); } g.restore(); };
  if(NAVB){ const inArc=t=>Math.abs((((t-Cg.deg)%360)+540)%360-180)<=55;
    for(const [t,f] of [[NAVB.brg,false],[NAVB.steer,true]]){ if(inArc(t)) bug(t,f); else { const [x,y]=at(Cg.deg+Math.sign((((t-Cg.deg)%360)+540)%360-180)*57,r); g.fillStyle=HDG_MAG; g.beginPath(); g.arc(x,y,f?4:3,0,7); g.fill(); } } }   // off the arc: a dot at its end, on that side
  const [bx,by]=at(Cg.deg,r+22), t=fmt3(cogM); g.font='700 14px "IBM Plex Mono", monospace'; const bw=g.measureText(t).width+12;
  g.fillStyle=C.ink; g.fillRect(bx-bw/2,by-10,bw,20); g.fillStyle=C.bg; g.fillText(t,bx,by+1);
  g.restore(); }
$('optHdgMode').value=HDGO.mode; $('optHdgMode').addEventListener('change',()=>{ HDGO.mode=$('optHdgMode').value; ls.set('hdgMode',HDGO.mode); render(); if(document.body.classList.contains('fsm')) setTimeout(fsHudPos,50); });
if(window.ResizeObserver){ const ro=new ResizeObserver(()=>{ if(st.pos) hdgTapeDraw(variation(st.pos[0],st.pos[1])); }); ro.observe($('nTapeCv')); ro.observe($('tapeACv')); }
function navUI(la,lo,varE){ const now=Date.now(), W=navWind(la,lo), gsNow=st.gs!=null&&st.gs>=20? st.gs : null;
  const set=(id,v)=>{ const e=$(id); if(e.textContent!==v) e.textContent=v; };
  // HDG: the compass (with the learnt alignment); in the simulator the sim's track
  let hd=null; if(st.sim&&st.trk!=null) hd={deg:st.trk, src:'sim'}; else if(st.compass!=null) hd={deg:norm(cmpTrue()+(CMP.n>=CMP_MIN?CMP.off:0)), src:'cmp'};
  set('nHdgV', hd? fmt3(hd.deg-varE) : '—');
  set('nHdgS', !hd? 'no compass' : hd.src==='sim'? 'sim: track' : st.trk!=null&&st.gs>20? 'drift '+navLR(((st.trk-hd.deg+540)%360)-180)+'°' : CMP.n>=CMP_MIN? 'aligned' : 'not aligned');
  // targets
  const dct=FP&&FP.dct&&GO, fpT=FP&&!FP.dct&&FP.pts[FP.i], nx= fpT? {c:fpT.c||fpT.n,la:fpT.la,lo:fpT.lo} : GO? {c:GO.c||GO.n,la:GO.la,lo:GO.lo} : null;
  const last=FP&&!dct? FP.pts[FP.pts.length-1] : null; let dest= last&&last!==fpT? {c:last.c||last.n,la:last.la,lo:last.lo} : null;
  // GS, and the wind along your track
  { let t=''; if(W&&st.trk!=null&&st.gs>20){ const c=W.kt*Math.cos((W.dir-st.trk)*R); t=(c>=0?'HW ':'TW ')+Math.round(Math.abs(c)); }
    const wv=$('sWind').textContent; if(wv&&tilesOffNow().has('trk')) t=t? t+' · '+wv.replace(/^W\/V /,'') : wv;   // TRK hidden (a heading tape): its GPS wind goes on the GS tile
    set('sGsW',t); }   // on the GS tile (the nav row's own GS tile went: Michael "Dedup the tiles")   // on the GS tile (the nav row's own GS tile went: Michael "Dedup the tiles")
  if(!nx){ NAVB=null; hdgTapeDraw(varE); for(const id of ['nToV','nTotV']) set(id,'—'); set('nToS','no waypoint / Go to'); set('nTotS',''); set('nToD',''); set('nTotD',''); return; }
  // →HDG to the next point
  const [dN,bN]=distBrg(la,lo,nx.la,nx.lo), triN= W? windTri(bN,W.tas,W.dir,W.kt) : null, hN= triN? triN.hdg : bN;
  set('nToV', fmt3(hN-varE)); NAVB={brg:bN, steer:hN, c:nx.c, d:dN, w:!!triN}; hdgTapeDraw(varE);
  set('nToS', `${String(nx.c||'').slice(0,8)} ${dN<10?dN.toFixed(1):Math.round(dN)} NM${triN? ' WCA '+navLR(triN.wca)+'°' : ' · no wind'}`);
  $('nTo').title=`Heading to steer (°M) to ${nx.c||'the next point'}${W? `, wind ${fmt3(W.dir-varE)}/${Math.round(W.kt)} (${W.src}), TAS ${Math.round(W.tas)}` : ': no wind known (GPS estimate or Plan check), so this is the plain bearing'}`;
  // TOT: next point at your GS now (else the wind triangle's, else Plan check's speed); the rest of the plan per leg
  const gsN= gsNow || (triN&&triN.gs) || (+ls.get('pcGs',90)||90);
  let tN=now+dN/gsN*3600e3, nxT=nx, eI=FP&&!FP.dct? FP.i : -1;
  // on a coast leg the next point for TOT is the leg's end, not its turn points (22 Nov 2026, Michael: "Tot includes cst
  // waypoints, dont"): the time along the turn points to it; →HDG still steers to the turn point
  if(fpT&&fpT.cg){ let pa=fpT.la, po=fpT.lo; for(let k=FP.i+1;k<FP.pts.length;k++){ const q=FP.pts[k], [L,b]=distBrg(pa,po,q.la,q.lo); tN+=L/(W? (windTri(b,W.tas,W.dir,W.kt).gs||gsN) : gsN)*3600e3; pa=q.la; po=q.lo; eI=k; if(!q.cg) break; }
    const e=FP.pts[eI]; nxT={c:e.c||e.n,la:e.la,lo:e.lo}; }
  set('nTotV', hhmmZ(tN)); set('nTotS', `${String(nxT.c||'').slice(0,8)} ${navMin(tN-now)}${gsNow?'':' at '+Math.round(gsN)+' kt'}`);
  if(dest&&eI===FP.pts.length-1) dest=null;   // the coast leg ends at the destination: one line
  if(dest){ let t=now+dN/gsN*3600e3, D=dN, pa=nx.la, po=nx.lo; for(let k=FP.i+1;k<FP.pts.length;k++){ const q=FP.pts[k], [L,b]=distBrg(pa,po,q.la,q.lo); D+=L;
      const g= W? (windTri(b,W.tas,W.dir,W.kt).gs||gsN) : gsN; t+=L/g*3600e3; pa=q.la; po=q.lo; }
    const [dD,bD]=distBrg(la,lo,dest.la,dest.lo), triD= W? windTri(bD,W.tas,W.dir,W.kt) : null;
    set('nToD', `${String(dest.c||'').slice(0,8)} ${fmt3((triD?triD.hdg:bD)-varE)} · ${Math.round(D)} NM`); set('nTotD', `${String(dest.c||'').slice(0,8)} ${hhmmZ(t)} · ${navMin(t-now)}`);
    $('nTot').title=`Time over target (UTC): ${nxT.c} ${hhmmZ(tN)} (${new Date(tN).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'})} local), ${dest.c} ${hhmmZ(t)} (${new Date(t).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'})} local) along the plan`; }
  else { set('nToD',''); set('nTotD',''); $('nTot').title=`Time over target (UTC): ${nxT.c} ${hhmmZ(tN)} (${new Date(tN).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'})} local)`; } }
// Time to an aerodrome along the flight plan (21 Nov 2026, Michael: the inbound call's "estimate circuit at time mm" should
// follow a coast route and the waypoints on the way): when the aerodrome is a plan point at or after the active one (not
// during a direct-to), your position -> the active point at your GS now (else the wind triangle's, else Plan check's speed),
// then each leg to it at its own wind-triangle GS, as the TOT tile does. null otherwise (the caller uses the straight line).
function planEtaTo(ad){ if(!ad||!FP||FP.dct||!st.pos||!FP.pts[FP.i]) return null;
  let j=-1; for(let k=FP.i;k<FP.pts.length;k++){ const q=FP.pts[k]; if(q.cg) continue; if(q.c===ad.i||distBrg(q.la,q.lo,ad.la,ad.lo)[0]<0.5){ j=k; break; } }
  if(j<0) return null;
  const [la,lo]=st.pos, W=navWind(la,lo), gsNow=st.gs!=null&&st.gs>=20? st.gs : null, nx=FP.pts[FP.i], [dN,bN]=distBrg(la,lo,nx.la,nx.lo);
  const triN= W? windTri(bN,W.tas,W.dir,W.kt) : null, gsN= gsNow || (triN&&triN.gs) || (+ls.get('pcGs',90)||90);
  let t=Date.now()+dN/gsN*3600e3, D=dN, pa=nx.la, po=nx.lo;
  for(let k=FP.i+1;k<=j;k++){ const q=FP.pts[k], [L,b]=distBrg(pa,po,q.la,q.lo); D+=L; const g= W? (windTri(b,W.tas,W.dir,W.kt).gs||gsN) : gsN; t+=L/g*3600e3; pa=q.la; po=q.lo; }
  return {t, D, legs:j-FP.i}; }
function rowCls(el,c){ const off=el.classList.contains('off'); el.className=c; if(off) el.classList.add('off'); }
function lastLightUI(){ if(!st.pos){ $('sLast').textContent=''; $('sLastRow').hidden=true; return; }
  const t=Date.now(), L=lastLight(st.pos[0],st.pos[1],t), loc=ms=>new Date(ms).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'});
  if(!L.ll){ $('sLast').textContent=''; $('sLastRow').hidden=true; return; }
  const m=(L.ll-t)/60e3, row=$('sLastRow');
  $('sLast').textContent= L.night? 'night' : 'last '+hhmmZ(L.ll);
  if(L.night){ row.hidden=false; rowCls(row,'st nxcls warn'); row.innerHTML=`<small>NIGHT</small><b style="color:var(--warn)">after last light</b><span>${hhmmZ(L.ll)} (${loc(L.ll)})${L.fl?' · first light '+hhmmZ(L.fl)+' ('+loc(L.fl)+')':''}</span>`; return; }
  if(m>30){ row.hidden=true; return; }
  row.hidden=false; rowCls(row,'st nxcls'+(m<=10?' warn':' amber'));
  row.innerHTML=`<small>LAST LIGHT</small><b style="color:${m<=10?'var(--warn)':'var(--accent)'}">in ${Math.max(0,Math.round(m))} min</b><span>${hhmmZ(L.ll)} (${loc(L.ll)}) · end of civil twilight here</span>`; }
setInterval(()=>{ try{ lastLightUI(); }catch(e){} },20000);
/* ---------- fuel timer (rcnz_fuel) and range ----------
   FUEL {fob (fuel set, L or USG), burn (per hour), res (reserve min, null = CASA), run (ms the timer ran since fob was set),
   on (running), t1 (ms it was last started), auto (start ≥40 kt, stop after 3 min <5 kt), rem (reminder min, 0 off)}. */
let FUEL=Object.assign({fob:null,burn:null,res:null,run:0,on:false,t1:0,auto:true,rem:0},ls.get('fuel',{}));
const fuSave=()=>ls.set('fuel',FUEL);
const fuUnit=()=>{ const P=typeof wbCur==='function'&&wbCur(); return P&&P.u==='lb'? 'USG' : 'L'; };
function fuSet(fob,burn){ if(fob!=null) { FUEL.fob=fob; FUEL.run=0; if(FUEL.on) FUEL.t1=Date.now(); FUEL.remT=Date.now(); } if(burn!=null) FUEL.burn=burn; fuSave(); }
function fuStart(){ if(FUEL.on||FUEL.fob==null) return; FUEL.on=true; FUEL.t1=Date.now(); FUEL.remT=Date.now(); fuSave(); }
function fuStop(){ if(!FUEL.on) return; FUEL.run+=Date.now()-FUEL.t1; FUEL.on=false; fuSave(); }
// -> null (not set up) or {left, used, ranMs, resMin, resQ, endMin (to the reserve), gs, rangeNM, heli, night}
function fuState(t=Date.now()){ if(FUEL.fob==null||!(FUEL.burn>0)) return null;
  const ranMs=FUEL.run+(FUEL.on? t-FUEL.t1 : 0), used=FUEL.burn*ranMs/3600e3, left=FUEL.fob-used;
  const here=st.pos? {la:st.pos[0],lo:st.pos[1]} : null, R_=reserveFuel(here,here,t,t+Math.max(0,left/FUEL.burn)*3600e3);
  const resMin= FUEL.res!=null&&FUEL.res>=0? +FUEL.res : R_.casa, resQ=FUEL.burn*resMin/60, endMin=(left-resQ)/FUEL.burn*60;
  const gs= st.gs>=40? st.gs : (+ls.get('pcGs',90)||90);
  // wind for the Range picture: the GPS estimate while flying (under 20 min old), else the wind entered in Plan check
  let wind=null; const W=pcWind();
  if(st.gs>=40&&WIND.est&&t-WIND.est.t<20*60e3&&WIND.est.spd>=3) wind={dir:WIND.est.from,kt:WIND.est.spd,tas:WIND.est.tas,src:'GPS'};
  else if(W&&W.src==='set') wind={dir:W.dir,kt:W.kt,tas:+ls.get('pcGs',90)||90,src:'entered'};
  return {left, used, ranMs, resMin, resQ, endMin, gs, rangeNM:Math.max(0,endMin/60*gs), casa:R_.casa, wind}; }
const fuHM=m=>{ const n=Math.max(0,Math.round(m)); return Math.floor(n/60)+':'+String(n%60).padStart(2,'0'); };
let fuSlow=0;
function fuTick(){ const t=Date.now();
  if(FUEL.auto&&FUEL.fob!=null){ if(!FUEL.on&&st.gs>=40){ fuStart(); }
    else if(FUEL.on){ if(st.gs!=null&&st.gs<5){ if(!fuSlow) fuSlow=t; else if(t-fuSlow>3*60e3){ fuStop(); fuSlow=0; } } else fuSlow=0; } }
  const S=fuState(t), row=$('sFuel'), u=fuUnit();
  if(!S){ row.hidden=true; return; }
  const cls= S.endMin<=0? ' warn' : S.endMin<30? ' amber' : '';
  row.hidden=false; rowCls(row,'st nxcls fuel'+cls);
  row.innerHTML=`<small>FUEL${FUEL.on?'':' ⏸'}</small><b style="color:${S.endMin<=0?'var(--warn)':S.endMin<30?'var(--accent)':'var(--ink)'}">${Math.round(S.left)} ${u}</b><span>${S.endMin<=0?'<b>at or below your reserve</b>':fuHM(S.endMin)+' to reserve'} · ${Math.round(S.rangeNM)} NM at ${Math.round(S.gs)} kt · reserve ${S.resMin} min${FUEL.on?'':' · timer stopped'} · ran ${fuHM(S.ranMs/60e3)}</span>`;
  if(FUEL.on&&FUEL.rem>0&&t-(FUEL.remT||FUEL.t1)>=FUEL.rem*60e3){ FUEL.remT=t; fuSave();
    try{ navigator.vibrate&&navigator.vibrate([200,100,200]); }catch(e){}
    if('speechSynthesis' in window){ try{ const m=Math.max(0,Math.round(S.endMin)); speechSynthesis.speak(new SpeechSynthesisUtterance(`Fuel check. ${Math.round(S.left)} ${u==='L'?'litres':'gallons'}. ${Math.floor(m/60)?Math.floor(m/60)+' hour'+(Math.floor(m/60)>1?'s ':' '):''}${m%60} minutes to reserve.`)); }catch(e){} } }
  if($('fuDlg').open) fuUI(); }
setInterval(()=>{ try{ fuTick(); }catch(e){} },5000);
/* ---------- spoken alerts (Options → Spoken alerts; rcnz_say {cls, sig, fq, sar, chk}) ----------
   say(key, text, gap): spoken once per key within gap ms. SAY.log keeps the last few (tests, diagnostics). */
const SAY=Object.assign({cls:true,sig:true,fq:false,sar:true,chk:true},ls.get('say',{})); SAY.log=[];
const SAYT=new Map();
const SAY_D=['zero','one','two','three','four','five','six','seven','eight','niner'];
const sayFreq=f=>String(f).split('').map(c=>c==='.'?'decimal':/\d/.test(c)?SAY_D[+c]:'').filter(Boolean).join(' ');
const sayCode=c=>String(c).replace(/(\d)/g,' $1').trim();
const sayUnit=u=>titleCase(String(u||'')).replace(/\s*\([^)]*\)/g,'').replace(/\bCtr\b/,'Centre').replace(/\bApp\b/,'Approach').replace(/\bTwr\b/,'Tower').replace(/\bDep\b/,'Departures').replace(/\bGnd\b/,'Ground').replace(/ E$/,' East').replace(/ W$/,' West').trim();
const SAY_WX={SEV:'severe',MOD:'moderate',TURB:'turbulence',ICE:'icing',MTW:'mountain waves',TS:'thunderstorms',TSGR:'thunderstorms with hail',EMBD:'embedded',OBSC:'obscured',FRQ:'frequent',SQL:'squall line',ISOL:'isolated',OCNL:'occasional',CB:'cumulonimbus',VA:'volcanic ash',DS:'dust storm',SS:'sand storm',RDOACT:'radioactive',CLD:'cloud',FZRA:'freezing rain',BKN:'broken',OVC:'overcast',SFC:'surface',VIS:'visibility',HVY:'heavy',WIND:'wind'};
const sayWx=w=>String(w||'').split(/\s+/).map(x=>SAY_WX[x]||x.toLowerCase()).join(' ');
function say(key,txt,gap=0){ const t=Date.now(), last=SAYT.get(key); if(last!=null&&(!gap||t-last<gap)) return false; SAYT.set(key,t);
  SAY.log.push({t,key,txt}); if(SAY.log.length>40) SAY.log.shift();
  if(!('speechSynthesis' in window)) return false;
  try{ const u=new SpeechSynthesisUtterance(txt); u.rate=1.05; speechSynthesis.speak(u); return true; }catch(e){ return false; } }
// new CTAF / AREA frequency: a value that has held for 3 s and differs from the last one spoken (the first one isn't spoken)
const SAYF={};
function sayFqTick(){ if(!st.pos) return; const t=Date.now();
  for(const [id,lbl,val,who] of [['sCtafBox','sCtafLbl','sCtaf','sCtafCn'],['sAreaBox','sAreaLbl','sArea','sAreaWho']]){
    const box=$(id), f=($(val).textContent||'').trim(); if(!box||!/^\d{3}\.\d{1,3}$/.test(f)) continue;
    const lab=$(lbl).textContent.trim(), v=lab+'|'+f, S=SAYF[id]||(SAYF[id]={v:null,t:0,said:null});
    if(v!==S.v){ S.v=v; S.t=t; if(S.said==null) S.said=v; continue; }
    if(S.said===v||t-S.t<3000) continue; S.said=v;
    if(!SAY.fq||box.hidden||box.classList.contains('off')) continue;
    const name=sayUnit(($(who).textContent||'').split(' · ')[0]);
    say('fq|'+id+'|'+v, `${name||lab}, ${lab==='CTAF'||lab==='AREA'||!name?'':lab.replace(/^TWR /,'tower ')+', '}${sayFreq(f)}`.replace(/, ,/g,','), 60e3); } }
setInterval(()=>{ try{ sayFqTick(); }catch(e){} },1000);
function sayOpts(){ for(const el of document.querySelectorAll('#optsSay [data-say]')) el.checked=!!SAY[el.dataset.say];
  $('saySt').textContent= 'speechSynthesis' in window? 'Uses the phone\'s text-to-speech, through the speaker or your headset (Bluetooth / audio cable). Turn the media volume up.' : 'This browser has no text-to-speech: nothing will be spoken.'; }
$('optsSay').addEventListener('change',e=>{ const k=e.target.dataset&&e.target.dataset.say; if(!k) return; SAY[k]=e.target.checked; const {log,...o}=SAY; ls.set('say',o); });
$('sayTest').onclick=()=>{ SAYT.delete('test'); say('test','Class D ahead, 3 miles, Tauranga Tower, '+sayFreq('118.3')); };
sayOpts();

/* ---------- audio input test (20 Nov 2026, Michael: transcribe radio calls through the Bose A30; first find out what the tablet can hear).
   Lists audio inputs, meters the chosen one (peak and RMS in dBFS), records 30 s with MediaRecorder, plays it back, saves it.
   Nothing is sent anywhere; stops when Options closes. */
const AUD={st:null, ac:null, an:null, raf:0, rec:null, chunks:[], blob:null, url:'', pk:-99, pkT:0, hist:[]};
function audSt(t){ $('audSt').textContent=t||''; }
async function audList(keep){
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){ audSt('This browser can\'t use a microphone here (it needs https and a current Chrome).'); return; }
  try{ if(!keep){ const t=await navigator.mediaDevices.getUserMedia({audio:true}); t.getTracks().forEach(x=>x.stop()); } }   // asks permission, so the inputs have names
  catch(e){ audSt(e.name==='NotAllowedError'? 'Microphone blocked: allow it for this site (the padlock or tune icon by the address, Permissions → Microphone).' : 'No microphone: '+e.message); return; }
  const L=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='audioinput'), sel=$('audDev'), was=sel.value;
  sel.innerHTML=L.map((d,i)=>`<option value="${esc(d.deviceId)}">${esc(d.label||('Input '+(i+1)))}</option>`).join('')||'<option value="">(no inputs)</option>';
  if(L.some(d=>d.deviceId===was)) sel.value=was;
  sel.disabled=!L.length; $('audGo').disabled=!L.length;
  const bt=L.filter(d=>/bluetooth|bose|a30|headset|hands.?free|sco/i.test(d.label)), usb=L.filter(d=>/usb/i.test(d.label));
  audSt(`${L.length} input${L.length===1?'':'s'}${bt.length?' · headset: '+bt.map(d=>d.label).join(', '):''}${usb.length?' · USB: '+usb.map(d=>d.label).join(', '):''}. `+
    (bt.length||usb.length? '' : 'No headset or USB input listed: check it\'s connected, then List inputs again.')); }
function audStop(){ cancelAnimationFrame(AUD.raf); AUD.raf=0; if(AUD.rec&&AUD.rec.state!=='inactive') try{ AUD.rec.stop(); }catch(e){}
  if(AUD.st) AUD.st.getTracks().forEach(t=>t.stop()); AUD.st=null; if(AUD.ac) try{ AUD.ac.close(); }catch(e){} AUD.ac=null; AUD.an=null; AUD.src=null; STT.node=null; sttRow();
  $('audGo').textContent='Listen'; $('audRec').disabled=true; audDraw(null); }
async function audStart(){
  audStop(); const raw=$('audRaw').checked, id=$('audDev').value;
  const c={deviceId:id?{exact:id}:undefined, echoCancellation:!raw, noiseSuppression:!raw, autoGainControl:!raw, channelCount:1};
  try{ AUD.st=await navigator.mediaDevices.getUserMedia({audio:c}); }catch(e){ audSt('Couldn\'t open that input: '+(e.message||e.name)); return; }
  const tr=AUD.st.getAudioTracks()[0], S=tr.getSettings?tr.getSettings():{};
  $('audInfo').textContent=`${tr.label||'input'} · ${S.sampleRate?S.sampleRate+' Hz':'rate ?'}${S.channelCount?' · '+S.channelCount+' ch':''} · echo cancel ${S.echoCancellation?'on':'off'}, noise suppression ${S.noiseSuppression?'on':'off'}, auto gain ${S.autoGainControl?'on':'off'}`+
    (/bluetooth|headset|hands.?free|sco/i.test(tr.label)? ' · Bluetooth headsets send call-quality audio (8–16 kHz) while the tablet listens to them.':'');
  AUD.ac=new (window.AudioContext||window.webkitAudioContext)(); AUD.ac.resume&&AUD.ac.resume().catch(()=>{}); AUD.an=AUD.ac.createAnalyser(); AUD.an.fftSize=2048;
  AUD.src=AUD.ac.createMediaStreamSource(AUD.st); AUD.src.connect(AUD.an); if(STT.on||STT.sink) sttAttach(); AUD.pk=-99; AUD.hist=[];
  $('audGo').textContent='Stop'; $('audRec').disabled=typeof MediaRecorder==='undefined'; audSt('Listening. Nothing is recorded until you tap Record.');
  const buf=new Float32Array(AUD.an.fftSize);
  const tick=()=>{ if(!AUD.an) return; AUD.an.getFloatTimeDomainData(buf); let p=0,q=0; for(const v of buf){ const a=Math.abs(v); if(a>p) p=a; q+=v*v; }
    const db=x=>x>0? Math.min(0,Math.max(-60,20*Math.log10(x))) : -60, P=db(p), R=db(Math.sqrt(q/buf.length)), t=performance.now();
    if(P>AUD.pk||t-AUD.pkT>1500){ AUD.pk=P; AUD.pkT=t; }
    AUD.hist.push(R); if(AUD.hist.length>240) AUD.hist.shift();
    audDraw({P,R,pk:AUD.pk}); AUD.raf=requestAnimationFrame(tick); };
  tick(); }
function audDraw(m){ const cv=$('audMeter'), w=cv.clientWidth||300, h=34, k=devicePixelRatio||1;
  if(cv.width!==Math.round(w*k)){ cv.width=Math.round(w*k); cv.height=Math.round(h*k); }
  const g=cv.getContext('2d'); g.setTransform(k,0,0,k,0,0); g.clearRect(0,0,w,h); if(!m) return;
  const X=db=>(db+60)/60*w;
  g.fillStyle=cssv('--dim'); g.globalAlpha=.35; const H=AUD.hist; for(let i=0;i<H.length;i++){ const y=h-2-(H[i]+60)/60*(h-16); g.fillRect(w-(H.length-i)*w/240,y,w/240+0.5,h-2-y); } g.globalAlpha=1;
  g.fillStyle=m.P>-3?'#e3161b':m.P>-12?'#e0a020':'#2fa84f'; g.fillRect(0,2,X(m.R),8);
  g.fillStyle=cssv('--ink'); g.fillRect(X(m.pk)-1,0,2,12);
  g.font='600 10px '+(cssv('--f-mono')||'monospace'); g.textBaseline='bottom'; g.fillText(`RMS ${m.R.toFixed(0)} dBFS · peak ${m.pk.toFixed(0)}`,4,h-2); }
function audRec(){ if(!AUD.st) return; if(AUD.rec&&AUD.rec.state==='recording'){ AUD.rec.stop(); return; }
  const types=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'], ty=types.find(t=>MediaRecorder.isTypeSupported&&MediaRecorder.isTypeSupported(t))||'';
  try{ AUD.rec=new MediaRecorder(AUD.st,ty?{mimeType:ty}:undefined); }catch(e){ audSt('Can\'t record here: '+e.message); return; }
  AUD.chunks=[]; const t0=Date.now(); AUD.recT=t0;
  AUD.rec.ondataavailable=e=>{ if(e.data&&e.data.size) AUD.chunks.push(e.data); };
  AUD.rec.onstop=()=>{ clearInterval(AUD.cd); clearTimeout(AUD.to); $('audRec').textContent='Record 30 s';
    AUD.blob=new Blob(AUD.chunks,{type:AUD.rec.mimeType||ty||'audio/webm'}); if(AUD.url) URL.revokeObjectURL(AUD.url); AUD.url=URL.createObjectURL(AUD.blob);
    const el=$('audEl'); el.src=AUD.url; el.hidden=false; $('audPlay').disabled=$('audSave').disabled=!AUD.blob.size;
    $('sttRecB').disabled=!AUD.blob.size;
    audSt(`Recorded ${Math.round((Date.now()-t0)/1000)} s (${(AUD.blob.size/1024).toFixed(0)} KB). Play it back through the headset to hear what the tablet got.`); };
  AUD.rec.start(1000); $('audRec').textContent='Stop recording';
  AUD.cd=setInterval(()=>audSt(`Recording… ${30-Math.round((Date.now()-t0)/1000)} s left`),500); AUD.to=setTimeout(()=>{ if(AUD.rec&&AUD.rec.state==='recording') AUD.rec.stop(); },30000); }
$('audList').onclick=()=>audList();
$('audGo').onclick=()=>{ if(AUD.st) { audStop(); audSt('Stopped.'); } else audStart(); };
$('audDev').onchange=$('audRaw').onchange=()=>{ if(AUD.st) audStart(); };
$('audRec').onclick=audRec;
$('audPlay').onclick=()=>{ const el=$('audEl'); el.currentTime=0; el.play().catch(e=>audSt('Can\'t play: '+e.message)); };
$('audSave').onclick=()=>{ if(!AUD.blob) return; const ext=/mp4/.test(AUD.blob.type)?'m4a':/ogg/.test(AUD.blob.type)?'ogg':'webm';
  const a=document.createElement('a'); a.href=AUD.url; a.download=`Audio test ${new Date().toISOString().slice(0,16).replace(/[T:]/g,'-')}.${ext}`; document.body.appendChild(a); a.click(); a.remove(); };
$('optsDlg').addEventListener('close',()=>{ if(AUD.st&&!STT.on){ audStop(); audSt('Stopped when Options closed.'); } });
if(navigator.mediaDevices&&navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange',()=>{ if(!$('audDev').disabled) audList(true); });

/* ---------- offline speech-to-text (20 Nov 2026, Michael: "Add the offline speech decoder"). Whisper English-only (tiny.en / base.en,
   8-bit ONNX from Hugging Face onnx-community) through Transformers.js 4.3.2 + ONNX Runtime Web (WebAssembly), vendored in
   ../app/lib/transformers; runs in ../app/lib/stt/worker3.js (a changed worker needs a new file name: ../app/lib/ is cached for good).
   Whisper is given a prompt of local names (sttPrompt: aerodromes within 30 NM with Tower/Ground/Approach where ERSA has them, VFR
   points within 20 NM, your type and callsign, common words), which fixes most place names ("Murabintaur" -> "Moorabbin Tower"). The model downloads once (Transformers.js keeps it in Cache Storage
   'transformers-cache', which the service worker keeps across builds); the lib files are kept by the service worker.
   Audio: the Audio input test's stream -> AudioWorklet tap -> 20 ms blocks -> energy detector over a moving noise floor
   (STT.sens dB above it, 0.3 s pre-roll, ends after 0.7 s quiet, 25 s max) -> each transmission resampled to 16 kHz
   (OfflineAudioContext) -> worker -> text. Whisper's stock outputs for silence/noise are dropped. Nothing leaves the device. */
const STT_M={tiny:{id:'onnx-community/whisper-tiny.en', mb:41, n:'Standard model (41 MB)'}, base:{id:'onnx-community/whisper-base.en', mb:77, n:'Better model (77 MB, about 2x slower)'}};
const STT_CACHE='transformers-cache';
const STT={eng:ls.get('sttEng','whisper')==='web'?'web':'whisper', lid:0, meT:0, sink:null, on:false, model:STT_M[ls.get('sttModel')]? ls.get('sttModel') : 'tiny', sens:+(ls.get('sttSens')||11), w:null, ready:false, loading:false, wmodel:'',
  busy:false, q:[], log:[], id:0, node:null, have:{}, prog:{}, blk:[], blkN:0, floor:-60, seg:null, pre:[], quiet:0, voiced:0, drop:0, ms:[]};
const STT_JUNK=/^[\s.,!?-]*$|^\s*[\[(][^\])]*[\])]\s*$|^\s*(thank you( (very much|for watching|so much))?|thanks for watching|you|bye|okay|so|\.\.\.|please subscribe.*)[.!]?\s*$/i;
function sttSt(t){ $('sttSt').textContent=t||''; }
async function sttHave(k){ try{ const c=await caches.open(STT_CACHE), keys=(await c.keys()).map(r=>r.url), id=STT_M[k].id;
    return keys.some(u=>u.includes(id)&&/encoder_model_quantized\.onnx/.test(u)) && keys.some(u=>u.includes(id)&&/decoder_model_merged_quantized\.onnx/.test(u)); }catch(e){ return false; } }
async function sttModelUI(){ const sel=$('sttModel');
  for(const k in STT_M) STT.have[k]=await sttHave(k);
  sel.innerHTML=Object.entries(STT_M).map(([k,m])=>`<option value="${k}">${m.n}${STT.have[k]?' · stored':''}</option>`).join(''); sel.value=STT.model;
  const h=STT.have[STT.model]; $('sttDl').hidden=h; $('sttDel').hidden=!h||STT.loading; $('sttDl').disabled=STT.loading||!navigator.onLine;
  if(!STT.loading) $('sttMSt').textContent= h? (STT.ready&&STT.wmodel===STT.model? 'Model stored and loaded: works without signal.' : 'Model stored on this tablet: works without signal.')
    : navigator.onLine? `Not on this tablet yet: Download model (${STT_M[STT.model].mb} MB, once).` : 'Not on this tablet yet, and no signal to download it.';
  $('sttOn').checked=STT.on; $('sttSens').value=String(STT.sens); $('sttRecB').disabled=!(AUD.blob&&AUD.blob.size); }
function sttLoad(){ if(STT.ready&&STT.wmodel===STT.model) return Promise.resolve(true);
  if(STT.loading) return STT.loading;
  if(STT.w){ STT.w.terminate(); STT.w=null; STT.ready=false; }
  const base=new URL('../app/lib/transformers/',location.href).href, m=STT.model;
  STT.prog={}; STT.loading=new Promise(res=>{
    let w; try{ w=STT.w=new Worker(new URL('../app/lib/stt/worker3.js',location.href).href,{type:'module'}); }catch(e){ $('sttMSt').textContent='This browser can\'t run the speech model: '+e.message; STT.loading=false; return res(false); }
    w.onmessage=e=>{ const d=e.data;
      if(d.t==='prog'){ const p=d.p; if(p.file&&p.total) STT.prog[p.file]=[p.loaded||0,p.total]; if(p.status==='done'&&p.file&&STT.prog[p.file]) STT.prog[p.file][0]=STT.prog[p.file][1];
        const big=Object.values(STT.prog).filter(x=>x[1]>1e6), L=big.reduce((a,x)=>a+x[0],0), T=big.reduce((a,x)=>a+x[1],0);
        $('sttMSt').textContent= T? `Loading the model… ${(L/1048576).toFixed(0)} / ${(T/1048576).toFixed(0)} MB` : 'Loading the model…'; }
      else if(d.t==='ready'){ STT.ready=true; STT.wmodel=m; STT.loading=false; STT.warm=d.warm; sttModelUI(); res(true); sttNext(); }
      else if(d.t==='text') sttGot(d);
      else if(d.t==='mem'){ MEM.stt=d.wasm; MEM.sttT=Date.now(); memUI(); }
      else if(d.t==='err'){ if(d.stage==='load'){ STT.loading=false; w.terminate(); STT.w=null;
          $('sttMSt').textContent=(navigator.onLine? 'Couldn\'t load the model: ' : 'The model isn\'t on this tablet and there\'s no signal to download it. ')+d.msg.slice(0,160); sttModelUI(); res(false); }
        else { STT.busy=false; sttSt('Transcription error: '+d.msg.slice(0,160)); sttNext(); } } };
    w.onerror=e=>{ STT.loading=false; $('sttMSt').textContent='Speech model failed to start: '+(e.message||'error'); res(false); };
    w.postMessage({t:'load', base, model:STT_M[m].id}); sttModelUI(); });
  return STT.loading; }
const STT_TAP=`class T extends AudioWorkletProcessor{ constructor(){ super(); this.b=new Float32Array(2048); this.n=0; }
  process(i){ const c=i[0]&&i[0][0]; if(c){ for(let k=0;k<c.length;k++){ this.b[this.n++]=c[k]; if(this.n===2048){ this.port.postMessage(this.b); this.b=new Float32Array(2048); this.n=0; } } } return true; } }
registerProcessor('stt-tap',T);`;
async function sttAttach(){ if(STT.eng==='web'){ if((STT.on||STT.sink)&&AUD.st){ srwStop(); srwStart(); } return; }   // browser engine: (re)start on the open input's track
  if(!AUD.ac||!AUD.src||STT.node) return;
  try{ if(!AUD.wl){ const u=URL.createObjectURL(new Blob([STT_TAP],{type:'text/javascript'})); await AUD.ac.audioWorklet.addModule(u); AUD.wl=AUD.ac; }
    else if(AUD.wl!==AUD.ac){ const u=URL.createObjectURL(new Blob([STT_TAP],{type:'text/javascript'})); await AUD.ac.audioWorklet.addModule(u); AUD.wl=AUD.ac; }
    const n=new AudioWorkletNode(AUD.ac,'stt-tap'); AUD.src.connect(n); STT.node=n; STT.sr=AUD.ac.sampleRate; STT.blkN=Math.round(STT.sr*0.02); STT.blk=[]; STT.seg=null; STT.pre=[]; STT.floor=-60;
    n.port.onmessage=e=>sttFeed(e.data); }
  catch(e){ sttSt('Can\'t tap the audio here: '+e.message); } }
function sttDetach(){ srwStop(); if(STT.node){ try{ AUD.src&&AUD.src.disconnect(STT.node); }catch(e){} STT.node.port.onmessage=null; STT.node=null; } STT.seg=null; }
function sttFeed(x){ // 20 ms blocks -> detector
  let acc=STT.acc||[], have=STT.accN||0; acc.push(x); have+=x.length;
  const N=STT.blkN; let all=null;
  if(have>=N){ all=new Float32Array(have); let o=0; for(const a of acc){ all.set(a,o); o+=a.length; }
    let i=0; for(;i+N<=have;i+=N) sttBlock(all.subarray(i,i+N).slice());
    acc=i<have? [all.slice(i)] : []; have-=i; }
  STT.acc=acc; STT.accN=have; }
function sttBlock(b){ let q=0; for(const v of b) q+=v*v; const db=Math.max(-90,10*Math.log10(q/b.length+1e-12));
  // the noise floor follows the quiet parts: falls at once, rises slowly (so a long call doesn't become the floor)
  STT.floor= db<STT.floor? db : STT.floor+(db-STT.floor)*(STT.seg?0.0005:0.004);
  const loud= db>Math.max(STT.floor+STT.sens,-58);
  if(!STT.seg){ STT.pre.push(b); if(STT.pre.length>15) STT.pre.shift();
    if(loud){ STT.seg={b:STT.pre.slice(), t:Date.now()-STT.pre.length*20}; STT.pre=[]; STT.quiet=0; STT.voiced=1; } return; }
  STT.seg.b.push(b); if(loud){ STT.voiced++; STT.quiet=0; } else STT.quiet++;
  if(STT.quiet>=35||STT.seg.b.length>=1250) sttEnd(); }
function sttEnd(){ const s=STT.seg; STT.seg=null; if(!s) return;
  if(STT.sink&&(HF.quietT===Infinity||s.t<HF.quietT)) return;   // hands-free: the tablet's own voice reading an item, not you
  if(STT.voiced<15) return;   // under 0.3 s of sound: a click or a squelch burst
  const n=s.b.reduce((a,x)=>a+x.length,0), pcm=new Float32Array(n); let o=0; for(const x of s.b){ pcm.set(x,o); o+=x.length; }
  sttQueue(pcm,STT.sr,s.t); }
async function sttTo16k(pcm,sr){ if(sr===16000) return pcm;
  const oc=new OfflineAudioContext(1,Math.ceil(pcm.length*16000/sr),16000), b=oc.createBuffer(1,pcm.length,sr); b.copyToChannel(pcm,0);
  const s=oc.createBufferSource(); s.buffer=b; s.connect(oc.destination); s.start(); return (await oc.startRendering()).getChannelData(0); }
async function sttQueue(pcm,sr,t){ const x=await sttTo16k(pcm,sr); STT.q.push({id:++STT.id, pcm:x, t, sink:STT.sink||null});
  if(STT.q.length>4){ STT.q.shift(); STT.drop++; sttSt(`Behind: ${STT.drop} transmission${STT.drop>1?'s':''} skipped (the tablet can't keep up; try the standard model).`); }
  if(!STT.ready) sttLoad(); sttNext(); }
function sttNext(){ if(STT.busy||!STT.ready||!STT.q.length) return; const j=STT.q.shift(); STT.busy=j; if(STT.sink&&!j.sink) j.sink=STT.sink;
  sttSt(`Working on a ${(j.pcm.length/16000).toFixed(1)} s transmission…${STT.q.length?' ('+STT.q.length+' waiting)':''}`);
  STT.w.postMessage({t:'run', id:j.id, pcm:j.pcm, prompt:j.sink? (j.sink.prompt? j.sink.prompt() : hfPrompt()) : sttPrompt()},[j.pcm.buffer]); }
function sttPrompt(){ const p=st.pos; if(!p) return STT_WORDS;
  if(STT.pr&&distBrg(p[0],p[1],STT.pr.la,STT.pr.lo)[0]<3&&STT.pr.cs===$('cSign').value&&STT.pr.ty===$('cType').value) return STT.pr.t;
  const W=[], add=w=>{ w=String(w||'').trim(); if(w&&!W.includes(w)) W.push(w); };
  add([$('cType').value.trim(), sayCallsign($('cSign').value)].filter(Boolean).join(', '));
  const A=DATA.ap.filter(a=>a.t!=='H'&&Math.abs(a.la-p[0])<0.6&&Math.abs(a.lo-p[1])<0.75).map(a=>[distBrg(p[0],p[1],a.la,a.lo)[0],a]).filter(x=>x[0]<30).sort((x,y)=>x[0]-y[0]).slice(0,8);
  for(const [,a] of A){ const n=callName(a.n,a.i), c=(a.x||[]).some(x=>x[0]==='TWR'); add(c? n+' Tower' : n); if((a.x||[]).some(x=>/^(GND|SMC)$/.test(x[0]))) add(n+' Ground'); if((a.x||[]).some(x=>x[0]==='APP')) add(n+' Approach'); }
  for(const v of VW.filter(v=>Math.abs(v.la-p[0])<0.4&&Math.abs(v.lo-p[1])<0.5).map(v=>[distBrg(p[0],p[1],v.la,v.lo)[0],v]).filter(x=>x[0]<20).sort((x,y)=>x[0]-y[0]).slice(0,10)) add(titleCase(v[1].n));
  try{ const u=st.curBand&&st.curBand.u; if(u) add(sayUnit(String(u))); }catch(e){}
  const t=(W.join(', ')+'. '+STT_WORDS).slice(0,600);
  STT.pr={la:p[0], lo:p[1], cs:$('cSign').value, ty:$('cType').value, t}; return t; }
const STT_WORDS='Traffic, CTAF, QNH, squawk, ATIS, information, runway, circuit, downwind, base, final, inbound, taxiing, cleared, report.';
function sttGot(d){ const j=STT.busy; STT.busy=false; STT.ms.push(d.ms/1000/Math.max(0.5,d.dur)); if(STT.ms.length>20) STT.ms.shift();
  const txt=d.text.replace(/\s+/g,' ').trim();
  if(j&&j.sink){ if(STT.sink===j.sink&&txt&&!STT_JUNK.test(txt)) j.sink(txt); sttNext(); return; }   // hands-free checklist: commands, not radio
  sttLine(txt,j&&j.t||Date.now(),d.dur);
  const r=STT.ms.reduce((a,x)=>a+x,0)/STT.ms.length;
  sttSt(`Last: ${d.dur.toFixed(1)} s of audio in ${(d.ms/1000).toFixed(1)} s (about ${r.toFixed(1)}× its length).${STT.q.length?' '+STT.q.length+' waiting.':''}`);
  sttNext(); }
function sttLine(txt,t,dur){ if(!txt||STT_JUNK.test(txt)) return; const me=sttMe(txt), x={t, text:txt, dur, me, id:++STT.lid};   // one heard transmission (either engine)
  x.sug=sttSuggest(txt,me); STT.log.push(x); if(STT.log.length>300) STT.log.shift(); const rb=rbCheck(x); if(rb) x.sug=null; txLogAdd(x); if(me&&!rb) sttAlert(); sttRender(); }
const STT_NATO=['alpha|alfa','bravo','charl(?:ie|ey|y)','delta','echo','foxtrot','golf','hotel','india','juliett?e?','kilo','lima','mike','november','oscar','papa','quebec','romeo','sierra','tango','uniform','victor','whiske?y','x-?ray','yankee','zulu'];
function sttMark(t){ let h=esc(t);
  h=h.replace(/\b(1[1-3]\d)\s?(?:[.,]|decimal|point)\s?(\d{1,3})\b/gi,'<b>$1.$2</b>')
     .replace(/\b(squawk(?:ing)?)\s+(\d\s?\d\s?\d\s?\d)\b/gi,(m,a,b)=>a+' <b>'+b.replace(/\s/g,'')+'</b>')
     .replace(/\b(QNH)\s+(\d\s?\d\s?\d\s?\d?)\b/gi,(m,a,b)=>a+' <b>'+b.replace(/\s/g,'')+'</b>')
     .replace(/\b(\d{1,2},?\d{3}|\d{3,5})\s?(feet|ft)\b/gi,'<b>$1</b> $2')
     .replace(/\b(runway)\s+(\d{1,2}\s?(?:left|right|L|R)?)\b/gi,'$1 <b>$2</b>')
     .replace(/\b(information)\s+([A-Z][a-z]+)\b/g,'$1 <b>$2</b>');
  const re=sttMeRe(); if(re) h=h.replace(re,m=>'<mark>'+m+'</mark>');
  return h; }
// your callsign's last three letters, spoken (Alpha Bravo Charlie / Alfa Bravo Charley) or as letters (ABC)
function sttMeRe(){ const me=trOwnId(); if(!me||me.length<2) return null; if(STT.meRe&&STT.meRe[0]===me) return STT.meRe[1];
  const w=me.slice(-3).split('').map(c=>/[A-Z]/.test(c)? `(?:${STT_NATO[c.charCodeAt(0)-65]}|${c})` : c).join('[\\s,.-]*');
  let re=null; try{ re=new RegExp('\\b'+w+'\\b','gi'); }catch(e){} STT.meRe=[me,re]; return re; }
const sttMe=t=>{ const re=sttMeRe(); if(!re) return false; re.lastIndex=0; const r=re.test(t); re.lastIndex=0; return r; };
// your callsign heard: vibrate, a two-note chime (through the headset when it's the tablet's audio output) and the RADIO row
// marked for 30 s (21 Nov 2026, Michael chose "callsign heard"). Options: rcnz_sttMeAlert (default on).
function sttAlert(){ STT.meT=Date.now(); if(ls.get('sttMeAlert',true)===false) return;
  try{ navigator.vibrate&&navigator.vibrate([150,80,150]); }catch(e){}
  try{ const ac=STT.cac||(STT.cac=new (window.AudioContext||window.webkitAudioContext)()); ac.resume&&ac.resume();
    [[880,0],[1320,0.16]].forEach(([f,d])=>{ const o=ac.createOscillator(), g=ac.createGain(), t=ac.currentTime+d; o.frequency.value=f; o.type='sine';
      g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.3,t+0.02); g.gain.exponentialRampToValueAtTime(0.0001,t+0.14); o.connect(g).connect(ac.destination); o.start(t); o.stop(t+0.15); }); }catch(e){} }
// ATIS and clearance details in a transmission, offered to the ATIS and clearance notes (never written without a tap):
// "information Charlie", "QNH 1013" (an ATIS: the aerodrome by its name in the text, else the one atisAdNow picks), and in a
// transmission with your callsign "squawk 3401", "not above 1,500" / "climb to 3,000" / "maintain 2,500" / "flight level 95",
// "cleared …" (21 Nov 2026, Michael chose "ATIS and clearance auto-fill")
const STT_W4={alph:'A',alfa:'A',brav:'B',char:'C',delt:'D',echo:'E',foxt:'F',golf:'G',hote:'H',indi:'I',juli:'J',kilo:'K',lima:'L',mike:'M',nove:'N',osca:'O',papa:'P',queb:'Q',rome:'R',sier:'S',tang:'T',unif:'U',vict:'V',whis:'W','x-ra':'X',xray:'X','x ra':'X',yank:'Y',zulu:'Z'};
// spoken numbers as digits for the suggestions ("squawk three four zero one", "one thousand five hundred"; ICAO niner/tree/fife)
const STT_DW={zero:0,one:1,two:2,three:3,tree:3,four:4,five:5,fife:5,six:6,seven:7,eight:8,nine:9,niner:9};
function sttDigits(t){ t=t.replace(/\b(zero|one|two|three|tree|four|five|fife|six|seven|eight|nine|niner)\b/gi,w=>String(STT_DW[w.toLowerCase()]));
  return t.replace(/\b(\d{1,2})\s+thousand(?:\s+(\d)\s+hundred)?\b/gi,(m,a,b)=>String(+a*1000+(b?+b*100:0))).replace(/\b(\d)\s+hundred\b/gi,(m,a)=>String(+a*100)); }
function sttSuggest(t,me){ t=sttDigits(t); const S={}, n=s=>s.replace(/\s/g,'');
  const mi=/\binformation\s+([a-z][a-z-]{3,})/i.exec(t); if(mi){ const l=STT_W4[mi[1].toLowerCase().slice(0,4)]; if(l) S.l=l; }
  const mq=/\bQNH\s*(\d\s*\d\s*\d\s*\d?)\b/i.exec(t); if(mq){ const q=+n(mq[1]); if(q>=900&&q<=1100) S.q=q; }
  if(S.l||S.q){ let ad=null; const p=st.pos;
    if(p) for(const a of DATA.ap){ if(!a.a||Math.abs(a.la-p[0])>0.7||Math.abs(a.lo-p[1])>0.9) continue; const cn=callName(a.n,a.i); if(cn&&new RegExp('\\b'+cn.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\b','i').test(t)){ ad=a; break; } }
    if(!ad){ try{ const a=atisAdNow(); if(a&&a.a) ad=a; }catch(e){} }
    if(ad&&S.l) S.ad=ad.i; else if(ad&&S.q) S.ad=ad.i; else { delete S.l; } }
  if(me){ const sq=/\bsquawk(?:ing)?\s*(\d)\s*(\d)\s*(\d)\s*(\d)\b/i.exec(t); if(sq) S.sq=sq.slice(1).join('');
    const fl=/\b(?:flight level|FL)\s*(\d{2,3})\b/i.exec(t), lv=/\b(not above|climb(?:ing)?(?: to)?|descend(?:ing)?(?: to)?|maintain)\s+(?:altitude\s+)?(\d{1,2},?\d{3}|\d{3,5})\b/i.exec(t);
    if(lv) S.lvl=lv[1].toLowerCase()+' '+lv[2].replace(',',''); else if(fl) S.lvl='FL'+fl[1];
    const cl=/\b(cleared\b[^.]*)/i.exec(t); if(cl){ const r=cl[1].split(/,?\s+(?=(?:not above|climb|descend|maintain|squawk|QNH|report|contact)\b)/i)[0].replace(/[,\s]+$/,''); S.rt=r.trim().slice(0,90); } }
  const lab=[S.ad&&S.l? `ATIS ${S.ad} ${S.l}`:'', S.ad&&S.q? `QNH ${S.q}`:'', S.sq? `squawk ${S.sq}`:'', S.lvl||'', S.rt? 'clearance':''].filter(Boolean);
  return lab.length? {...S, lab:lab.join(' · ')} : null; }
function sttUse(id){ const x=STT.log.find(y=>y.id===id); if(!x||!x.sug) return; const S=x.sug;
  if(S.ad&&(S.l||S.q)){ const o=ATIS[S.ad]&&Date.now()-ATIS[S.ad].t<60*60e3? ATIS[S.ad] : {}; ATIS[S.ad]={l:S.l||o.l||'', q:S.q||o.q, t:Date.now()}; if(!ATIS[S.ad].l) delete ATIS[S.ad].l; }
  if(S.sq) CLR.sq=S.sq; if(S.lvl) CLR.lvl=S.lvl; if(S.rt) CLR.rt=S.rt; if(S.sq||S.lvl||S.rt){ CLR.t=Date.now(); CLR.leftT=0; }
  clrSave(); S.used=true; sttRender(); sttSt('Added to the ATIS and clearance notes: '+S.lab+'.'); render(); }
const sttUseBtn=x=>x.sug? (x.sug.used? `<small class="sttused">✓ ${esc(x.sug.lab)}</small>` : `<button type="button" class="btn sttuse" data-sug="${x.id}">Use: ${esc(x.sug.lab)}</button>`) : '';
function sttRender(){ const L=STT.log;
  $('sttLog').innerHTML=L.slice().reverse().map(x=>`<li${x.me?' class="me"':''}><i>${hhmmZ(x.t)}</i> ${sttMark(x.text)} <small>${x.dur.toFixed(0)} s</small>${rbTag(x)}${sttUseBtn(x)}</li>`).join('');
  sttRow(); }
function sttRow(){ const row=$('sStt'), rp=RP.pts.length&&!$('rpBox').hidden&&RP.tx.length;
  if(rp){ const last=RP.tx.filter(r=>r[0]<=RP.t&&RP.t-r[0]<120e3).slice(-2);   // replay: the transcripts logged on that flight, at its time
    row.hidden=!last.length; if(last.length){ rowCls(row,'st nxcls stt'+(last.some(r=>r[5])?' me':'')); row.innerHTML='<small>RADIO (replay)</small>'+last.reverse().map(r=>`<span><i>${hhmmZ(r[0])}</i> ${sttMark(r[4])}</span>`).join(''); } return; }
  const L=STT.log, now=Date.now(), last=L.filter(x=>now-x.t<120e3).slice(-2);
  if(!STT.on||!(AUD.st||SRW.on)||!last.length){ row.hidden=true; return; }
  row.hidden=false; rowCls(row,'st nxcls stt'+(STT.meT&&now-STT.meT<30e3?' me':''));
  row.innerHTML='<small>RADIO</small>'+last.reverse().map((x,i)=>`<span><i>${hhmmZ(x.t)}</i> ${sttMark(x.text)}${rbTag(x)}${i===0&&x.sug&&!x.sug.used?' '+sttUseBtn(x):''}</span>`).join(''); }
setInterval(()=>{ if(STT.on) sttRow(); },10e3);
async function sttSet(on){ STT.on=on; $('sttOn').checked=on;
  if(on){ if(STT.eng!=='web'&&!STT.have[STT.model]&&!navigator.onLine){ STT.on=false; $('sttOn').checked=false; sttSt('Download the model first (needs signal once).'); return; }
    if(STT.eng!=='web') sttLoad(); if(!AUD.st){ if($('audDev').disabled) await audList(); await audStart(); } else sttAttach();
    if(STT.eng!=='web'||!AUD.st) sttSt(AUD.st? 'Listening for transmissions…' : 'No input open: pick one above.'); }
  else { sttDetach(); STT.q=[]; sttSt('Transcription off.'); }
  sttRow(); }
/* Browser speech recognition as a second transcription engine (24 Nov 2026, Michael: "Check SpeechRecognition for
   translation, the current model is slow, so add a second option"). ls sttEng 'whisper' | 'web'. Chrome: start(track) listens
   to the input picked in Options (else the default microphone; srwTrackOk() tests it once: a browser with track support
   throws a TypeError for start(1), one without just starts); processLocally when SpeechRecognition.available says the
   offline pack is there (else Google's online service: needs signal, audio leaves the device, said in the UI); phrases
   (the same local names as Whisper's prompt) only on the device (Chrome rejects them online: phrases-not-supported).
   continuous + interimResults; restarted on end while on. Final results go through sttLine like Whisper's. */
const SRW={r:null, on:false, local:false, lang:'en-AU', track:null, t0:0, err:'', fatal:false, timer:0, noPhr:false};
const srwSR=()=>window.SpeechRecognition||window.webkitSpeechRecognition;
/* diagnostics (25 Nov 2026, Michael: "Browser speech doesn't seem to work"): what the browser offers and the last recognition
   events, under the Engine note, so a tablet that hears nothing shows where it stops */
SRW.ev=[]; SRW.av='';
function srwLog(k){ SRW.ev.push(hhmmZ(Date.now()).replace('Z','')+':'+new Date().getSeconds().toString().padStart(2,'0')+' '+k); if(SRW.ev.length>14) SRW.ev.shift(); srwDiag(); }
function srwDiag(){ const el=$('sttWebDiag'); if(!el) return; const SR=srwSR();
  el.textContent=`Browser recognition: ${SR?'yes':'no'}${SR&&SR.available?'':' (no on-device check)'} · offline pack ${SRW.av||'?'} · takes the chosen input: ${SRW.track==null?'not tested yet':SRW.track?'yes':'no (uses the microphone itself; the input test is closed while it listens)'} · ${SRW.on?'listening'+(SRW.local?' on the device':' online'):'stopped'}`+(SRW.ev.length?' · events: '+SRW.ev.join(', '):''); }
async function srwAvail(){ const SR=srwSR(); if(!SR) return {ok:false, why:'This browser has no speech recognition: use Whisper.'};
  /* on-device recognition (26 Nov 2026, Michael: "Modern implementations of the SpeechRecognition API support on-device processing
     via processLocally"): ask every English the app can use, by either API Chrome has shipped (available({langs, processLocally})
     now; availableOnDevice(lang) before), keep each raw answer for the diagnostics, prefer one on the device, then one that can be
     downloaded */
  const res={};
  for(const l of SRW_LANGS){ let r;
    try{ r= SR.available? await SR.available({langs:[l],processLocally:true}) : SR.availableOnDevice? await SR.availableOnDevice(l) : 'no on-device API'; }catch(e){ r='error: '+(e.message||e.name||e); }
    res[l]=String(r); }
  const pick=w=>SRW_LANGS.find(l=>res[l]===w), L=pick('available')||pick('downloading')||pick('downloadable');
  const local= L? res[L] : 'unavailable', lang= L||'en-AU';
  SRW.av=SRW_LANGS.map(l=>l+' '+res[l]).join(', '); srwDiag(); return {ok:true, SR, local, lang, res}; }
const SRW_LANGS=['en-AU','en-US','en-GB'];
function srwTrackOk(){ if(SRW.track!=null) return SRW.track; const SR=srwSR(); if(!SR) return SRW.track=false;
  try{ const r=new SR(); r.onerror=()=>{}; r.start(1); try{ r.abort(); }catch(e){} SRW.track=false; }catch(e){ SRW.track= e instanceof TypeError||e.name==='TypeError'; }
  return SRW.track; }
async function srwUI(){ const web=STT.eng==='web'; $('sttEng').value=STT.eng; for(const id of ['sttWhRow','sttMSt','sttSensRow']) $(id).style.display=web?'none':''; $('sttWebRow').hidden=!web;
  if(!web){ $('sttEngSt').textContent='Whisper runs on the tablet: works without signal once the model is downloaded, but takes a few seconds per call (about '+(STT.ms.length? (STT.ms.reduce((a,x)=>a+x,0)/STT.ms.length).toFixed(1)+'×' : '0.3× on a desktop, slower on a tablet;')+' the call\'s length).'; return; }
  const A=await srwAvail(); $('sttWebInst').hidden=!(A.ok&&(A.local==='downloadable'||A.local==='downloading'));
  $('sttEngSt').textContent= !A.ok? A.why : A.local==='available'? `Fast, on this tablet (${A.lang} offline pack): works without signal and nothing leaves the device.` :
    A.local==='downloadable'||A.local==='downloading'? 'Fast. Install the offline pack (once, with signal) to use it without signal; until then it uses Google\'s online speech service: the audio goes to Google and it needs signal.' :
    'Fast, but this browser has no offline pack: it uses Google\'s online speech service (the audio goes to Google, needs signal). Whisper works offline.'; }
async function srwInstall(){ const A=await srwAvail(); if(!A.ok||!A.SR.install) return; $('sttWebInst').disabled=true; $('sttEngSt').textContent='Installing the offline speech pack…';
  let ok=false; try{ ok= A.SR.install? await A.SR.install({langs:[A.lang],processLocally:true}) : A.SR.installOnDevice? await A.SR.installOnDevice(A.lang) : false; }catch(e){ srwLog('install failed: '+(e.message||e.name)); } $('sttWebInst').disabled=false; await srwUI(); if(!ok) $('sttEngSt').textContent+=' (The install didn\'t finish: try again with signal.)';
  if(SRW.on){ srwStop(); srwStart(); } }
function srwPhrases(){ return sttPrompt().split(/[,.]\s*/).map(x=>x.trim()).filter(x=>x&&x.length<40).slice(0,60); }
async function srwStart(){ if(SRW.on) return true; const A=await srwAvail(); if(!A.ok){ sttSt(A.why); return false; }
  SRW.force=$('sttForceLocal').checked; SRW.SR=A.SR; SRW.local=A.local==='available'||SRW.force; SRW.lang=A.lang; SRW.on=true; SRW.fatal=false; srwTrackOk();
  if(!SRW.track&&AUD.st){ audStop(); srwLog('closed the input test (the browser needs the microphone)'); }   // a phone can't usually capture the microphone twice
  srwGo(); return true; }
function srwGo(){ if(!SRW.on) return; const r=new SRW.SR(); r.lang=SRW.lang; r.continuous=true; r.interimResults=true; r.maxAlternatives=1;
  if('processLocally' in r) r.processLocally=SRW.local; else if('mode' in r&&SRW.local) r.mode='ondevice-preferred';   // the earlier API
  if(SRW.local&&window.SpeechRecognitionPhrase&&!SRW.noPhr){ try{ r.phrases=srwPhrases().map(t=>new SpeechRecognitionPhrase(t,5)); }catch(e){} }
  if(r.addEventListener) for(const k of ['start','audiostart','soundstart','speechstart','speechend','audioend','nomatch']) r.addEventListener(k,()=>srwLog(k));
  r.onresult=e=>{ { const R=e.results[e.results.length-1]; srwLog(R&&R.isFinal? 'result' : 'hearing'); } for(let i=e.resultIndex;i<e.results.length;i++){ const R=e.results[i], t=R[0]&&R[0].transcript||''; if(!SRW.t0) SRW.t0=Date.now();
      if(R.isFinal){ const t0=SRW.t0; SRW.t0=0; srwFinal(t,t0); } else if(t.trim()) sttSt('Hearing: '+t.trim()); } };
  r.onerror=e=>{ SRW.err=e.error||''; srwLog('error: '+SRW.err+(e.message?' ('+e.message+')':''));
    if(SRW.err==='phrases-not-supported'){ SRW.noPhr=true; return; }
    if(SRW.err==='language-not-supported'&&SRW.local){ SRW.local=false; if(SRW.force) sttSt('The browser won\'t recognise '+SRW.lang+' on the device: using its online service.');
      /* restart online now: Chrome on a Pixel refuses at the start and sends no end event, which the restart waited for (26 Nov 2026) */
      r.onend=null; if(SRW.r===r) SRW.r=null; try{ r.abort(); }catch(e){} srwLog('on-device refused: online'); clearTimeout(SRW.timer); SRW.err=''; SRW.timer=setTimeout(srwGo,300); return; }
    if(SRW.err==='not-allowed'||SRW.err==='service-not-allowed'||SRW.err==='audio-capture'){ SRW.fatal=true; sttSt(SRW.err==='audio-capture'? 'Speech recognition couldn\'t open the input.' : 'Speech recognition is blocked: allow the microphone for this site.'); return; }
    if(SRW.err==='network') sttSt(navigator.onLine? 'The online speech service didn\'t answer: trying again.' : 'No signal and no offline speech pack: switch to Whisper to transcribe offline.');
    else if(SRW.err!=='no-speech'&&SRW.err!=='aborted') sttSt('Speech recognition: '+SRW.err); };
  r.onend=()=>{ srwLog('end'); if(SRW.r===r) SRW.r=null; if(SRW.on&&!SRW.fatal){ clearTimeout(SRW.timer); SRW.timer=setTimeout(srwGo, SRW.err==='network'? 5000 : 250); } SRW.err=''; };
  const tr= AUD.st&&AUD.st.getAudioTracks()[0];
  try{ if(tr&&SRW.track) r.start(tr); else r.start(); SRW.r=r; }catch(e){ srwLog('start failed: '+e.message); sttSt('Speech recognition didn\'t start: '+e.message); SRW.on=false; return; }
  sttSt(`Listening (browser speech recognition, ${SRW.local? 'on this tablet' : 'Google online service'}${tr&&SRW.track? '' : '; this browser listens to the default microphone, not the input picked above'})…`); }
function srwStop(){ if(SRW.on) srwLog('stopped'); SRW.on=false; clearTimeout(SRW.timer); SRW.t0=0; const r=SRW.r; SRW.r=null; if(r){ r.onend=null; try{ r.abort(); }catch(e){} } }
function srwFinal(t,t0){ const txt=String(t||'').replace(/\s+/g,' ').trim(); if(!txt) return;
  if(STT.sink){ if(HF.quietT!==Infinity&&t0>=HF.quietT&&!STT_JUNK.test(txt)) STT.sink(txt); return; }   // hands-free: not the tablet's own voice
  const dur=Math.max(0.5,(Date.now()-t0)/1000); sttLine(txt,t0,dur); sttSt(`Last: ${hhmmZ(Date.now())} · browser speech recognition${SRW.local?' (on this tablet)':' (online)'}.`); }
$('sttRb').checked=ls.get('sttRb',true)!==false; $('sttRb').onchange=()=>ls.set('sttRb',$('sttRb').checked);
$('sttEng').onchange=()=>{ STT.eng=$('sttEng').value==='web'?'web':'whisper'; ls.set('sttEng',STT.eng); if(STT.on||STT.sink){ sttDetach(); if(STT.eng!=='web') sttLoad(); sttAttach(); } srwUI(); };
$('sttWebInst').onclick=srwInstall;
$('sttForceLocal').checked=!!ls.get('sttForceLocal',false); $('sttForceLocal').onchange=()=>{ ls.set('sttForceLocal',$('sttForceLocal').checked); if(SRW.on){ srwStop(); srwStart(); } };
/* ---------- ATIS capture (25 Nov 2026, Michael chose suggestion 2): "Listen to ATIS" in the ATIS and clearance dialog routes the
   transcription engine (Whisper or the browser's) to atisHeard instead of the radio log (STT.sink, like the hands-free
   checklist) for up to 2 min or until the information letter has been heard twice (the broadcast repeats). atisParse turns
   the text into fields by keyword (information, runway, wind, visibility, cloud/CAVOK, temperature, QNH; the rest = Other),
   later transmissions overriding earlier ones. Use saves ATIS[icao] = {l, q, t, f, heard} (the letter and QNH feed the calls
   as before; f shows in the dialog and on the aerodrome card's weather). Never applied without the tap. */
const ATC={on:false, ad:null, t0:0, f:{}, seen:{}, timer:0, opened:false, n:0, why:''};
const ATIS_FK=[['info','Information'],['rwy','Runway'],['wind','Wind'],['vis','Visibility'],['cloud','Cloud'],['temp','Temperature'],['qnh','QNH'],['other','Other']];
function atisNorm(t){ return sttDigits(String(t||'')).replace(/\b(\d)\s+(?=\d\b)/g,'$1').replace(/\b(\d)\s+(?=\d\b)/g,'$1').replace(/\s+/g,' ').trim(); }
function atisParse(raw){ const t=atisNorm(raw), F={}, KW=/\b(information|runways?|wind|visibility|cloud|cavok|temperature|dew ?point|qnh)\b/gi;
  const hits=[]; let m; while((m=KW.exec(t))) hits.push({k:m[1].toLowerCase(), i:m.index, e:m.index+m[0].length});
  const seg=k=>t.slice(hits[k].e, k+1<hits.length? hits[k+1].i : t.length).replace(/^[\s,.:]+|[\s,.]+$/g,'');
  const other=[]; if(hits.length&&hits[0].i>0){ const pre=t.slice(0,hits[0].i).replace(/^[\s,.]+|[\s,.]+$/g,''); if(pre&&!/\b(terminal|tower|ATIS)\b/i.test(pre)&&pre.split(' ').length>3) other.push(pre); }
  hits.forEach((h,k)=>{ const v=seg(k);
    if(h.k==='information'){ const w=/^([a-z-]+)/i.exec(v); const l=w&&STT_W4[w[1].toLowerCase().slice(0,4)]; if(l) F.info=l; const rest=v.replace(/^[a-z-]+[\s,.]*/i,''); if(rest&&rest.split(' ').length>2) other.push(rest); }
    else if(/^runways?$/.test(h.k)) F.rwy=v.replace(/\b(\d{1,2})\s*(left|right|centre|center)\b/gi,(x,n,s)=>n.padStart(2,'0')+s[0].toUpperCase()).replace(/\s+for\s+/i,' · ').slice(0,60);
    else if(h.k==='wind'){ const w=/^(\d{3})\s*(?:degrees)?\s*(?:at\s*)?(\d{1,2})\s*(?:knots|kt)?/i.exec(v); const wr= w? v.slice(w[0].length).replace(/^[\s,.]+/,'') : ''; F.wind= w? `${w[1]}°/${w[2]} kt`+(wr? ', '+wr : '') : v; F.wind=F.wind.slice(0,70); }
    else if(h.k==='visibility') F.vis=v.slice(0,50);
    else if(h.k==='cloud') F.cloud=v.slice(0,60);
    else if(h.k==='cavok'){ F.vis='CAVOK'; F.cloud='CAVOK'; }
    else if(h.k==='temperature'){ const x=/^(minus\s*)?(\d{1,2})/i.exec(v); if(x) F.temp=(x[1]?'-':'')+x[2]+'°C'; }
    else if(/dew/.test(h.k)){ const x=/^(minus\s*)?(\d{1,2})/i.exec(v); if(x&&F.temp) F.temp+=' / dew '+(x[1]?'-':'')+x[2]; }
    else if(h.k==='qnh'){ const x=/^(\d{3,4})/.exec(v); if(x&&+x[1]>=900&&+x[1]<=1100) F.qnh=+x[1]; const rest=v.replace(/^\d{3,4}[\s,.]*/,''); if(rest&&rest.split(' ').length>2) other.push(rest); } });
  if(other.length) F.other=other.join(' · ').slice(0,200);
  return F; }
function atisPrompt(){ const a=ATC.ad; return `${a? callName(a.n,a.i)+' terminal information' : 'Terminal information'}, ${ATIS_W.join(', ')}. Runway, wind, degrees, knots, crosswind, tailwind, visibility, greater than 10 kilometres, cloud, few, scattered, broken, overcast, CAVOK, temperature, dew point, QNH, on first contact, hectopascals.`; }
function atisHeard(txt){ if(!ATC.on) return; ATC.n++; const F=atisParse(txt); for(const k in F){ const o=ATC.f[k], v=F[k]; if(v==null||v==='') continue; if(typeof o==='string'&&typeof v==='string'&&v.length<o.length&&o.startsWith(v)) continue; ATC.f[k]=v; }   /* a cut-off repeat doesn't replace the whole value */
  if(F.info){ ATC.seen[F.info]=(ATC.seen[F.info]||0)+1; if(ATC.seen[F.info]>=2&&Date.now()-ATC.t0>20e3){ atisStop('done'); return; } }
  atisCapUI(); }
atisHeard.prompt=atisPrompt;
function atisCapUI(){ const el=$('atisCap'), a=ATC.ad, A=a&&ATIS[a.i], F= ATC.on||ATC.why? ATC.f : A&&A.f&&Date.now()-A.t<90*60e3? A.f : null;
  if(!F){ el.hidden=true; el.innerHTML=''; return; } el.hidden=false;
  const rows=ATIS_FK.filter(([k])=>F[k]!=null&&F[k]!=='').map(([k,l])=>`<tr><td class="k">${l}</td><td>${esc(String(F[k]))}</td></tr>`).join('');
  const head= ATC.on? `<b>Listening to the ATIS…</b> <small>${ATC.n} transmission${ATC.n===1?'':'s'} heard · stops when it repeats or after 2 min</small>` :
    ATC.why? `<b>${ATC.why==='done'?'Heard the whole broadcast':ATC.why==='time'?'2 minutes up':'Stopped'}</b> <small>check it against what you heard, then Use</small>` :
    `<b>ATIS ${esc(A.l||'')} heard ${hhmmZ(A.heard||A.t)}</b> <small>(transcribed)</small>`;
  el.innerHTML=`<div>${head}</div>`+(rows? `<table>${rows}</table>` : '<div class="vnote">Nothing recognised yet.</div>')+
    `<div class="ctl">${ATC.on? '<button type="button" class="btn" data-ac="stop">Stop</button>' : ''}${(ATC.on||ATC.why)&&rows? '<button type="button" class="btn primary" data-ac="use">Use</button>' : ''}${!ATC.on&&ATC.why? '<button type="button" class="btn" data-ac="drop">Discard</button>' : ''}</div>`; }
async function atisListen(){ const code=$('clrDlg').dataset.ad, a=code&&DATA.ap.find(x=>x.i===code), say=t=>{ ATC.why=''; $('atisCap').hidden=false; $('atisCap').innerHTML=`<div class="vnote">${t}</div>`; };
  if(ATC.on){ atisStop('stop'); return; }
  if(!a||!a.a) return say('No ATIS aerodrome here.');
  if(HF.on) return say('Stop the hands-free checklist first.');
  if(STT.eng==='web'){ if(!srwSR()) return say('This browser has no speech recognition: choose Whisper in Options → Radio audio and transcription.'); }
  else if(!(await sttHave(STT.model))) return say('Download the speech model first: Options → Radio audio and transcription → Download model (needs signal once), or choose the browser engine there.');
  Object.assign(ATC,{on:true, ad:a, t0:Date.now(), f:{}, seen:{}, n:0, why:'', opened:false}); STT.sink=atisHeard; $('atisLis').textContent='■ Stop listening'; atisCapUI();
  if(STT.eng!=='web'&&!(await sttLoad())){ atisStop('stop'); return say('The speech model didn\'t load.'); }
  if(!AUD.st){ if($('audDev').disabled) await audList(); await audStart(); ATC.opened=true; } else sttAttach();
  if(!AUD.st){ atisStop('stop'); return say('No input: allow the microphone for this site, or pick an input in Options → Radio audio and transcription.'); }
  clearTimeout(ATC.timer); ATC.timer=setTimeout(()=>atisStop('time'),120e3); }
function atisStop(why){ if(!ATC.on) return; ATC.on=false; ATC.why=why; clearTimeout(ATC.timer); if(STT.sink===atisHeard) STT.sink=null;
  STT.q=STT.q.filter(j=>j.sink!==atisHeard); if(STT.eng==='web'){ srwStop(); if(STT.on&&AUD.st) srwStart(); }
  if(!STT.on){ sttDetach(); if(ATC.opened&&AUD.st&&!$('optsDlg').open) audStop(); }
  $('atisLis').textContent='🎧 Listen to ATIS'; atisCapUI(); }
function atisUse(){ const a=ATC.ad, F=ATC.f; if(!a) return; const o=ATIS[a.i]||{};
  ATIS[a.i]={l:F.info||(Date.now()-(o.t||0)<60*60e3? o.l : undefined), q:F.qnh||undefined, t:Date.now(), heard:Date.now(), f:Object.assign({},F)}; clrSave();
  ATC.why=''; ATC.f={}; for(const x of $('clrAtis').children) x.classList.toggle('on',atisOf(a.i)===x.dataset.l);
  const aq=ATIS[a.i].q; $('clrAtisLbl').textContent=`ATIS ${a.i} ${a.a[0]} · letter${aq?' · QNH '+aq:''}`; atisCapUI(); render(); }
$('atisLis').onclick=atisListen;
$('atisCap').addEventListener('click',e=>{ const b=e.target.closest('[data-ac]'); if(!b) return; const k=b.dataset.ac;
  if(k==='stop') atisStop('stop'); else if(k==='use') atisUse(); else { ATC.why=''; ATC.f={}; atisCapUI(); } });
$('clrDlg').addEventListener('close',()=>{ if(ATC.on) atisStop('stop'); ATC.why=''; });

/* ---------- read-back check (25 Nov 2026, Michael chose suggestion 3): a transmission with your callsign and a clearance item
   (squawk, level, heading, QNH, runway, frequency: rbItems) arms STT.rb for 30 s; the next transmission with your callsign,
   or with at least half of those items, is taken as the read-back and compared item by item (x.rb on that line: ok, or
   the differences and the missing items). A mismatch vibrates. ls sttRb (default on). It can't tell who is speaking. */
const RB_L={sq:'squawk', lvl:'level', hdg:'heading', q:'QNH', rwy:'runway', fq:'frequency'};
function rbItems(raw){ const t=atisNorm(raw), I={}; let m;
  if((m=/\bsquawk(?:ing)?\s*(\d{4})\b/i.exec(t))) I.sq=m[1];
  if((m=/\b(?:not above|climb(?:ing)?(?: to)?|descend(?:ing)?(?: to)?|maintain(?:ing)?)\s+(?:altitude\s+)?(\d{1,2},\d{3}|\d{3,5})\b/i.exec(t))) I.lvl=m[1].replace(',','');
  else if((m=/\b(?:flight level|FL)\s*(\d{2,3})\b/i.exec(t))) I.lvl='FL'+m[1];
  if((m=/\bheading\s+(\d{3})\b/i.exec(t))) I.hdg=m[1];
  if((m=/\bQNH\s*(\d{3,4})\b/i.exec(t))&&+m[1]>=900&&+m[1]<=1100) I.q=m[1];
  if((m=/\brunway\s+(\d{1,2})\s*(left|right|centre|center|L|R|C)?\b/i.exec(t))) I.rwy=m[1].padStart(2,'0')+(m[2]?m[2][0].toUpperCase():'');
  if((m=/\b(?:contact|frequency|call)\b[^.\d]{0,30}?(\d{3})\s*(?:decimal|point|\.)\s*(\d{1,3})\b/i.exec(t))||(m=/\b(1(?:1[89]|2\d|3[0-6]))\s*(?:decimal|point|\.)\s*(\d{1,3})\b/i.exec(t))) I.fq=m[1]+'.'+m[2];   // a read-back often drops "contact"
  return I; }
function rbCheck(x){ if(ls.get('sttRb',true)===false) return false; const I=rbItems(x.text), K=Object.keys(I), R=STT.rb;
  if(R&&x.t-R.t<30e3&&x.id!==R.id){ const C=R.items, CK=Object.keys(C), share=CK.filter(k=>k in I).length;
    if(x.me||share>=Math.ceil(CK.length/2)){ const diff=[], miss=[];
      for(const k of CK){ if(!(k in I)) miss.push(`${RB_L[k]} ${C[k]}`); else if(I[k]!==C[k]) diff.push(`${RB_L[k]} ${I[k]} (cleared ${C[k]})`); }
      x.rb={ok:!diff.length&&!miss.length, txt: diff.length||miss.length? 'Read-back: '+[...diff, ...miss.map(s=>'missed '+s)].join(' · ') : 'Read-back ✓'};
      STT.rb=null; if(!x.rb.ok) try{ navigator.vibrate&&navigator.vibrate([80,60,80,60,80]); }catch(e){} return true; } }
  if(x.me&&K.length) STT.rb={id:x.id, t:x.t, items:I};
  return false; }
const rbTag=x=>x.rb? `<span class="rb ${x.rb.ok?'ok':'bad'}">${esc(x.rb.txt)}</span>` : '';
async function sttFile(){ if(!AUD.blob) return; $('sttRecB').disabled=true;
  try{ const ac=new (window.AudioContext||window.webkitAudioContext)(), buf=await ac.decodeAudioData(await AUD.blob.arrayBuffer()); ac.close();
    const pcm=await sttTo16k(buf.getChannelData(0),buf.sampleRate);
    // split it like the live detector would, so each transmission is its own line
    const save={seg:STT.seg,pre:STT.pre,floor:STT.floor,quiet:STT.quiet,voiced:STT.voiced}, segs=[]; STT.seg=null; STT.pre=[]; STT.floor=-60;
    const t0=AUD.recT||Date.now()-pcm.length/16;
    for(let i=0;i+320<=pcm.length;i+=320) sttBlockSplit(pcm.slice(i,i+320),i,segs);
    if(STT.seg) sttEndSplit(segs);
    Object.assign(STT,save);
    if(!segs.length) segs.push({pcm,at:0});
    if(!(await sttLoad())) { $('sttRecB').disabled=false; return; }
    for(const s of segs){ STT.q.push({id:++STT.id, pcm:s.pcm, t:t0+s.at/16}); } sttNext();
    sttSt(`The recording: ${segs.length} transmission${segs.length>1?'s':''} queued.`); }
  catch(e){ sttSt('Couldn\'t read the recording: '+e.message); }
  $('sttRecB').disabled=false; }
function sttBlockSplit(b,at,segs){ // the live detector on a stored recording (16 kHz, 20 ms blocks)
  let q=0; for(const v of b) q+=v*v; const db=Math.max(-90,10*Math.log10(q/b.length+1e-12));
  STT.floor= db<STT.floor? db : STT.floor+(db-STT.floor)*(STT.seg?0.0005:0.004);
  const loud= db>Math.max(STT.floor+STT.sens,-58);
  if(!STT.seg){ STT.pre.push(b); if(STT.pre.length>15) STT.pre.shift(); if(loud){ STT.seg={b:STT.pre.slice(), at:at-(STT.pre.length-1)*320}; STT.pre=[]; STT.quiet=0; STT.voiced=1; } return; }
  STT.seg.b.push(b); if(loud){ STT.voiced++; STT.quiet=0; } else STT.quiet++;
  if(STT.quiet>=35||STT.seg.b.length>=1250) sttEndSplit(segs); }
function sttEndSplit(segs){ const s=STT.seg; STT.seg=null; if(!s||STT.voiced<15) return;
  const n=s.b.reduce((a,x)=>a+x.length,0), pcm=new Float32Array(n); let o=0; for(const x of s.b){ pcm.set(x,o); o+=x.length; } segs.push({pcm, at:Math.max(0,s.at)}); }
$('sttModel').onchange=()=>{ STT.model=$('sttModel').value; ls.set('sttModel',STT.model); if(STT.ready&&STT.wmodel!==STT.model){ STT.w&&STT.w.terminate(); STT.w=null; STT.ready=false; } sttModelUI(); if(STT.on) sttLoad(); };
$('sttDl').onclick=async()=>{ $('sttDl').disabled=true; const ok=await sttLoad(); if(ok) $('sttMSt').textContent='Model stored and loaded: works without signal.'; sttModelUI(); };
$('sttDel').onclick=async()=>{ const id=STT_M[STT.model].id; try{ const c=await caches.open(STT_CACHE); for(const r of await c.keys()) if(r.url.includes(id)) await c.delete(r); }catch(e){}
  if(STT.wmodel===STT.model){ if(STT.on) sttSet(false); STT.w&&STT.w.terminate(); STT.w=null; STT.ready=false; } sttModelUI(); };
$('sttOn').onchange=()=>sttSet($('sttOn').checked);
$('sttMeAlert').checked=ls.get('sttMeAlert',true)!==false; $('sttMeAlert').onchange=()=>ls.set('sttMeAlert',$('sttMeAlert').checked);
$('sttSens').onchange=()=>{ STT.sens=+$('sttSens').value; ls.set('sttSens',STT.sens); };
$('sttRecB').onclick=sttFile;
$('sttCopy').onclick=()=>{ const t=STT.log.map(x=>hhmmZ(x.t)+'  '+x.text).join('\n'); if(navigator.clipboard) navigator.clipboard.writeText(t).then(()=>sttSt('Copied.'),()=>dlFile('Radio transcript.txt',t,'text/plain')); else dlFile('Radio transcript.txt',t,'text/plain'); };
$('sttClear').onclick=()=>{ STT.log=[]; sttRender(); };
$('sStt').addEventListener('click',e=>{ const u=e.target.closest('[data-sug]'); if(u){ e.stopPropagation(); sttUse(+u.dataset.sug); return; }
  $('bOpts').onclick(); setTimeout(()=>$('sttLog').scrollIntoView({block:'center'}),50); });
$('sttLog').addEventListener('click',e=>{ const u=e.target.closest('[data-sug]'); if(u) sttUse(+u.dataset.sug); });
addEventListener('online',()=>{ if($('optsDlg').open) sttModelUI(); }); addEventListener('offline',()=>{ if($('optsDlg').open) sttModelUI(); });

/* ---------- memory (20 Nov 2026, Michael: "Can we see memory usage?"). What Chrome lets a page see: its own JavaScript heap
   (performance.memory: used / allocated / limit; not the canvases, images or decoded tiles, which live outside it), the
   speech worker's WebAssembly memory (counted inside ../app/lib/stt/worker3.js: the model and its working space), the device's RAM
   rounded to a power of two (navigator.deviceMemory, capped at 8 GB), and the storage used (navigator.storage.estimate:
   caches, IndexedDB, service worker). The whole tab's memory isn't available to a page (measureUserAgentSpecificMemory needs
   cross-origin isolation, which GitHub Pages can't set). Polled every 3 s while the Render timing panel or Options is open. */
const MEM={heap:null, stt:null, sttT:0, dm:navigator.deviceMemory||null, est:null, estT:0};
const mb=b=>b==null? '?' : b>=1073741824? (b/1073741824).toFixed(1)+' GB' : Math.round(b/1048576)+' MB';
function memLine(){ try{ return memLine0(); }catch(x){ return ''; } }   // called by the render panel, possibly before MEM/STT exist at start-up
function memLine0(){ const h=MEM.heap, e=MEM.est, d=e&&e.usageDetails, sw=!!STT.w;
  return 'Memory: page JS heap '+(h? `${mb(h.used)} (allocated ${mb(h.total)}, limit ${mb(h.limit)})` : 'not shown by this browser')+
    (sw&&MEM.stt!=null? ` · speech model ${mb(MEM.stt)}` : '')+
    (MEM.dm? ` · device RAM about ${MEM.dm>=8?'8+':MEM.dm} GB` : '')+
    (e? ` · stored ${mb(e.usage)} of ${mb(e.quota)}`+(d? ' ('+[['caches',d.caches],['IndexedDB',d.indexedDB],['service worker',d.serviceWorkerRegistrations]].filter(x=>x[1]).map(x=>x[0]+' '+mb(x[1])).join(', ')+')' : '') : ''); }
async function memPoll(){ const pm=performance.memory; MEM.heap=pm? {used:pm.usedJSHeapSize, total:pm.totalJSHeapSize, limit:pm.jsHeapSizeLimit} : null;
  if(STT.w) try{ STT.w.postMessage({t:'mem'}); }catch(e){}
  if(navigator.storage&&navigator.storage.estimate&&Date.now()-MEM.estT>15e3){ MEM.estT=Date.now(); try{ MEM.est=await navigator.storage.estimate(); }catch(e){} }
  memUI(); }
function memUI(){ const t=memLine(), a=$('pfMem'), b=$('sttMem'); if(a) a.textContent=t;
  if(b) b.textContent=STT.w&&MEM.stt!=null? `Speech model in memory: ${mb(MEM.stt)}${MEM.heap?' · page JS heap '+mb(MEM.heap.used):''}${MEM.dm?' · device RAM about '+(MEM.dm>=8?'8+':MEM.dm)+' GB':''}` : ''; }
setInterval(()=>{ if(PF.on||$('optsDlg').open) memPoll(); },3000);

/* ---------- phase of flight from groundspeed: 'move' (starts moving after 60 s+ stopped), 'land' (stopped 30 s after flying
   at 30 kt+), 'inb' (the 10 NM inbound call for where you land, from inboundUI). Feeds SARTIME and the checklists. ---------- */
const PH={fly:false, stop0:0, last:null};
function phEvent(k,ad){ PH.last={k,t:Date.now(),ad:ad&&ad.i}; try{ sarPhase(k); }catch(e){} try{ clOffer(k); }catch(e){} }
function phTick(){ const t=Date.now(), gs=st.gs; if(gs==null||!st.pos) return;
  if(gs>=30) PH.fly=true;
  if(gs<5){ if(!PH.stop0) PH.stop0=t; if(PH.fly&&t-PH.stop0>=30e3){ PH.fly=false; phEvent('land'); } }
  else { if(PH.stop0&&t-PH.stop0>=60e3&&!PH.fly) phEvent('move'); PH.stop0=0; } }
setInterval(()=>{ try{ phTick(); sarTick(); chkUI(); }catch(e){} },2000);

/* ---------- SARTIME / flight note (rcnz_sar {t, w 'ats'|'fn', who, set, cnx, land}) ---------- */
let SAR=Object.assign({t:0,w:'ats',who:'',set:0,cnx:0,land:0},ls.get('sar',{}));
const sarSave=()=>{ const {vib,...o}=SAR; ls.set('sar',o); };
const sarHM=m=>{ const n=Math.max(0,Math.round(Math.abs(m))); return Math.floor(n/60)+':'+String(n%60).padStart(2,'0'); };
const sarLocal=t=>new Date(t).toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'});
// "0430", "430", "04:30", "0430Z" (UTC) -> the next such time (up to an hour ago counts as today: it has passed)
function sarParse(v,ref=Date.now()){ const m=/^\s*(\d{1,2}):?(\d{2})\s*z?\s*$/i.exec(v||''); if(!m||+m[1]>23||+m[2]>59) return null;
  const d=new Date(ref); let t=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),+m[1],+m[2]); if(t<ref-60*60e3) t+=864e5; else if(t>ref+23*3600e3) t-=864e5; return t; }
const sarZ=t=>{ const d=new Date(t); return String(d.getUTCHours()).padStart(2,'0')+String(d.getUTCMinutes()).padStart(2,'0'); };
const sarCall=()=>SAR.w==='fn'? (SAR.who?'call '+SAR.who:'call your responsible person') : 'cancel with ATS';
function sarTick(){ const row=$('sSar'); if(!SAR.t||SAR.cnx){ row.hidden=true; return; }
  const t=Date.now(), m=(SAR.t-t)/60e3, past=m<0, landed=!!SAR.land, hot=past||landed||m<=30;
  row.hidden=false; rowCls(row,'st nxcls sar'+(past?' warn':hot?' amber':''));
  row.innerHTML=`<small>${SAR.w==='fn'?'FLIGHT NOTE':'SARTIME'}</small><b style="color:${past?'var(--warn)':hot?'var(--accent)':'var(--ink)'}">${hhmmZ(SAR.t)}</b><span>${past?`<b style="font:inherit;font-weight:700">passed ${sarHM(m)} ago: ${esc(sarCall())} now</b>`:`in ${sarHM(m)}`}${landed&&!past?` · <b style="font:inherit;font-weight:700">landed: ${esc(sarCall())}</b>`:''}${!landed&&!past?' · '+(SAR.w==='fn'?esc(SAR.who||'responsible person'):'with ATS'):''} · tap when cancelled</span>`;
  if(SAY.sar){ if(past) say('sar|past|'+SAR.t,`${SAR.w==='fn'?'Flight note time':'SARTIME'} passed. ${SAR.w==='fn'?'Call your responsible person':'Cancel your SARTIME'} now.`,5*60e3);
    else if(m<=15&&!landed&&PH.fly) say('sar|15|'+SAR.t,`SARTIME in ${Math.max(1,Math.round(m))} minutes.`,864e5); }
  if(past&&SAR.vib!==SAR.t){ SAR.vib=SAR.t; try{ navigator.vibrate&&navigator.vibrate([300,150,300,150,300]); }catch(e){} }
  if($('sarDlg').open) sarUI(); }
function sarPhase(k){ if(!SAR.t||SAR.cnx) return;
  if(k==='land'){ SAR.land=Date.now(); sarSave(); try{ navigator.vibrate&&navigator.vibrate([200,100,200]); }catch(e){}
    if(SAY.sar) say('sar|land|'+SAR.land, SAR.w==='fn'? 'Landed. Call your responsible person to close your flight note.' : 'Landed. Remember to cancel your SARTIME.'); }
  else if(k==='move'&&SAR.land){ SAR.land=0; sarSave(); }
  sarTick(); }
function sarPlanEta(){ if(!FP||!st.pos) return null; const gs=st.gs>=40? st.gs : (+ls.get('pcGs',90)||90); let D=0, pa=st.pos[0], po=st.pos[1];
  for(let k=FP.dct?FP.pts.length:FP.i;k<FP.pts.length;k++){ const p=FP.pts[k]; D+=distBrg(pa,po,p.la,p.lo)[0]; pa=p.la; po=p.lo; }
  if(FP.dct&&GO) D=distBrg(pa,po,GO.la,GO.lo)[0];
  return Date.now()+D/gs*3600e3; }
function sarUI(){ const t=Date.now(), v=sarParse($('sarZ').value);
  $('sarNow').innerHTML= !SAR.t? '<small>No SARTIME set.</small>' : SAR.cnx? `Cancelled<small>at ${hhmmZ(SAR.cnx)} (${sarLocal(SAR.cnx)}) · it was ${hhmmZ(SAR.t)}</small>`
    : `${hhmmZ(SAR.t)} <small>${sarLocal(SAR.t)} local · ${SAR.t<t? '<b class="w">passed '+sarHM((SAR.t-t)/60e3)+' ago</b>' : 'in '+sarHM((SAR.t-t)/60e3)}${SAR.land?' · landed '+hhmmZ(SAR.land):''}</small>`;
  $('sarLoc').textContent= v? `${sarZ(v)}Z is ${sarLocal(v)} local, ${v<t?'already passed':'in '+sarHM((v-t)/60e3)}.` : $('sarZ').value? 'Type the time in UTC as four digits, e.g. 0430.' : '';
  $('sarWhoRow').hidden=$('sarWith').value!=='fn'; $('sarEta').disabled=!(FP&&st.pos);
  $('sarCnx').disabled=!SAR.t||!!SAR.cnx; $('sarClr').disabled=!SAR.t; }
function sarOpen(){ $('sarZ').value= SAR.t&&!SAR.cnx? sarZ(SAR.t) : ''; $('sarWith').value=SAR.w||'ats'; $('sarWho').value=SAR.who||''; $('sarStat').textContent=''; sarUI(); if(!$('sarDlg').open) $('sarDlg').showModal(); }
$('bSar').onclick=sarOpen; $('sarClose').onclick=()=>$('sarDlg').close(); $('sSar').addEventListener('click',sarOpen);
for(const id of ['sarZ','sarWith','sarWho']) $(id).addEventListener('input',sarUI);
$('sarAdd').addEventListener('click',e=>{ const b=e.target.closest('[data-add]'); if(!b) return; let t;
  if(b.dataset.add==='eta'){ const e_=sarPlanEta(); if(!e_) return; t=Math.ceil((e_+30*60e3)/300e3)*300e3; }
  else t=(sarParse($('sarZ').value)||Math.ceil(Date.now()/300e3)*300e3)+(+b.dataset.add)*60e3;
  $('sarZ').value=sarZ(t); sarUI(); });
$('sarSet').onclick=()=>{ const t=sarParse($('sarZ').value); if(!t){ $('sarStat').textContent='Type the time in UTC as four digits, e.g. 0430.'; return; }
  SAR={t, w:$('sarWith').value, who:$('sarWho').value.trim().slice(0,60), set:Date.now(), cnx:0, land:0}; sarSave();
  $('sarStat').textContent= t<Date.now()? 'That time has already passed.' : ''; sarTick(); sarUI(); };
$('sarCnx').onclick=()=>{ if(!SAR.t) return; SAR.cnx=Date.now(); sarSave(); sarTick(); sarUI(); };
$('sarClr').onclick=()=>{ SAR={t:0,w:SAR.w,who:SAR.who,set:0,cnx:0,land:0}; sarSave(); sarTick(); sarUI(); };
sarTick();

/* ---------- checklists offered by phase of flight (a checklist's "Offer it": c.ph = move | inb | land) ----------
   The lists that match the phase (and this aircraft) have their ticks cleared and the CHECKLIST row shows for up to 10 min,
   until they're complete; tap it to open them. */
const PH_NAME={move:'Before take-off',inb:'Pre-landing',land:'After landing',brief:'Passenger briefing'};
const CHK={k:null, ids:[], t:0};
function clOffer(k){ const cur=typeof wbCur==='function'&&wbCur(), L=CL.filter(c=>c.ph===k&&(!c.ac||(cur&&c.ac===cur.id))); if(!L.length) return;
  for(const c of L) delete CLT[c.id]; ls.set('clTick',CLT);
  CHK.k=k; CHK.ids=L.map(c=>c.id); CHK.t=Date.now(); chkUI();
  if(SAY.chk) say('chk|'+k, L.map(c=>c.name).join(', ')+(L.length>1?' checklists':' checklist'), 60e3);
  if($('clDlg').open) clRender(); }
function chkUI(){ const row=$('sChk'); if(!CHK.k) { row.hidden=true; return; }
  const L=CHK.ids.map(id=>CL.find(c=>c.id===id)).filter(Boolean);
  if(Date.now()-CHK.t>10*60e3||!L.length||L.every(c=>{ const [d,n]=clCount(c); return n&&d===n; })){ CHK.k=null; row.hidden=true; return; }
  row.hidden=false; row.innerHTML=`<small>CHECKLIST</small><b>${esc(PH_NAME[CHK.k])}</b><span>${L.map(c=>{ const [d,n]=clCount(c); return esc(c.name)+(d?` (${d}/${n})`:''); }).join(' · ')} · tap to open</span>`; }
$('sChk').addEventListener('click',()=>{ const L=CHK.ids.filter(id=>CL.some(c=>c.id===id)); if(L.length===1){ CLV.v='run'; CLV.id=L[0]; clRender(); if(!$('clDlg').open) $('clDlg').showModal(); } else clOpen(); });

/* ---------- weather rings on the map (Wx layer, rcnz_mapWx): flight category from the briefing's METAR (now, under 90 min old)
   or TAF at the time (your ETA for flight plan aerodromes); dashed outer ring when a TEMPO / INTER / PROB is worse ---------- */
MAP.wx=ls.get('mapWx',true);
$('mapWx').setAttribute('aria-pressed',MAP.wx);
$('mapWx').onclick=()=>{ MAP.wx=!MAP.wx; ls.set('mapWx',MAP.wx); $('mapWx').setAttribute('aria-pressed',MAP.wx); if(MAP.last) drawMap(...MAP.last); };
const WXC=new Map(), WX_COL={VFR:'#2e9d4a',MVFR:'#2f6fd0',IFR:'#c8202f',LIFR:'#9b2fb8'};
function wxCatAt(icao,t){ const M=NTN&&NTN.met&&NTN.met[icao]; if(!M) return null;
  const k=(NTN.t||0)+'|'+icao+'|'+Math.round(t/600e3)+'|'+Math.round(Date.now()/600e3); if(WXC.has(k)) return WXC.get(k); if(WXC.size>3000) WXC.clear();
  let r=null; const now=Date.now();
  try{
    if(M.metar&&M.metar.raw&&t-now<60*60e3&&(!M.metar.t||now-M.metar.t<90*60e3)){
      const T=naipsWx(M.metar.raw).replace(/=\s*$/,'').split(/\s+/), cut=T.findIndex(x=>/^(RMK|TEMPO|BECMG|INTER|NOSIG)$/.test(x)), c=tafCond(T.slice(2,cut<0?T.length:cut));
      if(c) r={c:tafCat(c),src:'METAR'}; }
    if(!r&&M.taf&&M.taf.raw){ const D=tafDecode(M.taf.raw,M.taf.t);
      if(D&&!D.nil&&!D.cnl&&t>=D.from&&t<D.to){ const a=tafAt(D,t), c=tafCat(a.s); let w=null;
        for(const g of a.tmp){ const q=tafCat({...a.s,...g.c, cl:g.c.clSet?g.c.cl:a.s.cl, wx:g.c.wxSet?g.c.wx:a.s.wx, vis:g.c.vis!=null?g.c.vis:a.s.vis}); if(TAF_RANK[q]>TAF_RANK[c]&&(!w||TAF_RANK[q]>TAF_RANK[w])) w=q; }
        r={c,tmp:w,src:'TAF'}; } }
  }catch(e){ r=null; }
  WXC.set(k,r); return r; }
// ETA at each flight plan aerodrome still ahead (your groundspeed, else Plan check's)
function wxEtas(la,lo){ const E=new Map(); if(!FP||FP.dct) return E; const gs=st.gs>=40? st.gs : (+ls.get('pcGs',90)||90); let D=0, pa=la, po=lo; const t=Date.now();
  for(let k=FP.i;k<FP.pts.length;k++){ const p=FP.pts[k]; D+=distBrg(pa,po,p.la,p.lo)[0]; pa=p.la; po=p.lo; const c=(p.c||'').toUpperCase(); if(c&&!E.has(c)) E.set(c,t+D/gs*3600e3); }
  return E; }

/* ---------- side view (map button Side, rcnz_mapSide): terrain and airspace along the next 20 NM of the flight plan, or of your
   track (heading when stopped), with your altitude. Sampled every 0.5 NM (nxPath); worked out again when you've moved,
   turned, climbed or the plan changed, at most once a second. Hidden while measuring. */
const SIDE={on:ls.get('mapSide',false), key:'', t:0, W:0, H:0, NM:20, S:null, tm:null, n:0};
function gcDest(la,lo,brg,d){ const a=d/60*R, b=brg*R, p1=la*R, l1=lo*R, p2=Math.asin(Math.sin(p1)*Math.cos(a)+Math.cos(p1)*Math.sin(a)*Math.cos(b));
  return [p2/R,(l1+Math.atan2(Math.sin(b)*Math.sin(a)*Math.cos(p1),Math.cos(a)-Math.sin(p1)*Math.sin(p2)))/R]; }
function sideSamples(la,lo){ let path=nxPath(la,lo).filter(q=>q[2]<=SIDE.NM+0.01), how='';
  if(FP&&FP.dct&&GO) how='direct '+(GO.c||'');
  else if(FP&&FP.pts[FP.i]) how='plan → '+(FP.pts[FP.i].c||FP.pts[FP.i].n||'');
  if(!path.length){ const h=heading(); if(!h) return null; for(let D=0.5;D<=SIDE.NM+0.01;D+=0.5){ const [a,o]=gcDest(la,lo,h.deg,D); path.push([a,o,D]); } how=h.src.toLowerCase()+' '+fmt3(h.deg-variation(la,lo))+'°M'; }
  else if(!how) how='track '+fmt3((st.trk||0)-variation(la,lo))+'°M';
  const S=[]; for(const [a,o,D] of [[la,lo,0],...path]){ const t=terrainFt(a,o), AS=airStack(a,o,t||0);
    S.push({D, la:a, lo:o, t, b:AS.bands.filter(x=>x.k!=='G').map(x=>({k:x.k==='CTR'?(x.ctrCls||'D'):x.k, L:x.L, H:x.H, n:x.n})),
      p:AS.prd.filter(x=>!(x.st&&x.st.s==='off')).map(x=>({k:x.k==='P'?'R':x.k, L:x.L, H:x.H, n:x.n}))}); }
  return {S, how, tot:S[S.length-1].D}; }
function sideUI(){ const box=$('sideBox'); $('mapSide').setAttribute('aria-pressed',SIDE.on);
  const show=SIDE.on&&!!st.pos&&!MEAS.on; if(box.hidden!==!show) box.hidden=!show; if(!show) return;
  const cv=$('sideCv');
  if(!SIDE.ro&&window.ResizeObserver){ SIDE.ro=new ResizeObserver(e=>{ const r=e[0].contentRect; if(r.width!==SIDE.W||r.height!==SIDE.H){ SIDE.W=r.width; SIDE.H=r.height; SIDE.key=''; sideUI(); } }); SIDE.ro.observe(cv); }
  const W=SIDE.W||cv.clientWidth, H=SIDE.H||cv.clientHeight; if(!W||!H) return;
  const [la,lo]=st.pos, h=heading(), dpr=window.devicePixelRatio||1, alt=st.alt;
  const key=[la.toFixed(3),lo.toFixed(3),alt==null?'-':Math.round(alt/100),FP?FP.i+':'+FP.pts.length+':'+(FP.rev||0)+':'+(FP.dct?1:0):'-',h?Math.round(h.deg/3):'-',st.gs>5?1:0,TER.tiles.size,NTN?NTN.t:0,PL.d?1:0,W,H,dpr,themeKey()].join('|');
  if(!PL.d) plLoad();
  if(key===SIDE.key) return;
  const now=Date.now(); if(now-SIDE.t<1000){ if(!SIDE.tm) SIDE.tm=setTimeout(()=>{ SIDE.tm=null; sideUI(); },1000-(now-SIDE.t)); return; }
  SIDE.key=key; SIDE.t=now; SIDE.n++;
  const R_=sideSamples(la,lo); SIDE.S=R_;
  if(cv.width!==Math.round(W*dpr)||cv.height!==Math.round(H*dpr)){ cv.width=Math.round(W*dpr); cv.height=Math.round(H*dpr); }
  const g=cv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
  const C={ink:cssv('--ink'),dim:cssv('--dim'),rule:cssv('--rule'),acc:cssv('--accent'),warn:cssv('--warn'),A:cssv('--as-c'),C:cssv('--as-c'),D:cssv('--as-d'),E:cssv('--as-e'),R:cssv('--as-r'),Q:cssv('--as-q'),mono:cssv('--f-mono')};
  g.font='10px '+C.mono; g.textBaseline='middle';
  if(!R_){ $('sideTxt').textContent='Side view: needs a track, heading or flight plan'; g.fillStyle=C.dim; g.textAlign='center'; g.fillText('No track yet: start moving or load a flight plan',W/2,H/2); return; }
  const S=R_.S, tot=SIDE.NM, maxT=Math.max(0,...S.map(q=>q.t||0));
  let top=Math.max(maxT+1500,alt!=null?alt+2000:0,3000); top=Math.min(Math.ceil(top/1000)*1000,20000);
  const l=30, r=4, t=4, b=13, x=d=>l+d/tot*(W-l-r), y=f=>t+(1-Math.min(Math.max(f,0),top)/top)*(H-t-b);
  // altitude grid
  const gs=top>12000?4000:top>6000?2000:1000; g.textAlign='right';
  for(let f=0;f<=top;f+=gs){ g.strokeStyle=C.rule; g.lineWidth=1; g.beginPath(); g.moveTo(l,y(f)); g.lineTo(W-r,y(f)); g.stroke(); g.fillStyle=C.dim; g.fillText(f?(f/1000)+'k':'0',l-3,y(f)); }
  // airspace: runs of samples with the same band drawn as one rectangle, base edge solid, class and base at the run's start
  const xA=i=>x(i?(S[i-1].D+S[i].D)/2:S[i].D), xB=i=>x(i<S.length-1?(S[i].D+S[i+1].D)/2:S[i].D), runs=[], open=new Map();
  for(let i=0;i<S.length;i++){ const seen=new Set();
    for(const a of S[i].b.concat(S[i].p)){ if(a.L>=top) continue; const k=a.k+'|'+a.L+'|'+a.H+'|'+a.n; seen.add(k); const o=open.get(k); if(o) o.i1=i; else open.set(k,{a,i0:i,i1:i}); }
    for(const [k,o] of open) if(!seen.has(k)){ runs.push(o); open.delete(k); } }
  runs.push(...open.values());
  const labs=[];
  for(const {a,i0,i1} of runs){ const x0=xA(i0), w=Math.max(1,xB(i1)-x0), c=C[a.k]||C.C, rq=a.k==='R'||a.k==='Q';
    g.globalAlpha=rq?.18:a.k==='E'?.1:.15; g.fillStyle=c; g.fillRect(x0,y(a.H),w,y(a.L)-y(a.H));
    g.globalAlpha=.9; if(a.L>0) g.fillRect(x0,y(a.L)-1,w,2); g.globalAlpha=1;
    if(w>16) labs.push({x:x0+3,y:a.L>0?y(a.L)-7:(y(Math.min(a.H,top))+y(0))/2,c,txt:(rq?a.n.split(' ')[0]:a.k)+(a.L>0&&w>40?' '+limTxt(a.L):'')}); }
  // terrain, red where it's within 500 ft of your altitude or above it
  g.fillStyle=PROF_TERR; g.globalAlpha=.8; g.beginPath(); g.moveTo(x(0),y(0)); for(const q of S) g.lineTo(x(q.D),y(q.t||0)); g.lineTo(x(S[S.length-1].D),y(0)); g.closePath(); g.fill(); g.globalAlpha=1;
  let terHit=null;
  if(alt!=null){ g.fillStyle=C.warn; for(let i=0;i<S.length;i++){ const q=S[i]; if(q.t==null||q.t<alt-500) continue; if(q.D>0&&!terHit) terHit=q; g.fillRect(xA(i),y(q.t)-1.5,Math.max(2,xB(i)-xA(i)),3); } }
  g.textAlign='left'; g.font='600 10px '+C.mono; const used=[];
  for(const L of labs){ if(used.some(u=>Math.abs(u[0]-L.x)<34&&Math.abs(u[1]-L.y)<10)) continue; used.push([L.x,L.y]); g.fillStyle=L.c; g.fillText(L.txt,L.x,L.y); }
  // distance ticks
  g.font='10px '+C.mono; g.fillStyle=C.dim; g.textAlign='center'; g.textBaseline='alphabetic';
  for(let d=5;d<=tot;d+=5) g.fillText(d+(d===tot?' NM':''),Math.min(W-r-12,x(d)),H-2);
  // where your altitude enters controlled (A/C/D) or restricted airspace
  let into=null;
  if(alt!=null){ const inside=q=>{ const z=q.b.find(a=>/^(A|C|D)$/.test(a.k)&&alt>=a.L-50&&alt<a.H)||q.p.find(a=>a.k==='R'&&alt>=a.L-50&&alt<a.H); return z? z.k+'|'+z.n : null; };
    const here=inside(S[0]); for(const q of S){ const k=inside(q); if(k&&k!==here){ into={q,k:k.split('|')[0],n:k.split('|')[1]}; break; } } }
  if(into){ const X=x(into.q.D); g.strokeStyle=C[into.k]||C.warn; g.lineWidth=1.5; g.setLineDash([3,2]); g.beginPath(); g.moveTo(X,t); g.lineTo(X,H-b); g.stroke(); g.setLineDash([]); }
  // power lines you cross and NOTAM obstacles within 0.5 NM (25 Nov 2026, Michael chose suggestion 12): a mast mark at the terrain
  // for a line (its height isn't in the data), an obstacle drawn up to its height; amber/red when you're low over them
  let hz=null; try{ hz=pathHaz(S.map(q=>[q.la,q.lo,q.D]),0.5); SIDE.hz=hz; }catch(e){}
  if(hz) hazDraw(g,hz,x,y,C,alt);
  // your altitude
  if(alt!=null){ const Y=y(alt); g.strokeStyle=C.acc; g.lineWidth=1.5; g.setLineDash([5,3]); g.beginPath(); g.moveTo(l,Y); g.lineTo(W-r,Y); g.stroke(); g.setLineDash([]);
    g.fillStyle=C.acc; g.beginPath(); g.moveTo(l+9,Y); g.lineTo(l,Y-4.5); g.lineTo(l,Y+4.5); g.closePath(); g.fill(); }
  const dd=d=>d<10?d.toFixed(1):Math.round(d), bits=['Side view · '+R_.how];
  if(alt==null) bits.push('altitude unknown');
  if(into) bits.push(`${into.k==='R'?into.n.split(' ')[0]:'class '+into.k} in ${dd(into.q.D)} NM`);
  if(terHit) bits.push(`terrain ${Math.round(terHit.t/100)*100} ft in ${dd(terHit.D)} NM`);
  if(hz&&hz.W.length){ const w=hz.W[0]; bits.push(`power line in ${dd(w.D)} NM${alt!=null&&w.t!=null?' ('+Math.round(alt-w.t).toLocaleString('en-AU')+' ft above the ground there)':''}`); }
  if(hz&&hz.O.length){ const o=hz.O.find(q=>q.ft!=null); if(o) bits.push(`${o.what} ${o.ft.toLocaleString('en-AU')} ft in ${dd(o.D)} NM`); }
  $('sideTxt').textContent=bits.join(' · ');
  box.classList.toggle('warn',!!(into||terHit)); }
$('mapSide').onclick=()=>{ SIDE.on=!SIDE.on; ls.set('mapSide',SIDE.on); SIDE.key=''; sideUI(); };
$('sideX').onclick=()=>{ SIDE.on=false; ls.set('mapSide',false); sideUI(); };

/* ---------- measure (map button): tap points; legs with distance, magnetic bearing and time at your groundspeed ---------- */
const MEAS={on:false, pts:[]};   // pts: [{la, lo, n (name when snapped)}]
function measLegs(){ const L=[]; let tot=0; for(let k=1;k<MEAS.pts.length;k++){ const a=MEAS.pts[k-1], b=MEAS.pts[k], [d,br]=distBrg(a.la,a.lo,b.la,b.lo), m=(br-variation(a.la,a.lo)+720)%360; tot+=d; L.push({a,b,d,m}); } return {L,tot}; }
const measM=m=>String(Math.round(m)%360||360).padStart(3,'0')+'°M';
function measUI(){ const box=$('measBox'); $('mapMeas').setAttribute('aria-pressed',MEAS.on); box.hidden=!MEAS.on; if(!MEAS.on) return;
  const {L,tot}=measLegs(), gs=st.gs>=40? st.gs : (+ls.get('pcGs',90)||90), ete=m=>{ const n=Math.round(m); return n<60? n+' min' : Math.floor(n/60)+' h '+String(n%60).padStart(2,'0'); };
  const nm=d=>d<100? d.toFixed(1) : Math.round(d), nmP=q=>q.n||(Math.abs(q.la).toFixed(3)+(q.la<0?'S':'N')+' '+q.lo.toFixed(3)+'E');
  let h;
  if(!MEAS.pts.length) h='<small>Tap the map to start (aerodromes and waypoints snap), or <b style="font:inherit">From me</b>. Drag still pans.</small>';
  else if(!L.length) h=`From <b style="font:inherit">${esc(nmP(MEAS.pts[0]))}</b> <small>· tap the next point</small>`;
  else h=`<b>${nm(tot)} NM</b> ${L.length===1?measM(L[0].m):''} · ${ete(tot/gs*60)} at ${Math.round(gs)} kt${L.length>1?`<br><small>${L.map(l=>`${esc(l.b.n||'')}${l.b.n?' ':''}${nm(l.d)} ${measM(l.m)}`).join(' · ')}</small>`:''}`;
  if(st.pos&&MEAS.pts.length&&!(MEAS.pts[0].me)){ const q=MEAS.pts[MEAS.pts.length-1], [d,br]=distBrg(st.pos[0],st.pos[1],q.la,q.lo); h+=`<br><small>You to ${esc(nmP(q))}: ${nm(d)} NM ${measM((br-variation(st.pos[0],st.pos[1])+720)%360)}</small>`; }
  $('measTxt').innerHTML=h; $('measUndo').disabled=!MEAS.pts.length; $('measClr').disabled=!MEAS.pts.length; measPlace(); }
// Not in full screen the box sits at the foot of the map, which can be below the bottom of the screen (a phone on its
// side: the map is taller than the screen): lift it into the part of the map you can see (on show, scroll and resize)
function measPlace(){ const box=$('measBox'); if(!box||box.hidden) return; if(document.body.classList.contains('fsm')){ box.style.bottom=''; return; }
  const m=box.parentElement.getBoundingClientRect(), h=box.offsetHeight, lift=Math.max(0,m.bottom-innerHeight);
  box.style.bottom= lift? Math.min(lift+8, Math.max(8,m.height-h-8))+'px' : ''; }
addEventListener('scroll',()=>{ if(MEAS.on) measPlace(); },{passive:true}); addEventListener('resize',()=>{ if(MEAS.on) measPlace(); });
function measAdd(q){ MEAS.pts.push(q); measUI(); if(MAP.last) drawMap(...MAP.last); }
function measSet(on){ MEAS.on=on; if(!on) MEAS.pts=[]; measUI(); render(); }
function fuUI(){ const S=fuState(), u=fuUnit(); $('fuU').textContent=u; $('fuBU').textContent=u;
  $('fuRun').textContent=FUEL.on?'Stop':'Start'; $('fuRun').disabled=FUEL.fob==null;
  $('fuNow').innerHTML= S? `${Math.round(S.left)} ${u} left${FUEL.on?'':' (stopped)'}<small>${S.endMin<=0?'at or below your reserve':fuHM(S.endMin)+' and '+Math.round(S.rangeNM)+' NM to the reserve ('+S.resMin+' min = '+Math.round(S.resQ)+' '+u+')'} · used ${Math.round(S.used)} ${u} in ${fuHM(S.ranMs/60e3)}</small>` : '<small>Set the fuel on board and burn rate, then Set fuel now.</small>'; }
function fuOpen(){ $('fuFob').value= FUEL.fob!=null? Math.round(fuState()?fuState().left:FUEL.fob) : (ls.get('pcFuel','')||''); $('fuBurn').value=FUEL.burn||ls.get('pcBurn','')||''; $('fuRes').value= FUEL.res!=null? FUEL.res : '';
  $('fuAuto').checked=!!FUEL.auto; $('fuRem').value=String(FUEL.rem||0); fuUI(); $('fuDlg').showModal(); }
function render(){ if(!PF.on) return render0(); pfStart('render'); try{ return render0(); } finally{ pfEnd(); } }
function render0(){
  if($('mapSec').hidden!==!st.pos){ $('mapSec').hidden=!st.pos; fsApply(); }
  if(!st.pos){ return; }
  if(!render.llT||Date.now()-render.llT>20000||render.llP!==Math.round(st.pos[0]*10)+','+Math.round(st.pos[1]*10)){ render.llT=Date.now(); render.llP=Math.round(st.pos[0]*10)+','+Math.round(st.pos[1]*10); lastLightUI(); }
  if(!render.ahT||Date.now()-render.ahT>3000){ render.ahT=Date.now(); aheadUI(); }
  pfMark('last light + ahead');
  const [la,lo]=st.pos, varE=variation(la,lo), h=heading();
  $('hdgLbl').textContent=h?h.src+' °M':'TRK';
  $('sHdg').textContent=h?fmt3(h.deg-varE):'—';
  { // planned heading: to the active flight plan waypoint, else the Go to point; turn shown against your track/heading
    const fpT=FP&&!FP.dct&&FP.pts[FP.i], tg=fpT? {c:fpT.c||fpT.n,la:fpT.la,lo:fpT.lo} : GO;
    if(tg){ const b=distBrg(la,lo,tg.la,tg.lo)[1]; $('sPlan').textContent=fmt3(b-varE);
      let turn=''; if(h){ const d=((b-h.deg+540)%360)-180; turn= Math.abs(d)<3? 'on track' : (d<0?'L ':'R ')+Math.round(Math.abs(d))+'°'; }
      $('sPlanTo').textContent='→ '+(tg.c||''); { const S=goSrc(); $('sPlanLbl').textContent= fpT? 'PLAN' : S&&S.c==='dct'? 'DIRECT' : 'GO TO'; $('sPlanLbl').title= S? S.tip : ''; } $('sPlanTurn').textContent=turn; $('sPlanTurn').classList.toggle('off', !!h && Math.abs(((b-h.deg+540)%360)-180)>=10); }
    else { $('sPlan').textContent='—'; $('sPlanTo').textContent=''; $('sPlanTurn').textContent=''; $('sPlanLbl').textContent='PLAN'; }
  }
  navUI(la,lo,varE); pfMark('nav tiles');

  const cands=candidates();
  let pick=null;
  if(st.pin){ const a=DATA.ap.find(x=>x.i===st.pin); if(a){const [d,b]=distBrg(la,lo,a.la,a.lo); pick={a,d,b}} }
  fpAdvance();
  let fpWhy=null;
  if(!pick){ const f=fpAerodrome(la,lo); if(f){ pick=f; fpWhy=f.why; } }
  if(!pick){ pick=[...cands].sort((x,y)=>score(x,h)-score(y,h))[0]; }
  $('adMode').textContent = st.pin?'Selected aerodrome': fpWhy ? fpWhy : (st.ahead&&h?'Closest ahead':'Closest aerodrome');
  $('unpin').hidden=!st.pin; $('adMode').classList.toggle('pinned',!!st.pin);

  const a=pick.a;
  $('adId').textContent=a.i;
  $('adName').textContent=titleCase(a.n)+(a.t==='H'?' · heliport':'');
  st.adShown=a; facBtn();
  { const on=!!(GO&&(GO.c===a.i||(GO.k==='AD'&&distBrg(GO.la,GO.lo,a.la,a.lo)[0]<0.1))), b=$('adGo'); b.textContent= on? 'Going ✓' : 'Go to'; b.classList.toggle('on',on); }   // Go to button (5 Dec 2026, Michael)
  $('adDist').textContent=(pick.d<10?pick.d.toFixed(1):Math.round(pick.d))+' NM';
  $('adBrg').textContent=fmt3(pick.b-varE)+'°M';
  $('adElev').textContent=a.e!=null?('ELEV '+a.e):'';
  const rel=h?pick.b-h.deg:pick.b;
  $('adArrow').style.transform=`rotate(${rel}deg)`;

  // frequency stack
  let html='';
  pfMark('pick aerodrome');
  const CI=ctafInfo(a);
  let csub=`<em>${CI.note}</em> ${chip(CI.src)}`;
  if(CI.other) csub+=`<br><span class="tag w">${CI.other.src} says ${CI.other.f}</span>`;
  const cf=(a.cf||[]).find(c=>c[0]==='c'); if(cf && CI.src==='ERSA') csub+=`<br><span class="tag">${SRC[cf[2]]||cf[2]} had ${cf[1]}</span>`;
  if(NZ&&(a.x||[]).some(x=>x[0]==='TWR')) csub+='<br>'+nzOffBtn(a);
  html+=freqRow(CI.lab||'CTAF',CI.f,csub,'hero');
  // top tiles: where you are (closest aerodrome), whatever the card below is showing (pinned, flight plan, Go to)
  // the CTAF tile follows the map's areas: an aerodrome with its tower open has its control zone as its area (not a 10 NM
  // circle), so it counts only while you're inside that zone below its top, and then it wins over strips inside the zone
  // (YAVE in Avalon's). Tower closed: an ordinary CTAF aerodrome. The card and the controlled-aerodrome row still use the closest.
  const twrOpenNow=a=>{ const tw=(a.x||[]).filter(x=>x[0]==='TWR'); if(!tw.length) return false; const ts=twrStatus(a); return ts?ts.on:true; };
  const tHere=terrainFt(la,lo), aHere=st.alt!=null?st.alt:0;
  const zoneTwr=cands.filter(c=>c.d<40&&twrOpenNow(c.a)&&aspNear(la,lo).some(z=>z.k==='CTR'&&inAsp(z,la,lo)&&inAsp(z,c.a.la,c.a.lo)&&aHere<limFt(z.hi,z.hik,tHere!=null?tHere:0,0)))[0];
  const inOpenZone=a=>aspNear(a.la,a.lo).some(z=>z.k==='CTR'&&inAsp(z,a.la,a.lo)&&cands.some(c=>c.d<40&&c.a!==a&&twrOpenNow(c.a)&&inAsp(z,c.a.la,c.a.lo)));   // a strip inside an open tower's zone (YAVE): under the tower, no CTAF area of its own
  const tileC=cands.filter(c=>!twrOpenNow(c.a)&&!(c.d<15&&inOpenZone(c.a)));
  const nearPk=[...cands].sort((x,y)=>score(x,h)-score(y,h))[0];
  let herePk= zoneTwr || [...tileC].sort((x,y)=>score(x,h)-score(y,h))[0] || {a:nearPk.a,d:999,b:nearPk.b};
  { // stay on the CTAF you're in: the aerodrome the tile showed keeps it while you're within 10 NM of it, unless the closer one
    // is your plan / Go to aerodrome or you're within 3 NM of it (joining, overhead); a jump of more than 5 NM (sim, GPS restart) resets
    // ... but follow the map's split CTAF areas: with Options → split on, two different frequencies (126.7 only when
    // "split 126.7" is ticked; not for a strip inside a control zone) are divided halfway, so the nearer one is right there
    const hold=st.ctafHold, prev=!zoneTwr&&hold&&tileC.find(c=>c.a.i===hold.i);
    if(prev&&prev.a!==herePk.a&&prev.d<=10&&distBrg(hold.la,hold.lo,la,lo)[0]<5&&!(herePk.d<=3||adPlanned(herePk.a))&&!ctafSplitPair(prev.a,herePk.a)) herePk=prev;
    st.ctafHold={i:herePk.a.i,la,lo}; }
  if(NZ){ const q=st.nzNow=nzAt(la,lo,st.alt); const a2=q.ad; if(a2){ const [d,b]=distBrg(la,lo,a2.la,a2.lo); herePk={a:a2,d,b}; } st.ctafHold=null; }   /* the tower of the zone you're in (its sectors don't all hold the field), else the aerodrome nzAt found */
  const here=herePk.a; st.ntHere=here;
  // the card and radio calls are for another aerodrome than this tile's: say which, and why (selected by you / the plan's)
  srcChip($('sCtafSrc'), st.pin? {t:(pick.a===here?'SELECTED':'CARD '+pick.a.i+' '+callName(pick.a.n,pick.a.i))+' ✕', c:'pin', tip:`${pick.a.i} is selected: the aerodrome card and radio calls are for it instead of the closest aerodrome. Tap to go back to automatic.`}
    : fpWhy&&pick.a!==here? {t:'CARD '+pick.a.i, c:'fp', tip:`The aerodrome card and radio calls are for ${pick.a.i}: ${fpWhy}`} : null);
  { const r=ctafTile(here,herePk,'s'); st.ctafFar=!!r.CI.far; st.twrTile=r.open? {a:here,tp:r.tp} : null; st.hereCtaf=r.CI.f; st.ctafTileAd= r.CI.far||!r.CI.f? null : here;
    // the controlled aerodrome row (ATIS / TWR / GND / APP): the towered aerodrome you're landing at (flight plan or Go to) within
    // 30 NM, so its ATIS is there before the inbound call; else the nearest open tower within 15 NM; else the tile's aerodrome.
    // (2 Dec 2026, Michael: "The controlled aerodrome box is not showing on approach to YMMB": it followed the nearest aerodrome
    // by score within 10 NM, so from the east Caribbean Park, from the south Tyabb, hid it until 4-6 NM out)
    const hasTwr=a=>(a.x||[]).some(x=>x[0]==='TWR');
    let cA=null;
    for(const a2 of DATA.ap){ if(!hasTwr(a2)||Math.abs(a2.la-la)>0.6||Math.abs(a2.lo-lo)>0.8) continue; const pk2=distBrg(la,lo,a2.la,a2.lo);
      if(pk2[0]<=30&&(adStop(a2)||adPlanned(a2))&&(!cA||pk2[0]<cA.d)) cA={a:a2,d:pk2[0],b:pk2[1]}; }
    if(!cA){ const n2=cands.find(c=>c.d<=15&&hasTwr(c.a)&&twrOpenNow(c.a)); if(n2) cA=n2; }
    if(cA&&cA.a!==here){ const r2=twrPick(cA.a,cA), ts2=twrStatus(cA.a), op2=r2&&(ts2?ts2.on:true); renderCtl(cA.a,r2,op2,ts2); st.ctlAd=cA.a; }
    else { renderCtl(here,r.tp,r.open,r.ts); st.ctlAd= here.a||hasTwr(here)? here : null; } }
  $('ctafRow').innerHTML=html; html='';
  { const L=ntFor(a.i).sort((x,y)=>ntTime(x.from)-ntTime(y.from)), key=L.some(n=>/\b(CLSD|CLOSED|U\/S|NOT AVBL)\b/.test(n.text||''));
    wxBox(a);
    ntBox($('adNotam'),L,`NOTAMs ${esc(a.i)} (${L.length})${key?' · <span class="w">closures / U/S</span>':''}`,key,a.i);
    try{ supBox(a); }catch(e){} try{ fuelBox(a); }catch(e){}
    if(!L.length&&NTN&&NTN.none.includes(a.i)){ const e=$('adNotam'); e.hidden=false; e.open=false; e.innerHTML=`<summary>NOTAMs ${esc(a.i)}: none current</summary><div class="meta">${ntSrcTxt()} lists no current NOTAM for ${esc(a.i)}.</div>`; } }
  pfMark('CTAF tiles + NOTAMs');
  renderRunways(a,pick,h); pfMark('runways');
  renderFP(h,varE); pfMark('flight plan');
  renderGo(h,varE); pfMark('go to');
  facPrefetch();
  if(a.a) html+=freqRow('ATIS',a.a[0],`Aerodrome terminal information${a.a.length>1?' · also '+a.a.slice(1).join(', '):''}${a.an?' · VOR '+a.an.join(', '):''} ${chip(SRC[a.aS])}`);
  if(a.w && !(a.a||[]).includes(a.w)) html+=freqRow('AWIB',a.w,`Automatic weather${a.wn?' · also on the VOR '+a.wn.join(', '):''} ${chip(SRC[a.wS])}`);
  else if(a.wn&&!a.w) html+=freqRow('AWIS','',`Automatic weather on the VOR <b class="mono">${a.wn.join(', ')}</b> (NAV receiver) ${chip('ERSA')}`);   /* 5 Dec 2026 audit: AWIS only on a navaid frequency */
  if(a.x){ const seen=new Set();
    for(const x of a.x.filter(x=>XLAB.includes(x[0]))){
      const key=x[0]+x[2]; if(seen.has(key)) continue; seen.add(key);
      const nm=esc(x[1]?titleCase(x[1]):a.i+' '+x[0].toLowerCase())+(x[4]?' <em>'+x[4]+'</em>':'');
      const ev=x[5]?`<br><span class="ev">ERSA: “${esc(x[5].split(' / ')[0])}”</span>`:'';
      const multi=x[0]==='TWR' && !x[4] && a.x.filter(y=>y[0]==='TWR').length>1 ? '<br><span class="ev">More than one tower frequency is listed: the ATIS says which to use</span>':'';
      html+=freqRow(x[0]==='SMC'?'GND':(x[4]?'TWR '+x[4][0]:x[0]),x[2],`${nm}${NZ&&x[3]==='HO'?' · part-time: hours by AIP supplement or NOTAM':x[3]&&!/^\(\d/.test(x[3])?' · '+esc(x[3]):''} ${chip(SRC[a.xS])}${ev}${multi}`);
    } }
  if(a.oa) html+=`<div class="vnote">OurAirports also lists ${esc(a.oa.join(', '))}: not in AIP NZ GEN 3.7.</div>`;
  if(a.fia){ for(const f of a.fia) html+=freqRow('AREA',f[1],`<em>${esc(titleCase(f[0]))}</em>${f[2]?' · '+esc(f[2].toLowerCase()):''} at ${a.i} ${chip('ERSA')}`); }

  // airspace & frequency at your position, by altitude (DAH-derived)
  const altKnown = st.alt!=null, altFt = altKnown? st.alt : 0;
  const near=cands[0], terr=terrainFt(la,lo); terPrefetch(la,lo);
  const gnd = terr!=null ? terr : (near && near.d<15 && near.a.e!=null ? near.a.e : 0);
  $('sAgl').textContent = terr!=null && altKnown ? 'AGL '+Math.max(0,Math.round((altFt-terr)/10)*10) : (terr!=null?'GND '+Math.round(terr/10)*10:'');
  pfMark('frequency rows');
  const AS=airStack(la,lo,gnd); pfMark('airspace stack');
  const cur=AS.bands.find(b=>altFt>=b.L-50 && altFt<b.H) || AS.bands[AS.bands.length-1];
  { // status tile: class here and its cap (top of this band = where the next class starts)
    const k=cur? (cur.k==='CTR'?cur.ctrCls:cur.k) : null;
    const inP=AS.prd.find(p=>altFt>=p.L-50&&altFt<p.H&&!(p.st&&p.st.s==='off'));   // an area a NOTAM (or no NOTAM) has switched off doesn't count
    st.out=!!(cur&&cur.out); outUI(la,lo);
    $('sCls').textContent = st.out? '—' : k ? k+(inP?'·'+(inP.k==='R'?'R':'D'):'') : '—';
    $('sCls').style.color = k==='G'? 'var(--ink)' : k ? `var(--as-${k==='A'?'c':k.toLowerCase()})` : '';
    $('sCap').textContent = cur&&!st.out ? (cur.H>=60000?'UNL':limTxt(cur.H)) : '—';
    $('sLL').textContent = cur&&!st.out ? (cur.L<=0?'SFC':limTxt(cur.L)) : '—';
    $('sClsP').textContent = inP? inP.n.split(' ')[0] : '';
  }
  if(cur&&!cur.out){
    const above=AS.bands.filter(b=>b.L>=cur.H-50).sort((x,y)=>x.L-y.L)[0];
    const what = cur.k==='G' ? `Class G · <em>${esc(cur.unit||(NZ?'FISCOM: see the chart':'FIA'))}</em>`
               : `Class ${cur.k==='CTR'?cur.ctrCls:cur.k} · <em>${esc(cur.unit||'frequency on the chart')}</em>${cur.k==='E'?'':' · clearance required'}${cur.alt&&cur.alt.length?`<br>Also lists ${esc(cur.alt.slice(0,3).join(', '))}${cur.alt.length>3?' …':''}`:''}`;
    let sub=`${what} ${chip(cur.us)}<br><span class="tag">${limTxt(cur.L)}–${limTxt(cur.H)}</span> ${chip(ASRC)}${SHORE_NOTE(cur)}${altKnown?'':' <span class="tag w">alt unknown · SFC assumed</span>'}`;
    for(const r of AS.rev) sub+=`<br><span class="tag w">${esc(titleCase(r.x.n))}: tower likely closed now, so class G</span> <span class="ev">ERSA ${r.a.i}: “${esc(r.ev)}”</span>`;
    if(NZ&&cur.k==='G'){ const w=nzFisNote(la,lo); sub+='<br><span class="ev">Flight information'+(w?': '+esc(w):'')+'. Area edges are approximate; if there is no reply, try the next area.</span>'; }
    if(above) sub+=`<br>Above ${limTxt(above.L)}: class ${above.k==='CTR'?above.ctrCls:above.k}${above.f?` <b class="mono">${above.f}</b>`:''}`;
    html+=freqRow(cur.k==='G'||cur.k==='E'?'AREA':'ATC',cur.f,sub,cur.k==='G'||cur.k==='E'?'':'ctl');
  } else html+=freqRow('AREA','', 'No airspace data here');
  pfMark('class tile');
  nextFreqs(la,lo,altFt,st.hereCtaf,here,cur,clsKey(cur,AS.prd.find(q=>altFt>=q.L-50&&altFt<q.H&&q.k==='R'&&!(q.st&&q.st.s==='off'))).key); pfMark('next freqs');
  st.curBand=cur; renderCalls(a,pick,varE); clrReqUI(); pfMark('radio calls');   // after nextFreqs: the clearance-request call uses NX.cls
  st.curBand=cur; inboundUI(); nzMbzUI(); clrUI(cur);
  { // warning row: you're inside a restricted / prohibited / danger area at your altitude (status from the NAIPS briefing first), or a NOTAM temporary zone
    const S=(DATA.sua&&DATA.sua.areas)||{}, inn=AS.prd.filter(p=>altFt>=p.L-50&&altFt<p.H), box=$('sInSua');
    const tz=ntZonesAt(la,lo,altFt,gnd);
    const rows=inn.map(p=>{ const id=p.n.split(' ')[0], e=S[id], R_=p.k==='R'||p.k==='P', kind=p.k==='P'?'prohibited':p.k==='R'?'restricted':/^M/.test(id)?'military area':'danger area', ss=p.st;
      const lim=`${p.lok==='NOTAM'&&!p.nl?'NTM':limTxt(p.L)}–${p.hik==='NOTAM'&&!p.nl?'NTM':limTxt(p.H)}`, sta=e&&e.st?' '+e.st:'', hr=e&&e.hr&&!ss?' · '+e.hr:'';
      const act=e&&e.act? ' · '+e.act.toLowerCase().replace(/^parachuting( activity)?$/,'parachuting (skydiving)') : '';   // ERSA SUA activity
      if(ss&&ss.s==='off') return {off:true, h:`<div class="off" title="${esc(p.n+' · not active ('+ss.why+')')}"><small>IN</small><b>${esc(id)}</b><span><b class="stt">OFF</b> ${esc(ss.why)}${ss.until?' till '+hhmmZ(ss.until):''} · ${esc(p.n.slice(id.length).trim())}</span></div>`};
      const st_= ss&&ss.s==='act'? `<b class="stt" style="color:${R_?'var(--as-r)':'var(--as-q)'}">ACTIVE</b> ${esc(ss.why)}${ss.until?' →'+hhmmZ(ss.until):''} · ` : '';
      const tail= ss&&ss.s==='act'? (R_?'clearance required':'avoid or keep watch') : (R_?'clearance or check status':'check status');
      const full=`${p.n} · ${ss&&ss.s==='act'?'ACTIVE '+ss.why+' · ':''}${lim} · ${kind}${sta}${act}${hr} · ${tail}`;   // the most useful part first: a narrow phone cuts the end
      return {h:`<div title="${esc(full)}"><small>IN</small><b style="color:${R_?'var(--as-r)':'var(--as-q)'}">${esc(id)}</b><span>${st_}${lim} · ${kind}${esc(sta)}${esc(act)} · ${tail}${esc(hr)} · ${esc(p.n.slice(id.length).trim())}</span></div>`}; });
    for(const n of tz){ const l=n.lo!=null&&n.hi!=null? ` · ${n.lo<=0?'SFC':n.agl?n.lo+' ft AGL':limTxt(n.lo)}–${n.hi>=99900?'UNL':n.agl?n.hi+' ft AGL':limTxt(n.hi)}` : '';
      const what=(n.text||'').split('\n')[0].slice(0,70);
      rows.push({h:`<div title="${esc(n.text||'')}"><small>IN</small><b style="color:var(--as-r)">NOTAM</b><span>${esc(n.id)}${l} · ${esc(what)}${ntPoly(n)?' · temporary zone':''} · ${esc(n.loc||'')}</span></div>`}); }
    for(const z of sigAt(la,lo)){ if(z.lo!=null&&z.hi!=null&&!(altFt>=z.lo-50&&altFt<z.hi)) continue;   // SIGMET / AIRMET area at your altitude
      rows.push({h:`<div title="${esc(z.raw)}"><small>IN</small><b style="color:var(--as-q)">${esc(z.kind)}</b><span>${esc(z.ids.map(i=>i.split(' ')[1]).join('/'))} · ${esc(sigLine(z))}</span></div>`}); }
    for(const h of sigAhead(la,lo,altFt,st.trk,st.gs)){ const z=h.z;   // SIGMET / AIRMET ahead on the plan (or your track) at that level
      if(SAY.sig) say('sig|'+z.name, `${z.kind} ahead, ${Math.max(1,Math.round(h.D))} miles, ${sayWx(z.wx)}`, 30*60e3);
      rows.push({h:`<div title="${esc(z.raw)}"><small>AHEAD</small><b style="color:var(--as-q)">${esc(z.kind)}</b><span>${esc(z.name.split(' ')[1])} in ${h.D<10?h.D.toFixed(1):Math.round(h.D)} NM · ${h.min} min · ${esc(sigLine(z))}</span></div>`}); }
    box.hidden=!rows.length; box.classList.toggle('warn',rows.some(r=>!r.off)); box.classList.toggle('quiet',rows.length>0&&rows.every(r=>r.off));
    box.innerHTML=rows.map(r=>r.h).join(''); }
  { const g=!cur||cur.k==='G'||cur.k==='E'; $('sAreaLbl').textContent=g?'AREA':'ATC'; $('sArea').textContent=cur&&cur.f||'—';
    const T=st.twrTile, spl=!g&&cur&&T&&T.tp.split&&T.tp.side&&T.tp.twrs.some(t=>t[2]===cur.f);   // e.g. in Moorabbin's zone, west of the field: 123.0
    if(spl){ $('sAreaLbl').textContent='TWR '+T.tp.tw[4][0]; $('sArea').textContent=T.tp.tw[2]; }
    const capp= cur&&cur.k==='CTR'? ctrApp(cur).app : null;   // transiting a control zone (its aerodrome not in your plan / Go to, more than 3 NM from it): the approach unit
    if(capp){ $('sAreaLbl').textContent='APP'; $('sArea').textContent=capp[2]; }
    $('sArea').style.color=g?'':'var(--as-'+((cur.k==='CTR'?cur.ctrCls:cur.k)==='A'?'c':(cur.k==='CTR'?cur.ctrCls:cur.k).toLowerCase())+')';
    { const ll=areaLL(AS,cur), u=cur? unitShort(cur.unit) : ''; $('sAreaWho').textContent=u+(ll?(u?' · ':'')+ll:''); } if(spl&&!capp) $('sAreaWho').textContent=unitShort(T.tp.tw[1]||cur.unit); if(capp) $('sAreaWho').textContent=unitShort(capp[1]||'')+' · zone transit'; }
  { // no aerodrome within 10 NM: the CTAF tile shows the area frequency, the same as the AREA tile: one tile, with both "next" lines
    // (Michael: "Dedup the tiles")
    const f=$('sCtaf').textContent, aF=$('sArea').textContent, dup=!!st.out||(NZ? aF==='—'||f===aF : st.ctafFar&&f!=='—'&&f===aF);   /* NZ: no empty AREA tile where the charts show no FIS coverage or in a CTA */
    if(st.out) $('sCtafNx').innerHTML=$('sAreaNx').innerHTML='';
    $('sAreaBox').classList.toggle('dup',dup); $('sCtafBox').classList.toggle('solo',dup);
    if(dup&&$('sAreaNx').innerHTML){ const nc='no change ahead', L=[$('sCtafNx').innerHTML,$('sAreaNx').innerHTML], real=L.filter(t=>t&&t!==nc);   // "no change ahead" once, and only when neither line has a next
      $('sCtafNx').innerHTML= real.length? real.join(' · ') : nc; } }
  renderGoTiles(here,$('sArea').textContent,altFt);
  for(const b of AS.ba.filter(b=>altFt>=b.L-50&&altFt<b.H))
    html+=freqRow('BCST',b.f,`<em>${esc(titleCase(b.n))} broadcast area</em> · ${limTxt(b.L)}–${limTxt(b.H)} ${chip(ASRC)}`);
  for(const p of AS.prd.filter(p=>altFt>=p.L-50&&altFt<p.H))
    html+=freqRow(p.k==='R'?'R AREA':'DANGER','',`<em>${esc(p.n)}</em>${SHORE_NOTE(p)}<br><span class="tag w">${p.lok==='NOTAM'&&!p.nl?'NTM':limTxt(p.L)}–${p.hik==='NOTAM'&&!p.nl?'NTM':limTxt(p.H)}</span> `+
      (p.st? (p.st.s==='off'? `<b>not active</b> (${esc(p.st.why)}${p.st.until?' till '+hhmmZ(p.st.until):''})` : p.st.s==='act'? `<b>active</b> (${esc(p.st.why)}${p.st.until?' until '+hhmmZ(p.st.until):''})${p.nl?' · limits from the NOTAM':''}` : '') : `${p.ntm?'limits set by NOTAM · ':''}check status`),'prd'+(p.st&&p.st.s==='off'?' off':''));
  // the selected aerodrome's own approach unit
  const adName=callName(a.n).toLowerCase(), shown=new Set([cur&&cur.f]);
  for(const x of (a.x||[]).filter(x=>x[0]==='APP'||x[0]==='DEP')) shown.add(x[2]);
  for(const s of DATA.sec.filter(s=>(s.k==='APP') && s.n.toLowerCase().startsWith(adName+' ') && !(a.xS==='E'))){
    if(shown.has(s.f)) continue; shown.add(s.f);
    html+=freqRow('APP',s.f,`<em>${esc(s.n)}</em> · for ${a.i} ${chip('VATPAC')}`);
  }
  // vertical stack for this position
  if(AS.bands.length){
    html+=`<div class="vstack"><div class="lbl">Airspace above you${altKnown?' · GPS alt '+Math.round(altFt/10)*10+' ft':''}${terr!=null?' · terrain '+Math.round(terr/10)*10+' ft':''}</div>`+
      [...AS.bands,...AS.prd].sort((x,y)=>y.L-x.L||y.H-x.H).map(b=>{
        const on=b===cur, cls=b.k==='CTR'?b.ctrCls:b.k, isP=b.k==='R'||b.k==='Q';
        return `<div class="vb ${on?'on':''} ${isP?'p':''}"><span class="mono">${limTxt(b.L)}–${b.hik==='NOTAM'?'NTM':limTxt(b.H)}</span><span><b class="cls c-${isP?b.k:cls}">${isP?(b.k==='R'?'R':'D'):cls}</b> ${esc(isP?b.n:(b.unit||b.n))} ${b.us&&b.us!=='ERSA'&&b.us!=='DAH'?chip(b.us):''}</span><span class="mono f">${b.f||''}</span></div>`;
      }).join('')+`<div class="vnote">The area frequency changes with altitude and with each CTA step. GPS altitude is geometric, not pressure altitude, so near a boundary go by your altimeter and the chart.</div></div>`;
  }
  pfMark('alerts + tiles');
  plUI(); pfMark('power line check');   // power line warning (before the map: it marks the crossing)
  if(!BN.on) drawMap(la,lo,h,pick,AS,altFt); pfMark('map (all)');
  sideUI(); pfMark('side view'); if(MEAS.on) measPlace();   // not while the benchmark is drawing the map itself
  $('stack').innerHTML=html;

  // list
  const lst=[...cands].slice(0,8);
  $('list').innerHTML=lst.map(c=>{
    const r=h?c.b-h.deg:c.b;
    return `<button class="row ${c.a===a?'sel':''}" data-i="${c.a.i}">
      <span class="ra">${arrowSvg(r)}</span>
      <span class="id">${c.a.i}</span>
      <span class="nm">${esc(titleCase(c.a.n))}</span>
      <span class="r">${c.d<10?c.d.toFixed(1):Math.round(c.d)} NM · ${fmt3(c.b-varE)}°<br><span class="c">${(()=>{const ci=ctafInfo(c.a); return ci.f? ci.f+(ci.src==='CAA NZ'?'':'*') : 'TWR';})()}</span>${c.a.a?' / ATIS '+c.a.a[0]:''}</span></button>`;
  }).join('');
  $('listMode').textContent=h?'Arrows relative to '+h.src.toLowerCase():'Arrows north-up (no heading yet)';
  try{ cbUpdate(); }catch(e){}   // the compact bar copies the tiles just written
}

/* ---------- sensors ---------- */
function onPos(p){
  if(st.sim) return;
  const c=p.coords;
  st.pos=[c.latitude,c.longitude]; st.acc=c.accuracy;
  const N=GPS_ELLIPSOID&&c.altitude!=null? geoidN(c.latitude,c.longitude) : null; st.geoidN=N;
  st.alt = c.altitude!=null? (c.altitude-(N||0))*3.28084 : null;   // ellipsoid -> EGM96 (~MSL), the datum of SRTM and the AIP
  $('sAltBox').title=N==null? 'GPS altitude'+(GPS_ELLIPSOID?' (no geoid correction here)':'') : `GPS altitude above mean sea level: the phone's WGS84 ellipsoid height ${N>=0?'minus':'plus'} the EGM96 geoid height here (${Math.abs(N).toFixed(0)} m, ${Math.round(Math.abs(N)*3.28084)} ft)`;
  st.gs = c.speed!=null? c.speed*1.943844 : st.gs;
  if(c.heading!=null && !isNaN(c.heading) && (c.speed||0)>2) st.trk=c.heading;
  cmpLearn();
  st.fixT=Date.now(); st.fixClass=c.accuracy<50?'ok':c.accuracy<300?'warn':'bad';
  $('sAcc').textContent='±'+Math.round(c.accuracy)+'m';
  $('gpsDot').className='dot '+(c.accuracy<50?'ok':c.accuracy<300?'warn':'bad');
  $('sGs').textContent=st.gs!=null?Math.round(st.gs):'—';
  $('sAlt').textContent=st.alt!=null?Math.round(st.alt/10)*10:'—';
  fpLogFix(); render();
}
function onPosErr(e){
  if(st.sim) return;
  $('gpsDot').className='dot bad';
  $('sAcc').textContent=e.code===1?'denied':'no fix';
  $('startBox').hidden=false;
  $('startBox').firstElementChild.textContent = e.code===1
    ? 'Location permission was refused. Allow location for this site in your browser settings, then tap Start.'
    : 'Waiting for a GPS fix. Move clear of buildings or the aircraft roof if you can.';
}
/* Android (Chrome on a Pixel): deviceorientationabsolute gives alpha/beta/gamma (Z-X'-Y'' Euler angles, earth frame
   x East, y North, z up), not a heading, and 360-alpha is only right with the phone lying flat. In a cradle the phone
   stands nearly upright, so the heading comes from whichever is more horizontal: the top of the screen (phone flat)
   or the back of the phone (phone upright, screen facing you), worked out from the full rotation. That matches what
   iOS returns as webkitCompassHeading. Landscape: "top of the screen" follows the screen orientation. */
function tiltHeading(al,be,ga,so){
  const a=al*R,b=(be||0)*R,g=(ga||0)*R, ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b),cg=Math.cos(g),sg=Math.sin(g);
  // R = Rz(a) Rx(b) Ry(g); columns are the device x, y, z axes in earth coordinates
  const X=[ca*cg-sa*sb*sg, sa*cg+ca*sb*sg, -cb*sg], Y=[-sa*cb, ca*cb, sb], Z=[ca*sg+sa*sb*cg, sa*sg-ca*sb*cg, cb*cg];
  return axesHeading(X,Y,Z,so); }
// heading from the phone's axes in earth coordinates (x East, y North, z up); also used with the sensor API's quaternion
function axesHeading(X,Y,Z,so){
  const u=so*R, top=[0,1,2].map(i=>Math.sin(u)*X[i]+Math.cos(u)*Y[i]), back=Z.map(v=>-v);
  // the back of the phone once it's tilted more than about 30° from flat (sin 30° = 0.5; 0.45/0.55 either way so it
  // doesn't flip at the edge); flat, the top of the screen. Not "whichever is more horizontal": upright in landscape with
  // the rotation locked, the top of the screen is horizontal too (pointing sideways), and that flipped the heading 90°.
  const bh=Math.hypot(back[0],back[1]); axesHeading.back= bh>(axesHeading.back?0.45:0.55);
  const v= axesHeading.back? back : top;
  return norm(Math.atan2(v[0],v[1])/R); }
let lastOri=0;
/* What the browser has sent, so "no compass" can say why (CMP.why): orientation events at all, empty ones (no values:
   Chrome's site setting Motion sensors blocked, or no sensor), ones not tied to north (Firefox's deviceorientation), and
   the sensor API fallback's error. */
const CMPD={ev:0, empty:0, rel:0, src:'', err:'', perm:''};
const scrAngle=()=>(screen.orientation&&screen.orientation.angle)||window.orientation||0;
function compassSet(h,src){ CMPD.src=src; st.compass=h; st.compassMag=true; st.compassT=performance.now(); CMPA.s+=Math.sin(h*R); CMPA.c+=Math.cos(h*R); CMPA.n++;
  const now=performance.now(); if(now-lastOri>400){lastOri=now; render();} }
function onOri(e){ CMPD.ev++;
  const so=scrAngle();
  if(e.webkitCompassHeading!=null) return compassSet(norm(e.webkitCompassHeading+so),'ios');   // iOS: magnetic, tilt-compensated
  if(e.alpha==null){ CMPD.empty++; return; }
  if(!e.absolute){ CMPD.rel++; return; }   // not tied to north: no use as a compass
  if(CMPD.src==='sensor') return;           // the sensor API is already giving headings
  compassSet(tiltHeading(e.alpha,e.beta,e.gamma,so),'event'); }   // Android: magnetometer north
/* Fallback: the Generic Sensor API (AbsoluteOrientationSensor: Chrome on Android, from the same magnetometer, gyroscope
   and accelerometer), if the orientation events have given no heading 3 s after start. Its quaternion turns the
   phone's axes into earth axes (x East, y North, z up), the same frame as the events. An error says why (NotAllowedError:
   Motion sensors blocked for the site; NotReadableError: no sensor). */
let CMPS=null;
function cmpFallback(){ if(st.compass!=null||CMPS||typeof AbsoluteOrientationSensor!=='function') return;
  try{ CMPS=new AbsoluteOrientationSensor({frequency:20, referenceFrame:'device'});
    CMPS.addEventListener('reading',()=>{ const q=CMPS.quaternion; if(!q) return; const [x,y,z,w]=q;
      const X=[1-2*(y*y+z*z), 2*(x*y+w*z), 2*(x*z-w*y)], Y=[2*(x*y-w*z), 1-2*(x*x+z*z), 2*(y*z+w*x)], Z=[2*(x*z+w*y), 2*(y*z-w*x), 1-2*(x*x+y*y)];
      compassSet(axesHeading(X,Y,Z,scrAngle()),'sensor'); });
    CMPS.addEventListener('error',e=>{ CMPD.err=(e.error&&e.error.name)||'error'; CMPS=null; cmpSync(); });
    CMPS.start(); }
  catch(e){ CMPD.err=e.name||'error'; CMPS=null; }
  if(navigator.permissions) navigator.permissions.query({name:'magnetometer'}).then(r=>{ CMPD.perm=r.state; }).catch(()=>{}); }
// "no compass": the most likely reason from what came in
function cmpNoneWhy(){
  if(CMPD.err==='NotAllowedError'||CMPD.perm==='denied'||CMPD.empty&&!CMPD.rel) return 'no compass readings: the browser blocks the sensors for this site (Chrome: the lock or ⓘ by the address, or Settings → Site settings → Motion sensors: allow)';
  if(CMPD.rel) return 'no compass readings: this browser gives the phone\'s tilt but not north (use Chrome or Safari)';
  if(!CMPD.ev&&CMPD.err==='NotReadableError') return 'no compass readings: the phone reports no compass sensor';
  if(!CMPD.ev) return 'no compass readings from the browser yet (tap Start GPS & compass; Chrome: Site settings → Motion sensors: allow)';
  return 'no compass readings (tap Start, or this phone has no compass)'; }
async function start(){
  if(!('geolocation' in navigator)){ $('startBox').firstElementChild.textContent='This browser has no location support.'; return; }
  wakeAcquire();
  if(!watching){watching=true; navigator.geolocation.watchPosition(onPos,onPosErr,{enableHighAccuracy:true,maximumAge:2000,timeout:20000});}
  try{
    if(typeof DeviceOrientationEvent!=='undefined' && typeof DeviceOrientationEvent.requestPermission==='function'){
      const r=await DeviceOrientationEvent.requestPermission(); if(r==='granted') addEventListener('deviceorientation',onOri);
      else throw new Error('compass');
    }else if('ondeviceorientationabsolute' in window){ addEventListener('deviceorientationabsolute',onOri); }
    else addEventListener('deviceorientation',onOri);
    setTimeout(cmpFallback,3000);   // no heading from the events by then: try the sensor API
  }catch(e){
    $('startBox').hidden=false; $('startBox').firstElementChild.textContent='GPS is running. Tap to enable the compass, so arrows work while stationary.';
    $('startBtn').textContent='Enable compass'; ls.set('started',true); return;
  }
  $('startBox').hidden=true; ls.set('started',true);
}

/* ---------- controls ---------- */
function syncBtns(){
  $('bAhead').setAttribute('aria-pressed',st.ahead); $('bHeli').setAttribute('aria-pressed',st.heli);
  $('bAll').setAttribute('aria-pressed',st.all);
  $('bTheme').textContent='Theme: '+st.theme;
  if(st.theme==='auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme',st.theme);
  const tc={auto:null,light:'#eef1ee',dark:'#0d1417',night:'#000000'}[st.theme];
  document.querySelector('meta[name=theme-color]').content=tc||(matchMedia('(prefers-color-scheme: dark)').matches?'#0d1417':'#eef1ee');
}
let watching=false;
$('startBtn').onclick=start;
$('bAhead').onclick=()=>{st.ahead=!st.ahead;ls.set('ahead',st.ahead);syncBtns();render()};
$('bHeli').onclick=()=>{SEARCH=null;st.heli=!st.heli;ls.set('heli',st.heli);syncBtns();render()};
$('bAll').onclick=()=>{st.all=!st.all;ls.set('all',st.all);syncBtns();render()};
$('bTheme').onclick=()=>{const o=['auto','light','dark','night'];st.theme=o[(o.indexOf(st.theme)+1)%o.length];ls.set('theme',st.theme);syncBtns()};
/* Keep screen on. The browser drops a wake lock whenever the page is hidden (screen off, app switch, notification
   shade on some phones), so the wish is kept separately (st.wakeWant, remembered) and the lock is taken again on return,
   and on any tap if that fails. Fallback where the Wake Lock API is missing or refused (older iOS, and Home Screen apps
   before iOS 18.4): a tiny muted looping video, which also stops the screen dimming. */
let wakeVid=null;
function wakeVideo(on){
  if(on){ if(!wakeVid){ wakeVid=document.createElement('video'); wakeVid.muted=true; wakeVid.loop=true; wakeVid.playsInline=true; wakeVid.setAttribute('playsinline','');
      wakeVid.setAttribute('aria-hidden','true'); wakeVid.style.cssText='position:fixed;width:1px;height:1px;opacity:0.01;pointer-events:none;left:0;bottom:0';
      wakeVid.src='data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMpbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAlN0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHLbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAgABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABdm1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAATZzdGJsAAAAtnN0c2QAAAAAAAAAAQAAAKZhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALGF2Y0MBQsAK/+EAFWdCwAraewEQAAADABAAAAMAIPEiagEABGjOD8gAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAKOAAACjgAAAAYc3R0cwAAAAAAAAABAAAAAgAAQAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAAgAAAAEAAAAcc3RzegAAAAAAAAAAAAAAAgAAAoUAAAAJAAAAFHN0Y28AAAAAAAAAAQAAA1kAAABidWR0YQAAAFptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAC1pbHN0AAAAJal0b28AAAAdZGF0YQAAAAEAAAAATGF2ZjYwLjE2LjEwMAAAAAhmcmVlAAAClm1kYXQAAAJvBgX//2vcRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY0IHIzMTA4IDMxZTE5ZjkgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDIzIC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MSBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgxOjB4MTExIG1lPWhleCBzdWJtZT0yIHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTAgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0wIDh4OGRjdD0wIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PTAgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBjb25zdHJhaW5lZF9pbnRyYT0wIGJmcmFtZXM9MCB3ZWlnaHRwPTAga2V5aW50PTI1MCBrZXlpbnRfbWluPTEgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD0xMCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAOZYiEBb///w9FAAFPf4AAAAAFQZogFfU='; document.body.appendChild(wakeVid); }
    return wakeVid.play().then(()=>true,()=>false); }
  if(wakeVid) wakeVid.pause(); return Promise.resolve(false); }
async function wakeAcquire(){
  if(!st.wakeWant || document.visibilityState!=='visible') return wakeSync();
  if(st.wake && !st.wake.released) return wakeSync();
  let ok=false;
  if('wakeLock' in navigator){ try{ st.wake=await navigator.wakeLock.request('screen'); ok=true;
      st.wake.addEventListener('release',()=>{ st.wake=null; wakeSync(); }); }catch(e){ st.wake=null; } }
  st.wakeVia= ok? 'lock' : (await wakeVideo(true))? 'video' : null;
  if(ok) wakeVideo(false);
  wakeSync(); }
async function wakeRelease(){ if(st.wake){ try{await st.wake.release()}catch(e){} } st.wake=null; wakeVideo(false); st.wakeVia=null; wakeSync(); }
function wakeSync(){ const b=$('bWake'), held=!!(st.wake&&!st.wake.released) || (st.wakeVia==='video'&&wakeVid&&!wakeVid.paused);
  b.setAttribute('aria-pressed',!!st.wakeWant);
  b.textContent= !st.wakeWant? 'Keep screen on' : held? 'Screen stays on' : 'Screen on: tap to re-arm'; }
// Android/Chrome: offer "Install app" (the installed app runs full screen and keeps its offline data)
let instEv=null;
addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); instEv=e; $('bInstall').hidden=false; });
addEventListener('appinstalled',()=>{ instEv=null; $('bInstall').hidden=true; });
$('bInstall').onclick=async()=>{ if(!instEv) return; instEv.prompt(); try{ await instEv.userChoice; }catch(e){} instEv=null; $('bInstall').hidden=true; };
$('bCmp').onclick=()=>{ Object.assign(CMP,{off:0,n:0,s:0,c:0}); cmpPrev=null; ls.set('cmp',CMP); cmpSync(); render(); };
cmpSync();
$('bWake').onclick=()=>{ st.wakeWant=!st.wakeWant; ls.set('wake',st.wakeWant); st.wakeWant? wakeAcquire() : wakeRelease(); };
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') wakeAcquire(); });
document.addEventListener('pointerdown',e=>{ if(e.target.closest&&e.target.closest('#bWake')) return; if(st.wakeWant && !(st.wake&&!st.wake.released) && !(wakeVid&&!wakeVid.paused)) wakeAcquire(); },true);
st.wakeWant=ls.get('wake',false); wakeSync(); wakeAcquire();   // the Wake Lock API needs no tap; the video fallback waits for the first one
$('list').addEventListener('click',e=>{const b=e.target.closest('.row'); if(!b) return; st.pin=b.dataset.i; render(); fsShow($('adCard')); });
const RANGES=[2.5,5,10,20,40,80,160,320];
// buttons step through RANGES; pinch (or the mouse wheel) zooms smoothly in between, so step to the next one either way
$('mapIn').onclick=()=>{ MAP.range=[...RANGES].reverse().find(r=>r<MAP.range-0.01)||RANGES[0]; ls.set('mapRange',MAP.range); render(); };
$('mapOut').onclick=()=>{ MAP.range=RANGES.find(r=>r>MAP.range+0.01)||RANGES[RANGES.length-1]; ls.set('mapRange',MAP.range); render(); };
const rngTxt=r=>(r<10? (Math.round(r*10)/10) : Math.round(r))+' NM';
$('mapCtaf').onclick=()=>{ MAP.ctaf=!MAP.ctaf; ls.set('mapCtaf',MAP.ctaf); $('mapCtaf').setAttribute('aria-pressed',MAP.ctaf); render(); };
$('mapCtaf').setAttribute('aria-pressed',MAP.ctaf);
$('mapElev').onclick=()=>{ MAP.elev=!MAP.elev; ls.set('mapElev',MAP.elev); $('mapElev').setAttribute('aria-pressed',MAP.elev); legUI(); render(); };
$('mapElev').setAttribute('aria-pressed',MAP.elev);
$('mapTer').onclick=()=>{ MAP.ter=!MAP.ter; ls.set('mapTer',MAP.ter); $('mapTer').setAttribute('aria-pressed',MAP.ter); legUI(); render(); };
// legend: tap an item to show / hide that layer (terrain is the same switch as the Terrain button)
function legUI(){ if($('terRbLeg')) $('terRbLeg').hidden=!(ls.get('terRainbow',true)||MAP.elev); for(const el of document.querySelectorAll('#mapLeg [data-leg]')){ const k=el.dataset.leg, on= k==='TER'? MAP.ter : k==='VOR'? MAP.vor : !MAP.hide.has(k);
  el.classList.toggle('off',!on); el.setAttribute('role','button'); el.tabIndex=0; el.setAttribute('aria-pressed',on); } }
const legTap=e=>{ const el=e.target.closest('[data-leg]'); if(!el) return; const k=el.dataset.leg;
  if(k==='TER'){ $('mapTer').click(); return; }
  if(k==='VOR'){ MAP.vor=!MAP.vor; ls.set('mapVor',MAP.vor); legUI(); render(); return; }
  if(MAP.hide.has(k)) MAP.hide.delete(k); else MAP.hide.add(k); ls.set('mapHide',[...MAP.hide]); legUI(); render(); };
$('mapLeg').addEventListener('click',legTap);
$('mapLeg').addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); legTap(e); } });
legUI();
$('mapTer').setAttribute('aria-pressed',MAP.ter);
$('mapLead').onclick=()=>{ MAP.lead=!MAP.lead; ls.set('mapLead',MAP.lead); $('mapLead').setAttribute('aria-pressed',MAP.lead); render(); };
$('mapLead').setAttribute('aria-pressed',MAP.lead);
$('mapLog').onclick=()=>{ MAP.log=!MAP.log; ls.set('mapLog',MAP.log); $('mapLog').setAttribute('aria-pressed',MAP.log); $('logLeg').hidden=!MAP.log; render(); };
$('logLeg').hidden=!MAP.log;
$('mapLog').setAttribute('aria-pressed',MAP.log);
$('ntUrl').value=ntUrl();
$('ntUrl').addEventListener('change',()=>{ setTimeout(()=>{ SAT.img.clear(); SAT.lastErr=''; satUI(); render(); },0); const v=$('ntUrl').value.trim(); if(v&&!/^https:\/\/|^http:\/\/localhost/.test(v)){ $('ntStat').textContent='The address must start with https://'; return; } ls.set('notamUrl',v); $('ntStat').textContent= v? 'Traffic proxy set.' : 'Traffic proxy off.'; });
function nbStatus(){ $('ntSum').textContent= NTN? `NAIPS · ${NTN.items.filter(n=>ntActive(n)).length} active${NTN.validTo&&Date.now()>NTN.validTo?' · expired':''}` : 'no briefing'; $('nbStat').innerHTML= NTN? `${esc(NTN.title)}: ${NTN.items.length} NOTAMs (${NTN.items.filter(n=>ntActive(n)).length} active now), ${NTN.none.length} locations with none. Issued ${new Date(NTN.issued).toISOString().slice(0,16).replace('T',' ')}Z${NTN.validTo?', valid to '+new Date(NTN.validTo).toISOString().slice(0,16).replace('T',' ')+'Z':''}${NTN.met&&Object.keys(NTN.met).length?`. Weather: ${Object.values(NTN.met).filter(m=>m.metar).length} METAR/SPECI, ${Object.values(NTN.met).filter(m=>m.taf).length} TAF`:''}${NTN.aq&&NTN.aq.length?'. '+esc(NTN.aq.map(aqTxt).join('; ')):''}${NTN.sig&&NTN.sig.length?`. ${sigCur().length} SIGMET/AIRMET current (${NTN.sig.length} in the briefing)`:''}${NTN.validTo&&Date.now()>NTN.validTo?' <span class="w">(expired: get a new briefing)</span>':''}.` : 'No NAIPS briefing loaded. Copy a location or area briefing from NAIPS (website or app) and paste it here; it stays on the phone for use offline.'; }
// briefing text that arrives with its line breaks escaped (the proxy's JSON .text can carry literal \n, \r\n, \t; or the whole
// text still JSON-quoted): turn them back into real ones. Only when escapes outnumber real line breaks, so a briefing that
// happens to contain a backslash is left alone.
function nbUnescape(t){ t=String(t||''); const s=t.trim();
  if(s.length>1&&s[0]==='"'&&s[s.length-1]==='"'){ try{ const u=JSON.parse(s); if(typeof u==='string') t=u; }catch(e){} }
  const esc_=(t.match(/\\r\\n|\\n|\\r/g)||[]).length, real=(t.match(/\n/g)||[]).length;
  if(esc_&&esc_>real) t=t.replace(/\\r\\n|\\n|\\r/g,'\n').replace(/\\t/g,'\t').replace(/\\"/g,'"').replace(/\\\//g,'/').replace(/\\\\/g,'\\');
  return t.replace(/\r\n?/g,'\n'); }
function nbLoad(txt){ txt=nbUnescape(txt); const r=naipsParse(txt); if(!r){ $('nbStat').innerHTML='<span class="w">That doesn\'t look like a NAIPS briefing (no "hhmm UTC dd/mm/yy" header).</span>'; return false; }
  NTN=r; try{ ls.set('naips',NTN); }catch(e){ $('nbStat').textContent='Too large to store on the phone; loaded for this session only.'; } $('nbText').value=''; nbStatus(); render(); return true; }
$('nbLoad').onclick=()=>nbLoad($('nbText').value);
$('nbPaste').onclick=async()=>{ try{ const t=await navigator.clipboard.readText(); if(t){ $('nbText').value=t; nbLoad(t); } }catch(e){ $('nbStat').textContent='The browser blocked reading the clipboard: long-press in the box and paste instead.'; } };
// NAIPS link: the app only opens NAIPS in the browser (the pilot's own session) and never reads it; the result comes back by share / paste / PDF
const NAIPS_AREA='https://www.airservicesaustralia.com/naips/Briefing/Area';
const nbAreasList=()=>String(ls.get('nbAreas','9300')||'').split(/[\s,;]+/).filter(a=>/^\d{3,4}$/.test(a)).slice(0,5);
$('nbAreas').value=nbAreasList().join(', ');
$('nbAreas').addEventListener('change',()=>{ const v=$('nbAreas').value.split(/[\s,;]+/).filter(a=>/^\d{3,4}$/.test(a)).slice(0,5); ls.set('nbAreas',v.join(',')); $('nbAreas').value=v.join(', '); });
$('nbOpen').onclick=()=>{ const A=nbAreasList(); if(!A.length){ window.open(NAIPS_AREA,'_blank','noopener'); return; }
  const f=document.createElement('form'); f.method='POST'; f.action=NAIPS_AREA; f.target='_blank'; f.style.display='none';
  const add=(k,v)=>{ const i=document.createElement('input'); i.type='hidden'; i.name=k; i.value=v; f.appendChild(i); };
  for(let k=1;k<=5;k++) add('BriefingArea'+k,A[k-1]||'');
  add('Met','false'); add('Notam','true'); add('Notam','false'); add('HeadOfficeNotam','false'); add('Charts','false'); add('MidSigwxGpwt','false');
  add('GPWTRegionalCharts','false'); add('ChartVariant','HI'); add('GPWTNationalCharts','false'); add('Validity','12');
  document.body.appendChild(f); f.submit(); f.remove(); };
// ---------- NAIPS download with the pilot's own login (via the traffic proxy's POST /naips) ----------
// The login is encrypted with AES-GCM; the key is a non-extractable CryptoKey kept in IndexedDB (the browser can use it, nobody
// can read it out), the ciphertext in localStorage 'rcnz_naipsCred' {iv, ct, hint}. Forget deletes both.
const NBD={busy:false, lastTry:0};
function nbIdb(){ return new Promise((res,rej)=>{ const r=indexedDB.open('radio-nz-sec',1); r.onupgradeneeded=()=>r.result.createObjectStore('k'); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); }); }
async function nbKey(create){ const db=await nbIdb(), st=m=>db.transaction('k',m).objectStore('k');
  let key=await new Promise((res,rej)=>{ const q=st('readonly').get('naips'); q.onsuccess=()=>res(q.result); q.onerror=()=>rej(q.error); });
  if(!key&&create){ key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    await new Promise((res,rej)=>{ const q=st('readwrite').put(key,'naips'); q.onsuccess=res; q.onerror=()=>rej(q.error); }); }
  return key||null; }
const nbB64=u=>btoa(String.fromCharCode(...new Uint8Array(u))), nbUnB64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function nbCredSave(u,p){ const key=await nbKey(true), iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify({u,p})));
  ls.set('naipsCred',{iv:nbB64(iv),ct:nbB64(ct),hint:u.slice(0,2)+'…',t:Date.now()}); }
async function nbCredGet(){ const c=ls.get('naipsCred',null); if(!c) return null; try{ const key=await nbKey(false); if(!key) return null;
  const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:nbUnB64(c.iv)},key,nbUnB64(c.ct)); return JSON.parse(new TextDecoder().decode(pt)); }catch(e){ return null; } }
async function nbCredForget(){ ls.set('naipsCred',null); try{ const db=await nbIdb(); await new Promise(res=>{ const q=db.transaction('k','readwrite').objectStore('k').delete('naips'); q.onsuccess=res; q.onerror=res; }); }catch(e){} }
function nbAcctUI(msg){ const c=ls.get('naipsCred',null); $('nbDl').disabled=!c; $('nbForget').disabled=!c;
  $('nbAcct').innerHTML=(msg?msg+'<br>':'')+(c? `Login saved for <b>${esc(c.hint)}</b> (encrypted on this device).` : 'No NAIPS login saved.'); }
async function nbDownload(auto){ if(NBD.busy) return; NBD.busy=true; try{ await nbDownload1(auto); } finally{ NBD.busy=false; } }   // one at a time, from the first moment
async function nbDownload1(auto){ const P=ntUrl(), A=nbAreasList();
  if(!P){ nbAcctUI('<span class="w">Set the traffic proxy above first: it does the download.</span>'); return; }
  if(!A.length){ nbAcctUI('<span class="w">Enter your NAIPS area numbers above.</span>'); return; }
  const c=await nbCredGet(); if(!c){ nbAcctUI('<span class="w">Save your NAIPS login first.</span>'); return; }
  NBD.lastTry=Date.now(); nbAcctUI(`Downloading the area briefing for ${A.join(', ')}…`);
  try{ const ac=new AbortController(), tm=setTimeout(()=>ac.abort(),60000);
    const r=await fetch(P+'/naips',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({u:c.u,p:c.p,areas:A,met:$('nbMet').checked,validity:12}),signal:ac.signal}).finally(()=>clearTimeout(tm));
    const j=await r.json().catch(()=>({error:'HTTP '+r.status}));
    if(!r.ok||!j.text){ NBD.fail=Date.now(); const d=j.detail; nbAcctUI(`<span class="w">${esc(j.error||('HTTP '+r.status))}</span>${d?`<br><small>${esc(['page: '+(d.title||'?'),'status '+d.status,d.forms?'forms: '+d.forms:''].filter(Boolean).join(' · '))}</small>`:''}`); return; }
    NBD.fail=0; if(nbLoad(j.text)) nbAcctUI(`${auto?'Downloaded automatically':'Downloaded'} ${new Date().toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false})} (areas ${A.join(', ')}).`);
    else nbAcctUI('<span class="w">The proxy returned text the app couldn\'t read as a briefing.</span>');
  }catch(e){ NBD.fail=Date.now(); nbAcctUI(`<span class="w">Download failed: ${esc(e.name==='AbortError'?'timed out':e.message)}</span>`); } }
$('nbSave').onclick=async()=>{ const u=$('nbUser').value.trim(), p=$('nbPass').value;
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_.\-]{0,19}$/.test(u)||p.length<4){ nbAcctUI('<span class="w">Enter your NAIPS username and password.</span>'); return; }
  try{ await nbCredSave(u,p); $('nbPass').value=''; $('nbUser').value=''; nbAcctUI('Saved.'); }catch(e){ nbAcctUI('<span class="w">This browser can\'t store it encrypted: '+esc(e.message)+'</span>'); } };
$('nbForget').onclick=async()=>{ await nbCredForget(); nbAcctUI('Login forgotten.'); };
$('nbDl').onclick=()=>nbDownload(false);
$('nbMet').checked=ls.get('nbMet',true)!==false; $('nbMet').addEventListener('change',()=>ls.set('nbMet',$('nbMet').checked));
$('nbAuto').value=String(ls.get('nbAuto',0)); $('nbAuto').addEventListener('change',()=>{ ls.set('nbAuto',+$('nbAuto').value); nbAutoCheck(); });
// automatic: online, a login saved, and the loaded briefing older than the setting (or none); not more than every 15 min, 60 min after a failure
function nbAutoCheck(){ const h=+ls.get('nbAuto',0); if(!h||NBD.busy||!ls.get('naipsCred',null)||!navigator.onLine) return;
  const age= NTN&&NTN.issued? Date.now()-NTN.issued : Infinity, since=Date.now()-NBD.lastTry;
  if(age>h*3600e3&&since>(NBD.fail?60:15)*60e3) nbDownload(true); }
nbAcctUI(); setTimeout(nbAutoCheck,5000); setInterval(nbAutoCheck,5*60e3); addEventListener('online',()=>setTimeout(nbAutoCheck,3000));
// NAIPS briefing saved as PDF (Chrome "Save as PDF" / print): rebuild the fixed-width text lines from pdf.js positions
async function pdfText(blob){
  if(!window.pdfjsLib){ await loadScript('../app/lib/pdfjs/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc='../app/lib/pdfjs/pdf.worker.min.js'; }
  const pdf=await pdfjsLib.getDocument({data:await blob.arrayBuffer()}).promise, pages=[];
  for(let n=1;n<=pdf.numPages;n++){ const tc=await (await pdf.getPage(n)).getTextContent(); pages.push(tc.items.filter(i=>i.str!=null)); }
  const all=pages.flat().filter(i=>i.str.trim()), cws=all.filter(i=>i.str.length>=4&&i.width>0).map(i=>i.width/i.str.length).sort((a,b)=>a-b);
  const cw=cws.length? cws[cws.length>>1] : 6, x0=Math.min(...all.map(i=>i.transform[4]));
  const out=[];
  for(const items of pages){ const rows=new Map();
    for(const i of items){ if(!i.str) continue; const y=Math.round(i.transform[5]*2)/2; let k=[...rows.keys()].find(q=>Math.abs(q-y)<=1.5); if(k==null){ k=y; rows.set(k,[]); } rows.get(k).push(i); }
    for(const y of [...rows.keys()].sort((a,b)=>b-a)){ let line='', prev=null;
      for(const i of rows.get(y).sort((a,b)=>a.transform[4]-b.transform[4])){ const col=Math.max(0,Math.round((i.transform[4]-x0)/cw)); if(prev&&i.transform[4]-(prev.transform[4]+prev.width)<cw*0.4){ line+=i.str; prev=i; continue; } if(line.length<col) line+=' '.repeat(col-line.length); line+=i.str; prev=i; }
      line=line.replace(/\s+$/,'');
      if(/^\d+\/\d+$/.test(line.trim())||/^https?:\/\//.test(line.trim())||/^\d{1,2}\/\d{1,2}\/\d{2,4},? \d{1,2}:\d{2}/.test(line.trim())) continue;   // browser print header/footer
      out.push(line); } }
  return out.join('\n'); }
async function nbFile(f){ if(!f) return;
  try{ $('nbStat').textContent='Reading '+(f.name||'file')+'…';
    const pdf=/pdf/i.test(f.type)||/\.pdf$/i.test(f.name||''), txt= pdf? await pdfText(f) : await f.text();
    if(nbLoad(txt)){ $('ntSet').open=true; }
  }catch(e){ $('nbStat').innerHTML='<span class="w">Could not read that file: '+esc(e.message||String(e))+'</span>'; } }
$('nbPdf').onclick=()=>$('nbFile').click();
$('nbFile').onchange=()=>{ const f=$('nbFile').files[0]; $('nbFile').value=''; nbFile(f); };
$('nbClear').onclick=()=>{ NTN=null; try{ls.set('naips',null);}catch(e){} nbStatus(); render(); };
nbStatus();
if(/[?&]shared=1/.test(location.search)&&window.caches){ history.replaceState(null,'',location.pathname);
  caches.open('radio-nz-share').then(async c=>{ const fr=await c.match('share/file'), tr=await c.match('share/text'); await c.delete('share/file'); await c.delete('share/text');
    if(fr){ const b=await fr.blob(); await nbFile(new File([b],decodeURIComponent(fr.headers.get('x-name')||'shared'),{type:b.type})); }
    else if(tr){ const t=await tr.text(); if(nbLoad(t)) $('ntSet').open=true; else $('nbText').value=t; }
    if(fr||tr) setTimeout(()=>fsShow($('ntSet'),{block:'center'}),300); }).catch(()=>{}); }
{ const q=new URLSearchParams(location.search), t=q.get('text'); if(t&&/UTC \d{2}\/\d{2}\/\d{2}/.test(t)){ if(nbLoad(t)){ $('ntSet').open=true; setTimeout(()=>$('ntSet').scrollIntoView({block:'center'}),300); } history.replaceState(null,'',location.pathname); } }   // shared to the installed app (manifest share_target)
MAP.traffic=ls.get('mapTraffic',false); $('mapTraffic').setAttribute('aria-pressed',MAP.traffic);
$('mapTraffic').onclick=()=>{ MAP.traffic=!MAP.traffic; ls.set('mapTraffic',MAP.traffic); $('mapTraffic').setAttribute('aria-pressed',MAP.traffic);
  if(MAP.traffic&&!ntUrl()){ $('ntSet').open=true; $('ntStat').innerHTML='<span class="w">Traffic needs the proxy: enter its address here.</span>'; fsShow($('ntSet'),{block:'center'}); }
  if(MAP.traffic){ TR.t=0; TR.ac=[]; trPoll(); } render(); };
$('trVoice').checked=trVoiceOn(); $('trVoice').onchange=()=>ls.set('trVoice',$('trVoice').checked);
setInterval(()=>{ $('trStat').textContent= !MAP.traffic? 'Traffic is off (map button).' : TR.err? 'Traffic: '+TR.err : TR.t? `Traffic: ${TR.ac.length} aircraft within ${TR.nm||trNm()} NM${TR.nm&&TR.nm<trNm()?' (the proxy limits it: redeploy it for '+trNm()+' NM)':''} from ${TR.src}, updated ${Math.round((Date.now()-TR.t)/1000)} s ago.`+((TR.skip||[]).length?` Skipped first: ${TR.skip.join('; ')}.`:'')+(TROWN.hex?` Own aircraft ignored: ${String(TROWN.hex.h).toUpperCase()}${TROWN.hex.reg?' '+TROWN.hex.reg.trim():''}.`:'') : 'Traffic: waiting for the first answer.'; },2000);
/* ---------- map button icons (outline, 24-unit grid; .fl parts filled) and the full-screen Layers grid ---------- */
const ICO={
  ctaf:'<path d="M12 9v13M8 22l4-13 4 13M9.5 17h5"/><circle cx="12" cy="7" r="1.6"/><path d="M8.6 3.6a5 5 0 0 0 0 6.8M15.4 3.6a5 5 0 0 1 0 6.8M6.2 1.6a8 8 0 0 0 0 10.8M17.8 1.6a8 8 0 0 1 0 10.8"/>',
  ter:'<path d="M2 20 9 7l4.5 7.5L16 10.5 22 20Z"/><path d="M7.2 10.3 9 11.6l1.8-1.3"/>',
  elev:'<path d="M2 20 9 8l4 6 3-4 6 10Z"/><path d="M5 15h4M7 12h3M14 15h4" stroke-dasharray="1.5 1.5"/>',
  sat:'<g transform="rotate(-40 12 12)"><rect x="9.5" y="8.5" width="5" height="7" rx="1"/><rect x="1.5" y="9.5" width="6" height="5"/><rect x="16.5" y="9.5" width="6" height="5"/><path d="M7.5 12h2M14.5 12h2M12 15.5v3"/></g><path d="M4 18.5a4.5 4.5 0 0 0 4.5 3"/>',
  chart:'<path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20Z"/><path d="M9 4v13.5M15 6.5V20"/>',
  lead:'<path d="M12 21V4M7.5 8.5 12 3.5l4.5 5"/><path d="M8.5 17h7M9.5 13h5"/>',
  wire:'<path d="M12 2 7 22M12 2l5 20M5 7h14M6.8 12h10.4M8.5 12l7 5.5M15.5 12l-7 5.5"/><path d="M5 7v2.5M19 7v2.5"/>',
  fuel:'<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6 9h6"/><path d="M14 11h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3"/>',
  hems:'<path d="M4 5h16M12 5v4"/><path d="M5 14a7 5 0 0 1 14 0c0 2-2 3-5 3h-4c-3 0-5-1-5-3Z"/><path d="M8 21h9M12 11.5v4M10 13.5h4"/>',
  coast:'<path d="M3 2.5c2.5 2 1 4.5 3.5 6.5s4.5.5 5 4-2 5.5 0 8.5"/><path d="M14 8.5c1.6-1.2 3.2-1.2 4.8 0s2.2 1 3 .5M14 13c1.6-1.2 3.2-1.2 4.8 0s2.2 1 3 .5M14.5 17.5c1.6-1.2 3.2-1.2 4.8 0s1.7 1 2.5.5"/>',
  radar:'<path d="M7 15.5h10a3.6 3.6 0 0 0 .4-7.2A5.5 5.5 0 0 0 6.7 9.6 3 3 0 0 0 7 15.5Z"/><path d="M8.5 18.5 7.6 21M12.5 18.5l-.9 2.5M16.5 18.5l-.9 2.5"/>',
  meas:'<circle cx="5" cy="19" r="2.2"/><circle cx="19" cy="5" r="2.2"/><path d="M6.6 17.4 17.4 6.6" stroke-dasharray="2.4 2.2"/><path d="M14 17h7M17.5 15v4"/>',
  range:'<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="5" stroke-dasharray="2.5 2"/><path d="M12 9.6v4.8M10 11.4l2-1.8 2 1.8"/>',
  log:'<path d="M5 20c3-6 9-2 11-8s3-6 3-8" stroke-dasharray="2.6 2.4"/><circle cx="5" cy="20" r="1.8"/><path d="M16.5 3.5 19 1.8l1.6 2.6"/>',
  trf:'<path d="M12 2.5c.9 0 1.4.9 1.4 2v4.7l7.6 4.3v2l-7.6-2.3v4.6l2.4 1.8V21L12 20l-3.8 1v-1.4l2.4-1.8v-4.6L3 15.5v-2l7.6-4.3V4.5c0-1.1.5-2 1.4-2Z"/>',
  up:'<circle cx="12" cy="12" r="9.5"/><path class="fl" d="M12 4.8 15 13l-3-1.4L9 13Z"/><path d="M12 15.5v3"/>',
  home:'<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.6"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/>',
  clist:'<path d="M8 4h8v3H8z"/><path d="M8 5.5H5.5V21h13V5.5H16"/><path d="m8.5 11 1.5 1.5 3-3M8.5 16.5l1.5 1.5 3-3M15 11.5h1.5M15 17h1.5"/>',
  timer:'<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5"/>',
  layers:'<path d="M12 3 2.5 8 12 13l9.5-5Z"/><path d="M2.5 12 12 17l9.5-5M2.5 16 12 21l9.5-5"/>',
  wx:'<path d="M7.5 19h9a3.6 3.6 0 0 0 .4-7.2A5.3 5.3 0 0 0 6.6 13a3 3 0 0 0 .9 6Z"/><path d="M15 5.2a3.6 3.6 0 0 1 5.3 3.6M17.6 1.6v1.6M22.4 6.5h-1.6M21 3l-1.1 1.1"/>',
  side:'<path d="M2 20h20"/><path d="M2 20l4.5-6 3.5 3.5 4-6.5 4 5 4-3V20" class="fl" style="opacity:.35"/><path d="M2 7h11" stroke-dasharray="2.4 2"/><path d="M14 7l-3-2.2v4.4Z" class="fl"/>'
};
function icoBtn(id,k,label){ const b=$(id); if(!b) return; b.classList.add('icob'); b.innerHTML=`<svg viewBox="0 0 24 24" aria-hidden="true">${ICO[k]}</svg><span class="il"></span>`; b.querySelector('.il').textContent=label; }
function icoLbl(id,t){ const s=$(id)&&$(id).querySelector('.il'); if(s){ if(s.textContent!==t) s.textContent=t; } else if($(id)) $(id).textContent=t; }
for(const [id,k,l] of [['mapCtaf','ctaf','CTAF'],['mapTer','ter','Terrain'],['mapElev','elev','Elev'],['mapSat','sat','Sat'],['mapChart','chart','Charts'],['mapLead','lead','Lead'],['mapWire','wire','Wires'],['mapCoast','coast','Coast'],...(NZ?[['mapHems','hems','Rescue']]:[]),['mapFuel','fuel','Fuel'],['mapRadar','radar','Radar'],['mapMeas','meas','Measure'],['mapRange','range','Range'],['mapLog','log','Log'],['mapWx','wx','Wx'],['mapSide','side','Side'],['mapTraffic','trf','Traffic'],['mapUp','up','Track up'],['mapHome','home','Centre'],['mapTimers','timer','Timers'],['mapCl','clist','Checklists'],['mapLayers','layers','Layers']]) icoBtn(id,k,l);
// full-screen map: the ten layer buttons are in a grid over the map, opened by Layers (next to the other map buttons);
// it stays open while you switch layers and closes on a tap anywhere else
// the grid lives at page level (fixed, above the floating tiles: inside #mapSec, z-index 5, it went under them on a narrow phone)
document.body.appendChild($('layPop'));
function layPopShow(on){ const pop=$('layPop'), b=$('mapLayers'); if(!pop||!b) return; pop.hidden=!on; b.setAttribute('aria-expanded',on);
  if(!on) return; const sec=$('mapSec').getBoundingClientRect(), r=b.getBoundingClientRect(), w=pop.offsetWidth, h=pop.offsetHeight;
  pop.style.left=Math.max(sec.left+8,r.left-w-8)+'px'; pop.style.top=Math.max(sec.top+8,Math.min(r.bottom-h, sec.bottom-h-8))+'px'; }
$('mapLayers').onclick=()=>layPopShow($('layPop').hidden);
document.addEventListener('pointerdown',e=>{ const pop=$('layPop'); if(!pop||pop.hidden) return; if(e.target.closest('#layPop,#mapLayers')) return; layPopShow(false); },true);
/* ---------- flight and engine timers (7 Dec 2026, Michael: "add a timer that can be manually started and stopped. There should be
   2 timers, one for flight time, one for engine time. Accessed from the map via a pop over box like the layers selection").
   TIM.f / TIM.e = {acc: ms counted before the current run, t0: start of the current run (null when stopped), s: first start}.
   Kept in rcnz_timers, so a running timer goes on across a reload or the phone sleeping (it's worked out from t0, not counted).
   Start / Stop pause and carry on (Resume); Reset asks for a second tap within 3 s. While one runs, the button's label is its
   time (flight first, "E" before the engine's). Nothing automatic: they run only when you start them. */
const TIM=Object.assign({f:{acc:0,t0:null,s:null},e:{acc:0,t0:null,s:null},auto:false,spd:30},ls.get('timers',{}));
// air switch for the flight timer (8 Dec 2026, Michael: "Add optional air-switch mode for the flight timer"): with it on, the flight
// timer starts after 3 s at or above TIM.spd kt groundspeed and pauses after 20 s below (a hover counts as below, as on an air
// switch). Start / Stop by hand still work; the air switch acts again at the next crossing. AS: when the speed went over / under.
const AS={over:null,under:null,was:null};
function timAir(){ if(!TIM.auto||st.gs==null) { AS.over=AS.under=null; return; }
  const now=Date.now(), up=st.gs>=TIM.spd;
  if(AS.was!==null&&up!==AS.was){ AS.over=up?now:null; AS.under=up?null:now; } AS.was=up;
  if(up&&AS.over==null) AS.over=now; if(!up&&AS.under==null) AS.under=now;
  const T=TIM.f;
  if(up&&!T.t0&&AS.over!=null&&now-AS.over>=3000&&!AS.manualOff){ T.t0=now; if(!T.s||!T.acc) T.s=T.t0; timSave(); AS.over=null; }
  if(!up&&T.t0&&AS.under!=null&&now-AS.under>=20000&&!AS.manualOn){ T.acc+=now-T.t0; T.t0=null; timSave(); AS.under=null; }
  if(up!==AS.lastSide){ AS.manualOff=AS.manualOn=false; AS.lastSide=up; } }   // a hand Start / Stop holds only until the next crossing
const timMs=k=>TIM[k].acc+(TIM[k].t0? Date.now()-TIM[k].t0 : 0);
const timTxt=ms=>{ const s=Math.floor(ms/1000); return `${Math.floor(s/3600)}:${String(Math.floor(s/60)%60).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; };
function timSave(){ ls.set('timers',{f:TIM.f,e:TIM.e,auto:TIM.auto,spd:TIM.spd}); }
function timUI(){ const pop=$('timPop'); if(!pop) return;
  for(const k of ['f','e']){ const row=pop.querySelector(`.tim[data-k="${k}"]`), T=TIM[k], run=!!T.t0;
    row.classList.toggle('run',run); const v=row.querySelector('.tim-v'), t=timTxt(timMs(k)); if(v.textContent!==t) v.textContent=t;
    const go=row.querySelector('.tim-go'), gt=run?'Stop':(timMs(k)?'Resume':'Start'); if(go.textContent!==gt) go.textContent=gt;
    const st=row.querySelector('.tim-s'), stt= T.s? `${run?'started':'first started'} ${hhmmZ(T.s)}` : ''; if(st.textContent!==stt) st.textContent=stt; }
  pop.querySelector('.tim[data-k="f"]').classList.toggle('auto',!!TIM.auto); if($('timAuto').checked!==!!TIM.auto) $('timAuto').checked=!!TIM.auto;
  if(document.activeElement!==$('timSpd')&&+$('timSpd').value!==TIM.spd) $('timSpd').value=TIM.spd;
  const r= TIM.f.t0? 'f' : TIM.e.t0? 'e' : null, b=$('mapTimers');
  if(b){ b.classList.toggle('run',!!r); icoLbl('mapTimers', r? (r==='e'?'E ':'')+timTxt(timMs(r)).replace(/:\d\d$/,'') : 'Timers'); } }
function timPopShow(on){ const pop=$('timPop'), b=$('mapTimers'); if(!pop||!b) return; pop.hidden=!on; b.setAttribute('aria-expanded',on);
  if(!on) return; timUI(); const r=b.getBoundingClientRect(), w=pop.offsetWidth, h=pop.offsetHeight, left=r.left-w-8>=8;   // to the left of the button, else below it
  pop.style.left=Math.max(8,Math.min(innerWidth-w-8, left? r.left-w-8 : r.right-w))+'px';
  pop.style.top=Math.max(8,Math.min(innerHeight-h-8, left? r.bottom-h : r.bottom+6))+'px'; }
document.body.appendChild($('timPop'));
$('mapTimers').onclick=()=>timPopShow($('timPop').hidden);
document.addEventListener('pointerdown',e=>{ const pop=$('timPop'); if(!pop||pop.hidden) return; if(e.target.closest('#timPop,#mapTimers')) return; timPopShow(false); },true);
// start (on true) or stop (false) a timer by hand: k 'f' flight | 'e' engine; returns whether it changed
function timSet(k,on){ const T=TIM[k]; if(!!T.t0===!!on) return false;
  if(T.t0){ T.acc+=Date.now()-T.t0; T.t0=null; if(k==='f') AS.manualOff=true; } else { T.t0=Date.now(); if(!T.s||!T.acc) T.s=T.t0; if(k==='f') AS.manualOn=true; }
  timSave(); timUI(); try{ clTimUI(); }catch(e){} return true; }
$('timPop').addEventListener('click',e=>{ const row=e.target.closest('.tim'); if(!row) return; const k=row.dataset.k, T=TIM[k];
  if(e.target.closest('.tim-go')){ timSet(k,!T.t0); }
  else if(e.target.closest('.tim-rs')){ const b=e.target.closest('.tim-rs');
    if(b.classList.contains('sure')){ TIM[k]={acc:0,t0:null,s:null}; timSave(); b.classList.remove('sure'); b.textContent='Reset'; timUI(); }
    else { b.classList.add('sure'); b.textContent='Sure?'; clearTimeout(b._t); b._t=setTimeout(()=>{ b.classList.remove('sure'); b.textContent='Reset'; },3000); } } });
$('timAuto').onchange=()=>{ TIM.auto=$('timAuto').checked; AS.over=AS.under=AS.was=null; AS.manualOff=AS.manualOn=false; timSave(); timUI(); };
$('timSpd').onchange=()=>{ const v=Math.round(+$('timSpd').value); if(v>=5&&v<=150){ TIM.spd=v; timSave(); } else $('timSpd').value=TIM.spd; };
setInterval(()=>{ timAir(); if(!$('timPop').hidden||TIM.f.t0||TIM.e.t0) timUI(); if($('clDlg').open) try{ clTimUI(); }catch(e){} },1000); timUI();
// north up <-> track up (a map turned by hand goes to north up); moved off your position, track up holds the track of the
// moment you tap it
$('mapUp').onclick=()=>{ MAP.up= MAP.up==='north'? 'trk' : 'north'; ls.set('mapUp',MAP.up);
  MAP.hold= MAP.up==='trk'&&MAP.pan? (heading()?heading().deg:0) : null; render(); };
addEventListener('resize',()=>render());
$('goIn').value=GO?GO.c:'';
$('goIn').addEventListener('keydown',e=>{ if(e.key!=='Enter') return; e.preventDefault(); const p=findPoint($('goIn').value);
  if(p) setGo(p); else { $('goErr').textContent=`${$('goIn').value.trim().toUpperCase()} not found. Use a VFR waypoint code (CARR), navaid ident (AV), IFR waypoint or aerodrome code.`; $('goErr').hidden=false; } });
$('goIn').addEventListener('change',()=>{ if(GO&&$('goIn').value.trim().toUpperCase()===(GO.c||'').toUpperCase()) return; const p=findPoint($('goIn').value); if(p) setGo(p); });
suggest($('goIn'),$('goList'),p=>{ if(p.k==='AD') st.pin=p.c; setGo(p); $('goIn').blur(); });
suggest($('simPos'),$('simList'),p=>{ $('simPos').value= p.k==='TOWN'? p.la.toFixed(5)+', '+p.lo.toFixed(5) : p.c; simApply(); $('simPos').blur(); });
$('goClr').onclick=()=>setGo(null);
$('goResume').onclick=()=>fpResume();
$('fpBody').addEventListener('click',e=>{ if(e.target.closest('#fpResume')) fpResume(); });
$('goIn').addEventListener('focus',()=>{ if(document.body.classList.contains('fsm')) fsSheet('full'); setTimeout(()=>$('goBox').scrollIntoView({block:'start',behavior:'smooth'}),250); });
/* Mic for Go to. Uses the browser's speech recognition, on the phone when it can (processLocally, with the English
   pack downloaded once while online), else the online service when there's signal. Alternatives are tried in order and
   the one whose best search match scores highest goes into the box, with the pick list open, so you confirm with a tap. */
{ const SR=window.SpeechRecognition||window.webkitSpeechRecognition, btn=$('goMic'), msg=t=>{ $('goMicMsg').textContent=t||''; $('goMicMsg').hidden=!t; };
  let rec=null;
  if(SR){ btn.hidden=false;
    const LANGS=['en-AU','en-US'];
    async function local(){   // 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported'
      if(typeof SR.available!=='function') return 'unsupported';
      for(const l of LANGS){ try{ const r=await SR.available({langs:[l],processLocally:true}); if(r!=='unavailable') return [r,l]; }catch(e){} }
      return 'unavailable'; }
    btn.onclick=async()=>{
      if(rec){ try{ rec.stop(); }catch(e){} return; }
      let lang='en-AU', onDevice=false; const L=await local();
      if(Array.isArray(L)){ lang=L[1];
        if(L[0]==='available') onDevice=true;
        else if(navigator.onLine){ msg('Downloading the offline speech pack (once)…'); try{ onDevice=await SR.install({langs:[lang],processLocally:true}); }catch(e){} if(!onDevice) msg('Offline speech pack not installed yet; using online recognition.'); }
        else { msg('Offline speech isn’t set up on this phone yet (it downloads once with signal). Use the keyboard mic instead.'); return; } }
      else if(!navigator.onLine){ msg('This browser only does speech recognition online. Use the keyboard mic (Gboard works offline).'); return; }
      rec=new SR(); rec.lang=lang; rec.interimResults=true; rec.maxAlternatives=5; rec.continuous=false;
      if('processLocally' in rec) rec.processLocally=onDevice;
      const inp=$('goIn'); btn.classList.add('on'); msg(onDevice?'Listening (on the phone)…':'Listening…');
      rec.onresult=e=>{ const r=e.results[e.results.length-1]; let best=null;
        if(!r.isFinal){ inp.value=decodeSpoken(r[0].transcript); return; }   // interim: show the words, score only the final result
        for(let i=0;i<r.length;i++){ const tx=r[i].transcript, q=decodeSpoken(tx), top=searchPoints(q,1)[0]; const sc=top?top.sc:-1; if(!best||sc>best.sc) best={q,sc}; }
        if(best){ inp.value=best.q; inp._voice=true; inp.dispatchEvent(new Event('input')); }
        if(r.isFinal) msg(best&&best.sc>0? 'Heard “'+r[0].transcript.trim()+'”: tap the match below.' : 'Heard “'+r[0].transcript.trim()+'”: nothing matched.'); };
      rec.onerror=e=>{ msg({'no-speech':'Didn’t hear anything.','not-allowed':'Microphone permission is off for this site.','network':'Speech recognition needs signal on this phone. Use the keyboard mic instead.','language-not-supported':'The offline speech pack isn’t installed.'}[e.error]||('Speech recognition: '+e.error)); };
      rec.onend=()=>{ btn.classList.remove('on'); rec=null; };
      try{ rec.start(); }catch(e){ btn.classList.remove('on'); rec=null; msg('Speech recognition could not start.'); } };
  } }
$('fpFile').addEventListener('change',async e=>{ const f=e.target.files[0]; if(!f) return; $('fpErr').hidden=true;
  try{ const fp=parseGPX(await f.text()); $('fpToggle').setAttribute('aria-expanded','true'); fpSet(fp); }
  catch(err){ $('fpErr').textContent=err.message; $('fpErr').hidden=false; }
  e.target.value=''; });
$('fpToggle').onclick=()=>{ const open=$('fpToggle').getAttribute('aria-expanded')!=='true'; $('fpToggle').setAttribute('aria-expanded',open); ls.set('fpOpen',open); render(); };
$('fpToggle').setAttribute('aria-expanded',ls.get('fpOpen',true));
$('fpPrev').onclick=()=>{ if(FP&&FP.i>0) fpPick(FP.i-1); };
$('fpSkip').onclick=()=>{ if(FP&&FP.i<FP.pts.length-1) fpPick(FP.i+1); };
function dlFile(name,text,type){ const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type})); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href); a.remove();},2000); }
function fpGpx(fp=FP){ // a plan as a GPX 1.1 route: name = the AIP code where matched, else the point's own name
  const x=v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const pts=fp.pts.map(p=>`  <rtept lat="${p.la.toFixed(6)}" lon="${p.lo.toFixed(6)}"><name>${x(p.c||p.n)}</name>${p.alt!=null||p.land!=null||p.refuel?`<cmt>${[p.alt!=null?'ALT '+p.alt:'',p.land!=null?(p.land?'LAND':'NOLAND'):'',p.refuel?'REFUEL':''].filter(Boolean).join(' ')}</cmt>`:''}${p.desc||p.gd?`<desc>${x(p.gd||p.desc)}</desc>`:''}</rtept>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Radio Calls NZ" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${x(fp.name)}</name><time>${new Date().toISOString()}</time></metadata>\n<rte><name>${x(fp.name)}</name>\n${pts}\n</rte>\n</gpx>\n`; }
$('fpSave').onclick=()=>{ if(!FP||!FP.pts.length) return; const P_=FP.pts, nm=q=>String(q.c||q.n).replace(/[^A-Za-z0-9]+/g,'').slice(0,12)||'WP';
  dlFile(`${nm(P_[0])}-${nm(P_[P_.length-1])}-${new Date().toISOString().slice(0,10)}.gpx`,fpGpx(),'application/gpx+xml');
  const b=$('fpSave'); b.textContent='Saved'; setTimeout(()=>b.textContent='Save GPX',2000); };
$('fpLog').onclick=()=>{ const n=TLOG.pts.filter(p=>p[1]!=='ev').length; if(!n){ const b=$('fpLog'), t=b.textContent; b.textContent='No GPS log yet'; setTimeout(()=>b.textContent=t,2500); return; }
  const fx=TLOG.pts.filter(p=>p[1]!=='ev'), tr=TRLOG.filter(r=>r[0]>=fx[0][0]-60e3&&r[0]<=fx[fx.length-1][0]+60e3), tx=TXLOG.filter(r=>r[0]>=fx[0][0]-60e3&&r[0]<=fx[fx.length-1][0]+60e3);
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([fpLogGpx(TLOG.pts,undefined,tr,tx)],{type:'application/gpx+xml'})); a.download='radio-calls-log-'+new Date().toISOString().slice(0,16).replace(/:/g,'').replace('T','-')+'.gpx'; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href); a.remove();},2000); };
$('fpRev').onclick=()=>{ if(!FP) return; fpReverse(FP.pts); FP.rev=(FP.rev||0)+1; fpPick(Math.min(1,FP.pts.length-1)); };
$('fpClear').onclick=()=>{ FP_EDIT=false; fpSet(null); setGo(null); };
$('fpLegs').addEventListener('change',e=>{ const t=e.target.closest('.altin'); if(!t||!FP) return; const k=+t.dataset.k, v=t.value.trim().toUpperCase();
  let ft=null; const m=/^(A|FL)?\s*(\d{1,5})$/.exec(v);
  if(v&&!m){ t.value=FP.pts[k]&&FP.pts[k].alt!=null?FP.pts[k].alt:''; return; }
  if(m) ft= m[1]==='FL'||m[1]==='A'||+m[2]<200? +m[2]*100 : +m[2];   // A045 / FL095 / 45 -> hundreds of feet
  if(ft!=null) ft=Math.max(0,Math.min(25000,Math.round(ft/50)*50));
  const at=$('fpLegs').scrollTop; fpEdit(P_=>{ if(P_[k]){ if(ft==null) delete P_[k].alt; else P_[k].alt=ft; } }); $('fpLegs').scrollTop=at; });
$('fpLegs').addEventListener('click',e=>{ if(e.target.closest('.altin')) return; const li=e.target.closest('li'); if(!li||!FP) return; const k=+li.dataset.k, a=e.target.closest('[data-a]');
  if(!FP_EDIT){ fpPick(k); return; } if(!a) return;
  const at=$('fpLegs').scrollTop;
  if(a.dataset.a==='land'){ const v=!fpLand(k); fpEdit(P_=>{ if(P_[k]){ P_[k].land=v; if(!v) delete P_[k].refuel; } }); $('fpLegs').scrollTop=at; return; }
  if(a.dataset.a==='refuel'){ const v=!fpRefuel(k); fpEdit(P_=>{ if(P_[k]){ if(v){ P_[k].refuel=true; P_[k].land=true; } else delete P_[k].refuel; } }); $('fpLegs').scrollTop=at; return; }
  if(a.dataset.a==='cst'){ const p=FP.pts[k]; if(p) fpCoastSet(p,p.via!=='coast').then(()=>{ $('fpLegs').scrollTop=at; }); return; }
  if(a.dataset.a==='rep'){ FP_REPL=FP_REPL===k?null:k; render(); if(FP_REPL!=null){ $('fpAddIn').value=''; $('fpAddIn').focus(); } return; }
  if(a.dataset.a==='del'){ if(FP_REPL!=null&&k<=FP_REPL) FP_REPL=k===FP_REPL?null:FP_REPL-1; const gid=FP.pts[k]&&FP.pts[k].cgid; fpEdit(P_=>{ P_.splice(k,1); if(gid) for(let j=P_.length-1;j>=0;j--) if(P_[j].cg===gid) P_.splice(j,1); }); }
  else { const j=a.dataset.a==='up'?k-1:k+1; if(j<0||j>=FP.pts.length) return; if(FP_REPL===k) FP_REPL=j; else if(FP_REPL===j) FP_REPL=k; fpEdit(P_=>{ [P_[k],P_[j]]=[P_[j],P_[k]]; }); }
  $('fpLegs').scrollTop=at; });
$('fpCoastOff').value=String(COAST.off); $('fpCoastGap').value=String(COAST.gap);
for(const id of ['fpCoastOff','fpCoastGap']) $(id).onchange=()=>{ COAST.off=+$('fpCoastOff').value; COAST.gap=+$('fpCoastGap').value; ls.set('coastOff',COAST.off); ls.set('coastGap',COAST.gap); renderFP.legs=''; fpCoastAll().then(()=>render()); };
$('fpEdit').onclick=()=>{ FP_EDIT=!FP_EDIT; FP_REPL=null; $('fpAddErr').hidden=true; render(); if(FP_EDIT) coastOffl(); };
$('fpNew').onclick=()=>{ FP_EDIT=true; render(); $('fpAddIn').focus(); };
$('bFuel').onclick=fuOpen; $('sFuel').onclick=fuOpen; $('fuClose').onclick=()=>$('fuDlg').close();
$('fuSet').onclick=()=>{ const f=parseFloat($('fuFob').value), b=parseFloat($('fuBurn').value), r=$('fuRes').value.trim();
  if(!(f>=0)||!(b>0)){ $('fuNow').innerHTML='<small class="w">Enter the fuel on board and the burn rate.</small>'; return; }
  FUEL.res= r!==''&&+r>=0? +r : null; fuSet(f,b); fuTick(); if(RNG_WANT){ RNG_WANT=false; rngSet(true); } else render(); };
$('fuRun').onclick=()=>{ FUEL.on? fuStop() : fuStart(); fuTick(); render(); };
$('fuAuto').onchange=()=>{ FUEL.auto=$('fuAuto').checked; fuSave(); };
$('fuRem').onchange=()=>{ FUEL.rem=+$('fuRem').value; FUEL.remT=Date.now(); fuSave(); };
$('mapRange').setAttribute('aria-pressed',!!ls.get('rangeRing',false));
// Range (1 Dec 2026, Michael: "When I turn on range, it doesn't show"): the circle is your whole range (often 100+ NM), off a
// 10-20 NM map, so turning it on zooms out to fit it (rngFit); with no fuel set it opens the fuel timer and Set fuel now turns it on
function rngFit(){ const S=fuState(); if(!S||!(S.rangeNM>0)) return; const need=S.rangeNM; if(MAP.range>=need) return;
  MAP.range=RANGES.find(r=>r>=need)||RANGES[RANGES.length-1]; ls.set('mapRange',MAP.range); }
function rngSet(on){ ls.set('rangeRing',on); $('mapRange').setAttribute('aria-pressed',on); if(on) rngFit(); render(); }
let RNG_WANT=false;
$('mapRange').onclick=()=>{ const on=!ls.get('rangeRing',false); if(on&&!fuState()){ RNG_WANT=true; fuOpen(); return; } rngSet(on); };
$('mapMeas').onclick=()=>measSet(!MEAS.on);
$('measDone').onclick=()=>measSet(false); $('measClr').onclick=()=>{ MEAS.pts=[]; measUI(); render(); }; $('measUndo').onclick=()=>{ MEAS.pts.pop(); measUI(); render(); };
$('measFrom').onclick=()=>{ if(!st.pos) return; MEAS.pts=[{la:st.pos[0],lo:st.pos[1],n:'You',me:true}]; measUI(); render(); };
$('fpPlans').onclick=fplOpen; $('plClose').onclick=()=>$('plDlg').close();
$('fpWpts').onclick=()=>wpOpen(); $('wpClose').onclick=()=>$('wpDlg').close();
$('wpSave').onclick=wpSaveForm; $('wpCancel').onclick=()=>wpForm(null);
$('wpHere').onclick=()=>{ if(st.pos) wpForm({id:null,la:st.pos[0],lo:st.pos[1]}); }; $('wpNew').onclick=()=>wpForm({id:null});
for(const id of ['wpName','wpNote','wpLL']) $(id).addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); wpSaveForm(); } });
$('wpList').addEventListener('click',e=>{ const b=e.target.closest('[data-a]'), li=e.target.closest('li[data-id]'); if(!b||!li) return; const w=WPTS.find(x=>x.id===li.dataset.id); if(!w) return;
  if(b.dataset.a==='go'){ $('wpDlg').close(); setGo(wpPt(w)); } else if(b.dataset.a==='ed') wpForm({...w}); else wpDelete(w.id); });
/* ---------- checklists (rcnz_cl: [{id, name, ac (weight-and-balance profile id, '' = every aircraft), items:[text], t}], rcnz_clDel;
   ticks in rcnz_clTick {id: '0110…'}, this device only) ----------
   The app ships none: they're typed or pasted from the aircraft's flight manual, one item per line. A line starting with #
   is a heading; "Item .... response" (two or more dots) or "Item : response" shows the response on the right. */
let CL=ls.get('cl',[]); if(!Array.isArray(CL)) CL=[];
const clValid=c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&Array.isArray(c.items);
CL=CL.filter(clValid);
// The owner's Bell 206B3 checklist (18 Nov 2026, Michael: "Use this as the default checklist"; transcribed as written from his
// operator's sheet, numbering and wording kept; multi-line responses joined with "; "). Added once per device (rcnz_clAdded),
// with fixed ids so phones sharing lists through Drive don't get two copies; a deleted one stays deleted (rcnz_clDel).
const CL_DEF=[{"id":"b206b3-prestart","name":"Bell 206B3 Pre start","items":["1. Maintenance Release and Hour Meter .... Check","2. Rotors .... Untied - Both Ends Visible","3. Seatbelts .... Fastened and Adjusted","4. Flight Controls .... Pedals Adjusted; Frictions Off; All Controls Full and Free; Frictions On","5. Throttle .... Fully Open; Check Idle Stop - Press to Release; Throttle FULLY CLOSED","6. Landing Light .... Off","7. Engine Anti-Ice .... Off","8. Hydraulics .... On","9. Fuel Valve .... On and Guarded","10. Instruments .... Conditions - Reading Correctly","11. Rotor Brake .... Level Up and Latched","12. Switches and C/Bs .... As Required","13. Battery .... On","14. Fuel Quantity .... Sufficient","15. Caution C/B .... In","16. Low RPM / Engine Out Horn .... Check","17. Caution Light Lit .... Eng Out, Low RRPM, Trans Press, Fuel Pump, Gen (Out)","18. Warning Horn .... Mute (If Installed)","19. Caution Test .... Press - All Light Illuminate","20. Fire Test Switch .... Press to test (if Installed)","21. TOT Light .... Press to test (if Installed)","22. Fuel Pump C/Bs .... Individual C/B In; Check Pressure Increase and Fuel Pump Light Remains Lit; Both C/Bs In; Fuel Pump Light Out","23. Caution C/B .... Out (If No Mute Installed)","24. Anti Coll Light .... On"],"ac":""},{"id":"b206b3-start","name":"Bell 206B3 Start","items":["25. Identify Start N1 and TOT gauges, confirm limits: TOT Start Limits .... 810 - 926 Max 10 Secs; Max 927 for 1 Sec","26. Throttle .... Check FULLY CLOSED","27. Area .... Clear","28. Starter Button .... Press","29. Engine Oil Pressure .... Increasing","30. TOT .... Below 150","31. N1 .... Above 15%","32. Throttle .... Open to Ground Idle","33. Guard Idle Release","34. TOT .... Check Within Limits","# WARNING - If TOT is likely to exceed maximum limits or rate of increase is excessive, CLOSE THROTTLE and keep starter depressed until TOT is below 810.","35. Rotor .... Turning by 25% N1","36. Starter Button .... Release at 58% N1","37. Engine & Xmsm .... Pressure Increasing","38. Throttle Idle Stop .... Check N1 60-62%","39. Caution C/B .... In","# Start - continued","40. Hydraulics .... Off - Check controls for feedback or binding; Check C/B system restore","Hydraulics .... On","# One Minute After Starter Release","41. N1 .... Increase to 70%","42. Generator .... On - Caution Light Out; Charging on Gauge","43. Radios .... On","# When Generator Load is Below 70%","44. Throttle .... Open Fully TQ below 40%","45. Switches & C/Bs .... On","46. Gov RPM .... Check Gov Range 97-100%","47. Frictions Off .... Check Control Response"],"ac":""},{"id":"b206b3-prelift","name":"Bell 206B3 Pre lift off checks","items":["48. Switches & C/B .... On as Required","49. Caution Lights .... Out - Press to Test","50. Ts & Ps .... In the Green and Normal","51. Fuel .... Sufficient","52. Nr .... 100%","53. Flight Instruments .... Reading Normal","54. Radios & Transponder .... Set","55. Frictions .... As Required","56. Throttle .... Fully Open","57. Hatches & Harnesses .... Secure"],"ac":""},{"id":"b206b3-shutdown","name":"Bell 206B3 Shutdown","ph":"land","items":["1. Collective .... Fully Down","2. Throttle .... Close to IDLE; Check Clock and N1 Decelerates to 60-62% within 3-5 secs","3. Landing Light .... Off","4. Cyclic and Pedals .... Neutral","5. Frictions .... On","6. Radios .... Off","# After 2 Minutes at Ground Idle","7. Throttle .... Fully Closed","8. TOT .... Check Decrease","9. Nr Gauge .... Check Needle Split","10. Caution C/B .... Out","11. Rotor Brake .... Engage Between 38-30% RRPM; Restore before fully stopped and Stow","12. TOT .... Stabilise Below 400","13. N1 .... Less than 2%","14. Rotor .... Stopped","15. Fuel Pump C/Bs .... Out","16. Anti Coll Light .... Off","17. Generator .... Off","18. Battery .... Off"],"ac":""}];
{ const added=ls.get('clAdded',{}), del=new Set((ls.get('clDel',[])||[]).map(x=>x&&x.id)); let ch=false;
  for(const d of CL_DEF){ if(added[d.id]) continue; added[d.id]=1; ch=true; if(del.has(d.id)||CL.some(c=>c.id===d.id)) continue; CL.push({...d, items:d.items.slice(), t:1}); }
  if(ch){ ls.set('clAdded',added); ls.set('cl',CL); }
  // spelling fixes (13 Dec 2026, Michael: "Fasted" -> "Fastened", then "Yes fix 57": "Hatchess" -> "Hatches"): fix the copy already on
  // this device too, only where the line is still exactly the old one; an unedited list (t 1) gets t 2 so a Drive merge carries it
  for(const [id,a,b] of [['b206b3-prestart','3. Seatbelts .... Fasted and Adjusted','3. Seatbelts .... Fastened and Adjusted'],['b206b3-prelift','57. Hatchess & Harnesses .... Secure','57. Hatches & Harnesses .... Secure']]){
    const pc=CL.find(c=>c.id===id), j=pc? pc.items.indexOf(a) : -1;
    if(j>=0){ pc.items[j]=b; if(pc.t===1) pc.t=2; ls.set('cl',CL); } } }
/* back to the built-in lists (13 Dec 2026, Michael: "Add reset to default for builtins"): clReset(ids) puts each built-in list in ids
   back as shipped (a deleted one returns; an edited one loses its edits, timer tags included; its ticks are cleared), newest t so a
   Drive merge carries it to the other phones, and drops its deletion record. Lists you made yourself aren't touched. */
const clIsDef=id=>CL_DEF.some(d=>d.id===id);
function clReset(ids){ const now=Date.now(), del=(ls.get('clDel',[])||[]).filter(x=>!(x&&ids.includes(x.id)));
  for(const d of CL_DEF){ if(!ids.includes(d.id)) continue; const e={...d, items:d.items.slice(), t:now}, k=CL.findIndex(c=>c.id===d.id);
    if(k>=0) CL[k]=e; else CL.push(e); delete CLT[d.id]; }
  ls.set('clDel',del); clStore(); ls.set('clTick',CLT); }
const clDefState=()=>CL_DEF.map(d=>{ const c=CL.find(x=>x.id===d.id); return {d, st: !c? 'deleted' : c.items.join('\n')!==d.items.join('\n')||c.name!==d.name? 'edited' : 'same'}; });
let CLT=ls.get('clTick',{}); if(!CLT||typeof CLT!=='object') CLT={};
const CLV={v:'list', id:null};   // the dialog's view: list | run | edit
/* timers from a checklist (12 Dec 2026, Michael: "I want to be able to start a timer from the checklist. Ie at engine start"):
   the run view has Engine and Flight timer buttons, and an item may end with a tag that acts when it's ticked:
   [start engine timer], [stop engine timer], [start flight timer], [stop flight timer] (case doesn't matter). The tag is the
   pilot's own addition in Edit; the built-in lists carry none. */
const CL_TM=/\s*\[\s*(start|stop)\s+(engine|flight)\s+timer\s*\]\s*$/i;
/* [show engine timer] / [show flight timer] (13 Dec 2026, Michael: show the timer at "# One Minute After Starter Release"): on a
   heading or an item, that timer's time live; with a target, [show engine timer 1:00], it counts to it, turns green when
   reached and buzzes once (while the checklist is open). */
const CL_TS=/\s*\[\s*show\s+(engine|flight)\s+timer(?:\s+(\d{1,3}):([0-5]\d))?\s*\]\s*$/i;
function clTags(t){ let tm=null, tv=null;
  for(let i=0;i<2;i++){ let g=CL_TM.exec(t); if(g&&!tm){ tm={on:g[1].toLowerCase()==='start', k:g[2].toLowerCase()==='engine'?'e':'f'}; t=t.slice(0,g.index); continue; }
    g=CL_TS.exec(t); if(g&&!tv){ tv={k:g[1].toLowerCase()==='engine'?'e':'f', tg:g[2]!=null? (+g[2])*60+(+g[3]) : null}; t=t.slice(0,g.index); continue; } break; }
  return {t, tm, tv}; }
const clItems=c=>c.items.map(t0=>{ const {t, tm, tv}=clTags(t0); const h=/^\s*#\s*(.*)$/.exec(t); if(h){ const x={h:h[1]}; if(tv) x.tv=tv; return x; }
  const m=/^(.*?)\s*(?:\.{2,}|…+|\s:\s)\s*(.+)$/.exec(t); const x= m&&m[1]? {c:m[1],r:m[2]} : {c:t}; if(tm) x.tm=tm; if(tv) x.tv=tv; return x; });
const clMS=ms=>{ const s=Math.floor(ms/1000); return s>=3600? timTxt(ms) : `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`; };
const clTvHtml=(tv,key)=>`<span class="cl-tv" data-tv="${tv.k}"${tv.tg!=null?` data-tg="${tv.tg}"`:''} data-key="${esc(key)}"></span>`;
const CLTV=new Set();   // targets already buzzed for (checklist id|line|timer start)
const clTmTxt=tm=>`⏱ ${tm.on?'starts':'stops'} the ${tm.k==='e'?'engine':'flight'} timer`;
function clTimHtml(){ return `<div class="cl-tim">${[['e','Engine'],['f','Flight']].map(([k,n])=>`<button type="button" class="btn${TIM[k].t0?' run':''}" data-tk="${k}" aria-pressed="${!!TIM[k].t0}"><span>⏱ ${n}</span><b class="mono">${timTxt(timMs(k))}</b><small>${TIM[k].t0?'Stop':timMs(k)?'Resume':'Start'}</small></button>`).join('')}</div>`; }
function clTvUI(){ for(const e of document.querySelectorAll('#clBody .cl-tv')){ const k=e.dataset.tv, T=TIM[k], ms=timMs(k), tg=e.dataset.tg!=null? +e.dataset.tg*1000 : null, n=k==='e'?'Engine':'Flight';
    let txt, cls='';
    if(!T.t0&&!ms){ txt=`⏱ ${n} timer not started`; cls='off'; }
    else if(tg==null){ txt=`⏱ ${n} ${clMS(ms)}${T.t0?'':' (stopped)'}`; }
    else if(ms<tg){ txt=`⏱ ${n} ${clMS(ms)} of ${clMS(tg)} · ${clMS(tg-ms+999)} to go`; cls='wait'; }
    else { txt=`⏱ ${n} ${clMS(ms)} · ${clMS(tg)} reached ✓`; cls='due';
      const key=e.dataset.key+'|'+(T.s||0); if(T.t0&&!CLTV.has(key)){ CLTV.add(key); if(ms-tg<5000&&navigator.vibrate) try{ navigator.vibrate([200,100,200]); }catch(_){} } }
    if(e.textContent!==txt) e.textContent=txt; if(e.dataset.c!==cls){ e.dataset.c=cls; e.className='cl-tv'+(cls?' '+cls:''); } } }
function clTimUI(){ clTvUI(); for(const b of document.querySelectorAll('#clBody .cl-tim [data-tk]')){ const k=b.dataset.tk, run=!!TIM[k].t0, t=timTxt(timMs(k)), a=run?'Stop':timMs(k)?'Resume':'Start';
  b.classList.toggle('run',run); b.setAttribute('aria-pressed',run); if(b.children[1].textContent!==t) b.children[1].textContent=t; if(b.children[2].textContent!==a) b.children[2].textContent=a; } }
const clTicks=c=>{ const n=c.items.length; let s=CLT[c.id]||''; if(s.length!==n) s='0'.repeat(n); return s; };
const clCount=c=>{ const it=clItems(c), s=clTicks(c); let n=0, d=0; it.forEach((x,k)=>{ if(x.h!=null) return; n++; if(s[k]==='1') d++; }); return [d,n]; };
const clAcName=id=>{ if(!id) return 'Every aircraft'; const p=typeof WB!=='undefined'&&WB.profiles.find(q=>q.id===id); return p? p.name : 'Another aircraft'; };
function clStore(){ ls.set('cl',CL); }
function clRender(){ const B=$('clBody'), cur=typeof wbCur==='function'&&wbCur();
  if(CLV.v==='run'){ const c=CL.find(x=>x.id===CLV.id); if(!c){ CLV.v='list'; return clRender(); }
    const it=clItems(c), s=clTicks(c), [d,n]=clCount(c), next=it.findIndex((x,k)=>x.h==null&&s[k]!=='1');
    $('clTitle').textContent=c.name;
    const hfOn=HF.on&&HF.id===c.id;
    B.innerHTML=`<div class="cl-bar"><button class="btn" data-a="back">◀ Lists</button><b>${esc(clAcName(c.ac))}</b><span class="mono">${d}/${n}</span><button class="btn" data-a="reset">Reset</button></div>`+clTimHtml()+
      (n&&d<n? `<div class="cl-bar"><button class="btn${hfOn?' on':''}" data-a="hf" aria-pressed="${hfOn}">${hfOn?'■ Stop hands-free':'🎙 Hands-free'}</button>${c.ph==='brief'?'<button class="btn" data-a="bfs">Full screen</button>':''}</div><div class="vnote" id="hfSt">${esc(HF.on&&HF.id===c.id?HF.msg||'':'')}</div>` : '')+
      (n&&d===n? `<div class="cl-done">${esc(c.name)} complete</div>` : '')+
      `<ul class="cl-run">${it.map((x,k)=> x.h!=null? `<li class="h"><span>${esc(x.h)}</span>${x.tv?clTvHtml(x.tv,c.id+'|'+k):''}</li>` : `<li class="i${s[k]==='1'?' on':''}${k===next?' next':''}" data-k="${k}" role="checkbox" aria-checked="${s[k]==='1'}" tabindex="0"><span class="c">${esc(x.c)}${x.tm?`<small class="tm">${clTmTxt(x.tm)}</small>`:''}${x.tv?clTvHtml(x.tv,c.id+'|'+k):''}</span>${x.r?`<span class="r">${esc(x.r)}</span>`:''}</li>`).join('')}</ul>`+
      (n? '' : '<div class="vnote">This checklist has no items yet: Edit it from the list.</div>');
    clTvUI(); return; }
  if(CLV.v==='edit'){ const c=CL.find(x=>x.id===CLV.id), profs=typeof WB!=='undefined'? WB.profiles : [];
    $('clTitle').textContent=c?'Edit checklist':'New checklist';
    B.innerHTML=`<div class="cl-ed"><label>Name <input id="clName" maxlength="40" autocomplete="off" value="${esc(c?c.name:'')}" placeholder="Before start"></label>`+
      `<label>Aircraft <select id="clAc"><option value="">Every aircraft</option>${profs.map(p=>`<option value="${esc(p.id)}"${(c?c.ac:(cur&&cur.id))===p.id?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label>`+
      `<label>Offer it <select id="clPh">${[['','Only when I open it'],['move','Before take-off: when you start moving after a stop'],['inb','Pre-landing: at the 10 NM inbound call'],['land','After landing: stopped 30 s after flying'],['brief','Passenger briefing: More → Passenger brief, full screen']].map(([v,t])=>`<option value="${v}"${(c&&c.ph||'')===v?' selected':''}>${t}</option>`).join('')}</select></label>`+
      `<label>Items, one per line <textarea id="clText" spellcheck="false" autocapitalize="sentences" placeholder="# Cabin&#10;Seat belts .... fastened&#10;Doors .... closed and latched">${esc(c?c.items.join('\n'):'')}</textarea></label></div>`+
      `<div class="vnote">Type or paste it from the aircraft's flight manual: the app has no checklists of its own. A line starting with # is a heading. "Item .... response" puts the response on the right. To work a timer when you tick an item, end its line with <b>[start engine timer]</b>, <b>[stop engine timer]</b>, <b>[start flight timer]</b> or <b>[stop flight timer]</b>, e.g. "Starter Button .... Press [start engine timer]". <b>[show engine timer]</b> (or flight) on a heading or an item shows that timer there; with a time, e.g. "# One Minute After Starter Release [show engine timer 1:00]", it counts to it and turns green when it's reached.</div>`+
      `<div class="vnote w" id="clStat"></div><div class="ctl"><button class="btn primary" data-a="save">Save</button><button class="btn" data-a="cancel">Cancel</button>${c?'<button class="btn" data-a="del">Delete checklist</button>':''}${c&&clIsDef(c.id)?'<button class="btn" data-a="orig">Reset to original</button>':''}</div>`;
    return; }
  $('clTitle').textContent='Checklists';
  const mine=CL.filter(c=>!c.ac||(cur&&c.ac===cur.id)), other=CL.filter(c=>!mine.includes(c));
  const row=c=>{ const [d,n]=clCount(c); return `<li data-id="${esc(c.id)}"><span data-a="run" style="cursor:pointer"><b>${esc(c.name)}</b><small>${esc(clAcName(c.ac))}${c.ph&&PH_NAME[c.ph]?' · '+PH_NAME[c.ph].toLowerCase():''} · ${n} item${n===1?'':'s'}${d? ` · ${d===n?'complete':d+' ticked'}` : ''}</small></span><button class="btn primary" data-a="run">Open</button><button class="btn" data-a="ed">Edit</button></li>`; };
  B.innerHTML=(cur&&profsMany()? `<div class="vnote">Aircraft: <b>${esc(cur.name)}</b> (chosen in Weight &amp; balance).</div>` : '')+
    `<ul class="pl-list">${mine.length? mine.map(row).join('') : '<li><span class="vnote">No checklists yet. Add one and type or paste the items from your flight manual.</span></li>'}</ul>`+
    (other.length? `<details class="notams"><summary>For your other aircraft (${other.length})</summary><ul class="pl-list">${other.map(row).join('')}</ul></details>` : '')+
    `<div class="ctl"><button class="btn" data-a="new">New checklist</button>${CL.some(c=>clCount(c)[0])?'<button class="btn" data-a="resetall">Reset all ticks</button>':''}${clDefState().some(x=>x.st!=='same')?'<button class="btn" data-a="restore">Restore built-in checklists</button>':''}</div>`+
    `<div class="vnote">Ticks stay on this device until you reset them. The lists are in the settings backup and the settings file, and combine across your phones through Google Drive.</div>`; }
const profsMany=()=>typeof WB!=='undefined'&&WB.profiles.length>1;
function clOpen(){ CLV.v='list'; clRender(); if(!$('clDlg').open) $('clDlg').showModal(); }
function clTick(c,k){ const s=clTicks(c).split(''); s[k]= s[k]==='1'?'0':'1'; CLT[c.id]=s.join(''); ls.set('clTick',CLT);
  const x=clItems(c)[k]; if(s[k]==='1'&&x&&x.tm) timSet(x.tm.k,x.tm.on);   // only on ticking: unticking leaves the timer alone
  clRender();
  const nx=$('clBody').querySelector('li.next'); if(nx&&s[k]==='1') nx.scrollIntoView({block:'nearest',behavior:'smooth'}); }
$('clBody').addEventListener('click',e=>{ const b=e.target.closest('[data-a]'), li=e.target.closest('li[data-id]'), it=e.target.closest('li.i');
  if(it&&CLV.v==='run'){ const c=CL.find(x=>x.id===CLV.id); if(c){ clTick(c,+it.dataset.k); if(HF.on&&HF.id===c.id) hfNext(); } return; }
  const tb=e.target.closest('.cl-tim [data-tk]'); if(tb){ timSet(tb.dataset.tk,!TIM[tb.dataset.tk].t0); return; }
  if(b&&b.dataset.a==='hf'){ const c=CL.find(x=>x.id===CLV.id); if(c) HF.on&&HF.id===c.id? hfStop('Stopped.') : hfStart(c); return; }
  if(b&&b.dataset.a==='bfs'){ const c=CL.find(x=>x.id===CLV.id); if(c) briefFs(c); return; }
  if(!b) return; const a=b.dataset.a;
  if(a==='run'&&li){ CLV.v='run'; CLV.id=li.dataset.id; clRender(); $('clDlg').scrollTop=0; }
  else if(a==='ed'&&li){ CLV.v='edit'; CLV.id=li.dataset.id; clRender(); }
  else if(a==='new'){ CLV.v='edit'; CLV.id=null; clRender(); setTimeout(()=>{ const n=$('clName'); if(n) n.focus(); },50); }
  else if(a==='back'||a==='cancel'){ CLV.v='list'; clRender(); }
  else if(a==='reset'){ delete CLT[CLV.id]; ls.set('clTick',CLT); clRender(); }
  else if(a==='resetall'){ CLT={}; ls.set('clTick',CLT); clRender(); }
  else if(a==='save'){ const name=$('clName').value.trim().slice(0,40), items=$('clText').value.split(/\r?\n/).map(x=>x.trim().slice(0,200)).filter(Boolean).slice(0,300);
    if(!name){ $('clStat').textContent='Give the checklist a name.'; return; }
    const old=CL.find(x=>x.id===CLV.id), e={id:old?old.id:newId(), name, ac:$('clAc').value, items, t:Date.now()}; if(PH_NAME[$('clPh').value]) e.ph=$('clPh').value;
    if(old&&old.items.join('\n')!==items.join('\n')) delete CLT[e.id];   // the items changed: its ticks no longer mean anything
    CL=old? CL.map(x=>x===old?e:x) : [...CL,e]; clStore(); ls.set('clTick',CLT); CLV.v='list'; clRender(); }
  else if(a==='restore'){ const L=clDefState().filter(x=>x.st!=='same'); if(!L.length) return;
    if(!confirm(`Put the built-in checklists back as they came?\n\n${L.map(x=>`${x.d.name} (${x.st})`).join('\n')}\n\nYour edits to these, timer tags included, are lost and their ticks cleared. Checklists you made yourself aren't changed.`)) return;
    clReset(L.map(x=>x.d.id)); clRender(); }
  else if(a==='orig'){ const c=CL.find(x=>x.id===CLV.id); if(!c||!clIsDef(c.id)) return;
    if(!confirm(`Reset "${c.name}" to the original items? Your edits to it, timer tags included, are lost and its ticks cleared.`)) return;
    clReset([c.id]); CLV.v='list'; clRender(); }
  else if(a==='del'){ const c=CL.find(x=>x.id===CLV.id); if(!c||!confirm(`Delete the checklist "${c.name}"?`)) return;
    CL=CL.filter(x=>x!==c); listDel('clDel',c.id); delete CLT[c.id]; clStore(); ls.set('clTick',CLT); CLV.v='list'; clRender(); } });
$('clBody').addEventListener('keydown',e=>{ if((e.key===' '||e.key==='Enter')&&e.target.matches('li.i')){ e.preventDefault(); e.target.click(); } });
$('fpCl').onclick=clOpen; $('mapCl').onclick=clOpen;   /* map button (7 Dec 2026, Michael: "Add a checklists button") */ $('clClose').onclick=()=>$('clDlg').close();
$('clDlg').addEventListener('close',()=>{ if(HF.on) hfStop(); });
/* ---------- hands-free checklist (21 Nov 2026, Michael chose "hands-free checklists"): the tablet reads the next item aloud
   (speechSynthesis), then listens through the speech model (Options → Radio audio and transcription: the same input and
   model, offline) for "check" (or checked, done, next, set, on, off… or the item's own response) to tick it and read the
   next; "repeat" / "say again" reads it again; "back" goes to the one before; "stop" ends it. Whatever the microphone
   hears while the tablet is speaking is dropped (HF.quietT), so its own voice can't tick an item. While it runs the
   transcription log doesn't get those words (STT.sink). */
const HF={on:false, id:null, k:-1, quietT:0, msg:''};
function hfSt(t){ HF.msg=t; const e=$('hfSt'); if(e) e.textContent=t; }
const hfCur=c=>{ const it=clItems(c), s=clTicks(c); return it.findIndex((x,k)=>x.h==null&&s[k]!=='1'); };
const hfText=x=>(x.c.replace(/^\s*\d+[.)]\s*/,'')+(x.r? '. '+x.r : '')).replace(/\s*;\s*/g,', ');
async function hfStart(c){ if(!('speechSynthesis' in window)){ hfSt('This browser has no text-to-speech.'); return; }
  if(HF.on) hfStop();
  if(STT.eng!=='web'&&!(await sttHave(STT.model))){ HF.id=c.id; hfSt('Download the speech model first: Options → Radio audio and transcription → Download model (needs signal once).'); return; }
  HF.on=true; HF.id=c.id; HF.k=-1; STT.sink=hfHeard; clRender(); hfSt('Starting…');
  const ok= STT.eng==='web'? !!srwSR() : await sttLoad(); if(!ok||!HF.on){ hfStop(STT.eng==='web'? 'This browser has no speech recognition.' : 'The speech model didn\'t load.'); return; }
  if(!AUD.st){ if($('audDev').disabled) await audList(); await audStart(); } else sttAttach();
  if(!AUD.st){ hfStop('No microphone: allow it for this site, or pick an input in Options.'); return; }
  hfNext(); }
function hfStop(msg){ const was=HF.on; HF.on=false; STT.sink=null; HF.quietT=0; try{ speechSynthesis.cancel(); }catch(e){} STT.q=STT.q.filter(j=>!j.sink);
  if(!STT.on){ sttDetach(); if(was&&AUD.st&&!$('optsDlg').open) audStop(); }
  if($('clDlg').open&&CLV.v==='run') clRender(); hfSt(msg||''); }
function hfSay(text,then){ HF.quietT=Infinity; try{ speechSynthesis.cancel(); }catch(e){}
  const u=new SpeechSynthesisUtterance(text); u.rate=1.0; let done=false;
  const end=()=>{ if(done) return; done=true; HF.quietT=Date.now()+350; if(then) then(); };
  u.onend=end; u.onerror=end; setTimeout(end,Math.min(20e3,1500+text.length*85));   // some browsers never send onend
  try{ speechSynthesis.speak(u); }catch(e){ end(); } }
function hfNext(){ if(!HF.on) return; const c=CL.find(x=>x.id===HF.id); if(!c){ hfStop(); return; }
  const k=hfCur(c), it=clItems(c);
  if(k<0){ hfSay(`${c.name} complete`,()=>hfStop(`${c.name} complete.`)); return; }
  HF.k=k; const x=it[k]; let h=null; for(let i=k-1;i>=0;i--) if(it[i].h!=null){ h=it[i].h; break; }
  const sect= h&&HF.sect!==h? h+'. ' : ''; HF.sect=h;
  hfSt(`Reading: ${hfText(x)}`);
  hfSay(sect+hfText(x),()=>{ if(HF.on) hfSt(`${hfText(x)} · say "check", "repeat", "back" or "stop"`); });
  const li=$('clBody').querySelector(`li.i[data-k="${k}"]`); if(li) li.scrollIntoView({block:'nearest',behavior:'smooth'}); }
const hfPrompt=()=>{ const c=CL.find(x=>x.id===HF.id), x=c&&HF.k>=0&&clItems(c)[HF.k]; return 'Check. Checked. Next. Repeat. Say again. Back. Stop.'+(x&&x.r? ' '+x.r+'.' : ''); };
function hfHeard(text){ if(!HF.on) return; const c=CL.find(x=>x.id===HF.id); if(!c) return;
  const w=text.toLowerCase().replace(/[^a-z0-9 ]/g,' ').trim().split(/\s+/).filter(Boolean), T=' '+w.join(' ')+' ', has=re=>re.test(T);
  if(!w.length) return;
  if(has(/ (stop|cancel|pause|finish) /)){ hfSay('Stopped',()=>hfStop('Stopped.')); return; }
  if(has(/ (repeat|again) /)){ HF.sect=null; hfNext(); return; }
  if(has(/ (back|previous) /)){ const s=clTicks(c).split(''), it=clItems(c); let j=HF.k<0? it.length-1 : HF.k-1; while(j>=0&&(it[j].h!=null||s[j]!=='1')) j--;
    if(j>=0){ s[j]='0'; CLT[c.id]=s.join(''); ls.set('clTick',CLT); clRender(); } HF.sect=null; hfNext(); return; }
  const x=clItems(c)[HF.k], rw=x&&x.r? x.r.toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(v=>v.length>1) : [];
  const ok= w.length<=5&&(has(/ (check|checked|checks|done|next|complete|completed|ok|okay|confirmed|set|yes|correct|on|off|tick) /)||(rw.length&&rw.slice(0,3).every(v=>w.includes(v))));
  if(ok&&HF.k>=0){ const s=clTicks(c).split(''); s[HF.k]='1'; CLT[c.id]=s.join(''); ls.set('clTick',CLT); const x=clItems(c)[HF.k]; if(x&&x.tm) timSet(x.tm.k,x.tm.on); clRender(); hfNext(); }
  else hfSt(`Heard "${text}". Say "check", "repeat", "back" or "stop".`); }
/* ---------- passenger briefing card (21 Nov 2026, Michael chose it): a checklist offered as "Passenger briefing" (its items are
   yours: your operator's or flight manual's briefing) shown full screen, one item at a time in large text, for the passenger
   to read with you. Done ticks the list and records when (rcnz_paxBrief {id, t}). More → Passenger brief opens it. */
function briefFs(c){ const it=clItems(c), idx=it.map((x,k)=>x.h==null?k:-1).filter(k=>k>=0); if(!idx.length){ CLV.v='edit'; CLV.id=c.id; clRender(); if(!$('clDlg').open) $('clDlg').showModal(); return; }
  let i=0; const B=$('briefBox');
  const show=()=>{ const k=idx[i], x=it[k]; let h=''; for(let j=k-1;j>=0;j--) if(it[j].h!=null){ h=it[j].h; break; }
    B.innerHTML=`<div class="bf-h"><b>${esc(c.name)}</b><span class="mono">${i+1} / ${idx.length}</span><button type="button" class="btn" data-b="x" aria-label="Close">✕</button></div>`+
      `<div class="bf-body" data-b="next">${h?`<div class="bf-sec">${esc(h)}</div>`:''}<div class="bf-c">${esc(x.c.replace(/^\s*\d+[.)]\s*/,''))}</div>${x.r?`<div class="bf-r">${esc(x.r)}</div>`:''}</div>`+
      `<div class="bf-f"><button type="button" class="btn" data-b="back"${i?'':' disabled'}>◀ Back</button><button type="button" class="btn primary" data-b="${i===idx.length-1?'done':'next'}">${i===idx.length-1?'Done ✓':'Next ▶'}</button></div>`; };
  B.onclick=e=>{ const b=e.target.closest('[data-b]'); if(!b) return; const a=b.dataset.b;
    if(a==='x'){ B.hidden=true; return; } if(a==='back'&&i>0){ i--; show(); return; }
    if(a==='next'){ if(i<idx.length-1){ i++; show(); } return; }
    if(a==='done'){ CLT[c.id]=it.map(x=>x.h==null?'1':'0').join(''); ls.set('clTick',CLT); ls.set('paxBrief',{id:c.id,t:Date.now()}); B.hidden=true; if($('clDlg').open) clRender(); } };
  if($('clDlg').open) $('clDlg').close(); B.hidden=false; show(); }
$('bBrief').onclick=()=>{ const cur=typeof wbCur==='function'&&wbCur(), L=CL.filter(c=>c.ph==='brief'&&(!c.ac||(cur&&c.ac===cur.id)));
  if(L.length===1) return briefFs(L[0]);
  if(L.length>1){ clOpen(); return; }
  CLV.v='edit'; CLV.id=null; clRender(); if(!$('clDlg').open) $('clDlg').showModal();
  $('clName').value='Passenger briefing'; $('clPh').value='brief'; $('clStat').textContent='Type your passenger briefing items, one per line (from your operator\'s procedures or flight manual), then Save. More → Passenger brief shows them full screen.'; $('clText').focus(); };
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&!$('briefBox').hidden) $('briefBox').hidden=true; });
/* ---------- share a plan: a link with the plan inside it (…/app/#plan=<base64url>), also drawn as a QR code ----------
   The part after # never leaves the phone that opens it. Packed as JSON [1, name, [[label, lat×1e5, lon×1e5, alt or 0,
   land (0 = default, 1 = land, 2 = overfly), 1 if the label is an AIP code, [ft off the shore, hop NM] if the leg to it
   is a coast leg], …]]; descriptions are rebuilt on arrival from the AIP data, as for a GPX import. A coast leg's turn
   points aren't in the link (they'd fill it): the phone that opens it works them out again (fpCoastLinked). A link is someone else's text: every field is checked and cut to size. */
const b64u={ enc:b=>{ let s=''; for(const x of b) s+=String.fromCharCode(x); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); },
  dec:s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0)) };
function planEncode(name,pts){ const P_=pts.filter(p=>!p.cg).map(p=>{ const a=[String(p.c||p.n||'WP').slice(0,24),Math.round(p.la*1e5),Math.round(p.lo*1e5),p.alt!=null?p.alt:0,p.refuel?3:p.land==null?0:p.land?1:2,p.c?1:0,
      p.via==='coast'? [p.coff||COAST.off, p.cgap??COAST.gap] : 0];
    while(a.length>3&&!a[a.length-1]) a.pop(); return a; });
  return b64u.enc(new TextEncoder().encode(JSON.stringify([1,String(name||'').slice(0,40),P_]))); }
const planLink=(name,pts)=>location.origin+location.pathname+'#plan='+planEncode(name,pts);
function planDecode(s){ let o; try{ o=JSON.parse(new TextDecoder().decode(b64u.dec(s))); }catch(e){ return null; }
  if(!Array.isArray(o)||o[0]!==1||!Array.isArray(o[2])||o[2].length<1||o[2].length>200) return null;
  const pts=[]; for(const a of o[2]){ if(!Array.isArray(a)||typeof a[0]!=='string'||!Number.isFinite(a[1])||!Number.isFinite(a[2])) return null;
    const la=a[1]/1e5, lo=a[2]/1e5; if(Math.abs(la)>90||Math.abs(lo)>180) return null;
    const n=a[0].replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,24)||'WP', p={n,la,lo};
    if(Number.isFinite(a[3])&&a[3]>0&&a[3]<=60000) p.alt=Math.round(a[3]); if(a[4]===1) p.land=true; else if(a[4]===2) p.land=false; else if(a[4]===3){ p.land=true; p.refuel=true; }
    if(pts.length&&Array.isArray(a[6])&&a[6].length===2&&Number.isFinite(a[6][0])&&a[6][0]>=100&&a[6][0]<=12000&&Number.isFinite(a[6][1])&&a[6][1]>=0&&a[6][1]<=10){ p.via='coast'; p.coff=Math.round(a[6][0]); p.cgap=+a[6][1]; }
    const m= a[5]===1? findPoint(n) : null, uw=WPTS.find(w=>w.n===n.toUpperCase()&&distBrg(la,lo,w.la,w.lo)[0]<0.5);
    if(m&&m.k!=='USR'&&distBrg(la,lo,m.la,m.lo)[0]<2){ p.c=m.c; p.n=m.c; p.desc=ptDesc(m); }
    else if(uw) p.desc=uw.note||'Your waypoint';
    else { const nv=nearestVFR(la,lo,1); p.desc= nv? `shared point, ${nv.d.toFixed(1)} NM from ${titleCase(nv.p.n)}` : 'shared point'; }
    pts.push(p); }
  const name=(typeof o[1]==='string'? o[1].replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,40) : '')||fplRoute([pts[0],pts[pts.length-1]]);
  return {name, kind:'shared', pts, i:pts.length>1?1:0}; }
// a plan link opened in the app (at start, or pasted into the address bar while it's open): ask, then load it
function planFromHash(){ const m=/[#&]plan=([A-Za-z0-9_-]+)/.exec(location.hash); if(!m) return;
  history.replaceState(null,'',location.pathname+location.search);
  const fp=planDecode(m[1]); if(!fp){ $('fpErr').textContent='That flight plan link is damaged or incomplete.'; $('fpErr').hidden=false; return; }
  const unsaved=FP&&FP.pts.length>1&&!PLANS.some(x=>fplSame(x.pts,FP.pts));
  const nc=fp.pts.filter(p=>p.via==='coast').length;
  if(!confirm(`Load the shared flight plan "${fp.name}"?\n\n${fplRoute(fp.pts)}\n${fp.pts.length} points, ${Math.round(fplDist(fp.pts))} NM${nc?` direct (${nc} coast leg${nc>1?'s':''}, worked out on loading)`:''}`+(unsaved?'\n\nIt replaces the current plan, which isn\'t saved.':''))) return;
  $('fpErr').hidden=true; $('fpToggle').setAttribute('aria-expanded','true'); FP_EDIT=false; fpSet(fp); if(nc) fpCoastLinked(); }
window.addEventListener('hashchange',planFromHash);
let SH=null;
async function shOpen(name,pts){ if(!pts||!pts.length) return; SH={name:name||fplRoute([pts[0],pts[pts.length-1]]),pts};
  const link=planLink(SH.name,pts), cv=$('shQr'); $('shLink').value=link; $('shStat').textContent=''; $('shShare').hidden=!navigator.share;
  const nw=pts.filter(p=>!p.cg).length, nc=pts.filter(p=>p.via==='coast').length;
  $('shSum').textContent=`${SH.name} · ${fplRoute(pts)} · ${nw} point${nw>1?'s':''}${nc?` (${nc} coast leg${nc>1?'s':''})`:''} · ${Math.round(fplDist(pts))} NM`;
  cv.hidden=true; if(!$('shDlg').open) $('shDlg').showModal();
  if(link.length>2300){ $('shStat').textContent='This plan is too long for a QR code: send the link or the GPX file.'; return; }
  try{ if(!window.qrcode) await loadScript('../app/lib/qrcode/qrcode.js');
    const qr=qrcode(0,'L'); qr.addData(link,'Byte'); qr.make();
    const n=qr.getModuleCount(), q=4, px=Math.max(2,Math.ceil(520/(n+2*q))), g=cv.getContext('2d'); cv.width=cv.height=(n+2*q)*px;   // 4 modules of white round it, as scanners need
    g.fillStyle='#fff'; g.fillRect(0,0,cv.width,cv.height); g.fillStyle='#000';
    for(let r=0;r<n;r++) for(let c=0;c<n;c++) if(qr.isDark(r,c)) g.fillRect((c+q)*px,(r+q)*px,px,px);
    cv.style.width=Math.min(300,Math.max(180,n*4))+'px'; cv.hidden=false; }
  catch(e){ $('shStat').textContent='The QR code needs a connection the first time: the link and the GPX file work now.'; } }
$('shClose').onclick=()=>$('shDlg').close();
$('shCopy').onclick=()=>{ const b=$('shCopy'), ok=()=>{ b.textContent='Copied'; setTimeout(()=>b.textContent='Copy link',1500); };
  (navigator.clipboard&&navigator.clipboard.writeText? navigator.clipboard.writeText($('shLink').value) : Promise.reject()).then(ok,()=>{ $('shLink').focus(); $('shLink').select(); $('shStat').textContent='Select and copy the link above.'; }); };
$('shShare').onclick=()=>{ if(SH&&navigator.share) navigator.share({title:'Flight plan: '+SH.name,text:`Flight plan ${SH.name} (${fplRoute(SH.pts)})`,url:$('shLink').value}).catch(()=>{}); };
$('shGpx').onclick=()=>{ if(!SH) return; const P_=SH.pts, nm=q=>String(q.c||q.n).replace(/[^A-Za-z0-9]+/g,'').slice(0,12)||'WP';
  dlFile(`${nm(P_[0])}-${nm(P_[P_.length-1])}-${new Date().toISOString().slice(0,10)}.gpx`,fpGpx(SH),'application/gpx+xml'); };
$('shLink').addEventListener('focus',()=>$('shLink').select());
$('fpShare').onclick=()=>{ if(FP&&FP.pts.length) shOpen(FP.name,FP.pts); };
setTimeout(planFromHash,600);   // once the first screen is up


$('plSave').onclick=()=>{ const m=fplSaveCur($('plName').value); if(m) $('plStat').textContent=m; fplRender(); };
$('plName').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); $('plSave').click(); } });
$('plFilter').addEventListener('input',fplRender);
$('plList').addEventListener('click',e=>{ const b=e.target.closest('[data-a]'), li=e.target.closest('li[data-id]'); if(!b||!li) return; const id=li.dataset.id, x=PLANS.find(q=>q.id===id); if(!x) return;
  if(b.dataset.a==='load') fplLoad(id,false); else if(b.dataset.a==='rev') fplLoad(id,true); else if(b.dataset.a==='share') shOpen(x.name,x.pts);
  else if(b.dataset.a==='del'&&confirm(`Delete the saved plan "${x.name}"?`)){ PLANS=PLANS.filter(q=>q!==x); ls.set('plans',PLANS); ls.set('plansDel',[...ls.get('plansDel',[]).filter(d=>d.id!==id),{id,t:Date.now()}]); /* remembered, so another phone's copy doesn't bring it back */ if(FP&&FP.plan===id){ FP.plan=null; ls.set('fp',FP); } $('plStat').textContent=`Deleted "${x.name}".`; fplRender(); } });
$('fpAddAt').value=ls.get('fpAddAt','end'); $('fpAddAt').onchange=()=>ls.set('fpAddAt',$('fpAddAt').value);
function fpAddPick(p){
  if(FP&&FP_REPL!=null&&FP.pts[FP_REPL]){ const k=FP_REPL, act=FP.i===k; FP_REPL=null; fpEdit(P_=>{ P_[k]=fpPt(p); }); if(act) fpPick(k); }   // replacing the active waypoint: head for its replacement
  else fpAdd(p,$('fpAddAt').value);
  $('fpAddIn').value=''; $('fpAddErr').hidden=true; $('fpAddIn').focus(); }   // stay in the box for the next point
suggest($('fpAddIn'),$('fpAddList'),fpAddPick);
$('fpAddIn').addEventListener('focus',()=>{ if(document.body.classList.contains('fsm')) fsSheet('full'); setTimeout(()=>$('fpAddRow').scrollIntoView({block:'start',behavior:'smooth'}),250); });   // keep the list above the keyboard
$('fpAddIn').addEventListener('keydown',e=>{ if(e.key!=='Enter') return; e.preventDefault(); const v=$('fpAddIn').value.trim(); if(!v) return; const p=findPoint(v);
  if(p) fpAddPick(p); else { $('fpAddErr').textContent=`${v.toUpperCase()} not found. Use a VFR waypoint code (CARR), navaid ident (AV), IFR waypoint, aerodrome code or a place name.`; $('fpAddErr').hidden=false; } });
const mapRotSave=()=>{ ls.set('mapUp',MAP.up); ls.set('mapRotF',MAP.rotF); ls.set('mapCyF',MAP.cyF); };
// tap the map to pick a waypoint, navaid or aerodrome as go-to
// drag to pan (one finger or mouse); pinch with two fingers to zoom, turn them to rotate; a tap without movement still picks a point
{ const cv=$('map'); let drag=null, raf=0, pinch=null; const ptr=new Map();
  const redraw=()=>{ raf=0; if(MAP.last) drawMap(...MAP.last); };
  const zoomTo=r=>{ MAP.gestT=performance.now(); MAP.range=Math.min(320,Math.max(2.5,r)); if(!raf) raf=requestAnimationFrame(redraw); };   // a pinch or the wheel: zooming (see drawMap0)
  const spread=()=>{ const [a,b]=[...ptr.values()]; return Math.hypot(a.x-b.x,a.y-b.y)||1; };
  const twist=()=>{ const [a,b]=[...ptr.values()]; return Math.atan2(b.y-a.y,b.x-a.x)/R; };   // the line between the fingers, degrees (clockwise on screen)
  // turning the fingers turns the map with them, once they've turned 12° (so a pinch to zoom doesn't turn it): free rotation
  const turnTo=p=>{ const da=((twist()-p.a0+540)%360)-180; if(p.turn==null){ if(Math.abs(da)<12) return; p.turn=da; }
    MAP.up='free'; MAP.cyF=p.cy0; MAP.rotF=norm(p.rot0-(da-p.turn)); if(MAP.pan) MAP.hold=null; if(!raf) raf=requestAnimationFrame(redraw); };
  let lpT=null; const lpCancel=()=>{ clearTimeout(lpT); lpT=null; };
  const startDrag=e=>{ const c=MAP.pan||[MAP.last[0],MAP.last[1]]; drag={x:e.clientX,y:e.clientY,c,moved:false,id:e.pointerId,inv:MAP.inv,cx:MAP.cx,cy:MAP.cy};
    // press and hold (550 ms without moving): options for that point
    lpCancel(); const r=cv.getBoundingClientRect(), px=e.clientX-r.left, py=e.clientY-r.top;
    lpT=setTimeout(()=>{ lpT=null; if(!drag||drag.moved||ptr.size!==1) return; drag.long=true; mmGuardOn(); mapMenu(px,py); if(navigator.vibrate) try{navigator.vibrate(15)}catch(_){} },550); };
  cv.addEventListener('pointerdown',e=>{ if(!MAP.last) return; cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(ptr.size===2){ lpCancel(); pinch={d0:spread(), r0:MAP.range, a0:twist(), rot0:MAP.rotNow, cy0:MAP.cy/(MAP.H||1), turn:null}; if(drag) drag.moved=true; drag=null; return; }   // two fingers: zoom and turn, no pan or tap
    if(ptr.size>2) return;
    // start from the current view centre (your position if not panned); the drag works in the map's frame as drawn
    startDrag(e); });
  cv.addEventListener('pointermove',e=>{ if(ptr.has(e.pointerId)) ptr.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch && ptr.size>=2){ zoomTo(pinch.r0*pinch.d0/spread()); turnTo(pinch); return; }
    if(!drag||e.pointerId!==drag.id) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y; if(!drag.moved && Math.hypot(dx,dy)<6) return;
    drag.moved=true; lpCancel(); if(!$('mapMenu').hidden) mapMenuClose(); const sc=MAP.sc, cosl=MAP.cosl||1;
    MAP.pan= drag.inv&&drag.cx!=null? drag.inv(drag.cx-dx, drag.cy-dy) : [drag.c[0]+dy/sc/60, drag.c[1]-dx/sc/(60*cosl)];   // the point now under the centre, in the frame the drag began in
    if(!raf) raf=requestAnimationFrame(redraw); });
  const end=e=>{ ptr.delete(e.pointerId); lpCancel();
    if(pinch){ if(ptr.size<2){ if(pinch.turn!=null) mapRotSave(); pinch=null; ls.set('mapRange',MAP.range); render(); drag=null; } return; }   // lift both fingers before panning again
    if(!drag||e.pointerId!==drag.id) return; const d=drag; drag=null;
    if(d.long) return;   // the press-and-hold menu is open
    if(d.moved){ render(); return; }
    if(!$('mapMenu').hidden){ mapMenuClose(); return; }   // a tap elsewhere closes the menu
    const r=cv.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top;
    if(MEAS.on&&MAP.inv){ let best=null,bd=22; for(const it of (MAP.hits||[])){ const q=Math.hypot(it.x-x,it.y-y); if(q<bd){ bd=q; best=it.p; } }   // measuring: a tap adds a point (snapped to an aerodrome or waypoint)
      if(best) measAdd({la:best.la, lo:best.lo, n:best.c||best.n}); else { const [la,lo]=MAP.inv(x,y); measAdd({la,lo}); } return; }
    if(MAP.traffic){ let tb=null, td=24*Math.max(1,TRS.k); for(const h of (MAP.trHits||[])){ const q=Math.hypot(h.x-x,h.y-y); if(q<td){ td=q; tb=h.hex; } }   // tap a traffic symbol: select / deselect it
      if(tb){ TR.sel= TR.sel===tb? null : tb; if(MAP.last) drawMap(...MAP.last); return; }
      if(TR.sel){ TR.sel=null; if(MAP.last) drawMap(...MAP.last); return; } }   // a tap elsewhere clears the selection
    // a tap never changes Go to (with a plan that would be a direct-to): an aerodrome becomes the Aerodrome card's selection,
    // a waypoint opens the map menu, where Go to is an explicit choice (21 Nov 2026, Michael: "When tapping the map, change the
    // aerodrome tab, not the Goto. Goto must be selected from the menu")
    let best=null,bh=null,bd=22; for(const it of (MAP.hits||[])){ const q=Math.hypot(it.x-x,it.y-y); if(q<bd){bd=q;best=it.p;bh=it;} }
    if(best){ if(best.k==='AD'){ st.pin=best.c; render(); } else mapMenu(bh.x,bh.y); } };
  cv.addEventListener('contextmenu',e=>{ e.preventDefault(); if(e.pointerType==='touch') return; const r=cv.getBoundingClientRect(); if(MAP.inv) mapMenu(e.clientX-r.left,e.clientY-r.top); });   // right-click on a computer
  cv.addEventListener('pointerup',end);
  const lost=e=>{ ptr.delete(e.pointerId); lpCancel(); if(pinch&&ptr.size<2){ if(pinch.turn!=null) mapRotSave(); pinch=null; ls.set('mapRange',MAP.range); render(); } if(!ptr.size) pinch=null; drag=null; };
  cv.addEventListener('pointercancel',lost); cv.addEventListener('lostpointercapture',e=>{ if(!ptr.has(e.pointerId)) return; lost(e); });
  // mouse wheel / trackpad pinch on a computer
  let wheelT=null;
  cv.addEventListener('wheel',e=>{ if(!MAP.last) return; e.preventDefault(); zoomTo(MAP.range*Math.exp(e.deltaY*(e.ctrlKey?0.01:0.002)));
    clearTimeout(wheelT); wheelT=setTimeout(()=>{ ls.set('mapRange',MAP.range); render(); },250); },{passive:false});
  $('mapHome').onclick=()=>{ MAP.pan=null; render(); };
  $('mmClose').onclick=mapMenuClose;
  if(matchMedia('(pointer:fine)').matches&&!matchMedia('(any-pointer:coarse)').matches) $('mapHint').innerHTML='Right-click map<br>for menu';   // mouse: right-click; touch: press and hold
}
/* Press and hold on the map: what's there and a go-to for that point.
   Name: the nearest town, locality or suburb (ABS), "St Andrews" when within 1.5 NM, else "2.3 NM NE of St Andrews".
   Also offered: go to the nearest aerodrome, VFR waypoint or navaid within 2 NM of the point. */
const ddm=(v,pos,neg,w)=>{ const a=Math.abs(v), d=Math.floor(a), m=(a-d)*60; return `${String(d).padStart(w,'0')}°${m.toFixed(2).padStart(5,'0')}'${v<0?neg:pos}`; };
const COMP=['N','NE','E','SE','S','SW','W','NW'];
/* Prohibited, restricted, danger and military operating areas at a point, all levels, with the ERSA SUA entry:
   conditional status (RA1/2/3 with ERSA's meaning), hours, controlling authority or contact and phone, activity.
   Limits come from the DAH (as drawn); ERSA's are quoted only if they differ. */
const HRS={H24:'continuous',HJ:'sunrise to sunset',HN:'sunset to sunrise',NOTAM:'only when activated by NOTAM'};
const aspLim=(v,k)=> k==='NOTAM'?'NTM': k==='BCTA'?'BCTA': limTxt(v);
function suaHere(la,lo){
  const S=(DATA.sua&&DATA.sua.areas)||{}, RA=(DATA.sua&&DATA.sua.ra)||{};
  const hits=aspNear(la,lo).filter(x=>(x.k==='R'||x.k==='Q'||x.k==='P')&&inAsp(x,la,lo)).sort((a,b)=>(a.lo||0)-(b.lo||0));
  const seen=new Set();
  return hits.filter(x=>!seen.has(x.n)&&seen.add(x.n)).map(x=>{
    const id=x.n.split(' ')[0], e=S[id], kind= x.k==='R'?'Restricted area': x.k==='P'?'Prohibited area': /^M/.test(id)?'Military operating area':'Danger area';
    const lim=`${aspLim(x.lo,x.lok)}–${aspLim(x.hi,x.hik)}`, st=e&&e.st || (x.x&&x.x.st) || '';
    const hr=e&&e.hr? esc(e.hr)+(HRS[e.hr]? ` (${HRS[e.hr]})` : /\bHJ\b/.test(e.hr)? ' (HJ = sunrise to sunset)' : /\bHN\b/.test(e.hr)? ' (HN = sunset to sunrise)' : '') : '';
    const ph=e&&e.ph? ` · <a href="tel:${esc(e.ph.match(/[\d ]{8,}/)?e.ph.match(/[\d ]{8,}/)[0].replace(/\s/g,''):'')}">${esc(e.ph)}</a>` : '';
    const ss=suaStatus(id), now_= ss? (ss.s==='act'? ` · <b style="color:var(--as-r)">ACTIVE</b> (${esc(ss.why)}${ss.until?' until '+hhmmZ(ss.until):''})` : ss.s==='off'? ` · <b>not active</b> (${esc(ss.why)}${ss.until?' till '+hhmmZ(ss.until):''})` : '') : '';
    return `<div class="sua ${x.k==='R'||x.k==='P'?'r':''}"><b class="id">${esc(x.n)}</b> · ${kind}${st?` · <b>${esc(st)}</b>`:''}${now_}${SHORE_NOTE(x)}<br>`+
      `${lim}${hr?' · hours '+hr:''}${e&&e.act?' · '+esc(titleCase(e.act)):''}`+
      (e&&e.auth? `<br>${x.k==='R'?'Controlling authority':'Contact'}: ${esc(e.auth)}${ph}` : '')+
      (st&&RA[st]? `<div class="ra">${esc(st)}: ${esc(RA[st].charAt(0).toUpperCase()+RA[st].slice(1))} (ERSA SUA)</div>` : '')+
      (e? '' : '<div class="ra">Its hours and activation are not in this app: see AIP NZ, the chart and NOTAMs.</div>')+
      ntForArea(id).map(n=>`<div class="ra"><b>NOTAM ${esc(n.id)}</b> (${esc(ntWhen(n))}): ${esc((n.text||'').slice(0,200))}</div>`).join('')+`</div>`; }).join('')+
    (hits.length? `<div class="ra" style="margin-top:4px;color:var(--dim);font-size:11px">Limits from CAA NZ data. Activation, hours and status can change by NOTAM.</div>` : ''); }
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&!$('mapMenu').hidden) mapMenuClose(); });
// CTAF and area/ATC frequency at a map point (press-and-hold menu), at your current altitude: the CTAF of the nearest
// aerodrome within 10 NM (as the CTAF tile picks: tower frequency during tower hours, split tower by the point's side), else
// the broadcast area, else none; the area band at that point as the AREA tile does
function pointFreqs(la,lo){   // map menu: every frequency for the pressed point (nearest aerodrome's, then each airspace band SFC up)
  const altFt=st.alt!=null? st.alt : 1500;
  let ad=null, dA=0; for(const x of DATA.ap){ if(x.t==='H'&&!st.heli) continue; if(!st.all&&x.s!=='E'&&x.t!=='H') continue; if(Math.abs(x.la-la)>0.17||Math.abs(x.lo-lo)>0.22) continue;
    const d=distBrg(la,lo,x.la,x.lo)[0]; if(d<=10&&(!ad||d<dA)){ ad=x; dA=d; } }
  const fq=(lab,f,sub,col)=>`<span><small>${lab}</small> <b${col?` style="color:${col}"`:''}>${f}</b>${sub?` <small>${sub}</small>`:''}</span>`;
  let c='';
  if(ad){ const CI=ctafInfo(ad), tw=(ad.x||[]).filter(x=>x[0]==='TWR'), ts=tw.length?twrStatus(ad):null, open=tw.length&&(ts?ts.on:true);
    const dd=dA<0.3?'':` · ${dA<10?dA.toFixed(1):Math.round(dA)} NM`;
    let side=null; if(open&&tw.some(x=>x[4])){ const t=twrSideAt(ad,la,lo); side=t&&t[4]||null; }
    const L=[];
    if(CI.f) L.push(fq(CI.lab||'CTAF',CI.f,(tw.length?(open?'outside TWR HR':'TWR closed'):'')+(CI.src!=='ERSA'?' '+esc(CI.src):''),open?'var(--dim)':''));
    if(ad.a) L.push(fq('ATIS',ad.a.join(' / ')));
    if(ad.w&&!(ad.a||[]).includes(ad.w)) L.push(fq('AWIB',ad.w));
    const seen=new Set();
    for(const x of (ad.x||[]).filter(x=>XLAB.includes(x[0]))){ const k=x[0]+x[2]; if(seen.has(k)) continue; seen.add(k);
      const twrOnly=['TWR','GND','SMC','DEL'].includes(x[0]), off=twrOnly&&tw.length&&!open;
      const lab=(x[0]==='SMC'?'GND':x[0])+(x[4]?' '+x[4][0]:''), mine=side&&x[4]===side;
      L.push(`<span${off?' style="text-decoration:line-through;opacity:.6"':''}><small>${lab}</small> <b${mine?' style="text-decoration:underline"':''}>${x[2]}</b>${x[1]&&x[0]!=='TWR'&&x[0]!=='GND'&&x[0]!=='SMC'?` <small>${esc(unitShort(x[1]))}</small>`:''}</span>`); }
    for(const f of (ad.fia||[])) L.push(fq('AREA',f[1],esc(unitShort(f[0]))));
    c=`<div class="mm-grp"><div class="mm-h">${esc(ad.i)} ${esc(titleCase(ad.n||''))}${dd}${tw.length?(open?' · TWR open':' · TWR closed'):''}</div>${L.join('')}</div>`; }
  if(NZ){ const Z=aspNear(la,lo).filter(z=>(z.k==='BA'||z.k==='I')&&inAsp(z,la,lo)).sort((a,b)=>(a.k==='BA'?0:1)-(b.k==='BA'?0:1)||(a.lo||0)-(b.lo||0));
    c+= Z.length? `<div class="mm-grp"><div class="mm-h">Zones here (CAA NZ)</div>${Z.map(z=>`<span><small>${z.k==='BA'?z.x.z:z.x.z==='T'?'Transit lane':z.x.z==='LFZ'?'LFZ':'GAA'}</small> <b>${z.f||(z.x.z==='LFZ'?'low flying':'—')}</b> <small>${esc(titleCase(z.n))} · ${nzLim(z)}${z.x.tm?' · '+nzTm(z):''}${z.x.int?` · report every ${z.x.int} min`:''}${z.x.hr?' · '+esc(z.x.hr):''}${z.x.atc?' · ATC: '+esc(z.x.atc):''}${z.x.ag?' · ask '+nzAg(z.x.ag)+(z.x.ap?' · outline approximate, it follows a river, road or shore':''):''}</small></span>`).join('')}</div>` : `<div class="mm-grp"><div class="mm-h">No MBZ or CFZ here</div></div>`; const J=nzPla(la,lo,3); if(J.length) c+=`<div class="mm-grp"><div class="mm-h">Parachute landing area</div>${J.map(([p,d])=>`<span><b>${esc(titleCase(p[1]))}</b> <small>${d.toFixed(1)} NM · ${nzAg(p[4])}</small></span>`).join('')}</div>`; const w=nzFisNote(la,lo); if(w) c+=`<div class="mm-grp"><div class="mm-h">Flight information: ${esc(w)}</div></div>`; }
  else if(!ad){ const ba=baAt(la,lo); c=`<div class="mm-grp"><div class="mm-h">No aerodrome within 10 NM</div>${ba&&ba.f? fq('CTAF',ba.f,esc(titleCase(ba.n))+' BA') : fq('CTAF','126.7','AIP default')}</div>`; }
  const t=terrainFt(la,lo), AS=airStack(la,lo,t!=null?t:0), cur=AS.bands.find(q=>altFt>=q.L-50&&altFt<q.H)||AS.bands[AS.bands.length-1];
  const rows=[], seenB=new Set();
  for(const b of AS.bands.slice().sort((x,y)=>x.L-y.L)){ if(!b.f) continue;
    const k=b.k==='CTR'?b.ctrCls:b.k, g=k==='G'||k==='E'; let f=b.f, who=b.unit?unitShort(b.unit):'';
    const sp=!g? splitTwr(f,la,lo) : null; if(sp){ f=sp[2]; who=unitShort(sp[1]||b.unit)+' '+sp[4][0]; }
    const key=f+'|'+b.L+'|'+b.H; if(seenB.has(key)) continue; seenB.add(key);
    const here=b===cur;
    rows.push(`<span class="${here?'mm-here':''}"><small>${g?'AREA':'ATC '+k}</small> <b style="${g?'':'color:var(--as-'+(k==='A'?'c':String(k).toLowerCase())+')'}">${f}</b> <small>${esc(who)} · ${b.L<=0?'SFC':limTxt(b.L)}–${b.H>=60000?'UNL':limTxt(b.H)}${here?' · at '+Math.round(altFt/100)*100+' ft':''}</small></span>`); }
  const a= rows.length? `<div class="mm-grp"><div class="mm-h">Airspace here, SFC up</div>${rows.join('')}</div>` : '';
  return c+a; }
function mapMenuClose(){ $('mapMenu').hidden=true; MAP.press=null; if(MAP.last) drawMap(...MAP.last); }
// a press-and-hold opens the menu under the finger: ignore taps on it until that finger has lifted and 400 ms more, so
// lifting (or a slight drag) can't press whichever button popped up under it
let MM_GUARD=0;
function mmGuardOn(){ MM_GUARD=Infinity; const lift=()=>{ MM_GUARD=Date.now()+400; window.removeEventListener('pointerup',lift,true); window.removeEventListener('pointercancel',lift,true); };
  window.addEventListener('pointerup',lift,true); window.addEventListener('pointercancel',lift,true); }
for(const ev of ['click','pointerdown','pointerup','touchend']) $('mapMenu').addEventListener(ev,e=>{ if(Date.now()<MM_GUARD){ e.preventDefault(); e.stopPropagation(); } },true);
// full-screen map: the floating tiles are fixed at page level (z 20) and #mapSec is its own stacking context (z 5), so a menu
// inside it went under the tiles, close button and all (21 Nov 2026, Michael: "The right click menu shows under the tiles").
// In full screen it's moved to <body> and fixed above the sheet's tab bar; on the classic page it goes back into the map box.
const MM_HOME=$('mapMenu').parentElement;
function mmPlace(){ const m=$('mapMenu'), fs=document.body.classList.contains('fsm');
  if(fs&&m.parentElement!==document.body) document.body.appendChild(m); else if(!fs&&m.parentElement!==MM_HOME) MM_HOME.appendChild(m);
  m.classList.toggle('mm-fs',fs); }
/* what's under the finger, by screen distance (9 Dec 2026, Michael: "Check press and hold on the map, while zoomed out, I often
   don't get the correct airport. Might need a selection list"): the menu looked for an aerodrome within 2 NM of the press, which
   at 40-80 NM range is a few pixels, so it named the wrong field or none. Now every aerodrome / waypoint / navaid / your ★ drawn
   within MM_R px of the finger (MAP.hits) counts: one -> the menu is about it; several -> pick from a list first. */
const MM_R=26;
function mmUnder(px,py){ const seen=new Set();
  return (MAP.hits||[]).map(h=>({h,q:Math.hypot(h.x-px,h.y-py)})).filter(o=>o.q<=MM_R).sort((a,b)=>a.q-b.q)
    .filter(o=>{ const k=o.h.p.k+'|'+(o.h.p.c||o.h.p.n)+'|'+o.h.p.la.toFixed(4); if(seen.has(k)) return false; seen.add(k); return true; }).slice(0,8).map(o=>({...o.h.p,_q:o.q})); }
const mmKind=p=> p.k==='AD'? (p.t==='H'||/\b(HLS|HOSPITAL|HELIPORT|HELIPAD)\b/i.test(p.n||'')? 'Helipad' : 'Aerodrome') : p.k==='VFR'? 'VFR waypoint' : p.k==='NAV'? (p.t||'Navaid') : p.uw? 'Your waypoint' : 'Point';
function mapMenu(px,py){ if(document.body.classList.contains('fsm')&&FS.s!=='peek') fsSheet('peek'); mmPlace();
  if(!MAP.inv) return; const [la,lo]=MAP.inv(px,py); MAP.press=[la,lo];
  const U=mmUnder(px,py);
  // one place, or one clearly nearer the finger than the rest (within 12 px, and the next one more than twice as far and 10 px further): straight to it
  if(U.length===1||(U.length>1&&U[0]._q<=12&&U[1]._q>Math.max(2*U[0]._q,U[0]._q+10))) return mmShow(U[0].la,U[0].lo,U[0]);
  if(U.length>1) return mmPick(la,lo,U);
  mmShow(la,lo,null); }
function mmPick(la,lo,U){
  $('mmName').textContent=`${U.length} places here`; $('mmSub').textContent='Which one? Zoom in to pick on the map instead.';
  $('mmLL').textContent=''; $('mmFq').innerHTML=''; $('mmSua').innerHTML='';
  const B=$('mmBtns'); B.innerHTML=''; B.classList.add('mm-pick');
  for(const p of U){ const b=document.createElement('button'); b.className='btn';
    let sub=mmKind(p); if(st.pos){ const [d,br]=distBrg(st.pos[0],st.pos[1],p.la,p.lo); sub+=` · ${d<10?d.toFixed(1):Math.round(d)} NM ${fmt3(br-variation(st.pos[0],st.pos[1]))}°M`; }
    const nm= p.k==='AD'? titleCase(p.n||'') : p.k==='USR'? (p.n||'') : (p.n? titleCase(p.n) : '');
    b.innerHTML=`<b>${esc(p.k==='USR'&&p.uw?'★ '+p.c:p.c||'')}</b> ${esc(nm)}<small>${esc(sub)}</small>`;
    b.onclick=()=>{ MAP.press=[p.la,p.lo]; mmShow(p.la,p.lo,p); }; B.appendChild(b); }
  const b=document.createElement('button'); b.className='btn'; b.innerHTML='<b>This map point</b><small>where you pressed</small>';
  b.onclick=()=>{ MAP.press=[la,lo]; mmShow(la,lo,null,true); }; B.appendChild(b);   // the point itself: no aerodrome lookup
  $('mapMenu').hidden=false; drawMap(...MAP.last); }
function mmShow(la,lo,focus,bare){ $('mmBtns').classList.remove('mm-pick'); MAP.press=[la,lo];
  let town=null; for(const t of TOWNS){ if(Math.abs(t.la-la)>0.2||Math.abs(t.lo-lo)>0.25) continue; const d=distBrg(t.la,t.lo,la,lo); if(!town||d[0]<town.d) town={t,d:d[0],b:d[1]}; }
  let near= focus&&/^(AD|VFR|NAV)$/.test(focus.k)? {p:searchIdx().find(it=>it.p&&it.p.k===focus.k&&it.p.c===focus.c&&Math.abs(it.p.la-focus.la)<1e-4)?.p||focus, d:0} : null;
  if(!near&&!focus&&!bare) for(const it of searchIdx()){ const q=it.p; if(!q||!/^(AD|VFR|NAV)$/.test(q.k)||Math.abs(q.la-la)>0.05||Math.abs(q.lo-lo)>0.07) continue; const d=distBrg(la,lo,q.la,q.lo)[0]; if(d<=2&&(!near||d<near.d)) near={p:q,d}; }
  const place= town? (town.d<1.5? town.t.n : `${town.d.toFixed(1)} NM ${COMP[Math.round(town.d===0?0:town.b/45)%8]} of ${town.t.n}`) : 'Map point';
  const kind= town&&town.d<1.5? (town.t.t==='S'?'Suburb':town.t.t==='L'?'Locality':'Town')+(town.t.ste?', '+town.t.ste:'') : '';
  const ll=`${la.toFixed(5)}, ${lo.toFixed(5)}`, dm=`${ddm(la,'N','S',2)} ${ddm(lo,'E','W',3)}`;
  let sub=kind; if(st.pos){ const [d,b]=distBrg(st.pos[0],st.pos[1],la,lo); sub+=(sub?' · ':'')+`${d<10?d.toFixed(1):Math.round(d)} NM ${fmt3(b-variation(st.pos[0],st.pos[1]))}°M from you`; }
  const t=terrainFt(la,lo); if(t!=null) sub+=` · terrain ${Math.round(t/10)*10} ft`;
  $('mmName').textContent=place; $('mmSub').textContent=sub; $('mmLL').textContent=`${dm}  ·  ${ll}`;
  if(near&&near.d===0){ const P_=near.p; $('mmName').textContent=`${P_.c} ${P_.k==='AD'?titleCase(P_.n||''):P_.n?titleCase(P_.n):''}`.trim(); $('mmSub').textContent=mmKind(P_)+(sub?' · '+sub:''); }
  $('mmFq').innerHTML=pointFreqs(la,lo);
  { const ob=ntObstacles().map(o=>({o,d:distBrg(la,lo,o.la,o.lo)[0]})).filter(q=>q.d<=1).sort((a,b)=>a.d-b.d), seen=new Set();
    const L=ob.filter(q=>!seen.has(q.o.n.id)&&seen.add(q.o.n.id)).slice(0,4);
    if(L.length) $('mmFq').insertAdjacentHTML('beforeend','<div class="mm-ob">'+L.map(({o,d})=>`<span><b style="color:var(--as-r)">▲ ${o.ft!=null?o.ft+' ft':'?'}</b> <small>${esc(o.what)}${o.hAgl!=null?' '+o.hAgl+' AGL':''}${o.lit?' lit':''} · ${d.toFixed(1)} NM · NOTAM ${esc(o.n.id)} ${esc(o.n.loc||'')}</small></span>`).join('')+'</div>'); }
  try{ const n=DATA.ap.filter(a=>Math.abs(a.la-la)<0.06&&Math.abs(a.lo-lo)<0.08).map(a=>[distBrg(la,lo,a.la,a.lo)[0],a]).filter(q=>q[0]<=3).sort((p,q)=>p[0]-q[0])[0];
    if(n&&FDB){ const F=FDB.items[n[1].i]; $('mmFq').insertAdjacentHTML('beforeend',`<div class="mm-ob"><span><b>Fuel ${esc(n[1].i)}</b> <small>${F&&F.f.length? esc(F.f.join(', '))+(F.h24?' · H24':'') : F? 'see ERSA' : 'none listed in ERSA'}</small></span></div>`); } }catch(e){}
  try{ const L=supNear(la,lo,5); if(L.length) $('mmFq').insertAdjacentHTML('beforeend','<div class="mm-ob mm-sup">'+L.slice(0,4).map(x=>`<span><b style="color:var(--accent)">${x.k} ${x.id}</b> <small>${esc(x.subj)}</small></span>`).join('')+'</div>'); }catch(e){}
  if(HEMS.on){ const L=hemsNear(la,lo,2); if(L.length) $('mmFq').insertAdjacentHTML('beforeend','<div class="mm-grp mm-hems"><div class="mm-h">Rescue helicopter IFR routes within 2 NM (awareness only)</div>'+L.slice(0,4).map(({l,d})=>`<span><b>${esc(l[2]||'IFR route')}</b> <small>${esc(l[0])} – ${esc(l[1])} · ${hemsAlt(l)} · ${d.toFixed(1)} NM</small></span>`).join('')+'</div>'); }
  $('mmSua').innerHTML=suaHere(la,lo);
  { const Z=sigAt(la,lo); if(Z.length){ const d=document.createElement('div'); d.className='mm-sig';
      d.innerHTML=Z.map(z=>`<details class="notams"><summary><b style="color:var(--as-q)">${esc(z.name)}</b> ${esc(sigLine(z))}</summary><div class="tx mono" style="white-space:pre-wrap">${esc(z.raw)}</div></details>`).join(''); $('mmSua').appendChild(d); } }
  { const L=ntAt(la,lo); const box=document.createElement('details'); box.className='notams'; $('mmSua').appendChild(box); ntBox(box,L,`NOTAMs here (${L.length})`,true); }
  const mine= focus? (focus.uw? {w:WPTS.find(w=>w.id===focus.uw),d:0} : null) : wpNear(la,lo,Math.max(0.3,22/(MAP.sc||1))), mp=mine&&mine.w&&wpPt(mine.w);   // one of your waypoints under the finger
  if(mine){ $('mmName').textContent='★ '+mine.w.n; $('mmSub').textContent=(mine.w.note? mine.w.note+' · ' : 'Your waypoint · ')+sub; }
  const goPt= mp || {k:'USR',c:town&&town.d<1.5? town.t.n : dm,n:`${town&&town.d<1.5?(kind||'Map point'):place} · ${dm}`,la,lo};
  const B=$('mmBtns'); B.innerHTML='';
  const btn=(txt,fn,primary)=>{ const b=document.createElement('button'); b.className='btn'+(primary?' primary':''); b.textContent=txt; b.onclick=fn; B.appendChild(b); };
  if(!(near&&near.d===0)) btn(mine? 'Go to '+mine.w.n : 'Go to this point',()=>{ mapMenuClose(); setGo(goPt); },true);
  if(st.sim) btn('Move simulator here',()=>{ mapMenuClose(); $('simPos').value=la.toFixed(5)+', '+lo.toFixed(5); MAP.pan=null; simApply(); });   // keeps the sim's altitude, track and speed
  if(near) btn(near.d===0? `Go to ${near.p.c}` : `Go to ${near.p.c} (${near.d.toFixed(1)} NM)`,()=>{ mapMenuClose(); if(near.p.k==='AD') st.pin=near.p.c; setGo(near.p); },near.d===0);
  if(near&&near.d===0&&near.p.k==='AD') btn('Show on Aerodrome card',()=>{ mapMenuClose(); st.pin=near.p.c; render(); });
  const fq= mp || (near&&near.d<=0.3? near.p : goPt), fqN=fq.c;   // on top of a waypoint/aerodrome: add that, not a bare position
  if(!FP) btn(`Start flight plan at ${fqN}`,()=>{ mapMenuClose(); fpAdd(fq); });
  else { const k=fpBestSlot(fpPt(fq)), P_=FP.pts;
    if(k<P_.length) btn(`Insert ${fqN} after ${P_[k-1].c||P_[k-1].n}`,()=>{ mapMenuClose(); fpAdd(fq,k); });
    btn(`Add ${fqN} at end of plan`,()=>{ mapMenuClose(); fpAdd(fq); });
    if(FP_EDIT&&FP_REPL!=null&&P_[FP_REPL]) btn(`Replace ${P_[FP_REPL].c||P_[FP_REPL].n} with ${fqN}`,()=>{ mapMenuClose(); fpAddPick(fq); }); }
  btn(MEAS.on&&MEAS.pts.length? `Measure to ${fqN}` : `Measure from ${fqN}`,()=>{ mapMenuClose(); if(!MEAS.on){ MEAS.on=true; MEAS.pts=[]; } measAdd({la:fq.la,lo:fq.lo,n:fq.c||fq.n}); render(); });
  if(mine){ btn('Edit waypoint',()=>{ mapMenuClose(); wpOpen({...mine.w}); }); btn('Delete waypoint',()=>{ if(wpDelete(mine.w.id)) mapMenuClose(); }); }
  else btn('Save as waypoint…',()=>{ mapMenuClose(); wpOpen({id:null,la,lo}); });
  if(navigator.clipboard) btn('Copy lat/lon',()=>{ navigator.clipboard.writeText(ll).then(()=>{ B.lastChild.textContent='Copied'; },()=>{}); });
  $('mapMenu').hidden=false; drawMap(...MAP.last);

}
$('unpin').onclick=()=>{st.pin=null;render()};
$('sCtafSrc').addEventListener('click',e=>{ if(!st.pin) return; e.stopPropagation(); st.pin=null; render(); });   // the SELECTED chip: back to the closest aerodrome


/* ---------- CTAF radio call guide ---------- */
const PTS=['north','north-east','east','south-east','south','south-west','west','north-west'];
// CTAF/tower location name. ERSA's "CITY/AERODROME" usually means the aerodrome part is said (Melbourne/Moorabbin -> Moorabbin).
// Local usage that differs, confirmed by a pilot who flies there, goes in CALL_AS.
const CALL_AS={YBRS:'Barwon Heads'};   // ERSA "BARWON HEADS/GEELONG": local call is "Barwon Heads traffic"
function callName(n,icao){ if(icao&&CALL_AS[icao]) return CALL_AS[icao];
  const strip=x=>x.replace(/\b(airport|aerodrome|airfield|international|intl|regional|ala|heliport|hls)\b/gi,'').replace(/\s+/g,' ').trim();
  const parts=n.split('/'); let t=strip(parts[parts.length-1]); if(!t && parts.length>1) t=strip(parts[0]);   // BROOME/INTL -> Broome
  return titleCase(t||n); }
function sayLevel(ft){ if(ft==null) return '<i>[level]</i>'; if(ft>(NZ?13000:10500)) return 'flight level '+Math.round(ft/500)*5; const r=Math.max(100,Math.round(ft/100)*100); return r.toLocaleString('en-AU')+' feet'; }
/* tower hours from ERSA "TWR HR" notes, evaluated in the aerodrome's local time */
const DOW=['SUN','MON','TUE','WED','THU','FRI','SAT'];
function firstSun(y,m){ const d=new Date(Date.UTC(y,m,1)); return 1+((7-d.getUTCDay())%7); }
function isHDS(state,now){ if(!['NSW','VIC','ACT','TAS','SA'].includes(state)) return false;
  // DST starts 0200 standard time on the first Sunday of October = Saturday 1600 UTC; ends 0300 DST on the first Sunday of April = Saturday 1600 UTC
  const y=now.getUTCFullYear(), start=Date.UTC(y,9,firstSun(y,9)-1,16), end=Date.UTC(y,3,firstSun(y,3)-1,16);
  return now.getTime()>=start || now.getTime()<end; }
/* Tower frequency for your side of a split tower (ERSA ties each frequency to departures/arrivals on that side,
   e.g. Moorabbin East 118.1 / West 123.0): your bearing from the aerodrome, or on the aerodrome (< 0.5 NM) the
   direction of your next flight plan waypoint. side=null when it can't be told (on the field, no plan). */
function twrPick(a,pick){
  const twrs=(a.x||[]).filter(x=>x[0]==='TWR'); if(!twrs.length) return null;
  const onAd=pick.d<0.5, dep=twrDep(a); let fpT=FP&&FP.pts[FP.i];
  // departing (the plan's active leg leaves this aerodrome, or on the field with a Go to): the side of the next point
  // after the aerodrome, as ERSA's "DEP to the E call 118.1"; your own position only once you're on the way back in
  if(dep) fpT=dep.pt;
  const sideBrg = dep ? dep.brg : !onAd ? norm(pick.b+180) : fpT ? distBrg(a.la,a.lo,fpT.la,fpT.lo)[1] : null;
  let side = sideBrg==null ? null : sideBrg<180 ? 'East' : 'West', tw=twrs.find(t=>t[4]===side)||twrs[0], via=null;
  // ERSA can tie an arrival reporting point to one frequency regardless of bearing, e.g. Moorabbin:
  // "When RWY 17 or 35 in use, ARR VFR ACFT from the S should track via and report at CARR on 123.0" (CARR is
  // just east of south, but it's the West frequency). Applies when the active waypoint is that point, you're within
  // 3 NM of it, or you're in that sector of the aerodrome; not when the runway picked in Radio calls is another one.
  const sel=$('cRwy'), rwySel=sel&&sel.dataset.ad===a.i? sel.value : '';
  for(const r of (dep?[]:twrRules(a))){   // arrival reporting points (CARR) are for arrivals only
    if(rwySel && r.rwys.length && !r.rwys.some(x=>rwySel.startsWith(x))) continue;
    const P=VWby.get(r.rp), dP=P&&st.pos? distBrg(st.pos[0],st.pos[1],P.la,P.lo)[0] : 99;
    const sec={N:0,E:90,S:180,W:270}[r.from], inSec= !onAd && sec!=null && Math.abs(((norm(pick.b+180)-sec)+540)%360-180)<=45;
    if((fpT&&(fpT.c||'').toUpperCase()===r.rp) || dP<3 || inSec){ const t=twrs.find(t=>t[2]===r.f); if(t){ tw=t; side=t[4]||side; via=r; break; } } }
  // over the field with no waypoint to say which side: keep the side you arrived on for 3 min (the FR24 replay of
  // 28 Oct showed "see ATIS" on short final at Moorabbin), else after take-off take it from your track
  const M=(st.twrMem||{})[a.i], now=Date.now(), split=twrs.some(t=>t[4]);
  if(split && !side){ if(M&&now-M.t<180e3){ side=M.side; tw=twrs.find(t=>t[2]===M.f)||tw; via=M.via; }
    else if(st.trk!=null&&st.gs>30){ side=st.trk<180?'East':'West'; tw=twrs.find(t=>t[4]===side)||tw; } }
  else if(split && side && !onAd && !dep) (st.twrMem=st.twrMem||{})[a.i]={side,f:tw[2],via,t:now};
  // on the ground (slow and within 200 ft of the aerodrome): ground control, if ERSA lists one
  const agl=st.alt!=null&&a.e!=null? st.alt-a.e : 0, gx=(a.x||[]).find(x=>x[0]==='GND'||x[0]==='SMC');
  const ground= onAd && gx && (st.gs||0)<30 && agl<200 ? gx : null;
  return {twrs, side, tw, split, onAd, fpT, via, ground, dep}; }
function twrDep(a){   // -> {pt, brg} when you're departing this aerodrome: the first plan point after it (0.5 NM+ away), or on the field, the Go to
  const at=p=>(p.c||'').toUpperCase()===a.i||distBrg(p.la,p.lo,a.la,a.lo)[0]<0.5;
  if(FP&&FP.pts.length>1){ const P=FP.pts, i=FP.i;
    for(const k of [i,i-1]) if(k>=0&&k<P.length-1&&at(P[k])){ const nx=P.slice(k+1).find(p=>!at(p)); if(nx) return {pt:nx, brg:distBrg(a.la,a.lo,nx.la,nx.lo)[1]}; }
    return null; }
  const g=GO&&st.pos&&distBrg(st.pos[0],st.pos[1],a.la,a.lo)[0]<0.5? GO : null;
  if(g){ const gt=goTarget(), far=INB.far[a.i]||0, landed=PH.last&&PH.last.k==='land'&&PH.last.t>far;   // a Go to whose aerodrome is this one (CARR → Moorabbin):
    if(gt&&gt.ad===a&&Date.now()-far<10*60e3&&!landed) return null; }   // arriving if you were 3 NM+ out in the last 10 min and haven't landed since; else departing towards it
  return g&&!at(g)? {pt:{la:g.la,lo:g.lo,c:g.c,n:g.n}, brg:distBrg(a.la,a.lo,g.la,g.lo)[1]} : null; }
// the split tower's frequency for someone at la/lo (not on the field): ERSA's arrival rule first (Moorabbin: RWY 17/35 in
// use, from the S via CARR -> 123.0 West, though CARR is just east of south) when within 3 NM of the reporting point, heading
// for it (wp), or in that sector; then the side of the aerodrome you're on. Arrivals only: not while departing it.
function twrSideAt(a,la,lo,wp,mem){ const tw=(a.x||[]).filter(x=>x[0]==='TWR'); if(!tw.some(t=>t[4])) return null;
  const [d,b]=distBrg(a.la,a.lo,la,lo); if(mem&&d<0.5&&mem[a.i]) return mem[a.i];   // over the field: the side you came in on
  const r_=twrSideAt0(a,la,lo,wp,tw,d,b); if(mem) mem[a.i]=r_; return r_; }
function twrSideAt0(a,la,lo,wp,tw,d,b){ const sel=$('cRwy'), rwySel=sel&&sel.dataset.ad===a.i? sel.value : '';
  const departing= st.pos&&Math.abs(st.pos[0]-la)<1e-6&&Math.abs(st.pos[1]-lo)<1e-6&&twrDep(a);
  if(!departing&&d>=0.5) for(const r of twrRules(a)){
    if(rwySel&&r.rwys.length&&!r.rwys.some(x=>rwySel.startsWith(x))) continue;
    const P=VWby.get(r.rp), dP=P? distBrg(la,lo,P.la,P.lo)[0] : 99, sec={N:0,E:90,S:180,W:270}[r.from];
    if((wp&&String(wp).toUpperCase()===r.rp)||dP<3||(sec!=null&&Math.abs(((b-sec)+540)%360-180)<=45)){ const t=tw.find(t=>t[2]===r.f); if(t) return t; } }
  return tw.find(t=>t[4]===(b<180?'East':'West'))||tw[0]; }
function twrRules(a){   // "[When RWY 17 or 35 in use,] ARR ... from the S ... report at CARR on 123.0" in the TWR evidence text
  if(a._twrRules) return a._twrRules; const out=[];
  for(const x of (a.x||[]).filter(x=>x[0]==='TWR'&&x[5])) for(const m of x[5].matchAll(/(?:When RWY ([0-9LRC]+(?:\s*(?:,|or|and)\s*[0-9LRC]+)*) in use,?\s*)?ARR[^/]*?from the ([NSEW])\b[^/]*?report at ([A-Z]{3,5}) on (\d{3}\.\d{1,3})/g))
    out.push({rwys:m[1]?m[1].split(/\s*(?:,|or|and)\s*/):[], from:m[2], rp:m[3], f:m[4], text:m[0]});
  return a._twrRules=out; }
/* Tower hours from the ERSA "TWR HR" (or "TWR and APP HR") note. Handles:
   - several ranges on one line ("MON-FRI 2300-1200 UTC. SAT-SUN 0000-1000 UTC" / "2200-1300 UTC MON-THU, 2200-0830 UTC FRI-SUN")
   - a "During HDS:" sub-list with its own ranges (Moorabbin), used only in daylight saving
   - "(1HR earlier during HDS)" on the line or as a note for the block: the UTC times move an hour earlier in DST,
     so the local clock hours stay the same (Bankstown, Parafield, Camden, Coffs Harbour, Richmond, Hobart)
   - seasonal qualifiers "JUN-AUG:" / "SEP-MAY:" (Jandakot), "DLY", "JF" (weekends)
   Returns null when nothing parses; callers then assume the tower is active. */
const MON=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
function twrStatus(a,now=new Date()){
  if(NZ) return nzTwOff(a)? {on:false,today:'off watch (set by you)',hds:false} : (a.x||[]).some(x=>x[0]==='TWR'&&x[3]==='H24')? {on:true,today:'H24',hds:false} : null;   /* GEN 3.7 gives H24, or HO: hours by supplement and NOTAM, not in this data */
  const L=a.cnotes||[]; if(a.utc==null) return null;
  const isHdr=l=>/\bTWR(?: and APP|\/APP)? HRS?\b/.test(l);
  const hds=isHDS(a.st,now), off=a.utc+(hds?1:0), loc=new Date(now.getTime()+off*3600e3);
  const dow=DOW[loc.getUTCDay()], mins=loc.getUTCHours()*60+loc.getUTCMinutes(), mon=loc.getUTCMonth();
  const tm=x=>Math.floor(x/100)*60+x%100, seq=(A,a0,b0)=>{ const o=[]; for(let k=a0;;k=(k+1)%A.length){ o.push(A[k]); if(k===b0) break; } return o; };
  let ent=[], blockShift=false;
  for(let i=0;i<L.length;i++){
    if(!isHdr(L[i])) continue;
    const blk=[]; for(let j=i;j<Math.min(L.length,i+16);j++){ if(j>i && /^\d+\.\s/.test(L[j])) break; blk.push(L[j]); }
    if(!blk.some(l=>/\d{4}\s*-\s*\d{4}\s*UTC/.test(l))) continue;   // "(1) DRG TWR HR": no times here
    blockShift=blk.some(l=>/1\s*HR earlier/i.test(l));
    let hctx=false;
    for(const l of blk){
      if(/During HDS/i.test(l)) hctx=true;
      const rs=[...l.matchAll(/(\d{4})\s*-\s*(\d{4})\s*UTC/g)]; if(!rs.length) continue;
      const dayRe=/\b(MON|TUE|WED|THU|FRI|SAT|SUN)(?:\s*(?:-|and|to)\s*(MON|TUE|WED|THU|FRI|SAT|SUN))?\b/g;
      const toks=[...l.matchAll(dayRe)].map(m=>({i:m.index, days: m[2]? seq(DOW,DOW.indexOf(m[1]),DOW.indexOf(m[2])) : [m[1]]}));
      const mm=l.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\s*-\s*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\b/);
      const months=mm? seq(MON,MON.indexOf(mm[1]),MON.indexOf(mm[2])).map(x=>MON.indexOf(x)) : null;
      const before=toks.length&&toks[0].i<rs[0].index;   // "DAYS range" layout, else "range DAYS"
      rs.forEach((u,k)=>{
        if(/^\s*(?:\S+\s+){0,3}?(?:O\/R|ON REQ|BY ARR|PN\b)/i.test(l.slice(u.index+u[0].length))) return;   // 'on request' / 'prior notice' extensions aren't standing hours
        let days=null;
        if(toks.length){ const cand= before ? toks.filter(t=>t.i<u.index) : toks.filter(t=>t.i>u.index);
          const t= before ? cand[cand.length-1] : cand[0]; if(t) days=t.days; }
        if(!days) days= /\bJF\b/.test(l)? ['SAT','SUN'] : DOW;
        ent.push({days, months, sU:tm(+u[1]), eU:tm(+u[2]), hdsOnly:hctx||/\bHDS\b/.test(l)&&!/1\s*HR earlier/i.test(l), shift:/1\s*HR earlier/i.test(l)});
      }); }
    break; }
  if(!ent.length) return null;
  ent=ent.filter(e=>!e.months||e.months.includes(mon));
  let use= hds ? (ent.some(e=>e.hdsOnly)? ent.filter(e=>e.hdsOnly) : ent) : ent.filter(e=>!e.hdsOnly);
  if(!use.length) use=ent;
  const local=e=>{ const sh= hds&&(e.shift||blockShift) ? 60 : 0; return [((e.sU-sh)+off*60+1440)%1440, ((e.eU-sh)+off*60+1440)%1440]; };
  const inside=e=>{ const [s0,e0]=local(e); return s0<e0 ? mins>=s0&&mins<e0 : mins>=s0||mins<e0; };
  const on=use.some(e=>e.days.includes(dow)&&inside(e));
  const hhmm=m=>String(Math.floor(m/60)).padStart(2,'0')+String(m%60).padStart(2,'0');
  const today=use.filter(e=>e.days.includes(dow)).map(e=>{ const [s0,e0]=local(e); return hhmm(s0)+'–'+hhmm(e0); });
  return {on, today:today.join(', '), hds};
}
function ersaProcHtml(a,heli){
  const out=[]; const secs=Object.entries(a.proc||{});
  if(a.cnotes) secs.unshift(['COMMUNICATIONS NOTES',a.cnotes]);
  for(const [h,lines] of secs){
    out.push(`<h4>${esc(titleCase(h))}</h4>`); let inHel=false;
    for(const l of lines){
      const top=/^\d+\.\s/.test(l);
      if(top) inHel=/HELICOPTER|HEL\b/i.test(l);
      const t=esc(l);
      out.push(`<p class="${top?'n':''}">${heli&&(inHel||/\bHEL\b/.test(l))?`<mark>${t}</mark>`:t}</p>`);
    }
  }
  return out.join('');
}
// ---------- your own wording: any Radio calls entry can be rewritten (✎) for one aerodrome or every aerodrome, per procedure
// (tower / CTAF). Stored as a template, ls myCalls {"YMMB|twr|Inbound": "{station}, {type} {callsign}, {position}, {level},
// received {atis}, inbound for the southern approach."}; key = aerodrome or *, mode, the label before the first " · ".
// {tokens} take the values of the moment. A token with several values (position: the reporting point in the tower inbound
// call, the distance elsewhere) uses the one the standard call has. The 10 NM inbound row uses the Inbound template too.
const MYC={t:ls.get('myCalls',{}), cur:null, n:null};
const MYC_TOK=['station','type','callsign','position','level','atis','runway','place'];
const mycKey=(ad,mode,label)=>`${ad}|${mode}|${String(label).replace(/<[^>]+>/g,'').split(' · ')[0].trim()}`;
function mycGet(ad,mode,label){ const k=mycKey(ad,mode,label), g=mycKey('*',mode,label);
  return MYC.t[k]!=null? {k,t:MYC.t[k]} : MYC.t[g]!=null? {k:g,t:MYC.t[g],all:true} : null; }
function mycPick(V,html){ const o={}; for(const [t,vs] of Object.entries(V)){ const L=vs.filter(Boolean); o[t]=L.find(v=>html.includes(v))||L[0]||''; } return o; }
function mycRender(tpl,vals){ return esc(tpl).replace(/\[[^\]<>]*\]/g,'<i>$&</i>').replace(/\{(\w+)\}/g,(m,t)=>vals[t]!=null&&vals[t]!==''? vals[t] : m); }
function mycFromHtml(html,vals){ let s=html.split('<small>')[0];
  for(const [t,v] of Object.entries(vals).filter(([t,v])=>v&&v.replace(/<[^>]+>/g,'').length>1).sort((x,y)=>y[1].length-x[1].length)) s=s.split(v).join('\u0001'+t+'\u0002');
  const d=document.createElement('textarea'); d.innerHTML=s.replace(/<[^>]+>/g,''); return d.value.replace(/\u0001(\w+)\u0002/g,'{$1}').replace(/\s+/g,' ').trim(); }
function mycOpen(n){ const C=MYC.cur; if(!C||!C.calls[n]) return; const c=C.calls[n], a=C.a, m=mycGet(a.i,C.mode,c[0]), vals=mycPick(C.V,c[1]);
  MYC.n=n; MYC.vals=vals; MYC.label=c[0];
  $('mycWhat').innerHTML=`<b>${c[0]}</b> · ${C.mode==='twr'?'tower':'CTAF'} procedure`;
  $('mycTa').value= m? m.t : mycFromHtml(c[1],vals);
  $('mycTok').innerHTML=MYC_TOK.map(t=>`<button class="btn" type="button" data-t="${t}" title="${esc(String(vals[t]||'').replace(/<[^>]+>/g,''))}">{${t}}</button>`).join('');
  $('mycScAd').textContent=`This aerodrome (${a.i})`; $('mycScAll').textContent=`Every aerodrome, ${C.mode==='twr'?'tower':'CTAF'} procedure`;
  document.querySelector(`input[name=mycSc][value=${m&&m.all?'all':'ad'}]`).checked=true;
  $('mycReset').hidden=!m; mycPrev(); $('mycDlg').showModal(); }
function mycPrev(){ $('mycPv').innerHTML=mycRender($('mycTa').value,MYC.vals||{}); }
$('callsList').addEventListener('click',e=>{ const b=e.target.closest('button.ed'); if(b) mycOpen(+b.dataset.n); });
$('mycTa').addEventListener('input',mycPrev);
$('mycTok').addEventListener('click',e=>{ const b=e.target.closest('button[data-t]'); if(!b) return; const ta=$('mycTa'), i=ta.selectionStart??ta.value.length, j=ta.selectionEnd??i, ins='{'+b.dataset.t+'}';
  ta.value=ta.value.slice(0,i)+ins+ta.value.slice(j); ta.focus(); ta.setSelectionRange(i+ins.length,i+ins.length); mycPrev(); });
$('mycSave').onclick=()=>{ const C=MYC.cur, t=$('mycTa').value.replace(/\s+/g,' ').trim(); if(!C) return;
  const all=document.querySelector('input[name=mycSc]:checked').value==='all', k=mycKey(all?'*':C.a.i,C.mode,MYC.label);
  if(all) delete MYC.t[mycKey(C.a.i,C.mode,MYC.label)];   // saved for every aerodrome: this aerodrome's own one would hide it
  if(t) MYC.t[k]=t; else delete MYC.t[k]; ls.set('myCalls',MYC.t); $('mycDlg').close(); render(); };
$('mycReset').onclick=()=>{ const C=MYC.cur; if(!C) return; const m=mycGet(C.a.i,C.mode,MYC.label); if(m){ delete MYC.t[m.k]; ls.set('myCalls',MYC.t); } $('mycDlg').close(); render(); };
$('mycClose').onclick=()=>$('mycDlg').close();
/* ---------- clearance call reminder: the clearance request (Radio calls) as a row once the controlled airspace ahead (NEXT
   CLASS: class A/C/D or a control zone, not an R area) is within 5 NM at your level. Once per airspace; tap to dismiss (it
   stays dismissed for 10 min); gone when you're in it or after 4 min. */
let CLRQ=null; const CRQ={dis:{}, on:null, t:0};
function clrReqUI(){ const box=$('sClrReq'), q=CLRQ, t=Date.now();
  if(q&&q.d<=5){ if(CRQ.on!==q.key&&!(CRQ.dis[q.key]&&t-CRQ.dis[q.key]<10*60e3)){ CRQ.on=q.key; CRQ.t=t; } } else CRQ.on=null;
  if(!CRQ.on||!q||q.key!==CRQ.on){ box.hidden=true; return; }
  if(t-CRQ.t>240e3){ CRQ.dis[CRQ.on]=t; CRQ.on=null; box.hidden=true; return; }
  box.hidden=false; box.innerHTML=`<small>CLEARANCE CALL</small><b>${q.f||''}</b><small class="x">✕</small><span>${q.html}</span>`; }
$('sClrReq').addEventListener('click',()=>{ if(CRQ.on) CRQ.dis[CRQ.on]=Date.now(); CRQ.on=null; $('sClrReq').hidden=true; });
function renderCalls(a,pick,varE){
  st.cardAd=a; { const l=a&&atisOf(a.i), n=[l&&a.a?'ATIS '+a.i+' '+l:'',CLR.sq?'squawk '+CLR.sq:'',CLR.lvl||''].filter(Boolean).join(' · '); $('cAtisNow').textContent=n; }
  const loc=callName(a.n,a.i), T=v=>esc(v), heli=$('cCat').value==='H';
  const typeRaw=$('cType').value.trim(), csRaw=sayCallsign($('cSign').value);
  const type=typeRaw?T(typeRaw):'<i>[type]</i>', cs=csRaw?T(csRaw):'<i>[callsign]</i>';
  const fromBrg=norm(pick.b+180-varE), pt=PTS[Math.round(fromBrg/45)%8];
  // position from the aerodrome: "<n> mile(s) <direction>". When you're at or over the field there's no real
  // inbound position, so show a placeholder at the 10 NM call point instead of "overhead".
  const nmi=Math.max(1,Math.round(pick.d)), atField=pick.d<0.75;
  let dist= atField ? '<i>[10 miles north]</i>' : `${nmi} mile${nmi===1?'':'s'} ${pt}`;
  const nv=nearestVFR(st.pos[0],st.pos[1],1.5); if(nv && !atField) dist=`over ${esc(titleCase(nv.p.n))}, ${dist}`;
  const ovr = atField ? 'overhead' : dist;   // "overhead" is right for an overflying call over the field
  const sel=$('cRwy'), opts=(a.rw||[]).flatMap(r=>[r[0],r[1]]);
  if(sel.dataset.ad!==a.i){ sel.dataset.ad=a.i; sel.innerHTML='<option value="">[XX]</option>'+opts.map(o=>`<option value="${o}">${o}${(a.cct||{})[o]&&a.cct[o][0]==='R'?' (RH)':''}</option>`).join(''); }
  const rv=sel.value, rhTxt=rv&&(a.cct||{})[rv]&&a.cct[rv][0]==='R'?' right-hand':'';
  const lvl=sayLevel(st.alt), rwy= rv? `runway ${rv}` : 'runway <i>[XX]</i>';
  const X=a.x||[], twrs=X.filter(x=>x[0]==='TWR'), gnd=X.find(x=>x[0]==='GND'), towered=twrs.length>0;
  const ts=towered?twrStatus(a):null, K=a.keys||{};
  let mode=$('cMode').value; if(mode==='auto') mode = towered && (ts? ts.on : true) ? 'twr' : 'ctaf';   // hours unknown: assume active
  if(!towered && mode==='twr') mode='ctaf';
  const CI=ctafInfo(a);
  let calls=[], modeTxt='', note='', station=`${T(loc)} traffic`, posV='', altV='', atisV='';   // values for your own wording (MYC)
  if(mode==='twr'){
    const gn=gnd?titleCase(gnd[1]):null;
    // East/West tower split (from ERSA text): suggest the side you are on
    // which side of the field: your position, or (on the aerodrome) the direction of your next flight plan waypoint
    const TP=twrPick(a,pick), fpT=TP.fpT, onAd=TP.onAd, sideNow=TP.side, twSide=TP.tw;
    const tw=titleCase(twSide[1]||loc+' Tower');
    const tf=twSide[2];
    const twAll=twrs.map(t=>`${titleCase(t[1])}${t[4]?' '+t[4]:''} ${t[2]}`).join(' · ');
    const sideNote = twrs.some(t=>t[4]) && !sideNow ? ` You are on the aerodrome: ERSA ties ${twrs.map(t=>`${t[4]||'?'} ${t[2]}`).join(' and ')} to departures and arrivals on that side. The ATIS says which frequency is in use.`
      : twrs.some(t=>t[4]) ? ` ${TP.dep?`Departing towards ${esc(fpT.c||fpT.n||'your next point')} to the ${sideNow.toLowerCase()}`:onAd&&fpT?`Your next waypoint (${esc(fpT.c||fpT.n)}) is to the ${sideNow.toLowerCase()}`:onAd?`Over the aerodrome: you came from, or are heading, ${sideNow.toLowerCase()}`:`You are ${sideNow.toLowerCase()} of the aerodrome`}, so the suggestion is ${tw} ${twSide[4]||''} ${tf} (ERSA: departures/arrivals to the ${twSide[4]?twSide[4].toLowerCase():'…'}${twSide[4]==='West'?', and arrivals from the south via CARR':''}). The ATIS says which frequency is in use.` : (twrs.length>1?' More than one tower frequency is listed; the ATIS says which to use.':'');
    const atisL = a.a? (atisWord(a.i)||`<i>[ATIS letter]</i>`) : '';
    const rptPts=(K.rpts||'').split(/,\s*|\s+or\s+/).map(x=>x.trim()).filter(Boolean).map(c=>VWby.get(c)||{c,n:c,missing:1});
    const nearR=rptPts.filter(p=>!p.missing).map(p=>({p,d:distBrg(st.pos[0],st.pos[1],p.la,p.lo)[0]})).sort((x,y)=>x.d-y.d)[0];
    const rp = nearR && nearR.d<3 ? `over ${T(titleCase(nearR.p.n))}` : K.rpts? `over <i>[${T(rptPts.map(p=>titleCase(p.n)).join(' / '))}]</i>` : dist;
    const ft=x=>x.replace(/\s*FT.*$/i,'')+' feet';
    const inAlt = heli&&K.hel ? ft(K.hel) : K.entry ? ft(K.entry) : lvl;
    station=T(tw); posV=rp; altV=inAlt; atisV=atisL||'<i>[ATIS]</i>';
    $('callsAt').textContent=tw+' · '+tf;
    modeTxt=`<b>Controlled aerodrome</b> · ${twAll}${gn?` · ${gn} ${gnd[2]}`:''}${a.a?` · ATIS ${a.a[0]}`:''}<br>`+
      (ts? `Tower: ${ts.today||'none'}${ts.hds?' (daylight saving)':''}: <b>${ts.on?'tower likely active':'tower likely closed'}</b>. Public holidays and NOTAMs not included; confirm on the ATIS.` : 'This tower is part-time and its hours (AIP supplement, NOTAM) are not in this app: <b>tower assumed on watch</b>. Confirm on the ATIS or by NOTAM, or mark it off watch on the aerodrome card.');
    if(a.a) calls.push(['Before first contact',`Listen to ATIS ${a.a[0]} and note the information letter${heli?'. Nominate your landing site or aiming point on first contact':''}.`]);
    if(gn) calls.push(['Taxi · '+gn+' '+gnd[2],`${T(gn)}, ${type} ${cs}, <i>[position on aerodrome]</i>, received ${atisL||'<i>[ATIS]</i>'}, request taxi ${heli?'<i>[for aiming point / HLS]</i> ':''}for <i>[circuits / VFR departure to the …]</i>.`]);
    const twOf=side=>{ const t=twrs.find(t=>t[4]===side)||twSide; return [titleCase(t[1]), t[2], t[4]||'']; };
    calls.push(['Ready · '+(twrs.some(t=>t[4])? twrs.map(t=>(t[4]||'')+' '+t[2]).join(' / ')+' by departure direction' : tw+' '+tf),`${T(tw)}, ${cs}, ready ${heli?'<i>[aiming point / HLS]</i>':rwy}, <i>[circuits / departing to the … at … feet]</i>.`]);
    { const q=sqkOf(a); if(q) calls.push(['Transponder · before entering the CTR',`Squawk <b>${q.code}</b> (${esc(q.src)}).`]); }
    calls.push(['Inbound · '+tw+(twSide[4]?' '+twSide[4]:'')+' '+tf+' · before entering the CTR',`${T(tw)}, ${type} ${cs}, ${rp}, ${inAlt}, received ${atisL||'<i>[ATIS]</i>'}, inbound${heli?' for <i>[HLS / aiming point]</i>':' for landing'}.`]);
    if(/report turning downwind/i.test(JSON.stringify(a.proc||{}))) calls.push(['Turning downwind (ERSA requires)',`${cs}, downwind <i>[full stop / touch and go]</i>.`]);
    else calls.push(['Circuit',`${cs}, downwind <i>[full stop / touch and go]</i>.`]);
    calls.push(['Leaving the CTR',`Follow ATC instructions, and ask for the frequency and transponder code to use next if you are not told. ${a.fia?`For class G, ERSA lists ${T(titleCase(a.fia[0][0]))} ${a.fia[0][1]}.`:''}`]);
    const viaNote = TP.via ? ` Arriving via ${TP.via.rp}: ERSA says “${esc(TP.via.text)}”, so ${twSide[4]||''} ${twSide[2]}${TP.via.rwys.length?` when RWY ${TP.via.rwys.join(' or ')} is in use (pick the runway above if it's another one)`:''}.` : '';
    note='Controlled aerodrome calls. Frequencies from AIP NZ GEN 3.7: the chart or the ATIS may give another first. Read back clearances, runway and QNH. Words in brackets are yours to fill.'+(TP.via?viaNote:sideNote);
  } else {
    const id=`${T(loc)} traffic, ${type} ${cs}`, end=`, ${T(loc)}`;
    $('callsAt').textContent=loc+' traffic · '+(CI.f||'—');
    modeTxt=`<b>Uncontrolled aerodrome</b> · ${CI.f||'—'} ${chip(CI.src)}${towered?(ts?` · tower ${ts.today||'none'}: <b>${ts.on?'tower likely active':'tower likely closed'}</b>`:''):''}`;
    calls=[
      ['Inbound · before you enter the zone or join',`${id}, ${dist}, ${lvl}, inbound, estimate circuit <i>[time]</i>, <i>[joining intentions]</i>${end}.`],
      ['Overflying',`${id}, ${ovr}, ${lvl}, overflying, <i>[tracking to …]</i>${end}.`],
      ['Joining circuit',`${id}, joining <i>[crosswind / downwind / base]</i> ${heli?'<i>[or helicopter arrival per AIP NZ Vol 4]</i>':rwy}${end}.`],
      ['Straight-in · final',`${id}, 3 mile final, straight in ${rwy}${end}.`],
      ['Taxiing',`${id}, taxiing for ${heli?'<i>[departure point]</i>':rwy} for <i>[departure / circuits]</i>${end}.`],
      ['Entering runway',`${id}, ${heli?'lifting from <i>[location]</i>':'lining up '+rwy} for <i>[departure direction / circuits]</i>${end}.`],
      ['Departing',`${id}, departed ${heli?'<i>[location]</i>':rwy}, climbing to <i>[level]</i>, tracking <i>[direction]</i>${end}.`],
    ];
    note=(atField?'You are at the aerodrome, so the inbound position is a placeholder: make the call with your actual distance and direction. ':'')+'Uncontrolled aerodrome calls. In an MBZ, calls are required on entry, joining, entering a runway and at the interval published for the zone. Check AIP NZ Vol 4 for this aerodrome\'s own procedures. Position and level are filled in from GPS. Start and end each call with the location name. Words in brackets are yours to fill.';
  }
  // clearance request (trial): controlled airspace (class A/C/D or a control zone) ahead within 10 NM at your level, from
  // the NEXT CLASS check; the unit and frequency are the ones that alert names (a split tower by your side)
  CLRQ=null;
  { const n=NX.cls, za=n&&!n.prd&&n.b? ctrApp(n.b).ad : null;
    // landing at the zone's own aerodrome: the tower inbound call is the request (INBOUND CALL row, tower calls), so no
    // clearance request (Michael, Moorabbin from the north: both rows came up)
    if(n&&!n.prd&&n.b&&!(za&&adStop(za))){ let f=n.b.f, unit=n.b.unit?titleCase(n.b.unit):'<i>[unit]</i>';
      const {ad:ctrAd, app}=ctrApp(n.b);
      // a transit goes to approach (towerApp: ERSA APP for that field, by sector) unless the zone's aerodrome is your plan / Go to
      // (then you're landing there and it's the tower); no APP in ERSA (Moorabbin) -> tower
      if(app){ f=app[2]; unit=titleCase(app[1]||ctrAd.i+' approach').replace(/\bApp\b/,'Approach'); }
      else { const sp=f? splitTwr(f,st.pos[0],st.pos[1]) : null; if(sp){ f=sp[2]; unit=titleCase(sp[1]||unit); } }
      const unitS=String(unit).replace(/\s*\([^)]*\)/g,'');
      const posTxt= atField? `over ${T(loc)}` : `${dist} of ${T(loc)}`;
      const dest= GO? T(GO.k==='AD'? callName(GO.n||GO.c,GO.c) : titleCase(GO.c||GO.n||'')) : '';
      const want= dest? `request clearance to track direct ${dest} at ${lvl}` : `request clearance to transit <i>[direction / via …]</i> at ${lvl}`;
      const atis= ctrAd&&ctrAd.a? `, received ${atisRecv(ctrAd.i)}` : '';
      const lim=`${n.b.L<=0?'SFC':limTxt(n.b.L)}–${limTxt(n.b.H)}`;
      calls.unshift([`Clearance request · ${unitS} ${f||'<i>[freq]</i>'} · class ${n.k} ${lim} in ${n.d<10?n.d.toFixed(1):Math.round(n.d)} NM (trial)`,
        `${unitS}, ${type} ${cs}, ${posTxt}, ${lvl}${atis}, ${want}. <small>Call well before the boundary and remain outside until cleared; read back the clearance, level and squawk.</small>`]);
      CLRQ={key:n.b.n, d:n.d, f, html:`${unitS}, ${type} ${cs}, ${posTxt}, ${lvl}${atis}, ${want}.`}; } }
  // transiting a control zone (inside it below its top, not landing at its aerodrome): that zone's calls instead of the CTAF calls
  // of the card's aerodrome (inside the Avalon zone the closest aerodrome is a strip: Ceres, Lovely Banks, Wooloomanata)
  { const cur=st.curBand, zt= cur&&cur.k==='CTR'&&!/^(G|E)$/.test(cur.ctrCls||'')? ctrApp(cur) : null;
    if(!(zt&&zt.ad)) st.ztMem=null;
    if(zt&&zt.ad&&!adStop(zt.ad)){ const za=zt.ad, zl=callName(za.n,za.i); let u=null, f=cur.f;
      if(zt.app){ u=zt.app[1]; f=zt.app[2]; }
      else { const tw=(za.x||[]).filter(x=>x[0]==='TWR'), t=(tw.some(x=>x[4])&&twrSideAt(za,st.pos[0],st.pos[1]))||tw[0]; if(t){ u=t[1]; f=t[2]; } }
      // the unit you entered with, for the whole transit: you stay on it till ATC moves you (near the field the approach
      // unit would otherwise flip to the tower)
      if(st.ztMem&&st.ztMem.n===cur.n){ u=st.ztMem.u; f=st.ztMem.f; } else st.ztMem={n:cur.n,u,f};
      const unitS=titleCase(String(u||zl+' Tower')).replace(/\s*\([^)]*\)/g,'').replace(/\bApp\b/,'Approach').replace(/\bTwr\b/,'Tower');
      const [zd,zb]=distBrg(za.la,za.lo,st.pos[0],st.pos[1]), zn=Math.max(1,Math.round(zd));
      const zpos= zd<0.75? `over ${T(zl)}` : `${zn} mile${zn===1?'':'s'} ${PTS[Math.round(norm(zb-varE)/45)%8]} of ${T(zl)}`;
      const zname=titleCase(cur.n||zl+' control zone').replace(/\s*\([^)]*\)/g,'');
      calls=[...(CLRQ? [calls[0]] : []), [`In the zone · ${unitS} ${f||''} · position report (when ATC asks)`,`${unitS}, ${cs}, ${zpos}, ${lvl}.`],
        ['Clear of the zone (if ATC asked you to report it)',`${unitS}, ${cs}, clear of control zone. <small>ATC gives the frequency and code for after the zone: ask if you are not told.</small>`]];
      modeTxt=`<b>Transiting ${T(zname)}</b> · ${T(unitS)} ${f||''}${za.a?` · ATIS ${za.a[0]}`:''}<br>`;
      note=`You're in ${zname} and not landing at ${za.i}: stay on ${f||'the frequency you were cleared on'} until ATC changes it, keep to your clearance and read back any change. The CTAF calls for ${a.i} are for after the zone.`;
      $('callsAt').textContent=unitS+' · '+(f||''); station=T(unitS); posV=zpos; altV=lvl; atisV=za.a? atisRecv(za.i) : ''; } }
  let rptHtml='';
  if(mode==='twr' && K.rpts){
    const pts=(K.rpts||'').split(/,\s*|\s+or\s+/).map(x=>x.trim()).filter(Boolean).map(c=>VWby.get(c)).filter(Boolean)
      .map(p=>{ const [d,b]=distBrg(st.pos[0],st.pos[1],p.la,p.lo); return {p,d,b}; }).sort((x,y)=>x.d-y.d);
    rptHtml=`<div class="rpts">${pts.map((x,i)=>`<button class="rpt${i===0?' near':''}" data-c="${x.p.c}">${x.p.c} ${fmt3(x.b-varE)}° ${x.d<10?x.d.toFixed(1):Math.round(x.d)}NM<small>${esc(titleCase(x.p.n))}</small></button>`).join('')}</div>`;
  }
  const keys=[mode==='twr'&&K.entry&&`CTR entry ${K.entry}`, K.cct&&`Circuit ${K.cct}`, heli&&K.hel&&`Helicopters ${K.hel}`, mode==='twr'&&K.rpts&&`Report at ${K.rpts}`].filter(Boolean);
  $('callsMode').innerHTML=modeTxt+rptHtml+(keys.length?`<div class="keys" style="padding:8px 0 0">${keys.map(k=>`<span>${T(k)}</span>`).join('')} ${chip('ERSA')}</div>`:'');
  const V={station:[station], type:[type], callsign:[cs], position:[posV,dist,ovr], level:[altV,lvl], atis:[atisV], runway:[rwy], place:[T(loc)]};
  MYC.cur={a,mode,calls,V};
  $('callsList').innerHTML=calls.map((c,n)=>{ const m=mycGet(a.i,mode,c[0]), sm=c[1].indexOf('<small>');
    const say= m? mycRender(m.t,mycPick(V,c[1]))+(sm>=0?' '+c[1].slice(sm):'') : c[1];
    return `<div class="call${m?' my':''}"><div class="when"><span>${c[0]}</span>${m?`<span class="mytag">YOURS${m.all?' · ALL':''}</span>`:''}<button class="btn ed" type="button" data-n="${n}" aria-label="Change the wording of this call" title="Your own wording for this call">✎</button></div><div class="say">${say}</div></div>`; }).join('');
  $('callsNote').textContent=note+(rhTxt?` Runway ${rv}: right-hand circuit per ERSA (${a.cct[rv][1]}).`:'')+(a.proc?' Aerodrome-specific requirements are in ERSA local procedures below.':'');
  const pb=$('ersaProc'); pb.hidden=!(a.proc||a.cnotes);
  if(!pb.hidden && pb.dataset.k!==a.i+heli){ $('ersaProcBody').innerHTML=ersaProcHtml(a,heli); pb.dataset.k=a.i+heli; }
}
$('cType').value=ls.get('cType',''); $('cSign').value=ls.get('cSign','');
/* callsign: type the registration (ABC, VH-ABC) or flight number and it is spelled with the ICAO phonetic alphabet.
   VH- is dropped, as in Australian practice for VH-registered aircraft. Anything with spaces, or a single word longer than
   4 letters with no digits (e.g. RESCUE), is left as typed. */
const PHON={A:'ALPHA',B:'BRAVO',C:'CHARLIE',D:'DELTA',E:'ECHO',F:'FOXTROT',G:'GOLF',H:'HOTEL',I:'INDIA',J:'JULIETT',K:'KILO',L:'LIMA',M:'MIKE',
  N:'NOVEMBER',O:'OSCAR',P:'PAPA',Q:'QUEBEC',R:'ROMEO',S:'SIERRA',T:'TANGO',U:'UNIFORM',V:'VICTOR',W:'WHISKEY',X:'X-RAY',Y:'YANKEE',Z:'ZULU',
  0:'ZERO',1:'ONE',2:'TWO',3:'THREE',4:'FOUR',5:'FIVE',6:'SIX',7:'SEVEN',8:'EIGHT',9:'NINER'};
function sayCallsign(raw){
  const t=(raw||'').trim().toUpperCase().replace(/\s+/g,' '); if(!t) return '';
  let c=t.replace(/[-.]/g,'');
  if(NZ? /^ZK ?[A-Z]{3}$/.test(c) : /^VH ?[A-Z]{3}$/.test(c)) c=c.replace(/^(VH|ZK) ?/,'');               // VH-ABC -> ABC
  else if(/\s/.test(t)) return t;                                      // already words: ALPHA BRAVO CHARLIE, POLAIR 31
  if(!/^[A-Z0-9]{1,8}$/.test(c) || (/^[A-Z]{5,}$/.test(c))) return t;   // RESCUE, LIFESAVER: say as typed
  return [...c].map(ch=>PHON[ch]).join(' ');
}
function csPreview(){ const v=$('cSign').value.trim(), s=sayCallsign(v); $('cSay').textContent = v && s!==v.toUpperCase().replace(/\s+/g,' ') ? 'Say: '+s : ''; }
$('cSign').addEventListener('change',()=>{ const s=sayCallsign($('cSign').value); if(s){ $('cSign').value=s; ls.set('cSign',s); } csPreview(); render(); });   // expand in the box on Enter / leaving it
$('cSign').addEventListener('input',csPreview); csPreview();
$('calls').open=ls.get('callsOpen',false);
$('calls').addEventListener('toggle',()=>ls.set('callsOpen',$('calls').open));
for(const id of ['cType','cSign']) $(id).addEventListener('input',()=>{ ls.set(id,$(id).value); render(); });
$('cRwy').addEventListener('change',()=>render());
$('callsMode').addEventListener('click',e=>{ const b=e.target.closest('.rpt'); if(!b) return; const p=VWby.get(b.dataset.c); if(p) setGo(p); });
$('cCat').value=ls.get('cCat','A'); $('cMode').value=ls.get('cMode','auto');
for(const id of ['cCat','cMode']) $(id).addEventListener('change',()=>{ ls.set(id,$(id).value); render(); });

/* ---------- simulation ---------- */
function parsePos(t){
  t=t.trim().toUpperCase();
  if(/^[A-Z][A-Z0-9 ]{1,30}$/.test(t) && !/^\d/.test(t)){ const p=findPoint(t); if(p) return [p.la,p.lo]; throw new Error(t+' is not an aerodrome, VFR waypoint, navaid or IFR waypoint.'); }
  // DMS / DM / decimal with hemisphere letters, e.g. 38 02 22S 144 28 10E, 3802.4S 14428.2E, 38°02'22"S
  const hemi=t.match(/([0-9.\s°'"’″:]+)\s*([NS])[\s,;\/]*([0-9.\s°'"’″:]+)\s*([EW])/);
  const conv=(str)=>{ const p=str.replace(/[°'"’″:]/g,' ').trim().split(/\s+/).map(Number);
    if(p.length===1){ const v=p[0]; if(v>=1000){ // DDMM.m or DDDMM.m packed
        const d=Math.floor(v/100); return d+(v-d*100)/60; } return v; }
    return p[0]+(p[1]||0)/60+(p[2]||0)/3600; };
  if(hemi){ let la=conv(hemi[1]), lo=conv(hemi[3]); if(hemi[2]==='S') la=-la; if(hemi[4]==='W') lo=-lo; return [la,lo]; }
  const n=t.match(/-?\d+(\.\d+)?/g);
  if(n&&n.length===2){ let la=+n[0], lo=+n[1]; if(la>0 && lo>100) la=-la; // forgot the minus: assume southern hemisphere
    return [la,lo]; }
  throw new Error('Could not read that position. Try "-38.04, 144.47", "38 02 22S 144 28 10E" or an ICAO code.');
}
function simApply(){
  $('simErr').hidden=true;
  let la,lo;
  try{ [la,lo]=parsePos($('simPos').value); }catch(e){ $('simErr').textContent=e.message; $('simErr').hidden=false; return false; }
  if(!(la>=-60&&la<=0&&lo>=90&&lo<=180)){ $('simErr').textContent=NZ? 'That position is outside the region this app covers.' : 'That position is outside the Australian region this app covers.'; $('simErr').hidden=false; return false; }
  const alt=parseFloat($('simAlt').value), trkM=parseFloat($('simTrk').value), gs=parseFloat($('simGs').value);
  st.pos=[la,lo]; st.acc=0; st.alt=isNaN(alt)?null:alt; st.gs=isNaN(gs)?0:gs;
  st.trk=isNaN(trkM)?null:norm(trkM+variation(la,lo));
  if(st.trk!=null && !(st.gs>5)) st.gs=Math.max(st.gs,0); // track shown via heading fallback below
  st.simHdg = st.trk; // used when GS is low
  ls.set('sim',{p:$('simPos').value,a:$('simAlt').value,t:$('simTrk').value,g:$('simGs').value});
  simStatus(); render(); simSummary(); return true;
}
function simStatus(){
  $('gpsDot').className='dot warn'; $('sAcc').textContent='SIM';
  $('sGs').textContent=st.gs!=null?Math.round(st.gs):'—';
  $('sAlt').textContent=st.alt!=null?Math.round(st.alt):'—';
}
let flyTimer=null, flyLast=0;
function flyStep(){
  const now=performance.now(), dt=(now-flyLast)/3600000; flyLast=now; // hours
  if(FP && FP.pts[FP.i] && !st.simManual){ const p=FP.dct&&GO? GO : FP.pts[FP.i], [dd,bb]=distBrg(st.pos[0],st.pos[1],p.la,p.lo); if(dd>0.05){ st.trk=bb; $('simTrk').value=fmt3(bb-variation(st.pos[0],st.pos[1])); } }
  if(st.trk==null||!st.gs) return;
  const d=st.gs*dt/60*R, b=st.trk*R, p1=st.pos[0]*R, l1=st.pos[1]*R; // d in radians of arc (NM/60 deg)
  const p2=Math.asin(Math.sin(p1)*Math.cos(d)+Math.cos(p1)*Math.sin(d)*Math.cos(b));
  const l2=l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(p1),Math.cos(d)-Math.sin(p1)*Math.sin(p2));
  st.pos=[p2/R,l2/R];
  $('simPos').value=st.pos[0].toFixed(5)+', '+st.pos[1].toFixed(5);
  render(); simSummary();
}
function setFly(on){
  clearInterval(flyTimer); flyTimer=null; $('simFly').setAttribute('aria-pressed',on);
  if(on){ if(!simApply()){ $('simFly').setAttribute('aria-pressed',false); return; }
    if((st.trk==null&&!FP)||!st.gs){ $('simErr').textContent='Set a track (or load a flight plan) and a ground speed to fly.'; $('simErr').hidden=false; $('simFly').setAttribute('aria-pressed',false); return; }
    st.simManual=false; flyLast=performance.now(); flyTimer=setInterval(flyStep,1000); }
  simSummary();
}
function setSim(on){
  st.sim=on; $('simBox').hidden=!on; $('bSim').setAttribute('aria-pressed',on); ls.set('simOn',on);
  if(on){ $('startBox').hidden=true; const s=ls.get('sim',null);
    if(s){ $('simPos').value=s.p; $('simAlt').value=s.a; $('simTrk').value=s.t; $('simGs').value=s.g; }
    if(!$('simPos').value) $('simPos').value='YMAV';
    simApply(); simFold(ls.get('simOpen',true)); }
  else { setFly(false); st.pos=null; st.trk=null; st.gs=null; st.alt=null; $('mapSec').hidden=true; fsApply();
    $('sAcc').textContent='—'; $('gpsDot').className='dot'; $('sGs').textContent='—'; $('sAlt').textContent='—';
    $('adId').textContent='----'; $('adName').textContent='Waiting for position'; st.adShown=null; facBtn(); $('stack').innerHTML=''; $('list').innerHTML='';
    if(!watching) $('startBox').hidden=false; }
}
function simFold(open){ $('simBody').hidden=!open; $('simToggle').setAttribute('aria-expanded',open); $('simBox').classList.toggle('collapsed',!open); ls.set('simOpen',open); simSummary(); }
function simSummary(){
  if(!st.pos){ $('simSum').textContent=''; return; }
  const fly=$('simFly').getAttribute('aria-pressed')==='true';
  const p=$('simPos').value.trim(), short=/^[A-Z]{4}$/i.test(p)?p.toUpperCase():st.pos[0].toFixed(3)+', '+st.pos[1].toFixed(3);
  const t=$('simTrk').value.trim();
  $('simSum').hidden=!$('simBody').hidden;
  $('simSum').textContent = $('simBody').hidden ? `${short} ${st.alt!=null?Math.round(st.alt)+'ft':'—'}${t?' '+String(Math.round(+t)%360).padStart(3,'0')+'°':''}${st.gs?' '+Math.round(st.gs)+'kt':''}${fly?' ▶':''}` : '';
}
$('simToggle').onclick=()=>simFold($('simBody').hidden);
$('bSim').onclick=()=>setSim(!st.sim);
$('simOff').onclick=()=>setSim(false);
$('simGo').onclick=()=>{ setFly(false); simApply(); };
$('simFly').onclick=()=>setFly($('simFly').getAttribute('aria-pressed')!=='true');
for(const id of ['simPos','simAlt','simTrk','simGs']) $(id).addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); simApply(); } });
// track, speed and altitude take effect as you type (a phone's number pad has no Enter key); a track typed while
// flying a plan takes over from the plan until Fly is pressed again
let simEditT=null;
for(const id of ['simAlt','simTrk','simGs']) $(id).addEventListener('input',()=>{ clearTimeout(simEditT);
  simEditT=setTimeout(()=>{ const v=$(id).value.trim(); if(v!=='' && isNaN(parseFloat(v))) return;
    if(id==='simTrk' && FP && flyTimer) st.simManual=true;
    simApply(); },350); });

/* ---------- 3D view (development): a floating window (Options → 3D view), plain WebGL, no library ----------
   Terrain: SRTM heights on a grid covering the 2D map's range (capped at 40 NM), centred where it was built and rebuilt when you
   move a quarter of the way to its edge. Surface: chart (VNC/VTC/WAC picture painted with chartsPaint), shaded relief, or
   satellite (drawSat), each draped on the terrain; relief shows where the chart/imagery has nothing. Layers (each optional):
   airspace walls between their limits (map colours), terrain clearance tint (red at or above you, amber within 500 ft, as on
   the map), flight plan at its leg altitudes, ADS-B traffic, briefing obstacles and power lines. Camera: cockpit (your position
   and altitude, looking along your heading; drag to look around, double-tap to reset), chase or orbit.
   Local frame: x east, y up, z south (metres), origin = the grid centre. */
const V3={on:false, gl:null, prog:{}, buf:{}, grid:null, tex:null, texKey:'', texN:-1, texT:0, view:{yaw:0,pitch:-4,dist:4000,drag:null}, key:'', raf:0,
  opt:Object.assign({air:true, clr:true, plan:true, traf:true, obst:true, surf:'chart', cam:'cockpit'}, ls.get('v3dOpt',{})), box:ls.get('v3dBox',null)};
const V3_FT=0.3048, V3_NM=1852, V3_G=160, V3_TEX=2048;
function v3dShow(on){ V3.on=on; ls.set('v3dOn',on); $('v3dWin').hidden=!on; $('optV3d').checked=on;
  if(on){ v3dPlace(); if(!V3.gl) v3dInit(); V3.key=''; if(!V3.raf) V3.raf=requestAnimationFrame(v3dLoop); } }
function v3dPlace(){ const w=$('v3dWin'), b=V3.box||{w:Math.min(innerWidth-16,460), h:Math.min(innerHeight*0.45,340)};
  b.w=Math.max(220,Math.min(innerWidth-8,b.w)); b.h=Math.max(160,Math.min(innerHeight-8,b.h));
  if(b.x==null){ b.x=Math.max(4,innerWidth-b.w-8); b.y=Math.max(4,innerHeight-b.h-90); }
  b.x=Math.max(0,Math.min(innerWidth-60,b.x)); b.y=Math.max(0,Math.min(innerHeight-40,b.y));
  Object.assign(w.style,{left:b.x+'px',top:b.y+'px',width:b.w+'px',height:b.h+'px'}); V3.box=b; }
function v3dSave(){ ls.set('v3dBox',V3.box); ls.set('v3dOpt',V3.opt); }
const V3C={k:'',m:new Map(),c:null};   // parsed theme colours, per theme (one canvas for the parsing)
function v3dCss(n){ const k=themeKey(); if(V3C.k!==k){ V3C.k=k; V3C.m.clear(); } let v=V3C.m.get(n); if(v) return v; v=v3dCss0(n); V3C.m.set(n,v); return v; }
function v3dCss0(n){ const c=V3C.c||(V3C.c=document.createElement('canvas').getContext('2d')); c.fillStyle=cssv(n)||'#888'; const s=c.fillStyle;   // -> [r,g,b] 0..1
  if(s[0]==='#'){ const v=parseInt(s.slice(1),16); return [(v>>16&255)/255,(v>>8&255)/255,(v&255)/255]; }
  const m=s.match(/[\d.]+/g)||[136,136,136]; return [m[0]/255,m[1]/255,m[2]/255]; }
function v3dInit(){
  const cv=$('v3dCv'), gl=cv.getContext('webgl',{antialias:true,alpha:false}); if(!gl){ $('v3dMsg').textContent='WebGL is not available on this device.'; return; }
  V3.gl=gl;
  const sh=(t,s)=>{ const o=gl.createShader(t); gl.shaderSource(o,s); gl.compileShader(o); if(!gl.getShaderParameter(o,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
  const prog=(vs,fs)=>{ const p=gl.createProgram(); gl.attachShader(p,sh(gl.VERTEX_SHADER,vs)); gl.attachShader(p,sh(gl.FRAGMENT_SHADER,fs)); gl.linkProgram(p);
    const u={}, a={}; for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){ const n=gl.getActiveUniform(p,i).name; u[n]=gl.getUniformLocation(p,n); }
    for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_ATTRIBUTES);i++){ const n=gl.getActiveAttrib(p,i).name; a[n]=gl.getAttribLocation(p,n); } return {p,u,a}; };
  // terrain: relief colour × hill shade, the draped texture over it where it has something, clearance tint, distance fog
  V3.prog.ter=prog(`attribute vec3 pos; attribute vec3 nrm; attribute vec3 col; attribute vec2 uv; attribute float hft;
    uniform mat4 mvp; uniform vec3 eye; varying vec3 vc; varying vec2 vuv; varying float vh; varying float vd; varying float vs;
    void main(){ gl_Position=mvp*vec4(pos,1.0); vc=col; vuv=uv; vh=hft; vd=distance(pos,eye); vs=0.55+0.45*max(0.0,dot(normalize(nrm),normalize(vec3(-0.5,0.8,-0.3)))); }`,
    `precision mediump float; uniform sampler2D tex; uniform float useTex; uniform float alt; uniform float clr; uniform vec3 fog; uniform float fogD;
    varying vec3 vc; varying vec2 vuv; varying float vh; varying float vd; varying float vs;
    void main(){ vec4 t=texture2D(tex,vuv); vec3 c=mix(vc*vs, t.rgb*(0.75+0.25*vs), useTex*t.a);
      if(clr>0.5&&vh>0.0){ if(vh>=alt-100.0) c=mix(c,vec3(0.86,0.12,0.1),0.55); else if(vh>=alt-500.0) c=mix(c,vec3(0.95,0.6,0.1),0.45); }
      gl_FragColor=vec4(mix(c,fog,clamp(vd/fogD,0.0,1.0)*0.7),1.0); }`);
  // lines and translucent walls: flat colour with alpha
  V3.prog.flat=prog(`attribute vec3 pos; attribute vec4 col; uniform mat4 mvp; varying vec4 vc; void main(){ gl_Position=mvp*vec4(pos,1.0); vc=col; gl_PointSize=6.0; }`,
    `precision mediump float; varying vec4 vc; void main(){ gl_FragColor=vc; }`);
  for(const k of ['tp','tn','tc','tu','th','ti','wall','line','pt']) V3.buf[k]=gl.createBuffer();
  V3.tex=gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D,V3.tex); gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,0]));
  V3.texCv=document.createElement('canvas'); V3.texCv.width=V3.texCv.height=V3_TEX;
  if(V3.ev) return; V3.ev=true;   // the listeners below once only (v3dInit runs again after a lost GPU context)
  // the phone can take the GPU memory back (a background tab, memory pressure): stop drawing, and rebuild everything when it returns
  cv.addEventListener('webglcontextlost',e=>{ e.preventDefault(); V3.lost=true; });
  cv.addEventListener('webglcontextrestored',()=>{ Object.assign(V3,{lost:false, gl:null, grid:null, texKey:'', texN:-1, key:'', skey:''}); v3dInit(); });
  // touch / mouse: drag looks around (cockpit) or orbits (chase, orbit); wheel / pinch zooms the chase and orbit distance
  const ptr=new Map();
  cv.addEventListener('pointerdown',e=>{ cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId,[e.clientX,e.clientY]); V3.view.t=Date.now(); });
  cv.addEventListener('pointermove',e=>{ if(!ptr.has(e.pointerId)) return; const [x0,y0]=ptr.get(e.pointerId);
    if(ptr.size===2){ const o=[...ptr.entries()].find(([k])=>k!==e.pointerId)[1], d0=Math.hypot(x0-o[0],y0-o[1]), d1=Math.hypot(e.clientX-o[0],e.clientY-o[1]); if(d0>0) V3.view.dist=Math.max(300,Math.min(60000,V3.view.dist*d0/d1)); }
    else { V3.view.yaw+=(e.clientX-x0)*0.3; V3.view.pitch=Math.max(-85,Math.min(60,V3.view.pitch-(e.clientY-y0)*0.25)); }
    ptr.set(e.pointerId,[e.clientX,e.clientY]); V3.view.t=Date.now(); V3.key=''; });
  const up=e=>{ ptr.delete(e.pointerId); }; cv.addEventListener('pointerup',up); cv.addEventListener('pointercancel',up);
  cv.addEventListener('wheel',e=>{ e.preventDefault(); V3.view.dist=Math.max(300,Math.min(60000,V3.view.dist*Math.exp(e.deltaY*0.001))); V3.key=''; },{passive:false});
  cv.addEventListener('dblclick',()=>{ v3dResetView(); });
}
function v3dResetView(){ Object.assign(V3.view,{yaw:0,pitch:V3.opt.cam==='cockpit'?-4:-20,dist:V3.opt.cam==='chase'?2500:6000}); V3.key=''; }
// ---- terrain grid ----
function v3dGrid(la0,lo0,Rnm){
  const G=V3_G, n=G+1, cosl=Math.cos(la0*R), half=Rnm*V3_NM, step=2*half/G;
  const pos=new Float32Array(n*n*3), col=new Float32Array(n*n*3), uv=new Float32Array(n*n*2), hft=new Float32Array(n*n), H=new Float32Array(n*n);
  for(let j=0;j<n;j++) for(let i=0;i<n;i++){ const x=-half+i*step, zs=-half+j*step, la=la0-zs/V3_NM/60, lo=lo0+x/V3_NM/(60*cosl);
    let t=terrainFt(la,lo); if(t==null) t=0; const k=j*n+i; H[k]=t; hft[k]=t;
    pos[3*k]=x; pos[3*k+1]=Math.max(0,t)*V3_FT; pos[3*k+2]=zs; uv[2*k]=i/G; uv[2*k+1]=j/G;
    if(t<=0){ col.set([0.42,0.66,0.82],3*k); } else { let q=1; while(q<TER_RB.length-1&&t>TER_RB[q][0]) q++; const [a,ca]=TER_RB[q-1], [b,cb]=TER_RB[q], f=Math.max(0,Math.min(1,(t-a)/(b-a)));
      for(let c=0;c<3;c++) col[3*k+c]=(ca[c]+(cb[c]-ca[c])*f)/255; } }
  const nrm=new Float32Array(n*n*3);
  for(let j=0;j<n;j++) for(let i=0;i<n;i++){ const k=j*n+i, hx=(H[j*n+Math.min(G,i+1)]-H[j*n+Math.max(0,i-1)])*V3_FT, hz=(H[Math.min(G,j+1)*n+i]-H[Math.max(0,j-1)*n+i])*V3_FT;
    const v=[-hx/(2*step),1,-hz/(2*step)], L=Math.hypot(...v); nrm[3*k]=v[0]/L; nrm[3*k+1]=v[1]/L; nrm[3*k+2]=v[2]/L; }
  const idx=new Uint16Array(G*G*6); /* 161x161 vertices: 16-bit indices are enough, no extension needed */ let q=0; for(let j=0;j<G;j++) for(let i=0;i<G;i++){ const a=j*n+i; idx.set([a,a+n,a+1,a+1,a+n,a+n+1],q); q+=6; }
  const gl=V3.gl; const put=(b,d,t=gl.ARRAY_BUFFER)=>{ gl.bindBuffer(t,V3.buf[b]); gl.bufferData(t,d,gl.STATIC_DRAW); };
  put('tp',pos); put('tn',nrm); put('tc',col); put('tu',uv); put('th',hft); put('ti',idx,gl.ELEMENT_ARRAY_BUFFER);
  return {la0,lo0,Rnm,cosl,half,step,n,H,cnt:idx.length,ver:TER.ver||0};
}
function v3dXZ(la,lo){ const g=V3.grid; return [(lo-g.lo0)*60*g.cosl*V3_NM, -(la-g.la0)*60*V3_NM]; }
function v3dGround(la,lo){ const g=V3.grid, [x,z]=v3dXZ(la,lo), fi=(x+g.half)/g.step, fj=(z+g.half)/g.step, i=Math.floor(fi), j=Math.floor(fj);
  if(i<0||j<0||i>=g.n-1||j>=g.n-1){ const t=terrainFt(la,lo); return Math.max(0,t||0); }
  const a=g.H[j*g.n+i], b=g.H[j*g.n+i+1], c=g.H[(j+1)*g.n+i], d=g.H[(j+1)*g.n+i+1], u=fi-i, v=fj-j;
  return Math.max(0,(a*(1-u)+b*u)*(1-v)+(c*(1-u)+d*u)*v); }
// ---- draped texture: chart picture, or satellite, north-up over the grid square ----
function v3dTexture(){
  const g=V3.grid, s=V3.opt.surf, cv=V3.texCv, x=cv.getContext('2d'); x.setTransform(1,0,0,1,0,0); x.clearRect(0,0,V3_TEX,V3_TEX);
  const inv=(u,v)=>[g.la0+(V3_TEX/2-v)/(V3_TEX/2)*g.Rnm/60, g.lo0+(u-V3_TEX/2)/(V3_TEX/2)*g.Rnm/(60*g.cosl)];
  let drew=false;
  if(s==='chart'&&CH.idx.length){ const N=Math.max(4,Math.round(g.Rnm/5)), prev=CH.use, use=new Set(); CH.use=use;   // the tiles it uses are kept, like the map's
    try{ drew=chartsPaint(x,V3_TEX,V3_TEX,inv,N,1); } finally{ CH.use=prev; } V3.keep=use; }
  else if(s==='sat'&&satVia()){ const dpr=window.devicePixelRatio||1, W=V3_TEX/dpr, sc=W/(2*g.Rnm);
    const P=(la,lo)=>[W/2+(lo-g.lo0)*60*g.cosl*sc, W/2-(la-g.la0)*60*sc], iv=(u,v)=>inv(u*dpr,v*dpr), on=SAT.on, op=SAT.op;
    SAT.on=true; SAT.op=1; x.setTransform(dpr,0,0,dpr,0,0); try{ drew=drawSat(x,W,W,P,iv,g.la0,g.cosl,sc); } finally{ SAT.on=on; SAT.op=op; x.setTransform(1,0,0,1,0,0); } }
  const gl=V3.gl; gl.bindTexture(gl.TEXTURE_2D,V3.tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,cv); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  V3.texDrew=drew; V3.texT=Date.now();
}
function v3dTexCount(){ let n=0; const M=V3.opt.surf==='sat'? SAT.img : CH.imgs; for(const v of M.values()) if(v&&(v.ok||v.width)) n++; return n; }
// ---- airspace walls, flight plan, traffic, obstacles, power lines ----
function v3dScene(altFt){
  const g=V3.grid, W=[], Lc=[], Pt=[], lab=[], o=V3.opt, half=g.half;
  const wall=(a,b,y0,y1,c,al)=>{ W.push(a[0],y0,a[1],...c,al, b[0],y0,b[1],...c,al, b[0],y1,b[1],...c,al, a[0],y0,a[1],...c,al, b[0],y1,b[1],...c,al, a[0],y1,a[1],...c,al); };
  const line=(a,b,c,al=1)=>{ Lc.push(...a,...c,al,...b,...c,al); };
  if(o.air){ const ceil=Math.max(12500,altFt+5000), C={C:v3dCss('--as-c'),A:v3dCss('--as-c'),D:v3dCss('--as-d'),CTR:v3dCss('--as-d'),E:v3dCss('--as-e'),R:v3dCss('--as-r'),P:v3dCss('--as-r'),Q:v3dCss('--as-q')};
    const rr=g.Rnm/60;
    for(const z of ASP){ if(!C[z.k]||z.bb[1]<g.la0-rr||z.bb[0]>g.la0+rr||z.bb[3]<g.lo0-rr/g.cosl||z.bb[2]>g.lo0+rr/g.cosl) continue;
      if((z.k==='R'||z.k==='Q'||z.k==='P')&&(z.lo||0)>=10000) continue;
      const ss=(z.k==='R'||z.k==='Q'||z.k==='P')? suaStatus(z.n.split(' ')[0]) : null; if(ss&&ss.s==='off') continue;
      let cx=0,cy=0; for(const q of z.p){ cx+=q[0]; cy+=q[1]; } cx/=z.p.length; cy/=z.p.length; const gnd=v3dGround(cx,cy);
      const L=z.lok==='NOTAM'? 0 : limFt(z.lo,z.lok,gnd,0), Hh=Math.min(ceil, z.hik==='NOTAM'? ceil : z.hik==='BCTA'? ceil : limFt(z.hi,z.hik,gnd,0)); if(!(Hh>L)) continue;
      const pts=clipRect(z.p.map(q=>{ const [x,zz]=v3dXZ(q[0],q[1]); return [x+half,zz+half]; }),2*half,2*half); if(pts.length<3) continue;
      const y0=L*V3_FT, y1=Hh*V3_FT, c=C[z.k], al=z.k==='E'?0.08:z.k==='R'?0.16:0.13;
      for(let i=0;i<pts.length;i++){ const a=pts[i], b=pts[(i+1)%pts.length];
        if((Math.abs(a[0]-b[0])<1&&(a[0]<1||a[0]>2*half-1))||(Math.abs(a[1]-b[1])<1&&(a[1]<1||a[1]>2*half-1))) continue;   // the cut along the grid edge: no wall
        const A=[a[0]-half,a[1]-half], B=[b[0]-half,b[1]-half]; wall(A,B,y0,y1,c,al);
        line([A[0],y1,A[1]],[B[0],y1,B[1]],c,0.8); if(L>0) line([A[0],y0,A[1]],[B[0],y0,B[1]],c,0.8); } } }
  if(o.plan&&FP&&FP.pts.length>1){ const pr=profEnsure(), c=v3dCss('--wp');
    for(let k=1;k<FP.pts.length;k++){ const a=FP.pts[k-1], b=FP.pts[k], lp=pr&&pr.legs&&pr.legs[k], al=(lp&&lp.alt!=null?lp.alt:altFt)*V3_FT;
      const A=v3dXZ(a.la,a.lo), B=v3dXZ(b.la,b.lo); line([A[0],al,A[1]],[B[0],al,B[1]],c,1); }
    FP.pts.forEach((p,k)=>{ const lp=pr&&pr.legs&&pr.legs[Math.max(1,k)], al=(lp&&lp.alt!=null?lp.alt:altFt)*V3_FT, [x,z]=v3dXZ(p.la,p.lo); if(Math.abs(x)>half*1.5||Math.abs(z)>half*1.5) return;
      line([x,v3dGround(p.la,p.lo)*V3_FT,z],[x,al,z],c,0.6); Pt.push(x,al,z,...c,1); lab.push([x,al,z,p.c||p.n,c]); }); }
  if(o.traf&&MAP.traffic){ for(const t of trTargets()){ if(t.alt==null) continue; const [x,z]=v3dXZ(t.la,t.lo); if(Math.abs(x)>half||Math.abs(z)>half) continue;
      const c=t.lvl===3?[0.9,0.1,0.1]:t.lvl===2?[0.95,0.6,0.1]:[0.1,0.55,0.95], y=t.alt*V3_FT; Pt.push(x,y,z,...c,1); line([x,v3dGround(t.la,t.lo)*V3_FT,z],[x,y,z],c,0.35);
      lab.push([x,y,z,(t.a.reg||t.a.flt||t.a.hex||'')+' '+(t.dA==null?'':(t.dA>0?'+':'')+Math.round(t.dA/100)),c]); } }
  if(o.obst){ const c=[0.85,0.15,0.1];
    for(const ob of ntObstacles()){ if(ob.ft==null) continue; const [x,z]=v3dXZ(ob.la,ob.lo); if(Math.abs(x)>half||Math.abs(z)>half) continue; line([x,v3dGround(ob.la,ob.lo)*V3_FT,z],[x,ob.ft*V3_FT,z],c,1); }
    if(PL.d){ const vb=[g.lo0-g.Rnm/60/g.cosl,g.la0-g.Rnm/60,g.lo0+g.Rnm/60/g.cosl,g.la0+g.Rnm/60], pc=[0.55,0.25,0.65];
      for(const L of PL.d.L){ if(L.bb[2]<vb[0]||L.bb[0]>vb[2]||L.bb[3]<vb[1]||L.bb[1]>vb[3]) continue; const xy=L.xy;
        for(let i=0;i<xy.length-2;i+=2){ const A=v3dXZ(xy[i+1],xy[i]), B=v3dXZ(xy[i+3],xy[i+2]); line([A[0],v3dGround(xy[i+1],xy[i])*V3_FT+30,A[1]],[B[0],v3dGround(xy[i+3],xy[i+2])*V3_FT+30,B[1]],pc,0.9); } } }
    else if(PL.on) plLoad(); }
  // aerodromes: a ground mark and the code
  for(const ad of DATA.ap){ if(ad.t==='H'&&!st.heli) continue; if(!st.all&&ad.s!=='E'&&ad.t!=='H') continue; const [x,z]=v3dXZ(ad.la,ad.lo); if(Math.abs(x)>half*0.98||Math.abs(z)>half*0.98) continue;
    const y=v3dGround(ad.la,ad.lo)*V3_FT+15; Pt.push(x,y,z,0.55,0.2,0.75,1); lab.push([x,y,z,ad.i,[0.45,0.15,0.6],1]); }
  const gl=V3.gl; gl.bindBuffer(gl.ARRAY_BUFFER,V3.buf.wall); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(W),gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER,V3.buf.line); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(Lc),gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER,V3.buf.pt); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(Pt),gl.DYNAMIC_DRAW);
  V3.nW=W.length/7; V3.nL=Lc.length/7; V3.nP=Pt.length/7; V3.lab=lab;
}
// ---- matrices (column-major) ----
function m4mul(a,b){ const o=new Float32Array(16); for(let i=0;i<4;i++) for(let j=0;j<4;j++){ let s=0; for(let k=0;k<4;k++) s+=a[k*4+j]*b[i*4+k]; o[i*4+j]=s; } return o; }
function m4persp(fov,asp,n,f){ const t=1/Math.tan(fov/2); return new Float32Array([t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]); }
function m4look(e,c,u){ let z=[e[0]-c[0],e[1]-c[1],e[2]-c[2]], L=Math.hypot(...z); z=z.map(v=>v/L);
  let x=[u[1]*z[2]-u[2]*z[1],u[2]*z[0]-u[0]*z[2],u[0]*z[1]-u[1]*z[0]]; L=Math.hypot(...x); x=x.map(v=>v/L); const y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];
  return new Float32Array([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, -(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]),-(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]),-(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]),1]); }
// ---- frame ----
// ---- route / approach preview: fly the flight plan (else your Go to) along its leg altitudes, descending over the last
// 4 NM to circuit height over the destination aerodrome (500 ft AGL helicopter, 1,000 ft aeroplane: Radio calls → category), at the chosen speed (NM per minute of preview)
function v3dPath(){
  let pts=[];
  if(FP&&FP.pts.length>=2){ const pr=profEnsure(); FP.pts.forEach((p,k)=>{ const lp=pr&&pr.legs&&pr.legs[Math.max(1,k)]; pts.push({la:p.la,lo:p.lo,ft:lp&&lp.alt!=null?lp.alt:(st.alt!=null?st.alt:1500),n:p.c||p.n}); }); }
  else if(GO&&st.pos){ const a=st.alt!=null?Math.max(st.alt,500):1500; pts=[{la:st.pos[0],lo:st.pos[1],ft:a,n:''},{la:GO.la,lo:GO.lo,ft:a,n:GO.c||GO.n||'Go to'}]; }
  else return null;
  const E=pts[pts.length-1], P_=pts[pts.length-2], ad=DATA.ap.find(a=>Math.abs(a.la-E.la)<0.01&&Math.abs(a.lo-E.lo)<0.01);
  if(ad){ const leg=distBrg(P_.la,P_.lo,E.la,E.lo)[0], cct=(ad.e||0)+($('cCat')&&$('cCat').value==='H'?500:1000), f=leg>4? 1-4/leg : 0;   // circuit height: 500 ft AGL helicopter, 1,000 ft aeroplane
    if(f>0) pts.splice(pts.length-1,0,{la:P_.la+(E.la-P_.la)*f, lo:P_.lo+(E.lo-P_.lo)*f, ft:P_.ft, n:''});
    E.ft=cct; }
  let c=0; pts.forEach((p,k)=>{ if(k) c+=distBrg(pts[k-1].la,pts[k-1].lo,p.la,p.lo)[0]; p.c=c; });
  return {pts, L:c}; }
function v3dPose(){ const v=V3.pv, s=Math.min(v.L, v.s0+(performance.now()-v.t0)/60000*v.spd), P_=v.pts;
  if(s>=v.L&&!v.end) v.end=performance.now(); if(v.end&&performance.now()-v.end>2500){ v3dPreview(false); }
  let k=1; while(k<P_.length-1&&P_[k].c<s) k++;
  const a=P_[k-1], b=P_[k], f=b.c>a.c? Math.max(0,Math.min(1,(s-a.c)/(b.c-a.c))) : 1;
  let hdg=distBrg(a.la,a.lo,b.la,b.lo)[1];
  if(k<P_.length-1&&b.c-s<0.4){ const h2=distBrg(b.la,b.lo,P_[k+1].la,P_[k+1].lo)[1], d=((h2-hdg+540)%360)-180; hdg+=d*(1-(b.c-s)/0.4)/2; }   // ease into the turn
  const nx=P_.slice(k).find(p=>p.n);
  return {la:a.la+(b.la-a.la)*f, lo:a.lo+(b.lo-a.lo)*f, ft:a.ft+(b.ft-a.ft)*f, hdg, s, next:nx&&nx.n}; }
function v3dPreview(on){ const b=$('v3dPlay');
  if(on){ const p=v3dPath(); if(!p){ $('v3dMsg').textContent='Preview: load a flight plan or set a Go to first.'; return; }
    V3.pv={...p, s0:0, t0:performance.now(), spd:+($('v3dSpd').value||20)}; if(V3.opt.cam==='orbit'){ V3.opt.cam='chase'; $('v3dCam').value='chase'; } v3dResetView(); }
  else V3.pv=null;
  b.textContent= V3.pv? '■' : '▶'; b.setAttribute('aria-pressed',!!V3.pv); V3.key=''; }
function v3dLoop(){ V3.raf=0; if(!V3.on) return; try{ v3dFrame(); }catch(e){ $('v3dMsg').textContent='3D: '+e.message; } V3.raf=requestAnimationFrame(v3dLoop); }
function v3dFrame(){
  const gl=V3.gl; if(!gl||V3.lost||!st.pos) return; const cv=$('v3dCv'), r=cv.getBoundingClientRect(), dpr=Math.min(2,window.devicePixelRatio||1);
  const Wd=Math.round(r.width*dpr), Hd=Math.round(r.height*dpr); if(!Wd||!Hd) return;
  const pose=V3.pv? v3dPose() : null;   // preview: a point flying the route instead of you
  const Rnm=Math.max(3,Math.min(40,MAP.range)), h=heading(), [la,lo]=pose? [pose.la,pose.lo] : st.pos, hdg=pose? pose.hdg : h?h.deg:(st.trk||0), altFt=pose? pose.ft : st.alt!=null? st.alt : null;
  // grid: rebuild after moving a quarter of the way out, a new range, or new terrain tiles (at most every 2 s for tiles)
  const g=V3.grid; let rebuilt=false;
  if(!g||g.Rnm!==Rnm||Math.abs(la-g.la0)*60>Rnm/4||Math.abs(lo-g.lo0)*60*g.cosl>Rnm/4||((TER.ver||0)!==g.ver&&Date.now()-(g.t||0)>2000)){
    terPrefetch(la,lo); V3.grid=v3dGrid(la,lo,Rnm); V3.grid.t=Date.now(); rebuilt=true; V3.texN=-1; }
  const tn=v3dTexCount(), surfKey=V3.opt.surf+'|'+CH.idx.map(s=>s.dir).join(',')+'|'+SAT.src;
  if(V3.opt.surf!=='relief'&&(rebuilt||V3.texKey!==surfKey||(tn!==V3.texN&&Date.now()-V3.texT>700))){ V3.texKey=surfKey; V3.texN=tn; v3dTexture(); V3.key=''; }
  const gAlt=v3dGround(la,lo), myFt=altFt!=null? Math.max(altFt,gAlt+30) : gAlt+500;
  const key=[Wd,Hd,la.toFixed(5),lo.toFixed(5),Math.round(myFt),Math.round(hdg),V3.grid.t,V3.texT,TR.t,FP&&FP.rev,JSON.stringify(V3.opt),themeKey(),V3.view.yaw,V3.view.pitch,V3.view.dist].join('|');
  if(key===V3.key) return; V3.key=key;
  if(cv.width!==Wd||cv.height!==Hd){ cv.width=Wd; cv.height=Hd; }
  // the scene (airspace walls, plan, traffic, obstacles, labels) only when what it shows changes, not on every camera move
  const {cam:_c, surf:_s, ...lay}=V3.opt, skey=[V3.grid.t,Math.round((altFt!=null?altFt:myFt)/100),JSON.stringify(lay),FP&&FP.rev,FP&&FP.pts.length,MAP.traffic&&TR.t,themeKey(),!!PL.d,typeof NTN!=='undefined'&&NTN&&NTN.t].join('|');
  if(skey!==V3.skey){ V3.skey=skey; v3dScene(altFt!=null?altFt:myFt); }
  // camera
  const [ox,oz]=v3dXZ(la,lo), oy=myFt*V3_FT, cam=V3.opt.cam, v=V3.view;
  const dir=(yawDeg,pitchDeg)=>{ const y=yawDeg*R, p=pitchDeg*R; return [Math.sin(y)*Math.cos(p), Math.sin(p), -Math.cos(y)*Math.cos(p)]; };
  let eye, at;
  if(cam==='cockpit'){ eye=[ox,oy,oz]; const d=dir(hdg+v.yaw,v.pitch); at=[ox+d[0]*1000,oy+d[1]*1000,oz+d[2]*1000]; }
  else { const yaw=(cam==='chase'?hdg:0)+v.yaw, pitch=Math.min(-3,v.pitch), d=dir(yaw,pitch); eye=[ox-d[0]*v.dist,oy-d[1]*v.dist,oz-d[2]*v.dist]; at=[ox,oy,oz];
    const ge=v3dGround(V3.grid.la0-eye[2]/V3_NM/60,V3.grid.lo0+eye[0]/V3_NM/60/V3.grid.cosl)*V3_FT+50; if(eye[1]<ge) eye[1]=ge; }
  const far=V3.grid.half*3, P=m4persp((cam==='cockpit'?60:55)*R,Wd/Hd,cam==='cockpit'?5:20,far), M=m4mul(P,m4look(eye,at,[0,1,0])); V3.M=M; V3.eye=eye;
  const dark=CSSV.mq&&CSSV.mq.matches&&document.documentElement.getAttribute('data-theme')!=='light'||/dark|night/.test(document.documentElement.getAttribute('data-theme')||'');
  const sky=dark?[0.07,0.11,0.16]:[0.72,0.84,0.95];
  gl.viewport(0,0,Wd,Hd); gl.clearColor(...sky,1); gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  // terrain
  const T=V3.prog.ter; gl.useProgram(T.p);
  const attr=(p,name,b,size)=>{ gl.bindBuffer(gl.ARRAY_BUFFER,V3.buf[b]); gl.enableVertexAttribArray(p.a[name]); gl.vertexAttribPointer(p.a[name],size,gl.FLOAT,false,0,0); };
  attr(T,'pos','tp',3); attr(T,'nrm','tn',3); attr(T,'col','tc',3); attr(T,'uv','tu',2); attr(T,'hft','th',1);
  gl.uniformMatrix4fv(T.u.mvp,false,M); gl.uniform3fv(T.u.eye,eye); gl.uniform1f(T.u.useTex,V3.opt.surf!=='relief'&&V3.texDrew?1:0);
  gl.uniform1f(T.u.alt,altFt!=null?altFt:-1e9); gl.uniform1f(T.u.clr,V3.opt.clr&&altFt!=null?1:0); gl.uniform3fv(T.u.fog,sky); gl.uniform1f(T.u.fogD,far*0.8);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,V3.tex); gl.uniform1i(T.u.tex,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,V3.buf.ti); gl.drawElements(gl.TRIANGLES,V3.grid.cnt,gl.UNSIGNED_SHORT,0);
  for(const k of ['nrm','col','uv','hft']) gl.disableVertexAttribArray(T.a[k]);
  // lines, points, then translucent walls (no depth write, both sides)
  const F=V3.prog.flat; gl.useProgram(F.p); gl.uniformMatrix4fv(F.u.mvp,false,M);
  const fl=(b,mode,n)=>{ if(!n) return; gl.bindBuffer(gl.ARRAY_BUFFER,V3.buf[b]); gl.enableVertexAttribArray(F.a.pos); gl.vertexAttribPointer(F.a.pos,3,gl.FLOAT,false,28,0);
    gl.enableVertexAttribArray(F.a.col); gl.vertexAttribPointer(F.a.col,4,gl.FLOAT,false,28,12); gl.drawArrays(mode,0,n); };
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
  fl('line',gl.LINES,V3.nL); fl('pt',gl.POINTS,V3.nP);
  gl.depthMask(false); fl('wall',gl.TRIANGLES,V3.nW); gl.depthMask(true); gl.disable(gl.BLEND); gl.disableVertexAttribArray(F.a.col);
  // labels and the ownship marker on a 2D canvas over the GL one
  const lc=$('v3dLab'); if(lc.width!==Wd||lc.height!==Hd){ lc.width=Wd; lc.height=Hd; } const c=lc.getContext('2d'); c.setTransform(1,0,0,1,0,0); c.clearRect(0,0,Wd,Hd); c.setTransform(dpr,0,0,dpr,0,0);
  const proj=(x,y,z)=>{ const w=M[3]*x+M[7]*y+M[11]*z+M[15]; if(w<=1) return null; return [((M[0]*x+M[4]*y+M[8]*z+M[12])/w+1)/2*r.width, (1-(M[1]*x+M[5]*y+M[9]*z+M[13])/w)/2*r.height, w]; };
  c.font='600 11px "IBM Plex Mono", monospace'; c.textAlign='center'; c.lineWidth=3; const used=[];
  for(const [x,y,z,t,col,small] of V3.lab.sort((a,b)=>(a[5]?1:0)-(b[5]?1:0))){ const p=proj(x,y,z); if(!p||p[0]<-20||p[1]<-10||p[0]>r.width+20||p[1]>r.height+10) continue;
    if(small&&p[2]>V3.grid.half*1.2) continue; if(used.some(q=>Math.abs(q[0]-p[0])<36&&Math.abs(q[1]-p[1])<12)) continue; used.push(p);
    c.strokeStyle=dark?'rgba(0,0,0,.8)':'rgba(255,255,255,.9)'; c.fillStyle=`rgb(${col.map(v=>Math.round(v*255)).join(',')})`; c.strokeText(t,p[0],p[1]-6); c.fillText(t,p[0],p[1]-6); }
  if(cam!=='cockpit'){ const p=proj(ox,oy,oz); if(p){ c.save(); c.translate(p[0],p[1]); c.fillStyle=cssv('--freq'); c.strokeStyle=dark?'#000':'#fff'; c.lineWidth=1.5;
    c.beginPath(); c.moveTo(0,-9); c.lineTo(6,6); c.lineTo(0,3); c.lineTo(-6,6); c.closePath(); c.stroke(); c.fill(); c.restore(); } }
  else { c.strokeStyle=dark?'rgba(255,255,255,.55)':'rgba(0,0,0,.45)'; c.lineWidth=1.5; const cx=r.width/2, cy=r.height/2; c.beginPath(); c.moveTo(cx-18,cy); c.lineTo(cx-6,cy); c.moveTo(cx+6,cy); c.lineTo(cx+18,cy); c.moveTo(cx,cy-4); c.lineTo(cx,cy+4); c.stroke(); }
  c.textAlign='left'; c.font='600 10px "IBM Plex Mono", monospace'; c.fillStyle=dark?'#cfe':'#123';
  if(pose){ c.fillStyle=cssv('--wp'); c.font='700 11px "IBM Plex Mono", monospace'; c.fillText(`PREVIEW ${pose.s.toFixed(1)}/${V3.pv.L.toFixed(1)} NM${pose.next?' · next '+pose.next:''}`,6,16); c.font='600 10px "IBM Plex Mono", monospace'; c.fillStyle=dark?'#cfe':'#123'; }
  c.fillText(`${cam} · ${altFt!=null?Math.round(altFt)+' ft':'alt ?'} · hdg ${String(Math.round(((hdg+v.yaw*(cam==='cockpit'?1:0))%360+360)%360)).padStart(3,'0')}°T · ${Rnm} NM`,6,r.height-6);
  $('v3dMsg').textContent= V3.opt.surf==='sat'&&!satVia()? 'Satellite needs the proxy or a key (Options).' : V3.opt.surf==='chart'&&!CH.idx.length? 'No charts ticked (Options).' : '';
}
// window: drag by the title bar, resize by the corner; option buttons
(()=>{ const w=$('v3dWin'), hd=w.querySelector('.v3h'), rz=w.querySelector('.v3rz'); let d=null;
  const start=(e,mode)=>{ if(e.target.closest('button,select')) return; e.preventDefault(); d={mode,x:e.clientX,y:e.clientY,b:{...V3.box}}; (mode==='m'?hd:rz).setPointerCapture(e.pointerId); };
  const move=e=>{ if(!d) return; const dx=e.clientX-d.x, dy=e.clientY-d.y; if(d.mode==='m'){ V3.box.x=d.b.x+dx; V3.box.y=d.b.y+dy; } else { V3.box.w=d.b.w+dx; V3.box.h=d.b.h+dy; } v3dPlace(); V3.key=''; };
  const end=()=>{ if(d){ d=null; v3dSave(); } };
  hd.addEventListener('pointerdown',e=>start(e,'m')); rz.addEventListener('pointerdown',e=>start(e,'r'));
  for(const el of [hd,rz]){ el.addEventListener('pointermove',move); el.addEventListener('pointerup',end); el.addEventListener('pointercancel',end); }
  const sync=()=>{ for(const b of w.querySelectorAll('[data-v3]')){ const k=b.dataset.v3; b.setAttribute('aria-pressed',!!V3.opt[k]); }
    w.querySelector('#v3dSurf').value=V3.opt.surf; w.querySelector('#v3dCam').value=V3.opt.cam; V3.key=''; };
  w.addEventListener('click',e=>{ const b=e.target.closest('[data-v3]'); if(b){ const k=b.dataset.v3; V3.opt[k]=!V3.opt[k]; if(k==='obst'&&V3.opt.obst) plLoad(); v3dSave(); sync(); }
    if(e.target.closest('#v3dX')){ v3dPreview(false); v3dShow(false); } if(e.target.closest('#v3dReset')) v3dResetView(); if(e.target.closest('#v3dPlay')) v3dPreview(!V3.pv); });
  w.querySelector('#v3dSpd').addEventListener('change',e=>{ if(V3.pv){ const p=v3dPose(); V3.pv.s0=p.s; V3.pv.t0=performance.now(); V3.pv.spd=+e.target.value; } });
  w.querySelector('#v3dSurf').addEventListener('change',e=>{ V3.opt.surf=e.target.value; V3.texKey=''; v3dSave(); sync(); });
  w.querySelector('#v3dCam').addEventListener('change',e=>{ V3.opt.cam=e.target.value; v3dResetView(); v3dSave(); sync(); });
  sync(); $('optV3d').addEventListener('change',()=>v3dShow($('optV3d').checked));
  addEventListener('resize',()=>{ if(V3.on){ v3dPlace(); V3.key=''; } });
  if(ls.get('v3dOn',false)) setTimeout(()=>v3dShow(true),500);
})();

/* ---------- Google Drive: flight tracks (GPX), the logbook (CSV) and a settings backup, in a "Radio Calls NZ" folder ----------
   Scope drive.file: the app sees only the files it made. Sign-in is Google's own pop-up (Google Identity Services, code
   flow); the code is swapped for tokens by the proxy (POST /gauth), which holds the client secret. The refresh token is kept
   on this device encrypted (AES-GCM, non-extractable key in IndexedDB, as the NAIPS login), and swapped for a 1-hour access
   token when needed, so saving after a flight needs no tap. Uploads: each finished flight's GPX once, then Logbook.csv and
   "Settings backup.json" rewritten (same file ids, kept in rcnz_gdIds). Automatic: a few minutes after the last fix of a
   flight (35 min without fixes = the flight is over), when online; retried on the next check if it fails. */
const GD={tok:null, exp:0, busy:false, err:'', msg:'', client:null, gis:null, cid:null, last:ls.get('gdLast',0), ids:ls.get('gdIds',{}),
  done:new Set(ls.get('gdDone',[])), auto:ls.get('gdAuto',true)};
const GD_SCOPE='https://www.googleapis.com/auth/drive.file', GD_DIR='Radio Calls NZ', GD_API='https://www.googleapis.com';
const GD_SKIP=new Set(['rcnz_naipsCred','rcnz_gdCred','rcnz_gdIds','rcnz_gdDone','rcnz_gdLast','rcnz_gdHw','rcnz_gdLbIn','rcnz_gdBkSeen','rcnz_gdBkHold','rcnz_gdAfter','rcnz_satKey','rcnz_v3dBox','rcnz_clTick']);   // never in the backup
async function gdKey(create){ const db=await nbIdb(), st=m=>db.transaction('k',m).objectStore('k');
  let key=await new Promise((res,rej)=>{ const q=st('readonly').get('gdrive'); q.onsuccess=()=>res(q.result); q.onerror=()=>rej(q.error); });
  if(!key&&create){ key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    await new Promise((res,rej)=>{ const q=st('readwrite').put(key,'gdrive'); q.onsuccess=res; q.onerror=()=>rej(q.error); }); }
  return key||null; }
async function gdRtSave(rt,who){ const key=await gdKey(true), iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(rt)); ls.set('gdCred',{iv:nbB64(iv),ct:nbB64(ct),who:who||'',t:Date.now()}); }
async function gdRtGet(){ const c=ls.get('gdCred',null); if(!c) return null; try{ const key=await gdKey(false); if(!key) return null;
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:nbUnB64(c.iv)},key,nbUnB64(c.ct))); }catch(e){ return null; } }
const gdOn=()=>!!ls.get('gdCred',null);
async function gdProxy(body){ const u=ntUrl(); if(!u) throw new Error('set the proxy (Traffic) first');
  const r=await fetch(u+'/gauth',body? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {});
  const j=await r.json().catch(()=>({error:'proxy HTTP '+r.status})); if(!r.ok||j.error){ const e=new Error(j.error||('proxy HTTP '+r.status)); e.reauth=!!j.reauth; throw e; } return j; }
// load Google's sign-in script and the client ID ahead of the tap (the pop-up must open straight from the tap)
function gdPrep(){ if(GD.gis||!ntUrl()) return GD.gis;
  GD.gis=Promise.all([ gdProxy().then(j=>{ GD.cid=j.client_id; }),
    window.google&&google.accounts? Promise.resolve() : new Promise((res,rej)=>{ const s=document.createElement('script'); s.src='https://accounts.google.com/gsi/client'; s.async=true; s.onload=res; s.onerror=()=>rej(new Error("couldn't load Google sign-in (offline?)")); document.head.appendChild(s); }) ])
    .then(()=>{ GD.client=google.accounts.oauth2.initCodeClient({client_id:GD.cid, scope:GD_SCOPE, ux_mode:'popup', select_account:true,
      callback:r=>{ if(r.error){ GD.err='Google sign-in: '+(r.error_description||r.error); gdUI(); return; } gdSignedIn(r.code); },
      error_callback:e=>{ GD.err=e&&e.type==='popup_closed'? '' : 'Google sign-in: '+((e&&e.message)||(e&&e.type)||'failed'); gdUI(); } }); })
    .catch(e=>{ GD.gis=null; GD.err=e.message; gdUI(); });
  return GD.gis; }
function gdConnect(){ GD.err='';
  if(GD.client){ GD.client.requestCode(); return; }   // straight from the tap: the pop-up isn't blocked
  GD.msg='Getting Google sign-in ready… tap Connect again.'; gdUI(); gdPrep()?.then(()=>{ GD.msg=GD.client?'Ready: tap Connect Google Drive.':''; gdUI(); }); }
async function gdSignedIn(code){ GD.msg='Signing in…'; gdUI();
  try{ const j=await gdProxy({code}); if(!j.refresh_token) throw new Error("Google sent no refresh token: remove the app's access at myaccount.google.com/permissions and connect again");
    GD.tok=j.access_token; GD.exp=Date.now()+(j.expires_in||3600)*1000; let who='';
    try{ const a=await (await fetch(GD_API+'/drive/v3/about?fields=user(emailAddress)',{headers:{Authorization:'Bearer '+GD.tok}})).json(); who=a.user&&a.user.emailAddress||''; }catch(e){}
    await gdRtSave(j.refresh_token,who); GD.msg=''; gdUI(); gdFirst(); }
  catch(e){ GD.msg=''; GD.err=e.message; gdUI(); } }
// first connect on this phone: if Drive already has a settings backup (another phone, an earlier install), offer it
// BEFORE anything is written; declined, the Drive copy is left alone (gdBkHold) until Save now on this phone
async function gdFirst(){
  try{ await gdDir(); const id=GD.ids['Settings backup.json'];
    if(id&&!ls.get('gdBkSeen',false)){ const o=await (await gdFetch(GD_API+'/drive/v3/files/'+id+'?alt=media')).json(); ls.set('gdBkSeen',true);
      if(o&&o.app==='Radio Calls NZ'&&o.keys){
        if(confirm(`Google Drive has settings saved ${new Date(o.t).toLocaleString('en-AU',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})} (another phone or an earlier install): aircraft, weight and balance, saved plans, call wording and options.\n\nOK: use them on this phone (it reloads).\nCancel: keep this phone's settings. The copy in Drive is left as it is until you tap Save now here.`)){
          cfgWrite(o); ls.set('gdAfter',true); location.reload(); return; }   // the save on connecting runs straight after the reload (gdAfter)
        ls.set('gdBkHold',true); } }
    ls.set('gdBkSeen',true); }
  catch(e){ GD.err=e.message; gdUI(); }
  gdSync('connect'); }
async function gdDisconnect(){ const rt=await gdRtGet();
  if(rt) try{ await gdProxy({revoke:rt}); }catch(e){}   // also take back Google's grant (through the proxy: the browser may not reach Google's revoke)
  ls.set('gdCred',null); ls.set('gdLbIn',false); ls.set('gdBkSeen',false); ls.set('gdBkHold',false); GD.dirOk=false; GD.tok=null; GD.exp=0; GD.err=''; try{ const db=await nbIdb(); db.transaction('k','readwrite').objectStore('k').delete('gdrive'); }catch(e){} gdUI(); }
async function gdToken(){ if(GD.tok&&Date.now()<GD.exp-60e3) return GD.tok; const rt=await gdRtGet(); if(!rt) throw new Error('not connected');
  try{ const j=await gdProxy({refresh_token:rt}); GD.tok=j.access_token; GD.exp=Date.now()+(j.expires_in||3600)*1000; return GD.tok; }
  catch(e){ if(e.reauth){ ls.set('gdCred',null); throw new Error('Google access was withdrawn or expired: connect again'); } throw e; } }
async function gdFetch(url,opt={},again){ const t=await gdToken(), r=await fetch(url,{...opt,headers:{...(opt.headers||{}),Authorization:'Bearer '+t}});
  if(r.status===401&&!again){ GD.tok=null; GD.exp=0; return gdFetch(url,opt,true); }   // token refused before its time (access withdrawn?): a fresh one, once; gdToken clears the sign-in if Google says so
  if(!r.ok){ const j=await r.json().catch(()=>({})); const e=new Error('Drive: '+((j.error&&j.error.message)||r.status)); e.status=r.status; throw e; } return r; }
// The app's Drive folder. Drive's drive.file scope shows the app every file it made, from any device, so the folder is looked
// up by name (once a session) rather than remembered per device: two phones share one folder. If there are several
// (versions before 8 Nov 2026 made one per device) the oldest is kept and the others are merged into it (gdMergeDirs).
const GD_FOLDER='application/vnd.google-apps.folder';
async function gdList(q,fields='files(id,name,modifiedTime)'){ const out=[]; let tok='';
  do{ const j=await (await gdFetch(GD_API+'/drive/v3/files?q='+encodeURIComponent(q)+'&orderBy=createdTime&pageSize=1000&fields=nextPageToken,'+fields+(tok?'&pageToken='+tok:''))).json();
    out.push(...(j.files||[])); tok=j.nextPageToken||''; }while(tok);
  return out; }
async function gdDir(){
  if(GD.ids.__dir&&GD.dirOk) return GD.ids.__dir;
  const F=await gdList(`name='${GD_DIR}' and mimeType='${GD_FOLDER}' and trashed=false`,'files(id,createdTime)');
  let id;
  if(F.length){ id=F[0].id; if(F.length>1) await gdMergeDirs(id,F.slice(1).map(f=>f.id)); }
  else id=(await (await gdFetch(GD_API+'/drive/v3/files?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:GD_DIR,mimeType:GD_FOLDER})})).json()).id;
  await gdLearn(id); GD.dirOk=true; return id; }
// what's already in the folder: file ids by name (so files are updated, not duplicated) and flights already saved (by GPX name)
async function gdLearn(dir){ const ids={__dir:dir};
  for(const f of await gdList(`'${dir}' in parents and trashed=false`)) if(!ids[f.name]) ids[f.name]=f.id;
  if(GD.ids.__dir!==dir){ GD.done=new Set(); ls.set('gdDone',[]); ls.set('gdHw',0); }   // another folder than this device knew: check every flight again (by name below)
  GD.ids=ids; ls.set('gdIds',GD.ids); }
const gdMove=(id,to,from)=>gdFetch(GD_API+`/drive/v3/files/${id}?addParents=${to}&removeParents=${from}&fields=id`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{}'});
const gdTrash=id=>gdFetch(GD_API+`/drive/v3/files/${id}?fields=id`,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});
// fold duplicate folders into the kept one: their logbook rows are taken in (the merged Logbook.csv is written at the end of
// the sync), the newer settings backup is kept, flights not in the kept folder are moved there, duplicates go to the bin
// (Drive's Trash: recoverable for 30 days), then the empty folder too
async function gdMergeDirs(keep,others){
  const main={}; for(const f of await gdList(`'${keep}' in parents and trashed=false`)) if(!main[f.name]) main[f.name]=f;
  for(const o of others){ for(const f of await gdList(`'${o}' in parents and trashed=false`)){
      if(f.name==='Logbook.csv'){ try{ const r=await gdFetch(GD_API+'/drive/v3/files/'+f.id+'?alt=media'); if(logbookFromCsv(await r.text())) GD.lbIn=true; }catch(e){} await gdTrash(f.id); continue; }
      const m=main[f.name];
      if(m&&f.name==='Settings backup.json'&&Date.parse(f.modifiedTime||0)>Date.parse(m.modifiedTime||0)){ await gdTrash(m.id); await gdMove(f.id,keep,o); main[f.name]=f; continue; }
      if(m){ await gdTrash(f.id); continue; }   // the same file is in the kept folder
      await gdMove(f.id,keep,o); main[f.name]=f; }
    await gdTrash(o); }
  GD.merged=(GD.merged||0)+others.length; }
async function gdPut(name,text,mime){ const dir=await gdDir(), id=GD.ids[name];
  if(id){ try{ await gdFetch(GD_API+'/upload/drive/v3/files/'+id+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':mime},body:text}); return id; }catch(e){ if(e.status!==404) throw e; } }
  const b='rcau'+Math.random().toString(36).slice(2), body=`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name,parents:[dir],mimeType:mime})}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n${text}\r\n--${b}--`;
  const j=await (await gdFetch(GD_API+'/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+b},body})).json();
  GD.ids[name]=j.id; ls.set('gdIds',GD.ids); return j.id; }
function gdBackup(){ const o={app:'Radio Calls NZ', t:new Date().toISOString(), build:APP_BUILT, keys:{}};
  for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k.startsWith('rcnz_')&&!GD_SKIP.has(k)) o.keys[k]=localStorage.getItem(k); }
  return JSON.stringify(o); }
const gdName=t=>{ const d=new Date(t), p=n=>String(n).padStart(2,'0'); return `Flight ${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}${p(d.getMinutes())}.gpx`; };
async function gdSync(why){ if(GD.busy||!gdOn()||!navigator.onLine||!LOGDB.db) return; GD.busy=true; GD.err=''; GD.msg='Saving to Drive…'; gdUI(); let n=0, lbIn=false;
  try{ const over=Date.now()-35*60e3, hw=ls.get('gdHw',0), due=why!=='auto'||Date.now()-GD.last>24*3600e3;
    // automatic checks read only the log after the newest flight already saved (the full 90 days only when there's something to save)
    let {L}=await logFlights(why==='auto'&&hw? hw+1 : 0);
    if(why==='auto'&&!due&&!L.some(f=>!GD.done.has(String(f.t0))&&f.t1<=over)){ GD.busy=false; GD.msg=''; gdUI(); return; }
    const full=await logFlights(), legs=full.legs; if(!(why==='auto'&&hw)) L=full.L;
    await gdDir();   // finds the folder (and merges duplicates) once a session, learns what's in it
    for(const f of L){ const k=String(f.t0); if(GD.done.has(k)||f.t1>over) continue;   // a flight still going (or just ended) waits
      if(GD.ids[gdName(f.t0)]){ GD.done.add(k); ls.set('gdDone',[...GD.done].slice(-500)); continue; }   // already in the folder (this phone before a reinstall, or a merge)
      const tr=await trLogRead(f.t0-60e3,f.t1+60e3), tx=await txLogRead(f.t0-60e3,f.t1+60e3), title=new Date(f.t0).toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
      await gdPut(gdName(f.t0),fpLogGpx(f.rows,title,tr,tx),'application/gpx+xml'); GD.done.add(k); ls.set('gdDone',[...GD.done].slice(-500)); n++;
      if(f.t1>ls.get('gdHw',0)) ls.set('gdHw',f.t1); }
    // the Logbook.csv in Drive may have legs from another phone: take them in before writing it back, every time
    if(GD.lbIn){ lbIn=true; GD.lbIn=false; }
    if(GD.ids['Logbook.csv']&&(n||why!=='auto')){ const r=await gdFetch(GD_API+'/drive/v3/files/'+GD.ids['Logbook.csv']+'?alt=media').catch(e=>{ if(e.status===404) return null; throw e; }); if(r&&logbookFromCsv(await r.text())) lbIn=true; }
    else if(GD.ids['Logbook.csv']&&!ls.get('gdLbIn',false)){ const r=await gdFetch(GD_API+'/drive/v3/files/'+GD.ids['Logbook.csv']+'?alt=media').catch(e=>{ if(e.status===404) return null; throw e; }); if(r&&logbookFromCsv(await r.text())) lbIn=true; ls.set('gdLbIn',true); }
    if(n||lbIn||why!=='auto') await gdPut('Logbook.csv',logCsv(logbookLegs()),'text/csv');   // every leg ever logged, not just the 90-day fix log
    if(n||why!=='auto'||Date.now()-GD.last>24*3600e3){
      const bid=GD.ids['Settings backup.json'];   // saved plans from the other phones first (union; deletions win over older copies)
      if(bid){ try{ const o=await (await gdFetch(GD_API+'/drive/v3/files/'+bid+'?alt=media')).json(); const K=o&&o.keys||{}, J=v=>{ try{ return JSON.parse(v); }catch(e){ return null; } };
        if(fplMerge(J(K.rcnz_plans),J(K.rcnz_plansDel))&&$('plDlg').open) fplRender();
        { const m=listMerge(WPTS,'wptsDel',[].concat(J(K.rcnz_wpts)||[]).filter(wpValid),J(K.rcnz_wptsDel)); if(m){ WPTS=m; wpStore(); if($('wpDlg').open) wpRender(); } }   // your waypoints and checklists too
        { const m=listMerge(CL,'clDel',[].concat(J(K.rcnz_cl)||[]).filter(clValid),J(K.rcnz_clDel)); if(m){ const at=new Map(CL.map((c,k)=>[c.id,k])); CL=m.sort((a,b)=>(at.has(a.id)?at.get(a.id):1e9)-(at.has(b.id)?at.get(b.id):1e9)||(a.t||0)-(b.t||0)); clStore(); if($('clDlg').open&&CLV.v==='list') clRender(); } }
        }catch(e){ if(e.status!==404) throw e; } }
      if(!ls.get('gdBkHold',false)||why==='now'){ await gdPut('Settings backup.json',gdBackup(),'application/json'); ls.set('gdBkHold',false); } }
    if(n||why!=='auto'||Date.now()-GD.last>24*3600e3){ GD.last=Date.now(); ls.set('gdLast',GD.last); }
    GD.msg= (GD.merged?`Merged ${GD.merged} duplicate folder${GD.merged>1?'s':''} into one. `:'')+(n? `Saved ${n} flight${n>1?'s':''} to Drive.` : why==='auto'? '' : 'Drive is up to date.'); GD.merged=0; }
  catch(e){ GD.msg=''; GD.err=e.message; }
  GD.busy=false; gdUI(); }
async function gdRestore(){ if(!gdOn()) return; GD.err=''; GD.msg='Looking for the backup…'; gdUI();
  try{ let id=GD.ids['Settings backup.json'];
    if(!id){ const q=encodeURIComponent(`name='Settings backup.json' and trashed=false`), j=await (await gdFetch(GD_API+'/drive/v3/files?q='+q+'&orderBy=modifiedTime desc&fields=files(id,modifiedTime)')).json(); id=j.files&&j.files[0]&&j.files[0].id; }
    if(!id) throw new Error('no backup in Drive yet');
    const o=await (await gdFetch(GD_API+'/drive/v3/files/'+id+'?alt=media')).json(); if(!o||o.app!=='Radio Calls NZ'||!o.keys) throw new Error("that isn't a Radio Calls NZ backup");
    GD.msg=''; gdUI(); cfgApply(o); }
  catch(e){ GD.msg=''; GD.err=e.message; gdUI(); } }
function gdUI(){ const el=$('gdBox'); if(!el) return; const c=ls.get('gdCred',null), dl=ls.get('gdIds',{}), on=!!c;
  $('gdConnect').hidden=on; $('gdNow').hidden=!on; $('gdRestore').hidden=!on; $('gdOff').hidden=!on; $('gdAuto').disabled=!on; $('gdAuto').checked=GD.auto;
  $('gdNow').disabled=GD.busy;
  $('gdStat').innerHTML= !ntUrl()? 'Needs the proxy (set under Traffic).'
    : (on? `Connected${c.who?' as <b>'+esc(c.who)+'</b>':''} · folder <b>${GD_DIR}</b>${ls.get('gdBkHold',false)?' · <span class="w">the settings backup in Drive is from another phone: Save now replaces it with this phone\'s (saved plans are combined)</span>':''}${GD.last?' · last saved '+new Date(GD.last).toLocaleString('en-AU',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}):''}${GD.done.size?` · ${GD.done.size} flight${GD.done.size>1?'s':''} saved`:''}` : 'Not connected.')
    + (GD.msg? '<br>'+esc(GD.msg) : '') + (GD.err? `<br><span class="w">${esc(GD.err)}</span>` : ''); }
// ---- settings file: the same JSON as the Drive backup, exported as a download, imported from a file ----
function cfgApply(o){   // o: a parsed backup {app, t, keys}; asks, writes the rcnz_ keys (never the skipped secrets), reloads. false if declined
  if(!confirm(`Restore the settings saved ${new Date(o.t).toLocaleString('en-AU')}? Your current settings (aircraft, W&B, plans, call wording, options) are replaced; logs and charts stay.`)) return false;
  cfgWrite(o); location.reload(); return true; }
function cfgWrite(o){ for(const [k,v] of Object.entries(o.keys)) if(k.startsWith('rcnz_')&&!GD_SKIP.has(k)&&typeof v==='string') localStorage.setItem(k,v); }
function cfgExport(){ const d=new Date(), p=n=>String(n).padStart(2,'0'), name=`Radio Calls NZ settings ${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}.json`;
  const url=URL.createObjectURL(new Blob([gdBackup()],{type:'application/json'})), a=document.createElement('a'); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000); $('cfgStat').textContent=`Saved ${name} to your downloads.`; }
async function cfgImport(f){ if(!f) return; const st_=$('cfgStat');
  try{ if(f.size>5e6) throw new Error('that file is too big to be a settings file');
    let o; try{ o=JSON.parse(await f.text()); }catch(e){ throw new Error("that isn't a settings file (not JSON)"); }
    if(!o||o.app!=='Radio Calls NZ'||!o.keys||typeof o.keys!=='object') throw new Error("that isn't a Radio Calls NZ settings file");
    if(!cfgApply(o)) st_.textContent='Import cancelled: nothing changed.'; }
  catch(e){ st_.textContent='Import failed: '+e.message; } }
$('cfgExport').onclick=cfgExport; $('cfgFile').onchange=e=>{ cfgImport(e.target.files[0]); e.target.value=''; };
$('gdConnect').onclick=gdConnect; $('gdNow').onclick=()=>gdSync('now'); $('gdRestore').onclick=gdRestore; $('gdOff').onclick=()=>{ if(confirm('Disconnect Google Drive? Files already in Drive stay there.')) gdDisconnect(); };
$('gdAuto').onchange=()=>{ GD.auto=$('gdAuto').checked; ls.set('gdAuto',GD.auto); };
setInterval(()=>{ if(GD.auto&&gdOn()&&!document.hidden) gdSync('auto'); },5*60e3);
addEventListener('online',()=>{ if(GD.auto&&gdOn()) setTimeout(()=>gdSync('auto'),5000); });
document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&GD.auto&&gdOn()) setTimeout(()=>gdSync('auto'),8000); });
if(GD.auto&&gdOn()) setTimeout(()=>gdSync('auto'),20000);
// connecting took the Drive settings and reloaded: do the connect save now (it saves the flights still on this phone even
// with Save after each flight off; 21 Nov 2026, Michael: "Upload flights to Drive even if not connected later")
if(ls.get('gdAfter',false)){ ls.set('gdAfter',false); if(gdOn()) setTimeout(()=>gdSync('connect'),3000); }

function appUpdated(){ if(!APP_BUILT) return ''; const d=new Date(APP_BUILT), m=(Date.now()-APP_BUILT)/60000;
  const ago= m<1?'just now' : m<60?Math.round(m)+' min ago' : m<48*60?Math.round(m/60)+' h ago' : Math.round(m/1440)+' days ago';
  return d.toLocaleString('en-AU',{weekday:'short',day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'})+' ('+ago+')'; }
function setFoot(){ $('foot').innerHTML=`${APP_BUILT?`<div class="upd">App updated <b>${appUpdated()}</b></div>`:''}<b>Not an authoritative source.</b> Always confirm against AIP New Zealand, the current VNC charts and NOTAMs. Airspace, MBZ and CFZ (with their frequencies): derived from CAA NZ data effective ${META.nz} (NZANR Part 71), simplified for the map. Tower, approach, ATIS and flight service frequencies and FIS areas: AIP New Zealand GEN 3.7 and 3.4, effective ${META.aip}; FIS area edges are approximate. Right-hand circuits: NZANR Part 93. Runways, aerodrome positions and unattended aerodrome frequencies: OurAirports (${META.oa}), <b>unofficial</b>. CTA frequencies, part-time tower hours, aerodrome procedures, NOTAMs and weather are not in this app. Coastline LINZ, urban areas Stats NZ, place names NZ Gazetteer (LINZ), power lines Transpower (all CC BY 4.0). Terrain: ${TER.ok?'SRTM 30\u2033 grid (highest point per cell), loaded':'SRTM terrain not installed (see README)'}. Bearings magnetic (WMM ${DATA.var.epoch}). ${GEO&&GPS_ELLIPSOID?'GPS altitude: the phone gives height above the WGS84 ellipsoid, converted to height above mean sea level with the EGM96 geoid (0.25° grid), the datum of the SRTM terrain and the AIP. ':''} Data built ${DATA.built}.${META.next?` Next AIRAC (ERSA ${META.next[2]}) is stored and takes over at ${new Date(META.next[0]).toISOString().slice(0,16).replace('T',' ')} UTC.`:''}${URB.length?'':''}<span id="offl"></span>`; offlineStatus(); }
setFoot(); facLoad();
// keep the "(… ago)" part current: it was worked out once when the page loaded, so an app left open kept saying "just now"
setInterval(()=>{ const e=$('foot').querySelector('.upd b'); if(e) e.textContent=appUpdated(); },60000);
document.addEventListener('visibilitychange',()=>{ if(!document.hidden){ const e=$('foot').querySelector('.upd b'); if(e) e.textContent=appUpdated(); } });
(function(){ // effective-date check: the loader picked the dataset in force (META.eff = 1600 UTC the day before the AIRAC date)
  const eff=META.nz; if(!eff) return;
  const d=META.eff? new Date(META.eff) : new Date(eff+' 00:00 UTC'); if(isNaN(d)) return;
  const now=new Date();
  const b=$('effBanner'), key='effOpen_'+eff;
  const show=(head,body)=>{ b.hidden=false; $('effHead').innerHTML=head; $('effBody').textContent=body;
    b.open=ls.get(key,true); b.addEventListener('toggle',()=>ls.set(key,b.open)); };
  if(now<d) show(`<b>Airspace data effective ${eff}</b>`,'Until then the earlier airspace applies, and some zones or frequencies here may not be in force yet.');
  else if(!META.next && (now-d)/864e5>56) show(`<b>Airspace data from ${eff} may be out of date</b>`,'Check the current AIP New Zealand and charts: airspace and frequencies may have changed.');
  // the next AIRAC is already stored: when it takes effect while the app is open, offer a reload
  if(META.next){ const t=setInterval(()=>{ if(Date.now()>=META.next[0]){ clearInterval(t);
    show('<b>New AIP data is now in force</b> <button class="btn" onclick="location.reload()" style="margin-left:8px;padding:4px 8px;font-size:11px">Reload</button>',`ERSA ${META.next[2]} took effect at 1600 UTC yesterday. Reload to switch; it is already stored on this device.`); } },60000); }
})();
syncBtns();
if(ls.get('started',false) && navigator.permissions){
  navigator.permissions.query({name:'geolocation'}).then(r=>{ if(r.state==='granted') start(); }).catch(()=>{});
}
(function(){ // ?sim=-38.04,144.47&alt=1500&trk=270&gs=90   or ?sim=YMAV
  const q=new URLSearchParams(location.search);
  if(q.has('sim')){ ls.set('sim',{p:q.get('sim'),a:q.get('alt')||'1500',t:q.get('trk')||'',g:q.get('gs')||'0'}); setSim(true); }
  else if(ls.get('simOn',false)) setSim(true);
})();
terInit();
// the loader in index.html registers the service worker; once it's active, top up the terrain cache and report
if('serviceWorker' in navigator && (location.protocol==='https:'||location.hostname==='localhost')){
  navigator.serviceWorker.ready.then(r=>{ if(r.active) r.active.postMessage('precache'); setTimeout(offlineStatus,4000); setTimeout(coastAuto,6000); }).catch(()=>{}); }
// footer: is everything needed offline stored on this device?
async function offlineStatus(){
  const el=$('offl'); if(!el) return;
  if(!('serviceWorker' in navigator)||!navigator.serviceWorker.controller||!window.caches){ el.innerHTML=' <b>Offline:</b> not set up yet (open once online over https).'; return; }
  try{ const ks=(await caches.keys()).filter(k=>/^radio-nz-[0-9a-f]{10}$/.test(k)); let app=false;
    for(const k of ks){ const c=await caches.open(k); if(await c.match('data.json',{ignoreSearch:true}) && await c.match('app.js',{ignoreSearch:true}) && await c.match('urban.json',{ignoreSearch:true}) && (!META.next || await c.match('data-next.json',{ignoreSearch:true}))) app=true; }
    const TS=TER.ok? await terStored() : {n:0,want:0}, n=TS.n, want=TS.want;
    let cst=''; try{ await coastIndex(); const h=(await coastStored()).have.size; cst=`, coastline ${h>=COAST.c.size?'all':h+'/'+COAST.c.size} areas`; }catch(e){}
    el.innerHTML=` <b>Offline:</b> ${app?'app and airspace data stored':'app not stored yet'}${TER.ok?`, terrain ${n}/${want} tiles${TS.old?' (downloading the '+TS.res+'\u2033 update)':''}`:''}${CH.need?`, charts ${CH.have}/${CH.need} tiles`:''}${cst}${app&&(!TER.ok||n>=want)&&CH.have>=CH.need?' — ready to fly without signal.':'.'}`;
  }catch(e){ el.textContent=''; } }
/* ---------- loading screen, part two: the offline content (24 Nov 2026, Michael: "Update the loading screen to include the other
   static content like coast line etc"). Once the app has started, the screen lists what's stored for use without signal:
   terrain tiles (the service worker's precache), coastline areas (coastAuto), the chart sheets you've picked (chartsPrecache)
   and power lines (put in the cache here, as the first visit isn't under the service worker yet), with counts and a bar.
   All stored (a normal launch) -> it closes as before. Otherwise it stays with **Start now** (the downloads carry on in the
   background; the footer's Offline line shows them); it closes by itself when everything is stored, after 2.5 s without
   signal, or when nothing has moved for 15 s. Without a service worker (file://, http) there's nothing to wait for.
   An automated browser (navigator.webdriver: the tests) doesn't wait unless ls bootTest is set. */
async function bootOffline(){ const B=$('boot'); if(!B||!window.__boot) return;
  const sw='serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost')&&!!window.caches;
  if(!sw||(navigator.webdriver&&!ls.get('bootTest',false))) return __boot.ready();
  const ul=$('bootSteps'), fill=$('bootFill'), msg=$('bootMsg'), rows={}, t0=Date.now(), RT=[];
  const navEta=s=>s<60? Math.max(1,Math.round(s))+' s' : Math.round(s/60)+' min'; let last='', lastT=Date.now(), btn=null, plTried=false;
  const row=(k,t)=>{ if(rows[k]) return rows[k]; const li=document.createElement('li'); li.className='on'; li.innerHTML='<i>…</i><span></span><small></small>'; li.children[1].textContent=t; ul.appendChild(li); return rows[k]=li; };
  // download speed (Michael: "Include the download speed if possible"): the terrain tiles come through the service worker, where
  // the page can't see bytes, so each row counts items stored and an average size per item (terrain: the build's total from
  // window.__SIZES; coastline: its index's kb; charts: the picked sheets' bytes over their tiles) gives bytes; the speed is
  // those bytes per second over the last ~4 s
  const chAvg=()=>{ let B=0,T=0; for(const e of (CH.idx||[])){ if(!e||!e.bytes||!e.levels) continue; B+=e.bytes; for(const l of e.levels) T+=(l.tiles||[]).length; } return T? B/T : 60e3; };
  async function counts(){ const C=[];
    if(TER.ok){ const S=await terStored(); C.push(['t',S.old? `Terrain (updating to ${S.res}\u2033)` : `Terrain (${S.res}\u2033)`,S.n,S.want,'tiles',(window.__SIZES&&window.__SIZES.terrain||S.want*47e3)/S.want]); }
    try{ await coastIndex(); const h=(await coastStored()).have.size; C.push(['c','Coastline',Math.min(h,COAST.c.size),COAST.c.size,'areas',((COAST.idx.kb||1600)*1024)/COAST.c.size]); }catch(e){}
    if(CH.need) C.push(['h','Charts you picked',Math.min(CH.have,CH.need),CH.need,'tiles',chAvg()]);
    if(PL.err!=='none'){ const wc=await caches.open('radio-nz-wires'); let w=await wc.match('powerlines.json');
      if(!w&&!plTried&&navigator.onLine){ plTried=true; try{ const r=await fetch('powerlines.json'); if(r.ok){ await wc.put('powerlines.json',r); w=true; } }catch(e){} }
      if(w||!plTried) C.push(['w','Power lines',w?1:0,1,'',480e3]); }
    return C; }
  const tick=async()=>{ if(!document.getElementById('boot')) return;
    let C; try{ C=await counts(); }catch(e){ return __boot.ready(); }
    let a=0; for(const [k,t,h,w,u] of C){ const li=row(k,t), ok=h>=w; li.children[2].textContent= ok? (u? w+' '+u : 'stored') : `${h} / ${w}${u?' '+u:''}`; if(ok){ li.className='ok'; li.children[0].textContent='✓'; } a+= w? Math.min(1,h/w) : 1; }
    const all=C.every(x=>x[2]>=x[3]); fill.style.width=(C.length? a/C.length*100 : 100)+'%';
    { const got=C.reduce((s,x)=>s+x[2]*x[5],0), left=C.reduce((s,x)=>s+Math.max(0,x[3]-x[2])*x[5],0), now=Date.now(); RT.push([now,got]); while(RT.length>2&&now-RT[0][0]>4e3) RT.shift();
      const [ta,ga]=RT[0], v= now-ta>800? Math.max(0,(got-ga)/((now-ta)/1000)) : 0, mbs=x=>x>=1048576? (x/1048576).toFixed(1)+' MB' : Math.round(x/1024)+' kB';
      let re=$('bootRate'); if(!re){ re=document.createElement('div'); re.id='bootRate'; re.className='msg mono'; fill.parentElement.after(re); }
      re.textContent= all? '' : `${v>0? 'about '+mbs(v)+'/s · ' : ''}${mbs(left)} to go${v>2048? ' · about '+navEta(left/v) : ''}`; }
    if(all&&(TER.ok||Date.now()-t0>1200)) return __boot.ready();   // (before the terrain list is in, give the downloads a moment to start)
    if(!all&&!btn){ msg.className='msg'; msg.innerHTML='Storing maps and data on this device so the app works without signal. You can start now: it carries on in the background (the Offline line at the bottom of the page shows how far it has got).';
      btn=document.createElement('button'); btn.type='button'; btn.className='btn primary'; btn.id='bootGo'; btn.textContent='Start now'; btn.onclick=()=>__boot.ready(); msg.after(btn); }
    const sig=C.map(x=>x[2]).join(); if(sig!==last){ last=sig; lastT=Date.now(); }
    if(!all&&!navigator.onLine){ msg.textContent='No signal: starting with what is stored. The rest downloads the next time there is signal.'; return setTimeout(()=>__boot.ready(),2500); }
    if(!all&&Date.now()-lastT>15e3){ msg.textContent='The download has paused: starting now. It carries on later.'; return setTimeout(()=>__boot.ready(),1500); }
    setTimeout(tick, all? 300 : 1000); };
  msg.textContent='Checking what is stored for offline use…'; setTimeout(tick,300); }

/* ---------- flight computer (24 Nov 2026, Michael: "a mechanical flight computer for training and simulation", built from
   mock-ups A computer side, B wind side, C trainer; "Build all three, dark theme"). An E6B-style computer for practice: it
   computes nothing for you except in the readouts (which can be hidden) and in the trainer's Check, which uses the app's
   own wind triangle (windTri) and arithmetic.
   Computer side (E6Comp): outer scale fixed, inner disc turned by dragging (rot: the inner value v sits at angle L(v)+rot),
   a cursor (cur) dragged on the outer scale. Both scales are the same log scale 10-100 round the circle (L(v) =
   frac(log10 v) x 360). Inner hours ring at 60/90/12/18/24/30/36/48 minutes. Readout: the outer value over the 60 index,
   and the outer / inner values at the cursor.
   Wind side (E6Wind): a plate turned by dragging its ring (rotP = the degrees under the TRUE INDEX), a grid of speed arcs
   (every 2 kt) and drift lines (every 2°) that slides up and down (G = the speed under the grommet), pencil dots kept in
   the plate's own frame (so they turn with it). Scale: R/60 px per kt. Readout: index, GS under the grommet, the last
   dot's arc (kt) and drift, and its wind (direction and speed from the grommet in the plate's frame).
   Problems (E6P): wind (heading, GS, WCA), time from distance (minutes), fuel for a time (litres), from your plan's legs
   (Plan check's speed, burn and entered wind; a coast leg's pieces skipped) or random; steps tick themselves off from
   the instrument's state; Hint, Show me (sets the instrument and fills the answers), Check (±2°/±2 kt, ±2% or 1 min/1 L),
   Next; score in ls e6bScore. */
const E6NS='http://www.w3.org/2000/svg';
const e6el=(p,t,a={},txt)=>{ const e=document.createElementNS(E6NS,t); for(const k in a) e.setAttribute(k,a[k]); if(txt!=null) e.textContent=txt; p.appendChild(e); return e; };
const e6L=v=>((Math.log10(v)%1)+1)%1*360, e6V=a=>10**(1+((a%360)+360)%360/360), e6N=v=>10**(1+((Math.log10(v)%1)+1)%1);   // angle of a value; value (10-100) at an angle; a value normalised to 10-100
const e6f=v=>v>=99.95? v.toFixed(0) : v.toFixed(1), e6ad=(a,b)=>((a-b)%360+540)%360-180;
const e6pt=(svg,e)=>{ const p=svg.createSVGPoint(); p.x=e.clientX; p.y=e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
const e6ang=(x,y)=>(Math.atan2(x,-y)*180/Math.PI+360)%360;   // 0 = up, clockwise
function e6LogRing(g,r,dir,col,fs){ for(let v=10;v<100;v+= v<20?0.5:v<50?1:2){ const a=(e6L(v)-90)*Math.PI/180, maj= v<20? v%1===0 : v<50? v%5===0 : v%10===0, len=maj?12:6;
    e6el(g,'line',{x1:r*Math.cos(a),y1:r*Math.sin(a),x2:(r+dir*len)*Math.cos(a),y2:(r+dir*len)*Math.sin(a),stroke:col,'stroke-width':maj?1.6:0.9}); }
  for(const v of [10,11,12,13,14,15,16,18,20,25,30,35,40,45,50,60,70,80,90]){ const ad=e6L(v), a=(ad-90)*Math.PI/180, rr=r+dir*(fs+10), x=rr*Math.cos(a), y=rr*Math.sin(a);
    e6el(g,'text',{x,y:y+fs*0.35,fill:col,'font-size':fs,'font-family':'IBM Plex Mono','font-weight':600,'text-anchor':'middle',transform:`rotate(${ad} ${x} ${y})`},String(v)); } }
/* Density altitude / TAS window and conversion arrows (24 Nov 2026, Michael: "Add 1-4" after comparing with an E6B
   course: the density altitude and TAS window, the unit arrows, more problem types). ISA, so the disc's turn when
   OAT is set against pressure altitude is exactly TAS/CAS = 1/sqrt(sigma): pressure altitude on the base at
   A0 - 180 log10(P/P0), OAT on the disc at A0 - 180 log10(T/T0); rot = -180 log10(sigma), so CAS (inner) reads TAS
   (outer). The density altitude pointer on the disc at B0 reads the base's DA scale at B0 - 180 log10(sigma_ISA(DA)).
   Arrows on the base: values in the same family convert by setting the value (inner) under one arrow and reading the
   inner scale under the other (NAUT/STAT/KM; LITRES/US GAL; KG/LB). Fuel weight: the disc's FUEL L arrow under AVGAS KG
   (0.72 kg/L) or JET KG (0.80 kg/L), then kg (outer) over litres (inner). */
const E6A0=0, E6B0=115, E6FL=50;
const e6Pr=pa=>(1-6.8756e-6*pa)**5.2559, e6SigI=h=>(1-6.8756e-6*h)**4.2559;
const e6aPA=pa=>E6A0-180*Math.log10(e6Pr(pa)), e6aT=t=>E6A0-180*Math.log10((t+273.15)/288.15), e6aDA=h=>E6B0-180*Math.log10(e6SigI(h));
const e6Air=(pa,t)=>{ const s=e6Pr(pa)*288.15/(t+273.15); return {s, rot:-180*Math.log10(s), da:(1-s**(1/4.2559))/6.8756e-6, k:1/Math.sqrt(s)}; };
const e6DAof=rot=>{ const s=10**(-e6ad(rot,0)/180); return (1-s**(1/4.2559))/6.8756e-6; };
const E6ARR={NAUT:66, STAT:66*1852/1609.344, KM:66*1.852, LITRES:58, 'US GAL':58/3.785411784, KG:20, LB:20*2.20462262, 'AVGAS KG':E6FL*0.72, 'JET KG':E6FL*0.8};
const e6sect=(g,a0,a1,r0,r1,att)=>{ const P=(a,r)=>{ const t=(a-90)*Math.PI/180; return `${(r*Math.cos(t)).toFixed(2)} ${(r*Math.sin(t)).toFixed(2)}`; }, big=a1-a0>180?1:0;
  return e6el(g,'path',Object.assign({d:`M ${P(a0,r1)} A ${r1} ${r1} 0 ${big} 1 ${P(a1,r1)} L ${P(a1,r0)} A ${r0} ${r0} 0 ${big} 0 ${P(a0,r0)} Z`},att)); };
const e6tick=(g,ad,r0,r1,col,w)=>{ const t=(ad-90)*Math.PI/180; e6el(g,'line',{x1:r0*Math.cos(t),y1:r0*Math.sin(t),x2:r1*Math.cos(t),y2:r1*Math.sin(t),stroke:col,'stroke-width':w}); };
const e6txt=(g,ad,r,s,col,fs,flip)=>{ const t=(ad-90)*Math.PI/180, x=r*Math.cos(t), y=r*Math.sin(t); e6el(g,'text',{x,y:y+fs*0.35,fill:col,'font-size':fs,'font-family':'IBM Plex Mono','font-weight':600,'text-anchor':'middle',transform:`rotate(${flip?ad-180:ad} ${x} ${y})`},s); };
class E6Comp{ constructor(svg,rd,onChange){ this.svg=svg; this.rd=rd; this.on=onChange; this.rot=0; this.cur=e6L(30); this.show=true; this.build(); this.bind(); this.draw(); }
  build(){ const s=this.svg; s.innerHTML='';
    e6el(s,'circle',{r:194,fill:'#c8d0d4'}); e6el(s,'circle',{r:194,fill:'none',stroke:'#7d8a90','stroke-width':3});
    e6LogRing(e6el(s,'g'),152,1,'#10202a',13);
    for(const k in E6ARR){ const ad=e6L(E6ARR[k]); e6el(s,'path',{d:'M 0 -181 l -4 7 l 8 0 z',fill:'#b0331c',transform:`rotate(${ad})`}); e6txt(s,ad,189,k,'#b0331c',6.5); }
    this.g=e6el(s,'g'); const g=this.g;
    e6el(g,'circle',{r:150,fill:'#1b3a55'}); e6el(g,'circle',{r:150,fill:'none',stroke:'#0e2233','stroke-width':2});
    e6LogRing(g,148,-1,'#ffffff',12);
    for(const [v,h] of [[60,'1:00'],[90,'1:30'],[12,'2:00'],[18,'3:00'],[24,'4:00'],[30,'5:00'],[36,'6:00'],[48,'8:00']]){ const ad=e6L(v), a=(ad-90)*Math.PI/180, x=62*Math.cos(a), y=62*Math.sin(a);
      e6el(g,'text',{x,y:y+3,fill:'#9fc4e8','font-size':8,'font-family':'IBM Plex Mono','text-anchor':'middle',transform:`rotate(${ad} ${x} ${y})`},h); }
    { const ad=e6L(60), a=(ad-90)*Math.PI/180, x=116*Math.cos(a), y=116*Math.sin(a); e6el(g,'path',{d:`M ${x} ${y} l -6 0 l 6 -10 l 6 10 z`,fill:'#ffad4d',transform:`rotate(${ad} ${x} ${y})`}); }
    { const ad=e6L(E6FL); e6el(g,'path',{d:'M 0 -122 l -4 6 l 8 0 z',fill:'#ffad4d',transform:`rotate(${ad})`}); e6txt(g,ad,111,'FUEL L','#ffad4d',6); }
    /* the windows: dark bands on the disc (holes onto the base); °C and the DA pointer are on the disc */
    e6sect(g,E6A0-20,E6A0+22,72,118,{fill:'#08131c',stroke:'#4d7ea3','stroke-width':1});
    for(let t=-50;t<=50;t+=5){ const ad=e6aT(t); e6tick(g,ad,96,t%10?101:104,'#ffd9a8',t%10?0.7:1.2); if(t%20===0) e6txt(g,ad,111,String(t),'#ffd9a8',7.5); }
    e6txt(g,E6A0-16,111,'°C','#ffd9a8',7.5); e6txt(g,E6A0-16,82,'PA','#9fc4e8',7.5);
    e6sect(g,E6B0-15,E6B0+15,72,118,{fill:'#08131c',stroke:'#4d7ea3','stroke-width':1});
    e6tick(g,E6B0,96,110,'#ffad4d',1.6); e6el(g,'path',{d:'M 0 -96 l -3.5 -6 l 7 0 z',fill:'#ffad4d',transform:`rotate(${E6B0})`});
    e6txt(g,E6B0-8,111,'DENS','#ffad4d',7); e6txt(g,E6B0+7,111,'ALT','#ffad4d',7);
    this.fx=e6el(s,'g',{'pointer-events':'none'});   // base scales seen through the windows (redrawn as the disc turns)
    const lab=e6el(s,'g',{'pointer-events':'none'});   // level labels: they don't turn with the disc
    const L=(y,t,fs,col)=>e6el(lab,'text',{x:0,y,fill:col,'font-size':fs,'font-family':'Barlow Condensed','font-weight':700,'text-anchor':'middle','letter-spacing':1},t);
    L(-24,'OUTER',10,'#cfe3f5'); L(-13,'miles · fuel · TAS',9,'#9fc4e8'); L(9,'INNER',10,'#cfe3f5'); L(20,'min · CAS · ▲60',9,'#9fc4e8');
    e6el(s,'circle',{r:6,fill:'#7d8a90'});
    this.cl=e6el(s,'line',{x1:0,y1:0,x2:0,y2:-190,stroke:'#ff4d4d','stroke-width':2}); this.cc=e6el(s,'circle',{cx:0,cy:-176,r:8,fill:'none',stroke:'#ff4d4d','stroke-width':2}); }
  bind(){ const s=this.svg; let d=null;
    s.addEventListener('pointerdown',e=>{ const p=e6pt(s,e), r=Math.hypot(p.x,p.y); if(r>196) return; e.preventDefault(); s.setPointerCapture(e.pointerId);
      d={k: r<=150? 'disc' : 'cur', a0:e6ang(p.x,p.y), rot0:this.rot}; if(d.k==='cur'){ this.cur=d.a0; this.draw(); } });
    s.addEventListener('pointermove',e=>{ if(!d) return; const p=e6pt(s,e), a=e6ang(p.x,p.y); if(d.k==='disc') this.rot=(d.rot0+e6ad(a,d.a0)+360)%360; else this.cur=a; this.draw(); });
    const up=()=>{ d=null; }; s.addEventListener('pointerup',up); s.addEventListener('pointercancel',up); }
  setIndex(v){ this.rot=((e6L(v)-e6L(60))%360+360)%360; this.draw(); }
  idx(){ return e6V(e6L(60)+this.rot); }
  drawWin(){ const f=this.fx; while(f.firstChild) f.removeChild(f.firstChild); const rs=this.rot;
    for(let pa=-1000;pa<=24000;pa+=500){ const ad=e6aPA(pa), o=e6ad(ad-rs,E6A0); if(o<-14||o>21) continue; const k=pa%1000===0; e6tick(f,ad,k?88:91,96,'#cfe3f5',k?1.1:0.6); if(pa%2000===0) e6txt(f,ad,81,String(pa/1000),'#cfe3f5',7.5); }
    for(let h=-2000;h<=24000;h+=1000){ const ad=e6aDA(h), o=e6ad(ad-rs,E6B0); if(o<-14||o>14) continue; const k=h%2000===0; e6tick(f,ad,k?87:91,96,'#cfe3f5',k?1.1:0.6); if(h%4000===0) e6txt(f,ad,81,String(h/1000),'#cfe3f5',7.5); } }
  draw(){ this.g.setAttribute('transform',`rotate(${this.rot})`); this.drawWin(); const a=(this.cur-90)*Math.PI/180; this.cl.setAttribute('x2',190*Math.cos(a)); this.cl.setAttribute('y2',190*Math.sin(a)); this.cc.setAttribute('cx',176*Math.cos(a)); this.cc.setAttribute('cy',176*Math.sin(a));
    const rs=e6ad(this.rot,0), da= rs>-6&&rs<56? e6DAof(this.rot) : null;
    if(this.rd) this.rd.innerHTML= this.show? `<div class="r"><span>60 index under</span><b>${e6f(this.idx())}</b></div><div class="r"><span>Cursor: outer / inner</span><b>${e6f(e6V(this.cur))} / ${e6f(e6V(this.cur-this.rot))}</b></div>`+(da!=null&&da<25000? `<div class="r"><span>Density altitude pointer</span><b>${Math.round(da/100)*100} ft</b></div>` : '') : '';
    if(this.on) this.on(); } }
class E6Wind{ constructor(svg,rd,onChange){ this.svg=svg; this.rd=rd; this.on=onChange; this.R=140; this.sc=this.R/60; this.rotP=0; this.G=100; this.dots=[]; this.mark=false; this.show=true; this.build(); this.bind(); this.draw(); }
  build(){ const s=this.svg, R=this.R, sc=this.sc; s.innerHTML='';
    const id='e6c'+Math.random().toString(36).slice(2,7), d=e6el(s,'defs'), cp=e6el(d,'clipPath',{id}); e6el(cp,'rect',{x:-185,y:-205,width:370,height:395,rx:14});
    const clip=e6el(s,'g',{'clip-path':`url(#${id})`}); e6el(clip,'rect',{x:-185,y:-205,width:370,height:395,fill:'#e9ecd8'});
    this.grid=e6el(clip,'g'); const g=this.grid;
    for(let v=10; v<=250; v+=2){ const maj=v%10===0; e6el(g,'circle',{cx:0,cy:0,r:v*sc,fill:'none',stroke:maj?'#2c6e49':'#9fb8a7','stroke-width':maj?1.3:0.6});
      if(maj) e6el(g,'text',{x:3,y:-v*sc-2,fill:'#1d4d33','font-size':9,'font-family':'IBM Plex Mono'},String(v)); }
    for(let a=-44; a<=44; a+=2){ const maj=a%10===0, t=(a-90)*Math.PI/180; e6el(g,'line',{x1:0,y1:0,x2:260*sc*Math.cos(t),y2:260*sc*Math.sin(t),stroke:maj?'#2c6e49':'#b7c9bb','stroke-width':maj?1:0.5});
      if(maj&&a) for(const v of [60,100,140,180]){ const x=v*sc*Math.cos(t)+(a>0?3:-3), y=v*sc*Math.sin(t); e6el(g,'text',{x,y,fill:'#1d4d33','font-size':8,'font-family':'IBM Plex Mono','text-anchor':a>0?'start':'end'},Math.abs(a)+'°'); } }
    e6el(clip,'circle',{cx:0,cy:0,r:R+30,fill:'rgba(230,240,255,.16)',stroke:'#88a','stroke-width':2});
    /* crosswind grid (24 Nov 2026, Michael: "Add a crosswind component problem too"): squares round the grommet, 2 kt, bold every 10,
       fixed to the base; with the runway under the index the dot's offset across is the crosswind, up the headwind (down = tailwind) */
    this.xg=e6el(clip,'g',{'pointer-events':'none'}); const xg=this.xg; e6el(xg,'rect',{x:-40*sc,y:-40*sc,width:80*sc,height:80*sc,fill:'#f4f6ea'});
    for(let k=-40;k<=40;k+=2){ const maj=k%10===0, c=maj?'#2c6e49':'#b7c9bb', w=k===0?1.8:maj?1:0.5; e6el(xg,'line',{x1:k*sc,y1:-40*sc,x2:k*sc,y2:40*sc,stroke:c,'stroke-width':w}); e6el(xg,'line',{x1:-40*sc,y1:k*sc,x2:40*sc,y2:k*sc,stroke:c,'stroke-width':w});
      if(maj&&k){ e6el(xg,'text',{x:k*sc,y:-40*sc-3,fill:'#1d4d33','font-size':8,'font-family':'IBM Plex Mono','text-anchor':'middle'},String(Math.abs(k))); e6el(xg,'text',{x:-40*sc-3,y:k*sc+3,fill:'#1d4d33','font-size':8,'font-family':'IBM Plex Mono','text-anchor':'end'},String(Math.abs(k))); } }
    e6el(xg,'text',{x:0,y:-40*sc-12,fill:'#1d4d33','font-size':8,'font-family':'Barlow Condensed','font-weight':700,'text-anchor':'middle','letter-spacing':1},'HEADWIND ▲ · CROSSWIND ◀ ▶');
    e6el(xg,'text',{x:0,y:40*sc+11,fill:'#1d4d33','font-size':8,'font-family':'Barlow Condensed','font-weight':700,'text-anchor':'middle','letter-spacing':1},'TAILWIND ▼');
    this.xw=false;
    this.plate=e6el(clip,'g'); const pl=this.plate;
    e6el(pl,'circle',{cx:0,cy:0,r:R+30,fill:'none',stroke:'#334','stroke-width':26,'stroke-opacity':.88});
    for(let dg=0; dg<360; dg+=5){ const t=(dg-90)*Math.PI/180, maj=dg%10===0; e6el(pl,'line',{x1:(R+18)*Math.cos(t),y1:(R+18)*Math.sin(t),x2:(R+(maj?28:23))*Math.cos(t),y2:(R+(maj?28:23))*Math.sin(t),stroke:'#fff','stroke-width':maj?1.4:0.8});
      if(dg%30===0){ const x=(R+37)*Math.cos(t), y=(R+37)*Math.sin(t); e6el(pl,'text',{x,y:y+4,fill:'#fff','font-size':11,'font-family':'IBM Plex Mono','font-weight':700,'text-anchor':'middle',transform:`rotate(${dg} ${x} ${y})`},String(dg/10).padStart(2,'0')); } }
    this.dg=e6el(pl,'g');
    e6el(clip,'circle',{cx:0,cy:0,r:5,fill:'#fff',stroke:'#334','stroke-width':2});
    e6el(s,'rect',{x:-40,y:-R-67,width:80,height:18,rx:9,fill:'#0d1417',opacity:.9}); e6el(s,'path',{d:`M -9 ${-R-48} L 9 ${-R-48} L 0 ${-R-34} Z`,fill:'#ffad4d'}); e6el(s,'text',{x:0,y:-R-54,fill:'#ffad4d','font-size':11,'font-family':'Barlow Condensed','font-weight':700,'text-anchor':'middle','letter-spacing':1},'TRUE INDEX'); }
  bind(){ const s=this.svg; let d=null;
    s.addEventListener('pointerdown',e=>{ const p=e6pt(s,e), r=Math.hypot(p.x,p.y); e.preventDefault(); s.setPointerCapture(e.pointerId);
      if((this.mark||(this.auto&&this.auto()))&&r<this.R){ this.dots=[this.dotAt(p)]; this.drag=true; d={k:'dot'}; this.draw(); return; }
      d= r>this.R&&r<this.R+46? {k:'ring', a0:e6ang(p.x,p.y), r0:this.rotP} : {k:'grid', y0:p.y, G0:this.G}; });
    s.addEventListener('pointermove',e=>{ if(!d) return; const p=e6pt(s,e);
      if(d.k==='dot'){ this.dots=[this.dotAt(p)]; this.draw(); return; }
      if(d.k==='ring') this.rotP=((d.r0-e6ad(e6ang(p.x,p.y),d.a0))%360+360)%360; else this.G=Math.max(20,Math.min(240,d.G0+(p.y-d.y0)/this.sc)); this.draw(); });
    const up=()=>{ if(d&&d.k==='dot'){ this.mark=false; this.drag=false; this.draw(); } d=null; }; s.addEventListener('pointerup',up); s.addEventListener('pointercancel',up); }
  // a pencil dot at a screen point: snapped onto the centre line above the grommet (within 2.5 kt of it) and to whole knots
  // (24 Nov 2026, Michael: "i cant mark up 15 kts": it took the exact tap, within 4 deg, about 2 px at 15 kt)
  dotAt(p){ let x=p.x/this.sc, y=p.y/this.sc; if(Math.abs(x)<2.5&&y<0) x=0; const L=Math.hypot(x,y), Lr=Math.max(1,Math.round(L)); if(L>0){ x*=Lr/L; y*=Lr/L; }
    const t=this.rotP*Math.PI/180; return {x:x*Math.cos(t)-y*Math.sin(t), y:x*Math.sin(t)+y*Math.cos(t)}; }
  dotScr(q){ const t=-this.rotP*Math.PI/180; return [ (q.x*Math.cos(t)-q.y*Math.sin(t))*this.sc, (q.x*Math.sin(t)+q.y*Math.cos(t))*this.sc ]; }
  dotWind(q){ return {dir:e6ang(q.x,q.y), kt:Math.hypot(q.x,q.y)}; }   // the dot as marked: its direction from the grommet in the plate's frame and length
  dotGrid(q){ const [x,y]=this.dotScr(q), cy=this.G*this.sc; return {arc:Math.hypot(x,y-cy)/this.sc, drift:Math.atan2(x,-(y-cy))*180/Math.PI}; }
  xwOf(q){ const [x,y]=this.dotScr(q); return {x:x/this.sc, h:-y/this.sc}; }   // crosswind (+ from the right) and headwind (+) of a dot as the plate is now
  draw(){ const sc=this.sc; this.grid.setAttribute('transform',`translate(0 ${this.G*sc})`); this.grid.style.display=this.xw?'none':''; this.xg.style.display=this.xw?'':'none'; this.plate.setAttribute('transform',`rotate(${-this.rotP})`);
    this.dg.innerHTML=''; if(this.dg.lab){ this.dg.lab.remove(); this.dg.lab=null; } for(const q of this.dots){ e6el(this.dg,'line',{x1:0,y1:0,x2:q.x*sc,y2:q.y*sc,stroke:'#1340d0','stroke-width':1,'stroke-dasharray':'3 2'}); e6el(this.dg,'circle',{cx:q.x*sc,cy:q.y*sc,r:5,fill:'#1340d0',stroke:'#fff','stroke-width':1.5}); }
    if(this.drag&&this.dots.length){ const q=this.dots[0], [x,y]=this.dotScr(q), t=e6el(this.svg,'text',{x:x+10,y:y-8,fill:'#1340d0',stroke:'#fff','stroke-width':3,'paint-order':'stroke','font-size':14,'font-family':'IBM Plex Mono','font-weight':700},`${Math.round(Math.hypot(q.x,q.y))} kt`); this.dg.lab=t; }
    if(this.rd){ const q=this.dots[this.dots.length-1], w=q&&this.dotWind(q), gr=q&&this.dotGrid(q);
      this.rd.innerHTML= this.show? `<div class="r"><span>Under the true index</span><b>${fmt3(Math.round(this.rotP)%360)}°</b></div><div class="r"><span>Under the grommet (GS)</span><b>${Math.round(this.G)} kt</b></div>`+
        (q&&this.xw? (c=>`<div class="r"><span>Wind dot ${fmt3(Math.round(w.dir)%360)}°/${w.kt.toFixed(0)} kt: crosswind · ${c.h>=0?'headwind':'tailwind'}</span><b>${Math.abs(c.x).toFixed(0)} ${c.x>=0?'R':'L'} · ${Math.abs(c.h).toFixed(0)}</b></div>`)(this.xwOf(q)) :
         q? `<div class="r"><span>Wind dot ${fmt3(Math.round(w.dir)%360)}°/${w.kt.toFixed(0)} kt is on</span><b>${gr.arc.toFixed(0)} kt · ${Math.abs(gr.drift).toFixed(0)}° ${gr.drift>=0?'R':'L'}</b></div>` : '<div class="r"><span>No wind dot yet: ✎ Mark, then tap</span></div>') : ''; }
    if(this.on) this.on(); }
  // the instrument set for a wind problem: wind dot at (wd, wk), tc under the index, grid slid so the dot is on the TAS arc
  solve(tc,tas,wd,wk){ const t=wd*Math.PI/180; this.dots=[{x:wk*Math.sin(t), y:-wk*Math.cos(t)}]; this.rotP=tc;
    const [x,y]=this.dotScr(this.dots[0]); this.G=(y+Math.sqrt((tas*this.sc)**2-x*x))/this.sc; this.draw(); } }
const E6={tab:'comp', comp:null, wind:null, pw:null, pc:null};
const E6P={p:null, sc:ls.get('e6bScore',{n:0,ok:0}), legI:0, hint:false, done:false};
function e6Tab(t){ E6.tab=t; for(const b of $('e6bSeg').children) b.classList.toggle('on',b.dataset.t===t); $('e6bComp').hidden=t!=='comp'; $('e6bWind').hidden=t!=='wind'; $('e6bProb').hidden=t!=='prob'; if(t==='prob'&&!E6P.p) e6New(); }
function e6Open(){ setTimeout(()=>$('e6bDlg').focus({preventScroll:true}),0);   /* the dialog, not the ✕ (its focus ring) or a tab */ if(!E6.comp){ E6.comp=new E6Comp($('e6bCompSvg'),$('e6bCompRd')); E6.wind=new E6Wind($('e6bWindSvg'),$('e6bWindRd')); E6.pw=new E6Wind($('e6bPWSvg'),null,e6Steps); E6.pw.auto=()=>{ const L=e6StepList(); return !!E6P.p&&(E6P.p.type==='wind'||E6P.p.type==='xw')&&L[0][1]&&!L[1][1]&&!E6P.done; }; E6.pc=new E6Comp($('e6bPCSvg'),null,e6Steps); }
  const d=$('e6bDlg'); if(d.showModal) d.showModal(); else d.setAttribute('open',''); e6Tab(E6.tab); }
const e6rand=(a,b,st=1)=>a+Math.floor(Math.random()*((b-a)/st+1))*st;
function e6Legs(){ if(!FP||FP.pts.length<2) return []; const P_=FP.pts, out=[];   // the plan's legs between real points (a coast leg's turn points skipped)
  let a=0; for(let k=1;k<P_.length;k++){ if(P_[k].cg) continue; if(k-a===1){ const [L,b]=distBrg(P_[a].la,P_[a].lo,P_[k].la,P_[k].lo); if(L>=1) out.push({from:P_[a].c||P_[a].n, to:P_[k].c||P_[k].n, L, tc:Math.round(b)%360}); } a=k; }
  return out; }
/* problem types: rate problems share one pattern, outer = rate x inner minutes / 60 (f = which one is asked: R at the
   index, O on the outer scale, I minutes on the inner); tas = TAS and density altitude from the window; conv = the arrows */
const E6RATE={tsd:{f:'I',k:'min',l:'Time min',uR:'kt',uO:'NM'}, gs:{f:'R',k:'gs',l:'GS kt',uR:'kt',uO:'NM'}, range:{f:'O',k:'nm',l:'Distance NM',uR:'kt',uO:'NM'},
  fuel:{f:'O',k:'fuel',l:'Fuel L',uR:'L/h',uO:'L'}, endur:{f:'I',k:'min',l:'Time (min or h:mm)',uR:'L/h',uO:'L'}, cons:{f:'R',k:'burn',l:'Burn L/h',uR:'L/h',uO:'L'}};
const E6CONV=[['NAUT','STAT','NM','SM',10,250],['NAUT','KM','NM','km',10,250],['STAT','KM','SM','km',10,250],['LITRES','US GAL','L','US gal',20,400],['US GAL','LITRES','US gal','L',5,100],
  ['KG','LB','kg','lb',20,400],['LB','KG','lb','kg',40,800],['AVGAS KG',null,'L of avgas','kg',20,400],['JET KG',null,'L of Jet A-1','kg',20,400]];
const e6hm=m=>{ const r=Math.round(m); return `${Math.floor(r/60)}:${String(r%60).padStart(2,'0')}`; }, e6r=v=>+(+v).toFixed(1);
function e6New(){ const type=$('e6bPType').value, plan=$('e6bPSrc').value==='plan', legs=plan&&['wind','tsd','gs','fuel'].includes(type)? e6Legs() : [], leg= legs.length? legs[E6P.legI++%legs.length] : null;
  const tas=+ls.get('pcGs',0)||e6rand(70,140,5), burn=+ls.get('pcBurn',0)||e6rand(40,120,5), fob=+ls.get('pcFuel',0)||0, W=(typeof pcWind==='function'&&pcWind())||null, pw= W&&W.src==='set'&&W.kt>0? W : null;
  const hasGs=!!+ls.get('pcGs',0), hasB=!!+ls.get('pcBurn',0);
  let p;
  if(type==='wind'){ for(let i=0;i<20;i++){ const tc= leg? leg.tc : e6rand(0,355,5), T= leg? tas : e6rand(70,140,5), wd= leg&&pw? Math.round(pw.dir) : e6rand(0,350,10), wk= leg&&pw? Math.round(pw.kt) : e6rand(5,35,5);
      const r=windTri(tc,T,wd,wk); if(r.gs==null) continue; let wca=e6ad(r.hdg,tc); p={type, leg, tc, tas:T, wd, wk, hdg:(Math.round(r.hdg)+360)%360, gs:r.gs, wca, plan:!!leg, pw:!!(leg&&pw)}; break; } }
  else if(E6RATE[type]){ const Q=E6RATE[type]; let R, O, I, pv=!!leg;
    if(type==='tsd'){ R= leg? tas : e6rand(60,180,5); O= leg? e6r(leg.L) : e6rand(8,140); I=O/R*60; }
    else if(type==='gs'){ O= leg? e6r(leg.L) : e6rand(8,120); const g= leg? tas : e6rand(60,180,5); I=Math.max(2,Math.round(O/g*60)); R=O/I*60; }
    else if(type==='range'){ pv=plan&&hasGs&&hasB&&fob>0; R= pv? tas : e6rand(60,180,5); I= pv? Math.max(10,Math.round(fob/burn*60/5)*5) : e6rand(30,300,10); O=R*I/60; }
    else if(type==='fuel'){ R= leg? burn : e6rand(30,150,5); I= leg? Math.max(5,Math.round(leg.L/(tas||90)*60)) : e6rand(10,150,5); O=R*I/60; }
    else if(type==='endur'){ pv=plan&&hasB&&fob>0; R= pv? burn : e6rand(30,150,5); O= pv? fob : e6rand(60,400,10); I=O/R*60; }
    else { I=e6rand(20,180,5); O=Math.round(e6rand(30,150,5)*I/60); R=O/I*60; }
    const v= Q.f==='R'? R : Q.f==='O'? O : I; p={type, Q, leg, R, O, I, v, plan:pv}; p[Q.k]=v; if(type==='tsd'){ p.gs=R; p.d=O; } if(type==='fuel'){ p.burn=R; p.min=I; } }
  else if(type==='wb'){ /* (24 Nov 2026, Michael: "Add a weight and balance problem too"): your selected W&B profile (when it has
       empty weight/arm, MTOW, an envelope and station arms) with random loads, else a made-up example aircraft (said on the card).
       Each moment is weight x arm on the slide rule (inner 10 under one, cursor to the other); CG = total moment / total weight
       (total weight on the inner scale under the total moment, CG over the inner 10). */
    const cur=typeof wbCur==='function'? wbCur() : null, real=!!cur&&wbReady(cur).length===0;
    const P= real? cur : {name:'Example aircraft (made up)', u:'lb', maxW:2450, ew:1650, ea:39.0, dens:6.0, st:[{n:'Front seats',k:'seat',a:37,max:400},{n:'Rear seats',k:'seat',a:73,max:400},{n:'Fuel',k:'fuel',a:48,max:48},{n:'Baggage',k:'bag',a:95,max:120}], env:'35,1500\n35,1950\n38.5,2450\n47.3,2450\n47.3,1500'};
    const U=WB_U[P.u]||WB_U.kg, kgf=P.u==='lb'? 2.20462 : 1, rows=[{n:'Empty (basic)', w:+P.ew, a:+P.ea}];
    let seat=0; P.st.forEach((st0,k)=>{ if(st0.a==null||!isFinite(st0.a)) return; const mx=st0.max>0? +st0.max : Infinity;
      if(st0.k==='fixed'){ if(+st0.max) rows.push({n:st0.n||'Fixed', w:+st0.max, a:+st0.a}); return; }
      let v=0, note='';
      if(st0.k==='seat'){ v= seat++===0||Math.random()<0.6? Math.round(e6rand(60,100)*kgf*(/rear|aft|back/i.test(st0.n||'')&&Math.random()<0.4?2:1)) : 0; v=Math.min(v,mx); }
      else if(st0.k==='bag'){ v= Math.random()<0.6? Math.min(mx,Math.round(e6rand(5,30)*kgf)) : 0; }
      else if(st0.k==='fuel'){ const cap= mx<Infinity? mx : (P.u==='lb'? 60 : 220), f=Math.max(1,Math.round(cap*e6rand(30,100,5)/100)); v=+(f*(P.dens||U.dens)).toFixed(1); note=` (${f} ${U.f} × ${P.dens||U.dens})`; }
      if(v>0) rows.push({n:(st0.n||'Station')+note, w:v, a:+st0.a}); });
    rows.forEach(r=>{ r.m=r.w*r.a; }); const W=rows.reduce((t,r)=>t+r.w,0), M=rows.reduce((t,r)=>t+r.m,0), cg=M/W;
    const inl= W<=P.maxW+1e-9&&wbIn(wbPoly(P.env),cg,W);
    p={type, P, real, U, rows, W, M, cg, inl, plan:false}; E6P.seen=new Set(); }
  else if(type==='xw'){ /* a runway end of a plan aerodrome, else of an ERSA aerodrome near you; wind as from an ATIS (degrees magnetic) */
    const rws=a=>a&&a.rw? a.rw.flatMap(r=>[r[0],r[1]]).filter(x=>/^\d{2}/.test(x)&&+x.slice(0,2)>=1&&+x.slice(0,2)<=36) : [];
    const pl= plan&&FP? FP.pts.map(fpAd).filter(a=>rws(a).length) : [], me=st.pos||[-37.98,145.1];
    let ad= pl.length? pl[E6P.legI++%pl.length] : null;
    if(!ad){ const near=DATA.ap.filter(a=>a.cS==='E'&&rws(a).length&&distBrg(me[0],me[1],a.la,a.lo)[0]<150); ad=near.length? near[Math.floor(Math.random()*near.length)] : null; }
    const R=rws(ad), rw= R.length? R[Math.floor(Math.random()*R.length)] : String(e6rand(1,36)).padStart(2,'0'), rh=(+rw.slice(0,2))*10%360||360;
    const wd=e6rand(10,360,10), wk=e6rand(6,30), a=(wd-rh)*Math.PI/180;
    p={type, ad, rw, rh, wd, wk, xw:wk*Math.sin(a), hw:wk*Math.cos(a), plan:!!pl.length}; }
  else if(type==='pa'){ /* (24 Nov 2026, Michael: "Add the pressure altitude from QNH problem too"): elevation + (1013 - QNH) x 30 ft, as the weather card's density altitude */
    const pl= plan&&FP? FP.pts.map(fpAd).filter(a=>a&&a.e!=null) : [], me=st.pos||[-37.98,145.1];
    let ad= pl.length? pl[E6P.legI++%pl.length] : null;
    if(!ad){ const near=DATA.ap.filter(a=>a.e!=null&&a.cS==='E'&&distBrg(me[0],me[1],a.la,a.lo)[0]<150); ad=near.length? near[Math.floor(Math.random()*near.length)] : null; }
    const e= ad? Math.round(ad.e) : e6rand(0,3000,10), q=e6rand(990,1035);
    p={type, ad, e, q, v:e+(1013-q)*30, plan:!!pl.length}; }
  else if(type==='tas'){ const pa=e6rand(0,12000,500), isa=15-1.98*pa/1000, t=Math.max(-40,Math.min(45,Math.round(isa/5)*5+e6rand(-15,20,5))), cas=e6rand(70,150,5), A=e6Air(pa,t);
    p={type, pa, t, cas, tas:cas*A.k, da:A.da, rot:A.rot}; }
  else { const c=E6CONV[Math.floor(Math.random()*E6CONV.length)], x=e6rand(c[4],c[5],c[5]>=400?10:c[5]>=100?5:1), f= c[1]? E6ARR[c[1]]/E6ARR[c[0]] : E6ARR[c[0]]/E6FL;
    p={type, c, x, v:x*f}; }
  E6P.p=p; E6P.hint=false; E6P.all=false; E6P.done=false;
  E6.pw.dots=[]; E6.pw.rotP=0; E6.pw.G=100; E6.pw.mark=false; E6.pw.xw=type==='xw'; E6.pw.draw(); E6.pc.rot=0; E6.pc.cur=0; E6.pc.draw();
  const ws=type==='wind'||type==='xw'; $('e6bPWSvg').toggleAttribute('hidden',!ws); $('e6bPTools').hidden=!ws; $('e6bPCSvg').toggleAttribute('hidden',ws||type==='pa');   /* SVG elements have no .hidden property: the attribute */
  const lg= p.leg? `Leg <span class="leg">${esc(p.leg.from)} → ${esc(p.leg.to)}</span> · ` : '';
  const src= p.plan&&(type==='pa'||type==='xw')? '<small>(an aerodrome on your plan)</small>' : type==='xw'&&plan? '<small>(no plan aerodrome with runways: one near you)</small>' : p.plan? (type==='wind'? (p.pw? '<small>(Plan check\'s TAS and wind)</small>' : '<small>(your plan\'s leg and TAS; no wind entered in Plan check, so a made-up wind)</small>') : type==='range'||type==='endur'? '<small>(Plan check\'s speed, burn and fuel)</small>' : '<small>(your plan\'s leg, Plan check\'s speed / burn)</small>')
    : type==='wb'? (p.real? `<small>(your W&amp;B profile ${esc(p.P.name||'')}, random loads)</small>` : '<small>(a made-up example aircraft: set up a W&amp;B profile in Flight plan → W&amp;B to use yours)</small>') : type==='pa'? (plan? '<small>(no plan aerodrome with an elevation: one near you)</small>' : '') : plan? (type==='tas'||type==='conv'||type==='cons'? '<small>(this type doesn\'t use the plan: random)</small>' : type==='range'||type==='endur'? '<small>(no speed, burn and fuel in Plan check: random)</small>' : '<small>(no flight plan loaded: a random problem)</small>') : '';
  const hm=m=>m>=60? ` (${e6hm(m)})` : '';
  $('e6bPCard').innerHTML=`<b>Problem ${E6P.sc.n+1}</b> <small>· ${E6P.sc.ok} right of ${E6P.sc.n}</small><br>`+lg+
    (type==='wind'? `TC <b>${fmt3(p.tc)}°T</b> · TAS <b>${p.tas} kt</b> · wind <b>${fmt3(p.wd)}°T / ${p.wk} kt</b>. Find the heading, groundspeed and wind correction.` :
     type==='tsd'? `Groundspeed <b>${p.R} kt</b>, distance <b>${p.O} NM</b>. How many minutes?` :
     type==='gs'? `You covered <b>${p.O} NM</b> in <b>${p.I} min</b>. What's the groundspeed?` :
     type==='range'? `Groundspeed <b>${p.R} kt</b>, endurance <b>${p.I} min${hm(p.I)}</b>. How far can you fly (NM)?` :
     type==='fuel'? `Fuel burn <b>${p.R} L/h</b>, flight time <b>${p.I} min</b>. How much fuel?` :
     type==='endur'? `Fuel burn <b>${p.R} L/h</b>, usable fuel <b>${p.O} L</b>. What's the endurance?` :
     type==='cons'? `You used <b>${p.O} L</b> in <b>${p.I} min</b>${hm(p.I)}. What's the fuel burn?` :
     type==='wb'? `Load sheet, ${esc(p.U.w)} and ${esc(p.U.a)}. Find the total weight, the CG and whether it's within limits (max ${p.P.maxW} ${esc(p.U.w)}).<table class="e6b-wb"><tr><th>Item</th><th>Weight</th><th>Arm</th></tr>${p.rows.map(r=>`<tr><td>${esc(r.n)}</td><td>${r.w}</td><td>${r.a}</td></tr>`).join('')}</table>`+(p.real? '' : `<small>CG limits: ${esc(p.P.env.split('\n').join(' · '))} (arm,weight corners)</small>`) :
     type==='xw'? `${p.ad? `<b>${esc(p.ad.i||'')}</b> ${esc(titleCase(p.ad.n||''))}, r` : 'R'}unway <b>${esc(p.rw)}</b>, wind <b>${fmt3(p.wd)}° / ${p.wk} kt</b> (magnetic, as on the ATIS). Find the crosswind and the headwind or tailwind.` :
     type==='pa'? `${p.ad? `<b>${esc(p.ad.i||'')}</b> ${esc(titleCase(p.ad.n||''))}, e` : 'E'}levation <b>${p.e} ft</b>, QNH <b>${p.q} hPa</b>. What's the pressure altitude?` :
     type==='tas'? `Pressure altitude <b>${p.pa} ft</b>, OAT <b>${p.t} °C</b>, CAS <b>${p.cas} kt</b>. Find the TAS and the density altitude. <small>(Pressure altitude: 1013 on the subscale and read the altimeter, or elevation + (1013 − QNH) × 30 ft.)</small>` :
     !p.c[1]? `<b>${p.x} ${p.c[2]}</b>: how many kg? <small>(marked at ${p.c[0]==='AVGAS KG'?'0.72':'0.80'} kg/L; use the fuel docket's density when you have it)</small>` :
     `Convert <b>${p.x} ${p.c[2]}</b> to ${p.c[3]}.`)+' '+src;
  const box=(k,l)=>`<label data-k="${k}">${l}<input inputmode="decimal" autocomplete="off" spellcheck="false" data-k="${k}"></label>`;
  $('e6bPAns').innerHTML= type==='wind'? box('hdg','Heading °T')+box('gs','GS kt')+box('wca','WCA (R/L)') : E6RATE[type]? box(p.Q.k,p.Q.l) : type==='wb'? box('w','Total '+p.U.w)+box('cg','CG '+p.U.a)+box('in','In limits Y/N') : type==='xw'? box('xw','Crosswind kt (L/R)')+box('hw','Head + / tail − kt') : type==='pa'? box('pa','Pressure alt ft') : type==='tas'? box('tas','TAS kt')+box('da','Density alt ft') : box('v',p.c[3]);
  $('e6bPRes').textContent=''; e6Steps(); }
function e6StepList(){ const p=E6P.p; if(!p) return [];
  if(p.type==='wind'||p.type==='xw'){ const W=E6.pw, q=W.dots[W.dots.length-1], w=q&&W.dotWind(q), gr=q&&!W.xw&&W.dotGrid(q);
    const s1=Math.abs(e6ad(W.rotP,p.wd))<=2.5||!!q, s2=!!q&&Math.abs(w.kt-p.wk)<=1.5&&(Math.abs(e6ad(w.dir,p.wd))<=4||Math.abs(w.kt*Math.sin(e6ad(w.dir,p.wd)*Math.PI/180))<=1.2);
    /* why a dot isn't accepted (24 Nov 2026, Michael: "the mark doesnt auto accept once ive clicked on the wind scale") */
    const why= q&&!s2? ` · your dot: ${fmt3(Math.round(w.dir)%360)}°/${Math.round(w.kt)} kt${Math.abs(e6ad(w.dir,p.wd))>4? ' (turn the plate to '+fmt3(p.wd)+' first, then mark again)' : ''}` : '';
    const arc= W.xw? `${p.wk} kt up the centre line of the square grid (bold lines every 10 kt)` : `the grommet is on the ${Math.round(W.G)} arc, so ${p.wk} kt up is the ${Math.round(W.G)+p.wk} arc`;
    const mk=[`Mark the wind dot ${p.wk} kt straight up from the grommet${why}`,s2,`Once the plate is on the wind, tap or press on the centre line above the white grommet and slide (no need for ✎ Mark at this step): ${arc}. The label shows the knots; it snaps to the centre line and whole knots.`];
    const st1=[`Turn the plate: ${fmt3(p.wd)} under the ${p.type==='xw'?'index':'true index'}`,s1,'Drag the dark ring until the wind direction sits under the orange index.'];
    if(p.type==='xw'){ const s3=s2&&Math.abs(e6ad(W.rotP,p.rh))<=2.5;
      return [st1, mk, [`Turn the plate: runway ${p.rw} (${fmt3(p.rh)}) under the index`,s3,'The dot turns with the plate.'],
        ['Read the crosswind across and the headwind up (tailwind down) on the square grid',E6P.done,'Count the squares from the centre lines: each is 2 kt. Dot right of the centre line = wind from the right.']]; }
    const s3=s2&&Math.abs(e6ad(W.rotP,p.tc))<=2.5, s4=s3&&Math.abs(gr.arc-p.tas)<=1.5;
    return [st1, mk,
      [`Turn the plate: ${fmt3(p.tc)} (the true course) under the true index`,s3,'The dot turns with the plate.'],
      [`Slide the grid until the dot is on the ${p.tas} kt arc`,s4,'Drag inside the ring to slide the grid up or down.'],
      ['Read the GS under the grommet and the drift under the dot',E6P.done,'Heading = true course + drift to the side the dot is on (right = add).']]; }
  const C=E6.pc, idx=C.idx(), near=(a,b)=>Math.abs(Math.log10(e6N(a))-Math.log10(e6N(b)))<0.007, inner=C.cur-C.rot, D=E6P.done;
  if(p.Q){ const Q=p.Q, R=e6r(p.R), O=e6r(p.O), I=e6r(p.I), hm=p.I>=60? ` (${e6hm(p.I)} on the hours ring)` : '';
    const idxS=[`Turn the disc: the 60 index under ${R} ${Q.uR} (${e6f(e6N(R))} on the outer scale)`,near(idx,R),`Drag the blue disc until the orange triangle (60) sits under ${R} on the outer scale. ${Q.uR==='L/h'?'Fuel works like speed: litres per hour instead of knots.':''}`];
    if(Q.f==='I'){ const s1=idxS[1], s2=s1&&near(e6V(C.cur),O); return [idxS, [`Move the cursor to ${O} ${Q.uO} on the outer scale (${e6f(e6N(O))})`,s2,'Drag on the outer grey scale to move the red cursor.'], ['Read the minutes under the cursor on the inner scale',D,'Place the decimal point with a quick mental estimate; over 60 min the hours ring gives h:mm.']]; }
    if(Q.f==='O'){ const s1=idxS[1], s2=s1&&near(e6V(inner),I); return [idxS, [`Move the cursor to ${I} min on the inner scale${hm}`,s2,'Drag on the outer grey scale; read the inner value under the cursor.'], [`Read the ${Q.uO==='NM'?'distance':'litres'} above it on the outer scale`,D,'Place the decimal point with a quick mental estimate.']]; }
    const s1=near(e6V(C.cur),O), s2=s1&&near(e6V(inner),I);
    return [[`Move the cursor to ${O} ${Q.uO} on the outer scale`,s1,'Drag on the outer grey scale to move the red cursor.'], [`Turn the disc until ${I} min (inner scale${hm}) is under the cursor`,s2,'Drag the blue disc.'], [`Read the ${Q.uR==='kt'?'groundspeed':'burn'} on the outer scale over the 60 index`,D,'The orange triangle; place the decimal point with a mental estimate.']]; }
  if(p.type==='wb'){ const outer10=e6V(C.rot), cin=e6V(inner), fmtM=m=>Math.round(m).toLocaleString('en-AU');
    p.rows.forEach((r,i)=>{ if(near(outer10,r.w)&&near(cin,r.a)||near(outer10,r.a)&&near(cin,r.w)) E6P.seen.add(i); });
    const sDiv=near(e6V(e6L(p.W)+C.rot),p.M);
    return [...p.rows.map((r,i)=>[`${r.n}: ${r.w} × ${r.a} = moment`,E6P.seen.has(i)||D,`Turn the disc so the inner 10 is under ${r.w} on the outer scale, move the cursor to ${r.a} on the inner scale and read the moment above it (place the decimal point by estimate: about ${fmtM(r.m)}).`]),
      ['Add up the weights and the moments',sDiv||D,`Total weight ${Math.round(p.W*10)/10}; total moment about ${fmtM(p.M)}.`],
      ['CG: total weight (inner scale) under the total moment (outer scale)',sDiv||D,'Turn the disc until the total weight on the inner scale sits under the total moment on the outer scale.'],
      ['Read the CG on the outer scale over the inner 10; check it against the envelope',D,'Move the cursor to the inner 10. Within limits: weight not over the maximum, and the CG between the forward and aft limits at that weight.']]; }
  if(p.type==='pa'){ const d=1013-p.q; return [['1013 − QNH = the difference in hPa',D,`1013 − ${p.q} = ${d}. QNH below 1013: pressure altitude is higher than the elevation; above 1013: lower.`],
      ['× 30 ft per hPa',D,`${d} × 30 = ${d*30} ft.`], ['Add it to the elevation',D,`${p.e} ${d<0?'−':'+'} ${Math.abs(d*30)} = ${p.v} ft. (On the ground: set 1013 on the subscale and read the altimeter.)`]]; }
  if(p.type==='tas'){ const s1=Math.abs(e6ad(C.rot,p.rot))<=1, s2=s1&&near(e6V(inner),p.cas);
    return [[`In the °C / PA window, turn the disc until ${p.t} °C is against ${p.pa/1000} (thousand ft)`,s1,'The window is the dark band on the disc: °C on the disc along its inner edge, pressure altitude (thousands of ft) on the base showing through along its outer edge.'],
      [`Move the cursor to ${p.cas} kt (CAS) on the inner scale`,s2,'Leave the disc where the window set it.'],
      ['Read the TAS above it on the outer scale',D,'Place the decimal point with a quick mental estimate.'],
      ['Read the density altitude at the DENS ALT pointer (the other window)',D,'Thousands of feet; each mark is 1,000 ft.']]; }
  const c=p.c, aF=e6L(E6ARR[c[0]]);
  if(!c[1]){ const s1=Math.abs(e6ad(e6L(E6FL)+C.rot,aF))<=1, s2=s1&&near(e6V(inner),p.x);
    return [[`Turn the disc: the FUEL L arrow (on the disc) under the ${c[0]} arrow (on the rim)`,s1,'Both arrows are orange/red triangles; the disc arrow is just inside the inner numbers.'],
      [`Move the cursor to ${p.x} (litres) on the inner scale`,s2,'Drag on the outer grey scale.'], ['Read the kg above it on the outer scale',D,'Place the decimal point with a quick mental estimate.']]; }
  const s1=Math.abs(e6ad(e6L(p.x)+C.rot,aF))<=1, s2=s1&&Math.abs(e6ad(C.cur,e6L(E6ARR[c[1]])))<=1;
  return [[`Turn the disc: ${p.x} (inner scale) under the ${c[0]} arrow on the rim`,s1,'The red arrows are on the outer rim, outside the numbers.'],
    [`Move the cursor to the ${c[1]} arrow`,s2,'Drag on the outer grey scale.'], [`Read the ${c[3]} on the inner scale under it`,D,'Place the decimal point with a quick mental estimate.']]; }
function e6Steps(){ if(!E6P.p) return; const L=e6StepList(); let now=-1; L.forEach((x,i)=>{ if(now<0&&!x[1]) now=i; });
  $('e6bPSteps').innerHTML=L.map((x,i)=>`<div class="${x[1]&&(now<0||i<now)?'ok':i===now?'now':''}"><i>${x[1]&&(now<0||i<now)?'✓':i===now?'▸':i+1}</i><span>${esc(x[0])}${(i===now||E6P.all)&&E6P.hint?`<span class="hint">${esc(x[2])}</span>`:''}</span></div>`).join(''); }
function e6Check(){ const p=E6P.p; if(!p) return; const v=k=>{ const i=$('e6bPAns').querySelector(`input[data-k="${k}"]`); return i? i.value.trim().toUpperCase() : ''; };
  const mark=(k,good)=>{ const l=$('e6bPAns').querySelector(`label[data-k="${k}"]`); if(l){ l.classList.toggle('good',good); l.classList.toggle('bad',!good); } return good; };
  const num=t=>{ const h=/(\d+):(\d{1,2})/.exec(t); if(h) return +h[1]*60 + +h[2]; const m=/-?\d+(\.\d+)?/.exec(t.replace(/,/g,'')); return m? +m[0] : NaN; };
  const near2=(a,b)=>Math.abs(a-b)<=Math.max(1,b*0.02);
  let ok=true, ans='';
  if(p.type==='wind'){ const h=num(v('hdg')), g=num(v('gs')), wt=v('wca'); let w=num(wt); if(/L/.test(wt)) w=-Math.abs(w); else if(/R/.test(wt)) w=Math.abs(w);
    ok=mark('hdg',Math.abs(e6ad(h,p.hdg))<=2)&ok; ok=mark('gs',Math.abs(g-p.gs)<=2)&ok; ok=mark('wca',/[LR-]/.test(wt)? Math.abs(w-p.wca)<=2 : Math.abs(Math.abs(w)-Math.abs(p.wca))<=2)&ok;
    ans=`heading ${fmt3(p.hdg)}°T, GS ${Math.round(p.gs)} kt, WCA ${p.wca>=0?'R':'L'}${Math.abs(p.wca).toFixed(0)}`; }
  else if(p.Q){ ok=mark(p.Q.k,near2(num(v(p.Q.k)),p.v)); const u={min:'min',gs:'kt',nm:'NM',fuel:'L',burn:'L/h'}[p.Q.k]; ans=`${p.v.toFixed(1)} ${u}${p.Q.k==='min'&&p.v>=60?' ('+e6hm(p.v)+')':''}`; }
  else if(p.type==='wb'){ ok=mark('w',Math.abs(num(v('w'))-p.W)<=Math.max(1,p.W*0.005))&ok; ok=mark('cg',Math.abs(num(v('cg'))-p.cg)<=p.cg*0.003)&ok; const yn=v('in'); ok=mark('in',/^[YN]/.test(yn)&&(yn[0]==='Y')===p.inl)&ok;
    ans=`${(Math.round(p.W*10)/10).toLocaleString('en-AU')} ${p.U.w} at ${p.cg.toFixed(p.U.a==='mm'?0:1)} ${p.U.a}, ${p.inl?'within limits':'OUT of limits'} (the app's W&amp;B sums; slide rule ±0.3%)`; }
  else if(p.type==='xw'){ const xt=v('xw'), ht=v('hw'); let x=num(xt), h=num(ht); if(/T/.test(ht)) h=-Math.abs(h);
    ok=mark('xw',Math.abs(Math.abs(x)-Math.abs(p.xw))<=2&&(!/[LR]/.test(xt)||(/R/.test(xt))===(p.xw>=0)||Math.abs(p.xw)<1))&ok; ok=mark('hw',Math.abs(h-p.hw)<=2)&ok;
    ans=`crosswind ${Math.abs(p.xw).toFixed(0)} kt from the ${p.xw>=0?'right':'left'}, ${p.hw>=0?'headwind':'tailwind'} ${Math.abs(p.hw).toFixed(0)} kt`; }
  else if(p.type==='pa'){ ok=mark('pa',Math.abs(num(v('pa'))-p.v)<=50); ans=`${p.v} ft (${p.e} ${p.q<=1013?'+':'−'} ${Math.abs((1013-p.q)*30)})`; }
  else if(p.type==='tas'){ ok=mark('tas',Math.abs(num(v('tas'))-p.tas)<=Math.max(2,p.tas*0.02))&ok; ok=mark('da',Math.abs(num(v('da'))-p.da)<=400)&ok; ans=`TAS ${Math.round(p.tas)} kt, density altitude ${Math.round(p.da/100)*100} ft`; }
  else { ok=mark('v',Math.abs(num(v('v'))-p.v)<=Math.max(0.5,p.v*0.02)); ans=`${p.v.toFixed(1)} ${p.c[3]}`; }
  ok=!!ok; if(!E6P.done){ E6P.sc.n++; if(ok) E6P.sc.ok++; ls.set('e6bScore',E6P.sc); } E6P.done=true; e6Steps();
  $('e6bPRes').innerHTML= ok? `<span class="good">✓ Right.</span> The app's answer: <b>${ans}</b>.` : `<span class="bad">✕ Not quite.</span> The app's answer: <b>${ans}</b>. Show me sets the computer to it.`;
  $('e6bPCard').querySelector('small').textContent=`· ${E6P.sc.ok} right of ${E6P.sc.n}`; }
function e6Show(){ const p=E6P.p; if(!p) return; const C=E6.pc, m=a=>((a%360)+360)%360;
  if(p.type==='wind'){ E6.pw.solve(p.tc,p.tas,p.wd,p.wk); }
  else if(p.type==='wb'){ p.rows.forEach((r,i)=>E6P.seen.add(i)); C.rot=m(e6L(p.M)-e6L(p.W)); C.cur=C.rot; C.draw();
    $('e6bPRes').innerHTML='Set for the CG: read it over the inner 10, then Check. Moments: '+p.rows.map(r=>`${esc(r.n)} ${Math.round(r.m).toLocaleString('en-AU')}`).join(' · ')+`; total ${Math.round(p.M).toLocaleString('en-AU')}.`; return; }
  else if(p.type==='xw'){ const W=E6.pw, t=p.wd*Math.PI/180; W.dots=[{x:p.wk*Math.sin(t), y:-p.wk*Math.cos(t)}]; W.rotP=p.rh%360; W.draw(); }
  else if(p.Q){ if(p.Q.f==='R'){ C.rot=m(e6L(p.O)-e6L(p.I)); C.cur=e6L(p.O); } else { C.rot=m(e6L(p.R)-e6L(60)); C.cur= p.Q.f==='I'? e6L(p.O) : m(e6L(p.I)+C.rot); } C.draw(); }
  else if(p.type==='pa'){ E6P.hint=true; E6P.all=true; e6Steps(); $('e6bPRes').innerHTML='The working is under each step: type the answer, then Check.'; return; }
  else if(p.type==='tas'){ C.rot=m(p.rot); C.cur=m(e6L(p.cas)+C.rot); C.draw(); }
  else if(!p.c[1]){ C.rot=m(e6L(E6ARR[p.c[0]])-e6L(E6FL)); C.cur=m(e6L(p.x)+C.rot); C.draw(); }
  else { C.rot=m(e6L(E6ARR[p.c[0]])-e6L(p.x)); C.cur=e6L(E6ARR[p.c[1]]); C.draw(); }
  $('e6bPRes').innerHTML='Set up as it should be: read the answer off the computer, then Check.'; }
$('bE6b').onclick=e6Open; $('bAirac').onclick=()=>airacOpen(); $('adArr').onclick=()=>{ if(st.adShown) arrOpen(st.adShown); };
// the card's aerodrome as your Go to (5 Dec 2026, Michael: "Also add a Go to button to the aerodrome card"): the explicit way to
// make a tapped (SELECTED) aerodrome your target. setGo: with a plan, its point in the plan or a direct-to (Resume plan goes back)
$('adGo').onclick=()=>{ const a=st.adShown; if(!a||(GO&&GO.c===a.i)) return; setGo({k:'AD',c:a.i,n:a.n,la:a.la,lo:a.lo}); render(); };
$('arrClose').onclick=()=>$('arrDlg').close(); $('airacClose').onclick=()=>$('airacDlg').close();
$('airacF').addEventListener('click',e=>{ const b=e.target.closest('[data-f]'); if(!b) return; AIRAC.f=b.dataset.f; for(const x of $('airacF').children) x.classList.toggle('on',x===b); airacRender(); });
$('airacGo').onclick=()=>{ $('airacBar').hidden=true; ls.set('airacSeen',AIRAC.key); airacOpen(); }; $('airacX').onclick=()=>{ $('airacBar').hidden=true; ls.set('airacSeen',AIRAC.key); };
setTimeout(airacNotice,6000); $('bHelp').onclick=()=>{ const w=window.open('docs/index.html','_blank'); if(!w) location.href='docs/index.html'; };   /* help pages (app/docs, precached by the service worker) */
$('e6bClose').onclick=()=>$('e6bDlg').close();
$('e6bSeg').addEventListener('click',e=>{ const b=e.target.closest('[data-t]'); if(b) e6Tab(b.dataset.t); });
$('e6bComp').addEventListener('click',e=>{ const b=e.target.closest('[data-c]'); if(!b) return; const k=b.dataset.c, C=E6.comp;
  if(k==='gs') C.setIndex(st.gs>20? st.gs : +ls.get('pcGs',90)||90); else if(k==='fuel') C.setIndex(+ls.get('pcBurn',0)||60); else { C.rot=0; C.cur=e6L(30); C.draw(); } });
$('e6bShowC').onchange=()=>{ E6.comp.show=$('e6bShowC').checked; E6.comp.draw(); };
$('e6bWind').addEventListener('click',e=>{ const b=e.target.closest('[data-w]'); if(!b) return; const k=b.dataset.w, W=E6.wind;
  if(k==='mark'){ W.mark=!W.mark; b.classList.toggle('on',W.mark); } else if(k==='xw'){ W.xw=!W.xw; b.classList.toggle('on',W.xw); W.draw(); } else if(k==='erase'){ W.dots=[]; W.draw(); } else { W.dots=[]; W.rotP=0; W.G=100; W.draw(); } });
$('e6bWindSvg').addEventListener('pointerup',()=>{ const b=$('e6bWind').querySelector('[data-w="mark"]'); b.classList.toggle('on',E6.wind.mark); });
$('e6bShowW').onchange=()=>{ E6.wind.show=$('e6bShowW').checked; E6.wind.draw(); };
$('e6bPTools').addEventListener('click',e=>{ const b=e.target.closest('[data-pw]'); if(!b) return; if(b.dataset.pw==='mark'){ E6.pw.mark=!E6.pw.mark; b.classList.toggle('on',E6.pw.mark); } else { E6.pw.dots=[]; E6.pw.draw(); } });
$('e6bPWSvg').addEventListener('pointerup',()=>{ $('e6bPTools').querySelector('[data-pw="mark"]').classList.toggle('on',E6.pw.mark); });
$('e6bProb').addEventListener('click',e=>{ const b=e.target.closest('[data-p]'); if(!b) return; const k=b.dataset.p;
  if(k==='hint'){ E6P.hint=true; e6Steps(); } else if(k==='show') e6Show(); else if(k==='check') e6Check(); else if(k==='next') e6New(); });
$('e6bPType').onchange=e6New; $('e6bPSrc').onchange=()=>{ E6P.legI=0; e6New(); };
$('e6bPAns').addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); e6Check(); } });
bootOffline();   // app started: the loading screen goes once the offline content is stored (or Start now)
