"""Data for the New Zealand app (nz/): python3 tools/nzdata.py SRCDIR [--fetch] [--epoch 2027.0]

SRCDIR holds (none of it goes in the repo):
  nz.txt                   the airspace, OpenAir: the Gliding New Zealand file, compiled from the CAA NZ Air Navigation Register
                           (https://gliding.co.nz -> airspace files). The owner has permission to use it (29 Dec 2026).
  airports.csv runways.csv airport-frequencies.csv    OurAirports (public domain), https://ourairports.com/data/
  gaz.csv                  LINZ New Zealand Gazetteer (CC BY 4.0), https://gazetteer.linz.govt.nz/gaz.csv
  coast.json urban.json lines.json    fetched with --fetch from the publishers' own ArcGIS services:
     LINZ NZ Coastline (CC BY 4.0) · Stats NZ Urban Rural 2023 (CC BY 4.0) · Transpower Transmission Lines (CC BY 4.0)

Writes nz/data.json, nz/urban.json, nz/powerlines.json and SRCDIR/rings.json (then: python3 tools/coast.py --rings
SRCDIR/rings.json --out nz/coast --src "LINZ ..."). Then python3 tools/assemble.py --nz.

Airspace rows are the app's: [class, name, lo, loKind, hi, hiKind, freq, poly, extra]
  CTR/CTA -> CTR (extra.cc = class) / C / D · R -> R · danger and military -> Q · MBZ, CFZ -> BA with extra.z 'MBZ'|'CFZ'
  gliding areas and transit lanes -> I (information only) with extra.z 'GAA'|'T' · extra.tm 1 = transponder mandatory
  extra.uh 1 = the file gives no upper limit ("FL 999": unspecified or variable) -> the app says to see the chart.
  FIS areas -> FIA (extra.fn = the chart's note); extra.call, .int (minutes between reports), .tm [from, to] ft, .ht / .lt (limit in words)
Nothing is made up: an area without a frequency in the file has none here.

tools/nzhems.json (from tools/nzhems.py: ENR 3.4, IFR rescue helicopter routes) goes in as 'hr'.
tools/nzaip.json (from tools/nzaip.py: the AIP New Zealand and NZANR PDFs) is laid over that by official(), and wins: tower,
approach, ground, ATIS, AWIB and flight service frequencies (GEN 3.7), FIS areas (GEN 3.4), right-hand circuits (NZANR Part 93), and
the register's own limits, boundaries, calls, reporting intervals, authorities and hours (NZANR Part 71). OurAirports is left only
where those have nothing (runways, unattended aerodromes), still tagged unofficial.
"""
import collections, csv, json, math, os, re, sys, time, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'nz')
R = 3440.065

# ---------- OpenAir ----------
CO = re.compile(r'(\d+):(\d+):(\d+(?:\.\d+)?)\s*([NS])\s+(\d+):(\d+):(\d+(?:\.\d+)?)\s*([EW])')
def coords(t):
    out = []
    for a, b, c, h, d, e, f, k in CO.findall(t):
        la = int(a) + int(b) / 60 + float(c) / 3600; lo = int(d) + int(e) / 60 + float(f) / 3600
        out.append((-la if h == 'S' else la, -lo if k == 'W' else lo))
    return out
def dest(la, lo, brg, nm):
    d = nm / R; b = math.radians(brg); p = math.radians(la)
    q = math.asin(math.sin(p) * math.cos(d) + math.cos(p) * math.sin(d) * math.cos(b))
    l = math.radians(lo) + math.atan2(math.sin(b) * math.sin(d) * math.cos(p), math.cos(d) - math.sin(p) * math.sin(q))
    return math.degrees(q), math.degrees(l)
def distbrg(a, b):
    p1, p2, dl = math.radians(a[0]), math.radians(b[0]), math.radians(b[1] - a[1])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    y = math.sin(dl) * math.cos(p2); x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return 2 * R * math.asin(math.sqrt(h)), math.degrees(math.atan2(y, x)) % 360
