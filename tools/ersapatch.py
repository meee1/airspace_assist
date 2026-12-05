"""Apply the ERSA / DAH parser fixes of 5 Dec 2026 to a data file that is already built, without a full build_data.py run (the
vatSys / OurAirports inputs aren't on every computer). The next full build gets all of this from ersa.py / dah.py / build_data.py
directly; this only adds what is missing and never changes a value the data file already has.

    python3 tools/ersapatch.py data/aip/txt/ersa_rds_index_<cycle>.txt data/aip/DAH_<cycle>.pdf app/data-next.json

Added, for ERSA aerodromes (s == 'E'):
  - runways ERSA writes as a sentence ("RWY 17/35 1,000M. Unrated Sealed ...", Tyabb and 27 others), placed as build_data.py
    places an ERSA runway without DAH thresholds: centred on the ERSA ARP along the designator heading (magnetic + variation),
    schematic flag 2; 600 m long when ERSA gives no length
  - length / surface / width of a runway the data has without them, when ERSA now gives them (same designators)
  - COMM services ersa.py didn't read before (ACC, TFC, PRM, BMN -> FINAL, COORD, APRON, RANGE, BASE, GND), into x
  - circuit sides read since (RH / LH abbreviations, both sides in one sentence), for runway ends with none
  - AWIS on a navaid frequency (wn), e.g. Avalon 116.1
and DAH navaids the parser missed (a type joined to the name: 'GROOTE EYLANDT DME'), with the ERSA frequency, and DAH airspace along a
shoreline that tools/shore.py traced (Darling Harbour: SYDNEY CTA C01B, R407A SYDNEY).
"""
import io, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ersa

NEW_X = (('gnd', 'GND'), ('acc', 'ACC'), ('tfc', 'TFC'), ('prm', 'PRM'), ('bmn', 'FINAL'), ('coord', 'COORD'), ('apron', 'APRON'), ('range', 'RANGE'), ('base', 'BASE'))

def dest(la, lo, brg, nm):   # same as build_data._dest
    p1, l1, b_, d = math.radians(la), math.radians(lo), math.radians(brg), nm / 3440.065
    p2 = math.asin(math.sin(p1) * math.cos(d) + math.cos(p1) * math.sin(d) * math.cos(b_))
    l2 = l1 + math.atan2(math.sin(b_) * math.sin(d) * math.cos(p1), math.cos(d) - math.sin(p1) * math.sin(p2))
    return math.degrees(p2), math.degrees(l2)