def limit(t):
    t = t.strip().upper()
    if t in ('SFC', 'GND'): return 0, 'SFC'
    m = re.match(r'FL\s*(\d+)$', t)
    if m: v = int(m[1]) * 100; return (None, 'UNSPEC') if v >= 99900 else (v, 'FL')
    m = re.match(r'(\d+)\s*(FT)?\s*(AMSL|MSL|AGL|GND)?$', t)
    if not m: raise ValueError('limit ' + t)
    return int(m[1]), 'AGL' if m[3] in ('AGL', 'GND') else 'AMSL'
def openair(path):
    A, cur, eff, V = [], None, '', {}
    for ln in open(path, encoding='latin1'):
        ln = ln.strip()
        m = re.match(r'\*Effective (.+)', ln)
        if m and not eff: eff = m[1].strip()
        if not ln or ln[0] == '*': continue
        k, _, v = ln.partition(' '); v = v.strip()
        if k == 'AC': cur = {'ac': v, 'p': []}; A.append(cur); V = {'D': 1}
        elif k in ('AY', 'AN', 'AH', 'AL'): cur[k.lower()] = v
        elif k == 'V':
            if v.startswith('X='): V['X'] = coords(v)[0]
            elif v.startswith('D='): V['D'] = -1 if '-' in v else 1
        elif k == 'DP': cur['p'] += coords(v)
        elif k == 'DC': cur['p'] += [dest(*V['X'], b, float(v)) for b in range(0, 360, 6)]
        elif k == 'DB':
            a, b = coords(v); (r1, b1), (r2, b2) = distbrg(V['X'], a), distbrg(V['X'], b)
            sw = ((b2 - b1) if V['D'] > 0 else (b1 - b2)) % 360 or 360; n = max(2, int(sw / 5) + 1)
            cur['p'] += [a] + [dest(*V['X'], b1 + V['D'] * sw * i / n, r1 + (r2 - r1) * i / n) for i in range(1, n)] + [b]
        else: raise ValueError('unknown record: ' + ln)
    return A, eff
def dp(p, tol):   # Douglas-Peucker, degrees (longitude scaled)
    if len(p) < 5: return p
    c = math.cos(math.radians(p[0][0])); keep = {0, len(p) - 1}; st = [(0, len(p) - 1)]
    while st:
        a, b = st.pop(); ax, ay, bx, by = p[a][1] * c, p[a][0], p[b][1] * c, p[b][0]; dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy); m, mi = 0, -1
        for i in range(a + 1, b):
            x, y = p[i][1] * c - ax, p[i][0] - ay; d = abs(dy * x - dx * y) / L if L else math.hypot(x, y)
            if d > m: m, mi = d, i
        if m > tol: keep.add(mi); st += [(a, mi), (mi, b)]
    return [q for i, q in enumerate(p) if i in keep]
def airspace(path, twr):
    raw, eff = openair(path); out = []; seen = collections.Counter()
    for a in raw:
        n, ac, ay = a['an'], a['ac'], a['ay']; f = re.search(r'(\d{3}\.\d{1,3})\s*M?H', n); f = f[1] if f else None
        tm = 1 if 'Transponder Mandatory' in n else 0
        m = re.match(r'(NZ[A-Z]) ?(\d+(?:_[A-Z0-9]+)?)\s*-?\s*(.*)$', n)
        if n.startswith('Combined NZA') and ay == 'CTA': m = re.match(r'(Combined) (NZA)()', n)   # high-level control areas joined in the file
        if not m: raise ValueError('name ' + n)
        if m[1] == 'Combined': m = {1: 'NZA', 2: re.search(r'\d+', n)[0], 3: 'NEW ZEALAND'}
        ident = m[1] + m[2]; nm = re.sub(r'\s*-\s*Transponder Mandatory', '', re.sub(r'\s*-?\s*\d{3}\.\d+\s*M?Hz?\s*$', '', m[3])).strip(' -')
        x = {'id': ident}
        if tm: x['tm'] = 1
        if ay in ('CTR', 'CTA'):
            base = re.sub(r'\s*-\s*CT[RA] [A-Z]$', '', nm)
            if ay == 'CTR':
                k = 'CTR'; x['cc'] = ac; t = next((v for w, v in twr.items() if base.startswith(w)), None)
                if t: x['u'] = [[t[0] + ' Tower', t[1]]]
            else: k = ac
            nm = base + ' ' + ay
        elif ay == 'R': k = 'R'; nm = ident + ' ' + nm
        elif ay in ('Q', 'P'): k = 'Q'; nm = ident + ' ' + nm; x['mil'] = 1 if ident.startswith('NZM') else 0
        elif ay in ('RMZ', 'TMZ'):
            k = 'BA'; z = re.search(r'\b(MBZ|CFZ)$', nm); x['z'] = z[1] if z else {'RMZ': 'MBZ', 'TMZ': 'CFZ'}[ay]; nm = re.sub(r'\s*(MBZ|CFZ)$', '', nm)
        elif ay in ('GSEC', 'LTA'): k = 'I'; x['z'] = 'GAA' if ay == 'GSEC' else 'T'
        else: raise ValueError('class ' + ac + '/' + ay)
        if ac == 'F': x['tmp'] = 1   # added for gliding contests: active only as notified
        lo, lok = limit(a['al']); hi, hik = limit(a['ah'])
        if hi is None: hi, hik = 99999, 'AMSL'; x['uh'] = 1
        p = a['p']
        if len(p) > 1 and p[0] == p[-1]: p = p[:-1]
        p = [[round(la, 5), round(lo_, 5)] for la, lo_ in dp(p + p[:1], 0.0002)[:-1]]
        if len(p) < 3 or any(not (-60 < q[0] < -25 and (160 < q[1] <= 180 or q[1] < -170)) for q in p): raise ValueError('shape ' + n)
        out.append([k, nm, lo, 'FL' if lok == 'FL' else lok if lok != 'SFC' else 'AMSL', hi, hik, f, p, x]); seen[k + ('/' + x['z'] if 'z' in x else '')] += 1
    print('airspace', len(out), dict(seen), 'effective', eff); return out, eff

# ---------- aerodromes ----------
# names said on the radio where OurAirports' differ; the control zone names (from the airspace file) decide the tower ones
NAMES = {'NZAA': 'AUCKLAND', 'NZWP': 'WHENUAPAI', 'NZHN': 'HAMILTON', 'NZTG': 'TAURANGA', 'NZRO': 'ROTORUA', 'NZGS': 'GISBORNE', 'NZNR': 'NAPIER',
         'NZNP': 'NEW PLYMOUTH', 'NZOH': 'OHAKEA', 'NZPM': 'PALMERSTON NORTH', 'NZWN': 'WELLINGTON', 'NZNS': 'NELSON', 'NZWB': 'WOODBOURNE',
         'NZCH': 'CHRISTCHURCH', 'NZQN': 'QUEENSTOWN', 'NZDN': 'DUNEDIN', 'NZNV': 'INVERCARGILL'}