def main(txtp, dahp, datap):
    txt = io.open(txtp, encoding='utf-8', errors='replace').read()
    E = ersa.parse(txt)
    D = json.load(open(datap, encoding='utf-8')); n = {}
    def note(k, icao): n.setdefault(k, []).append(icao)
    APS = {a['i']: a for a in D['ap']}
    # an ERSA entry the data doesn't have as ERSA: ersa.py skipped it (Rose Bay, after the very short Romsey entry): the ERSA
    # fields as build_data.py writes them; 'cc' (the chart CTAF, only used without an ERSA one) goes
    for icao, r in E.items():
        ap = APS.get(icao)
        if ap and ap.get('s') == 'E': continue
        if not ap: ap = APS[icao] = dict(i=icao); D['ap'].append(ap)
        ap.update(n=r['n'], la=r['la'], lo=r['lo'], e=r.get('e', ap.get('e')), s='E')
        for k3 in ('cat', 'st', 'utc', 'cnotes', 'proc', 'keys', 'cct', 'var', 'fia'):
            if r.get(k3) is not None: ap[k3] = r[k3]
        if r.get('ctaf'): ap['c'] = r['ctaf']; ap['cS'] = 'E'; ap['afru'] = r.get('afru', 0); ap.pop('cc', None)
        if r.get('awis'): ap['w'] = r['awis']; ap['wS'] = 'E'
        x = [[T, svc, f, nt] for key, T in (('twr', 'TWR'), ('smc', 'GND'), ('acd', 'DEL'), ('app', 'APP'), ('dep', 'DEP'), ('unicom', 'UNICOM'), ('afis', 'AFIS')) for svc, f, nt in r.get(key, [])]
        if x: ap['x'] = x; ap['xS'] = 'E'
        note('ERSA entry added', f"{icao} {r['n']} CTAF {r.get('ctaf')}")
    for ap in D['ap']:
        r = E.get(ap['i'])
        if not r or ap.get('s') != 'E': continue
        # runways
        if r.get('rw'):
            if not ap.get('rw'):
                out = []
                for d1, d2, brg, ln, su, wd in r['rw']:
                    brgM = brg if brg is not None else int(d1[:2]) * 10
                    brgT = (brgM + r.get('var', 0)) % 360; L = (ln or 600) / 1852
                    a1 = dest(r['la'], r['lo'], brgT + 180, L / 2); a2 = dest(r['la'], r['lo'], brgT, L / 2)
                    out.append([d1, d2, round(a1[0], 6), round(a1[1], 6), round(a2[0], 6), round(a2[1], 6), ln, su, wd, 'ERSA', 2 if brg is None or not ln else 1])
                ap['rw'] = out; note('runways added', ap['i'])
            else:
                for x in ap['rw']:
                    ph = next((p for p in r['rw'] if {p[0], p[1]} == {x[0], x[1]}), None)
                    if not ph: continue
                    if x[6] is None and ph[3]: x[6] = ph[3]; note('runway length filled', ap['i'] + ' ' + x[0] + '/' + x[1])
                    if x[7] is None and ph[4]: x[7] = ph[4]
                    if x[8] is None and ph[5]: x[8] = ph[5]
        # COMM services
        xs = ap.get('x') or []; have = {(e[0], e[2]) for e in xs}
        add = [[T, svc, f, nt] for key, T in NEW_X for svc, f, nt in r.get(key, []) if (T, f) not in have]
        if add:
            ap['x'] = xs + add; ap.setdefault('xS', 'E'); note('services added', ap['i'] + ' ' + ' '.join(e[0] + ' ' + e[2] for e in add))
        # circuits
        if r.get('cct'):
            c = ap.get('cct') or {}; new = {d: v for d, v in r['cct'].items() if d not in c}
            if new: c.update(new); ap['cct'] = c; note('circuit sides added', ap['i'] + ' ' + ' '.join(d + v[0] for d, v in new.items()))
        if r.get('awisnav') and not ap.get('wn'): ap['wn'] = r['awisnav']; note('AWIS on a navaid', ap['i'] + ' ' + ' '.join(r['awisnav']))
    # DAH navaids
    if dahp:
        import dah, dah_text
        lines = dah_text.dah_lines(dahp) if dahp.lower().endswith('.pdf') else open(dahp).read().splitlines()
        en = ersa.navaids(txt); have = {(x[0], x[1]) for x in D['na']} | {(x[0], t) for x in D['na'] if x[1] == 'VOR/DME' for t in ('VOR', 'DME')}
        for ident, typ, name, la, lo in dah.navaids(lines):
            if (ident, typ) in have: continue
            if any(x[0] == ident and abs(x[3] - la) + abs(x[4] - lo) < 0.01 and {x[1], typ} <= {'VOR', 'DME', 'VOR/DME'} for x in D['na']): continue
            D['na'].append([ident, typ, name, la, lo, (en.get((ident, typ)) or [None])[0]]); note('navaids added', f'{ident} {typ} {name}')
        # DAH airspace along a shoreline (tools/shore.py: SYDNEY CTA C01B, R407A SYDNEY over Darling Harbour), missing because
        # its two points don't make an area: added as build_data.py writes it; a class C step's ERSA units ('u') are copied from
        # another step of the same CTA (build_data.py looks them up in the ERSA)
        import openair
        names = {a[1] for a in D['asp']}
        for r in dah.parse(lines):
            if not r.get('shore') or r['name'] in names: continue
            lo, lok = dah.parse_limit(r['al']); hi, hik = dah.parse_limit(r['ah'])
            x = {'sh': 'OSM'}
            if r.get('ctrcls'): x['cc'] = r['ctrcls']
            if r.get('status'): x['st'] = r['status']
            if r['cls'] in ('C', 'D'):
                pre = r['name'].rsplit(' ', 1)[0]
                sib = next((a for a in D['asp'] if a[0] == r['cls'] and a[1].startswith(pre + ' ') and a[8].get('u')), None)
                if sib: x['u'] = sib[8]['u']
            poly = [[round(p, 4), round(q, 4)] for p, q in openair.simplify(r['poly'], 0.0001)]
            D['asp'].append([r['cls'], r['name'], lo, lok, hi, hik, r['freq'], poly, x]); note('airspace added (shoreline)', f"{r['cls']} {r['name']} {r['al']}-{r['ah']} {len(poly)} points")
    json.dump(D, open(datap, 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    for k, v in n.items(): print(f'{k}: {len(v)}\n   ' + '\n   '.join(v))

if __name__ == '__main__':
    a = sys.argv[1:]
    main(a[0], a[1] if len(a) > 2 else None, a[-1])