SFC = [('c', r'^(gr|tur|gvl|grav|dirt|sand|lime|gre|soil|b/gr)'), ('b', r'^con'), ('a', r'^(asp|bit|seal|paved|tar|chip|b$)')]
def aerodromes(d):
    rd = lambda f: list(csv.DictReader(open(os.path.join(d, f), encoding='utf-8')))
    A = {}; idx = {}
    for x in rd('airports.csv'):
        if x['iso_country'] != 'NZ' or x['type'] == 'closed': continue
        la, lo = float(x['latitude_deg']), float(x['longitude_deg'])
        if not (-48 < la < -34 and 166 < lo < 179): continue   # mainland (no terrain, coast or variation beyond it here)
        code = next((c for c in (x['icao_code'], x['gps_code'], x['local_code'], x['ident']) if re.match(r'NZ[A-Z]{2}$', c or '')), x['ident'])
        if code in A: print('  duplicate code', code, x['name'], '/', A[code]['n']); code = x['ident']
        a = {'i': code, 'n': NAMES.get(code, x['name'].upper()), 'la': round(la, 5), 'lo': round(lo, 5), 's': 'o'}
        if x['elevation_ft']: a['e'] = int(float(x['elevation_ft']))
        if x['type'] == 'heliport': a['t'] = 'H'
        A[code] = a; idx[x['ident']] = a
    for x in rd('airport-frequencies.csv'):
        a = idx.get(x['airport_ident']); m = re.match(r'(\d{3})(?:\.(\d+))?$', x['frequency_mhz'])
        if not a or not m: continue
        f = m[1] + '.' + (m[2] or '0').rstrip('0').ljust(1, '0'); t, ds = x['type'], x['description'].strip()
        if not 118 <= float(f) < 137: continue
        if t in ('CTAF', 'ATF', 'MBZ', 'CFZ', 'CTAF (MBZ)', 'CTAF (CFZ)', 'Unattended', 'UNIC'): a.setdefault('c', f); a['cS'] = 'O'
        elif t == 'ATIS' and a['i'] in NAMES: a.setdefault('a', []).append(f) if f not in a.get('a', []) else None; a['aS'] = 'O'
        elif t == 'AWIB': a['w'] = f; a['wS'] = 'O'
        elif a['i'] in NAMES and t in ('TWR', 'GND', 'APP', 'CLD', 'DLV', 'Delivery'):
            k = {'CLD': 'DEL', 'DLV': 'DEL', 'Delivery': 'DEL'}.get(t, t); nm = ds if len(ds) > 4 and ds.upper() not in ('CLNC DEL', 'DELIVERY') else a['n'] + ' ' + {'TWR': 'TOWER', 'GND': 'GROUND', 'APP': 'APPROACH', 'DEL': 'DELIVERY'}[k]
            if [k, nm, f] not in a.get('x', []): a.setdefault('x', []).append([k, nm, f]); a['xS'] = 'O'
    for x in rd('runways.csv'):
        a = idx.get(x['airport_ident'])
        if not a or x['closed'] == '1' or 'delete' in x['surface'].lower() or a.get('t') == 'H': continue
        l, h = x['le_ident'].strip().upper(), x['he_ident'].strip().upper()
        if not (re.match(r'(0[1-9]|[12]\d|3[0-6])[LRC]?$', l) and re.match(r'(0[1-9]|[12]\d|3[0-6])[LRC]?$', h)): continue
        L = round(float(x['length_ft']) * 0.3048) if x['length_ft'] else 0; W = round(float(x['width_ft']) * 0.3048) if x['width_ft'] else None
        s = next((c for c, p in SFC if re.match(p, x['surface'].lower())), '')
        if x['le_latitude_deg'] and x['he_latitude_deg']:
            e = [round(float(x[q]), 6) for q in ('le_latitude_deg', 'le_longitude_deg', 'he_latitude_deg', 'he_longitude_deg')]; sch = 0
            if distbrg((e[0], e[1]), (a['la'], a['lo']))[0] > 4: continue
        else:
            b = int(l[:2]) * 10 + 21; half = (L or 600) / 1852 / 2; p, q = dest(a['la'], a['lo'], b + 180, half), dest(a['la'], a['lo'], b, half); e = [round(v, 6) for v in (*p, *q)]; sch = 2
        r = [l, h, *e, L or None, s, W, 'O'] + ([sch] if sch else [])
        if not any(q[0] == l for q in a.get('rw', [])): a.setdefault('rw', []).append(r)
    L = sorted(A.values(), key=lambda a: a['i']); print('aerodromes', len(L), 'heliports', sum(a.get('t') == 'H' for a in L), 'with runways', sum('rw' in a for a in L), 'towers', [a['i'] for a in L if any(x[0] == 'TWR' for x in a.get('x', []))])
    return L

# ---------- the official data (tools/nzaip.json) ----------
def official(ap, asp, J):
    A = {a['i']: a for a in ap}
    for i, L in J['ats'].items():
        a = A[i]; old = {(x[0], x[2]) for x in a.pop('x', [])}; a.pop('xS', None); new = {f for _, _, f, _ in L}; x = [[k, n, f, h] for k, n, f, h in L if k not in ('ATIS', 'AWIB')]
        if x: a['x'] = x; a['xS'] = 'Z'
        for k, q in (('ATIS', 'a'), ('AWIB', 'w')):
            v = [f for s, _, f, _ in L if s == k]
            if v: a[q] = v if q == 'a' else v[0]; a[q + 'S'] = 'Z'
        gone = sorted(f'{k} {f}' for k, f in old if f not in new)
        if gone: a['oa'] = gone; print('  OurAirports differs from GEN 3.7 at', i, gone)
    for i, L in J['rh'].items():
        a = A.get(i)
        if not a: print('  right-hand circuits for', i, L, ': not in the aerodrome list'); continue
        E = {e for r in a.get('rw', []) for e in r[:2]}; a['cct'] = {d: ['R', 'Right-hand circuit (NZANR Part 93)'] for d in L if d in E}; a['rh'] = [d for d in L if d not in E]
        for k in ('cct', 'rh'): a.pop(k) if not a[k] else 0
    sua, moved = {}, 0
    for z in asp:
        g = J['reg'].get(z[8]['id']); x = z[8]
        if not g or z[1].startswith('NEW ZEALAND '): continue   # several control areas joined in the file carry the first one's number: that one's own outline must not replace the whole
        if g.get('p'): z[7] = [[round(v, 5) for v in q] for q in dp(g['p'] + g['p'][:1], 0.0001)[:-1]]; moved += 1
        if g['lo']: z[2:4] = [g['lo'][0] * (100 if g['lo'][1] == 'FL' else 1), 'FL' if g['lo'][1] == 'FL' else 'AMSL']
        if g['hi'] and g['hi'][0] < (999 if g['hi'][1] == 'FL' else 99900): z[4:6] = [g['hi'][0] * (100 if g['hi'][1] == 'FL' else 1), 'FL' if g['hi'][1] == 'FL' else 'AMSL']; x.pop('uh', None)
        m = re.match(r'(\d{3,5}) ?ft', g.get('hiT', ''))
        if m: z[4:6] = [int(m[1]), 'AMSL']; x.pop('uh', None)
        base = lambda t: 'base of controlled airspace' if re.match(r'LL CA|Lower limit of controlled', t, re.I) else t
        for k, v in (('ht', g.get('hiT') and base(g['hiT'])), ('lt', g.get('loT') and base(g['loT'])), ('call', g.get('call')), ('int', g.get('int')), ('tm', g.get('tm'))):
            if v: x[k] = v
        if (g.get('hr') or 'H24') != 'H24': x['hr'] = g.get('hrT') or g['hr']
        if z[0] == 'Q' or g.get('act'):   # who to ask
            sua[x['id']] = {k: v for k, v in (('st', ''), ('lim', ''), ('hr', g.get('hr', '')), ('auth', g.get('auth', '')), ('ph', g.get('tel', '')), ('act', g.get('act', ''))) if v or k in ('st', 'lim')}
        if z[0] == 'I' and g.get('atc'): x['atc'] = g['atc']
    for u, f, lrg, p, note in sorted(J['fis'], key=lambda q: abs(area(q[3]))): asp.append(['FIA', (u or 'No reliable coverage').upper(), 0, 'AMSL', None, 'BCTA', f, p, {k: v for k, v in (('fn', note), ('lrg', lrg)) if v}])
    # (smallest first: the first one holding a point is used, and Napier's 124.8 area lies inside the 125.6 one)
    for i, g in J['reg'].items():   # low flying zones: only in the register
        if i.startswith('NZL') and g.get('p') and g['hi']: asp.append(['I', f"{i} {g['n']}", 0, 'AMSL', g['hi'][0], 'AGL', None, g['p'], {k: v for k, v in (('id', i), ('z', 'LFZ'), ('ap', g.get('ap')), ('ag', g['ag'])) if v}])
    print('official data: services at', len(J['ats']), 'aerodromes, right-hand circuits at', sum('cct' in a or 'rh' in a for a in ap), ', boundaries', moved, ', danger/military contacts', len(sua), ', FIS areas', len(J['fis'])); return sua

# ---------- open data services ----------
def arcgis(url, fields, tol, where='1=1'):
    out, off = [], 0
    while True:
        q = urllib.parse.urlencode({'where': where, 'outFields': fields, 'returnGeometry': 'true', 'outSR': 4326, 'maxAllowableOffset': tol, 'geometryPrecision': 5,
                                    'resultOffset': off, 'resultRecordCount': 1000, 'orderByFields': 'OBJECTID', 'f': 'json'})
        for k in range(4):
            try:
                j = json.load(urllib.request.urlopen(url + '/query?' + q, timeout=90))
                if 'error' in j: raise RuntimeError(j['error'])
                break
            except Exception as e:
                if k == 3: raise
                print('retrying after', e); time.sleep(3 * (k + 1))
        f = j.get('features', []); out += f; print(' ', url.split('/services/')[1].split('/')[0], len(out), flush=True)
        if len(f) < 1000 and not j.get('exceededTransferLimit'): return out
        off += len(f)
def fetch(d):
    sv = lambda n, v: json.dump(v, open(os.path.join(d, n), 'w'), separators=(',', ':'))
    sv('lines.json', arcgis('https://services3.arcgis.com/AkUq3zcWf7TVqyR9/arcgis/rest/services/TransmissionLines/FeatureServer/0', '*', 0.0002))
    sv('urban.json', arcgis('https://services2.arcgis.com/vKb0s8tBIA3bdocZ/arcgis/rest/services/Urban_Rural_Areas_2023/FeatureServer/0', 'OBJECTID,UR2023_V1_00_NAME,IUR2023_V1_00_NAME', 0.0004, "IUR2023_V1_00_NAME LIKE '%urban area%' OR IUR2023_V1_00_NAME='Rural settlement'"))
    sv('coast.json', arcgis('https://services.arcgis.com/xdsHIIxuCWByZiCB/arcgis/rest/services/LINZ_NZ_Coastline/FeatureServer/0', 'OBJECTID', 0.0001, 'Shape__Area>3000'))
area = lambda r: sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r))) / 2
def urban(d):
    out = []; K = {'Major': 'M', 'Large': 'M', 'Medium': 'U', 'Small': 'U', 'Rural': 'L'}
    for f in json.load(open(os.path.join(d, 'urban.json'))):
        a = f['attributes']; k = K.get(a['IUR2023_V1_00_NAME'].split()[0].title()); rr = (f.get('geometry') or {}).get('rings', [])
        rings = [[v for lo, la in r for v in (round(la * 1e4), round(lo * 1e4))] for r in rr if len(r) > 3 and area(r) > 0 and abs(area(r)) > 2e-6]   # Esri: outer rings clockwise = positive here
        rings = [r for r in rings if all(1650000 < v < 1800000 for v in r[1::2])]
        if not k or not rings: continue
        las = [v for r in rings for v in r[::2]]; los = [v for r in rings for v in r[1::2]]; out.append([a['UR2023_V1_00_NAME'], k, [min(las), max(las), min(los), max(los)], rings])
    print('urban areas', len(out)); return out
def places(d, urb):
    got = {u[0].upper() for u in urb}; out, seen = [], set()
    for x in csv.DictReader(open(os.path.join(d, 'gaz.csv'), encoding='utf-8-sig')):
        if x['feat_type'] not in ('Locality', 'Suburb', 'Town', 'City', 'Village') or re.search('Replaced|Discontinued|Original', x['status']) or not x['crd_latitude']: continue
        la, lo, n = float(x['crd_latitude']), float(x['crd_longitude']), x['name'].strip()
        if not (-48 < la < -34 and 166 < lo < 179) or n.upper() in got: continue
        k = (n, round(la, 1), round(lo, 1))
        if k in seen: continue
        seen.add(k); out.append([n, round(la * 1e4), round(lo * 1e4), x['land_district']])
    out.sort(); print('places', len(out)); return out
def lines(d):
    L = []
    for f in json.load(open(os.path.join(d, 'lines.json'))):
        a = f['attributes']; t = str(a.get('type')).upper()
        if 'CABLE' in t or 'UNDERG' in t or 'SUBMARINE' in t or 'DECOM' in str(a.get('status')).upper(): continue
        for p in (f.get('geometry') or {}).get('paths', []):
            q, px, py = [], 0, 0
            for x, y in p: X, Y = round(x * 1e5), round(y * 1e5); q += [X - px, Y - py]; px, py = X, Y
            m = re.search(r'\d+', str(a.get('designvolt') or ''))
            if len(q) >= 4: L.append([int(m[0]) if m else 0, 0, 0, q])
    print('power lines', len(L), collections.Counter(x[0] for x in L)); return L

def main():
    d = sys.argv[1]; ep = float(sys.argv[sys.argv.index('--epoch') + 1]) if '--epoch' in sys.argv else 2027.0
    if '--fetch' in sys.argv: fetch(d)
    J = json.load(open(os.path.join(HERE, 'nzaip.json'))); ap = aerodromes(d); official(ap, [], J); twr = {a['n']: (a['n'].title(), next(x[2] for x in a['x'] if x[0] == 'TWR')) for a in ap if any(x[0] == 'TWR' for x in a.get('x', []))}
    asp, eff = airspace(os.path.join(d, 'nz.txt'), twr)
    sua = official(ap, asp, {**J, 'ats': {}, 'rh': {}})
    zones = {x[1] for x in asp if x[0] == 'CTR'}; print('control zones without a tower entry:', sorted(z for z in zones if not any(z.startswith(w) for w in twr)))
    print('towers without a control zone:', sorted(w for w in twr if not any(z.startswith(w) for z in zones)))
    from pygeomag import GeoMag
    g = GeoMag(); var = dict(la0=-48, lo0=165, st=1, epoch=ep, g=[[round(g.calculate(glat=la, glon=lo, alt=0, time=ep).d, 1) for lo in range(165, 181)] for la in range(-48, -32)])
    urb = urban(d); dt = time.strptime(eff, '%d %B %Y'); cyc = time.strftime('%d %b %Y', dt).upper()
    os.makedirs(OUT, exist_ok=True); w = lambda n, v: (open(os.path.join(OUT, n), 'w').write(json.dumps(v, ensure_ascii=False, separators=(',', ':'))), print(n, os.path.getsize(os.path.join(OUT, n)) // 1024, 'KB'))
    w('data.json', {'built': time.strftime('%Y-%m-%d'), 'meta': {'nz': cyc, 'airspace': 'CAA NZ', 'aip': J['eff'][-1], 'oa': time.strftime('%Y-%m-%d', time.gmtime(os.path.getmtime(os.path.join(d, 'airports.csv'))))},
                    'ap': ap, 'sec': [], 'bnd': {}, 'asp': asp, 'vw': [], 'na': [], 'iw': [], 'sua': {'areas': sua, 'ra': {}}, 'fisBad': J['bad'], 'hr': json.load(open(os.path.join(HERE, 'nzhems.json'))), 'pla': [[i, g['n'], *g['at'], g['ag']] for i, g in J['reg'].items() if 'at' in g], 'var': var})
    w('urban.json', {'urb': urb, 'sal': places(d, urb)})
    w('powerlines.json', {'src': 'Transpower New Zealand, Transmission Lines (CC BY 4.0)', 'got': time.strftime('%Y-%m-%d'), 'l': lines(d)})
    rings = [{'r': r} for f in json.load(open(os.path.join(d, 'coast.json'))) for r in (f.get('geometry') or {}).get('rings', []) if len(r) > 3 and area(r) > 0 and all(165 < p[0] < 180 for p in r)]
    json.dump({'rings': rings}, open(os.path.join(d, 'rings.json'), 'w')); print('coast rings', len(rings))
if __name__ == '__main__': main()
