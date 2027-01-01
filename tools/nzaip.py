"""AIP New Zealand / NZANR PDFs -> tools/nzaip.json, used by tools/nzdata.py (nz/data.json).

  python3 tools/nzaip.py PDFDIR [--check nz/data.json]

PDFDIR holds the CAA NZ PDFs, downloaded by the owner from https://www.aip.net.nz (any file name containing these words):
  NZANR Part 71: CTR, MBZ, CFZ, Danger, GAA, MOA, Transit · NZANR Part 93: Right_Hand · GEN_3.4 (FISCOM charts) · GEN_3.7 (frequencies)
The PDFs are Crown / CAA copyright and stay out of the repo; the owner has the CAA's permission to use the data (31 Dec 2026).

  reg   ident -> name, limits, frequency, call, reporting interval, transponder band, authority, activity, hours (as published)
  rh    aerodrome -> right-hand runway ends
  ats   aerodrome -> [service, call sign, frequency, hours] from Table GEN 3.7-1. The table's layout doesn't parse reliably, so ATS below was
        typed from it and every row is checked against the PDF text on each run: a row no longer there stops the build.
  fis   FIS areas traced from Figures GEN 3.4-2 and 3.4-3 (approximate, as the AIP says): [unit, freq, LRG, polygon, note]
  reg[..].p   the boundary, where the register gives all of it in coordinates
  bad   areas those charts hatch as "VHF coverage unreliable"
"""
import collections, glob, json, math, multiprocessing, os, re, subprocess, sys
import numpy as np, pymupdf
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import polygonize, unary_union
HERE = os.path.dirname(os.path.abspath(__file__)); D = sys.argv[1]; NZ = os.path.join(HERE, '..', 'nz', 'data.json')
def pdf(k):
    f = [f for f in glob.glob(os.path.join(D, '*.pdf')) if k in os.path.basename(f)]
    if len(f) != 1: sys.exit(f'need one PDF matching {k}, found {len(f)}')
    return pymupdf.open(f[0])
def dms(t): m = re.match(r'(\d{2,3})(\d\d)(\d\d\.\d+)([NSEW])$', t.strip()); v = int(m[1]) + int(m[2]) / 60 + float(m[3]) / 3600; return -v if m[4] in 'SW' else v
fq = lambda f: re.sub(r'(\.\d*?)0+$', r'\1', f + ('' if '.' in f else '.0')).rstrip('.') + ('' if re.search(r'\.\d*[1-9]', f) else '.0')

# ---------- the register ----------
def tables(k):   # one PDF's tables, in its own process (reading them is most of the run)
    return k, [(p.get_text(), [t.extract() for t in p.find_tables().tables]) for p in pdf(k)]
def register():
    reg, bnd, eff, pts = {}, collections.defaultdict(list), set(), {}
    with multiprocessing.Pool(max(1, min(4, (os.cpu_count() or 2) - 1))) as pool: files = pool.map(tables, ('CTR', 'CTA', 'MBZ', 'CFZ', 'Danger', 'GAA', 'MOA', 'Transit', 'LFZ', 'PLA'), 1)
    for k, pages in files:
        last = heads = None; heads = {}; n0 = sum(map(len, bnd.values()))
        for txt, T in pages:
            eff |= set(re.findall(r'Effective: (\d+ [A-Z]{3} \d\d)', txt))
            for t in T:
                hd = heads.get(len(t[0]))   # a long list prints its headings once (CTA)
                for r in t:
                    r = [(c or '').strip() for c in r]
                    if r[0] == 'Identifier': hd = heads[len(r)] = r; continue
                    if r[0] and not re.match(r'NZ[A-Z]\d', r[0]): continue
                    if not hd: continue
                    if hd[1] == 'Sequence':
                        if r[0]: bnd[r[0]].append(r[1:9])
                        continue
                    if hd[1] == 'Latitude':
                        if r[0]: pts[r[0]] = [round(dms(r[1]), 5), round(dms(r[2]), 5)]
                        continue
                    g = lambda n: r[hd.index(n)] if n in hd else ''
                    if not r[0]:   # the row carries on from the page before
                        if last: last['rmk'] += '\n' + g('Remarks')
                        continue
                    lim = lambda n: (lambda i: [int(r[i]), r[i + 1]] if r[i].isdigit() else None)(hd.index(n)) if n in hd else None
                    old = reg.get(r[0]); last = reg[r[0]] = {'n': g('Name'), 'hi': lim('Upper Limit'), 'lo': lim('Lower Limit') if 'Lower Limit' in hd else [0, 'FT'], 'rmk': g('Remarks'), 'hr': g('Working Hours') or g('Remarks to Working Hours'), 'cl': g('Class')}
                    if old and old['hi'] and not last['hi']: last.update(hi=old['hi'], lo=old['lo'], cl=last['cl'] or old['cl'])   # listed again as a whole, without limits
        want = len(re.findall(r'^\s*NZ[A-Z]\d+(?:_[A-Z0-9]+)?\s+\d{1,3}\s', subprocess.run(['pdftotext', '-layout', pdf(k).name, '-'], capture_output=True, text=True).stdout, re.M)); got = sum(map(len, bnd.values())) - n0
        if want != got: sys.exit(f'{k}: {got} boundary rows read, the PDF has {want}')
    out = {}
    for i, a in reg.items():
        t = t_ = a.pop('rmk').strip(); P = {m[1]: re.sub(r'\s+', ' ', m[2]).strip() for m in re.finditer(r'\[([^\]]+?):?\]:?\s*(.*?)(?=\n?\[[^\]]+\]|$)', t, re.S)}; o = {'n': a['n'], 'hi': a['hi'], 'lo': a['lo']}
        F = P.get('Frequency', ''); m = re.search(r'(\d{3}\.\d+)', F)
        if m: o['f'] = fq(m[1])
        m = re.search(r'interval of (\d+) min', F); o.update({'int': int(m[1])} if m else {})
        m = re.search(r'["“]([^"”]+)["”]', F); o.update({'call': m[1]} if m else {})
        if 'Mandatory' in P.get('Transponder', ''): m = re.search(r'(SFC|\d+)(?: ?ft)? ?[-–] ?(\d+)', P['Transponder']); o['tm'] = [0 if m[1] == 'SFC' else int(m[1]), int(m[2])] if m else 1
        for k, n in (('Activity or Purpose', 'act'), ('Organisation or Authority', 'auth'), ('ATC Authority', 'atc'), ('Upper Limit', 'hiT'), ('Lower Limit', 'loT'), ('Active', 'hrT')):
            if P.get(k): o[n] = re.sub(r'\s*Email \S+@\S+|\S+@\S+', '', P[k]).strip()
        if 'auth' in o:   # the organisation and its phone, not postal addresses: this file is public
            t = re.sub(r'^Using agency:\s*|\s*(?:Email:?\s*)?\S+ ?@\S+|\s*https?://\S+|\s*Email:', '', o['auth']); tel = re.search(r'(?:\bTEL\b\W*)?(?:\(0\d+\)|\b0\d\d+\b)[\d ]{3}.*|\bTEL 0800.*', t, re.I)
            o['auth'] = re.split(r'(?i);|,? ?\bPrivate Bag|[,:] (?=\d)|,? ?\bPO Box|[,.]? ?\bTEL\b|,? (?=\(?0\d)', t)[0].strip(' ,.')
            if tel: o['tel'] = re.sub(r'; ?(?:Private Bag|PO Box)[^;]*?(?=, TEL|$)', '', re.sub(r'^TEL[\s:.]*(?=[(0])', '', tel[0], flags=re.I)).strip(' ,.')
        if i[:3] in ('NZL', 'NZP'):   # every club or operator listed for it, name and phone only
            o.pop('auth', 0); o.pop('tel', 0); o['ag'] = []
            for q in re.split(r'\[Organisation or Authority:\]', t_)[1:]:
                q = re.sub(r'\s+', ' ', re.sub(r'\S+@\S+', '', q)).strip(); nm = re.split(r'[,;.]|\bTEL\b|\bTel\b', re.sub(r'^Using agency: ?', '', q))[0]; nm = re.sub(r'(?: Training Manager| CFI)$', '', nm.strip())
                tl = re.search(r'\(?0\d+\)?[\d ]{5,}\d(?: or \(?0\d+\)?[\d ]{5,}\d)*', re.split(r'(?i)\bTEL\b', q)[-1]) if re.search(r'(?i)\bTEL\b', q) else None; o['ag'].append([nm, tl[0] if tl else ''])
        h = a['hr']; m = re.match(r'\[Active:\]\s*(.*)', h, re.S); h = re.sub(r'\s+', ' ', m[1] if m else h).strip()
        if h: o['hr'] = h
        if a['cl']: o['cl'] = a['cl']
        if i in pts: o['at'] = pts[i]
        out[i] = o
    print('register', len(out), 'areas,', len(bnd), 'boundaries, effective', eff); return out, bnd, sorted(eff)

def righthand():
    out = collections.defaultdict(list)
    for a, d in re.findall(r'\b(NZ[A-Z]{2})\s+RWY[- ][0-9LRC]+/?[0-9LRC]*(?: GR(?:-[A-Z])?)?\s+(\d\d[LRC]?)G?\s+R\b', '\n'.join(p.get_text() for p in pdf('Right_Hand'))):
        if d not in out[a]: out[a].append(d)
    print('right-hand circuits', sum(map(len, out.values())), 'runway ends at', len(out)); return dict(out)

# ---------- Table GEN 3.7-1, VHF air-ground (primary frequency first, as published) ----------
ATS = """
NZAA APP H24 Auckland Approach 124.3 129.6 129.5 | TWR H24 Auckland Tower 118.7 120.95 | GND H24 Auckland Ground 121.9 | DEL H24 Auckland Delivery 128.2 | ATIS H24 Auckland 127.8 127.0
NZAR UNICOM HO Ardmore Unicom 118.1 | AWIB HO Ardmore 121.0
NZCH APP H24 Christchurch Approach 120.9 126.75 128.75 | TWR H24 Christchurch Tower 118.4 119.65 | GND H24 Christchurch Ground 121.9 119.65 | DEL H24 Christchurch Delivery 128.2 | ATIS HO Christchurch 127.2
NZDN TWR HO Dunedin Tower 120.7 122.4 | ATIS HO Dunedin 126.45
NZGS TWR HO Gisborne Tower 127.3 118.2 | ATIS HO Gisborne 126.4
NZHN APP HO Bay Approach 125.3 123.8 | TWR HO Hamilton Tower 126.8 122.9 119.8 | ATIS HO Hamilton 128.6
NZHS AWIB H24 Hastings 132.95
NZHA AWIB HO Hawera 130.65
NZNV TWR HO Invercargill Tower 118.5 122.4 | ATIS HO Invercargill 127.0
NZKK FIS H24 Christchurch Information 124.1
NZJI FIS H24 Christchurch Information 124.1
NZMS AWIB HO Masterton 132.8
NZME AWIB HO Mercer 119.2
NZMF AFIS HO Milford Flight Service 118.2 | AWIB H24 Milford 134.8
NZNR TWR HO Napier Tower 124.8 118.1 | ATIS HO Napier 128.0
NZNS TWR HO Nelson Tower 127.4 | DEL HO Nelson Delivery 123.3 | ATIS HO Nelson 129.1
NZNP TWR HO New Plymouth Tower 124.7 125.4 | ATIS HO New Plymouth 127.05
NZOH APP HO Ohakea Approach 125.1 128.5 123.2 | TWR H24 Ohakea Tower 134.5 | GND H24 Ohakea Ground 122.1 | ATIS HO Ohakea 135.0
NZPM APP HO Ohakea Approach 125.1 128.5 123.2 | TWR HO Palmerston Tower 120.6 | GND HO Palmerston Ground 121.7 | ATIS HO Palmerston 129.7
NZPP AFIS HO Paraparaumu Flight Service 118.3
NZUN AWIB HO Pauanui 130.6
NZQN APP HO Queenstown Approach 125.75 122.95 | TWR HO Queenstown Tower 118.1 128.9 | DEL HO Queenstown Delivery 121.9 | ATIS HO Queenstown 126.4
NZRO APP HO Bay Approach 119.5 123.8 | TWR HO Rotorua Tower 121.2 120.1 | ATIS HO Rotorua 128.8
NZAP AWIB HO Taupo 125.2
NZTG APP HO Bay Approach 123.8 119.5 | TWR HO Tauranga Tower 118.3 129.2 | GND HO Tauranga Ground 123.4 | ATIS HO Tauranga 126.6
NZWF AWIB H24 Wanaka 129.1
NZWN APP H24 Wellington Approach 122.3 119.3 121.1 | TWR H24 Wellington Tower 118.8 125.25 | GND H24 Wellington Ground 121.9 | DEL H24 Wellington Delivery 128.2 | ATIS HO Wellington 126.9
NZWU UNICOM HO Whanganui Unicom 120.2 | AWIB H24 Whanganui 129.0
NZWR AWIB H24 Whangarei 119.8
NZWP APP H24 Auckland Approach 124.3 129.6 | TWR HO Whenuapai Tower 134.5 119.9 | ATIS HO Whenuapai 128.3
NZWT AWIB H24 Whitianga 130.5
NZWB APP H24 Wellington Approach 122.3 119.3 121.1 | TWR HO Woodbourne Tower 122.8 118.1 | ATIS HO Woodbourne 126.05
"""
LOC = {'NZKK': 'KERIKERI', 'NZJI': 'KERIKERI', 'NZAA': 'AUCKLAND', 'NZWP': 'WHENUAPAI', 'NZPM': 'PALMERSTON', 'NZNP': 'NEW PLYMOUTH', 'NZQN': 'QUEENSTOWN', 'NZWT': 'WHITIANGA', 'NZUN': 'PAUANUI', 'NZAP': 'TAUPO'}
def services():
    T = subprocess.run(['pdftotext', '-layout', pdf('GEN_3.7').name, '-'], capture_output=True, text=True, check=True).stdout; W = {}; cur = None
    for ln in T.split('\n'):   # the location at the left of a row opens its block
        m = re.match(r'\s*(?:.*?\s{4,})?(NEW PLYMOUTH|(?!NORTH|BEACH)[A-Z]{5,})\s+(?:FIS|APP\)|ACC\)|TWR\)|UNICOM|AWIB|AFIS|A/G|\*|NDB|VOR|DME|ILS|ACC|APP|CLR|SMC|FISB)', ln)
        if m: cur = m[1]
        W.setdefault(cur, []).append(ln)
    out = {}
    for ln in ATS.strip().split('\n'):
        ic, r = ln.split(' ', 1); out[ic] = []; own = re.split(r' H24 | HO ', r)[-1].split()[0].upper()   # the last service (ATIS, AWIB) carries the aerodrome's own name
        for s in r.split(' | '):
            m = re.match(r'(\w+) (H24|HO) (.+?) ((?:\d{3}\.\d+ ?)+)$', s); loc = LOC.get(ic, own); B = '\n'.join(W.get(loc, [])) or sys.exit('GEN 3.7 has no ' + loc)
            for f in m[4].split():
                if not re.search(r'(?<![\d.])' + re.escape(f) + r'(?![\d])', B): sys.exit(f'GEN 3.7: {ic} {m[1]} {f} is not in the PDF under {loc}: re-read the table')
                out[ic].append([m[1], m[3], f, m[2]])
    print('GEN 3.7:', sum(map(len, out.values())), 'frequencies at', len(out), 'aerodromes, all found in the PDF'); return out

# ---------- boundaries from the register ----------
def shape(b):   # [[lat, lon]…] from the published points and arcs; None when a side follows a coast or river (FNT): no coordinates for it
    if any(s[4] == 'FNT' for s in b): return None
    cos = lambda la: math.cos(math.radians(la)); out = []
    if b[0][4] == 'CIR': c, r = (dms(b[0][5]), dms(b[0][6])), float(b[0][7]); return [[round(c[0] + r / 60.04 * math.cos(t), 5), round(c[1] + r / 60.04 * math.sin(t) / cos(c[0]), 5)] for t in np.linspace(0, 2 * math.pi, 60, endpoint=False)]
    Q = [(dms(s[2]), dms(s[3])) for s in b]
    for k, s in enumerate(b):
        p, q = Q[k], Q[(k + 1) % len(Q)]; out.append(p)
        if s[4] not in ('CWA', 'CCA'): continue
        c = (dms(s[5]), dms(s[6])); xy = lambda z: ((z[1] - c[1]) * cos((z[0] + c[0]) / 2), z[0] - c[0]); (ax, ay), (bx, by) = xy(p), xy(q); ta, tb = math.atan2(ax, ay), math.atan2(bx, by); ra, rb = math.hypot(ax, ay), math.hypot(bx, by)
        tol = max(.15, .005 * float(s[7]))   # the flat sums here are up to 0.4% out at this latitude; the ends themselves are used as published
        if abs(ra * 60 - float(s[7])) > tol or abs(rb * 60 - float(s[7])) > tol: raise ValueError(f'arc {s}: ends at {ra * 60:.2f} and {rb * 60:.2f} NM')
        sw = (tb - ta) % (2 * math.pi) if s[4] == 'CWA' else -((ta - tb) % (2 * math.pi)); n = max(2, int(abs(sw) / math.radians(4)) + 1)
        for i in range(1, n): t, r = ta + sw * i / n, ra + (rb - ra) * i / n; la = c[0] + r * math.cos(t); out.append((la, c[1] + r * math.sin(t) / cos((la + c[0]) / 2)))
    return [[round(v, 5) for v in p] for p in out]

# ---------- the FISCOM charts ----------
DOTS = {18: dict(NZKT=(308, 372), NZKK=(369, 394), NZWR=(414, 455), NZAA=(454, 603), NZTG=(588, 685), NZWK=(655, 716), NZHN=(505, 707), NZRO=(598, 737), NZTM=(497, 824), NZAP=(574, 812), NZGS=(752, 808), NZWO=(697, 848), NZNP=(396, 843), NZNR=(645, 901), NZHA=(404, 908), NZWU=(474, 958), NZOH=(507, 987), NZPM=(528, 1001), NZDV=(570, 991), NZPP=(470, 1070), NZMS=(528, 1079), NZWN=(453, 1121)),
        19: dict(NZTK=(609, 317), NZKM=(558, 361), NZNS=(644, 365), NZWB=(694, 387), NZWS=(520, 413), NZMR=(576, 418), NZGM=(493, 488), NZKI=(674, 480), NZHK=(478, 514), NZCH=(596, 589), NZAS=(543, 633), NZTU=(502, 675), NZOA=(413, 697), NZMF=(265, 726), NZQN=(326, 757), NZOU=(494, 743), NZLX=(373, 773), NZMO=(252, 815), NZDN=(435, 843), NZNV=(306, 900))}
# the boundary lines, followed by eye on the chart rendered at 170 dpi, then pulled onto the middle of the wavy line itself
N_, S_ = 18, 19
CHAIN = [
 (N_, [(262, 459), (300, 436), (335, 415), (368, 395), (405, 368), (440, 348)], 'ee'), (N_, [(309, 529), (350, 517), (400, 500), (460, 479), (521, 459)], 'ee'),
 (N_, [(579, 456), (560, 490), (549, 540), (538, 580), (533, 640), (534, 735)], 'e'), (N_, [(414, 735), (475, 735), (534, 735)], 'e '), (N_, [(534, 735), (537, 790), (540, 830), (556, 848), (580, 848)], ''),
 (N_, [(580, 848), (620, 825), (680, 795), (730, 745), (760, 690), (780, 641)], ' e'), (N_, [(580, 848), (578, 890), (570, 930), (561, 960)], ''), (N_, [(561, 960), (610, 980), (640, 1005), (685, 1050)], ' e'),
 (N_, [(561, 960), (545, 992), (526, 1023)], ''), (N_, [(526, 1023), (490, 1023), (449, 1024)], ' n'), (N_, [(526, 1023), (500, 1060), (470, 1100), (455, 1130), (443, 1178)], ' e'),
 (N_, [(876, 755), (820, 749), (770, 752), (738, 775), (729, 810), (735, 850), (755, 890), (775, 915), (801, 935)], 'ee'),
 (N_, [(692, 901), (683, 870), (660, 853), (640, 853), (610, 868), (598, 895), (605, 925), (625, 945), (650, 949), (675, 937), (692, 901)], ''),
 (S_, [(525, 327), (556, 350), (570, 385), (577, 424)], 'e '), (S_, [(577, 424), (605, 424), (637, 423)], ''), (S_, [(637, 423), (665, 375), (690, 325), (710, 272)], ' n'),
 (S_, [(577, 424), (560, 460), (545, 482)], ''), (S_, [(637, 423), (643, 460), (650, 490), (665, 512)], ' e'), (S_, [(545, 482), (580, 488), (620, 484), (640, 495), (665, 512)], ''),
 (S_, [(450, 438), (495, 455), (545, 482)], 'e '), (S_, [(545, 482), (500, 540), (463, 588)], ''), (S_, [(463, 588), (430, 612), (413, 625)], ''), (S_, [(413, 625), (385, 655), (356, 674)], ''),
 (S_, [(368, 569), (395, 590), (413, 625)], 'e '), (S_, [(463, 588), (468, 620), (471, 670), (479, 701)], ''), (S_, [(479, 701), (450, 715), (425, 735)], ''), (S_, [(479, 701), (510, 703), (538, 703)], ' e'),
 (S_, [(356, 674), (385, 690), (410, 708), (425, 735)], ''), (S_, [(243, 675), (290, 670), (330, 667), (356, 674)], 'e '), (S_, [(425, 735), (400, 770), (384, 800), (379, 853)], ''), (S_, [(379, 853), (390, 890), (400, 925), (411, 957)], ' e'),
 (S_, [(265, 852), (320, 852), (379, 853)], ''), (S_, [(175, 787), (220, 800), (252, 822), (265, 852)], 'e '), (S_, [(265, 852), (274, 885), (266, 915), (258, 939)], ' w'), (S_, [(210, 970), (260, 980), (309, 995)], 'we'),
]
FIS = [  # a place inside each area on its chart, the unit, the frequency, LRG, and the chart's own note
 (N_, (250, 380), 'Christchurch Information', '127.1', 0, ''), (N_, (420, 440), 'Christchurch Information', '124.9', 0, ''), (N_, (454, 603), 'Christchurch Information', '118.5', 1, ''),
 (N_, (640, 690), 'Christchurch Information', '121.25', 1, ''), (N_, (440, 880), 'Christchurch Information', '129.8', 1, ''), (N_, (470, 1070), 'Christchurch Information', '121.3', 1, ''), (N_, (528, 1079), 'Christchurch Information', '124.2', 1, ''),
 (N_, (660, 830), 'Napier Tower', '125.6', 1, 'outside its hours: Christchurch Information 125.6 or 124.8'), (N_, (645, 901), 'Napier Tower', '124.8', 0, 'outside its hours: Christchurch Information 125.6 or 124.8'),
 (N_, (770, 820), 'Gisborne Tower', '127.3', 0, 'outside its hours: Napier Tower 125.6, then Christchurch Information 125.6'),
 (S_, (520, 400), 'Christchurch Information', '118.7', 0, ''), (S_, (455, 510), 'Christchurch Information', '118.5', 0, ''), (S_, (596, 589), 'Christchurch Information', '124.45', 1, ''), (S_, (425, 690), 'Christchurch Information', '123.5', 1, 'low level, Mackenzie Basin'),
 (S_, (326, 757), 'Christchurch Information', '122.2', 1, 'west of Queenstown the coverage shown is at 8,000 ft'), (S_, (435, 800), 'Dunedin Tower', '120.7', 1, 'outside its hours: Christchurch Information 122.2 or Christchurch Control 129.3'),
 (S_, (330, 900), 'Invercargill Tower', '118.5', 0, 'outside its hours: Christchurch Information 122.2 or Christchurch Control 129.3'),
 (S_, (595, 455), None, None, 0, 'try 129.8, 121.3 or 124.45'), (S_, (340, 620), None, None, 0, 'try 122.2, 124.45 or 123.5'), (S_, (210, 850), None, None, 0, 'try 122.2'), (S_, (255, 1010), None, None, 0, 'try 122.2 or 120.7')]
S1, S2, L0, M0 = -37.5, -44.5, -41, 173; r_ = math.radians; t_ = lambda p: math.tan(math.pi / 4 + r_(p) / 2); n_ = math.log(math.cos(r_(S1)) / math.cos(r_(S2))) / math.log(t_(S2) / t_(S1)); F_ = 3440.065 * math.cos(r_(S1)) * t_(S1) ** n_ / n_; R0 = F_ / t_(L0) ** n_
def lcc(la, lo): rh = F_ / t_(la) ** n_; th = n_ * r_(lo - M0); return rh * math.sin(th), R0 - rh * math.cos(th)
def lccInv(x, y): rh = math.copysign(math.hypot(x, R0 - y), n_); th = math.atan2(-x, -(R0 - y)) if n_ < 0 else math.atan2(x, R0 - y); return math.degrees(2 * math.atan((F_ / rh) ** (1 / n_)) - math.pi / 2), M0 + math.degrees(th / n_)
def bez(a, b, c, e): return [((1 - t) ** 3 * a.x + 3 * (1 - t) ** 2 * t * b.x + 3 * (1 - t) * t * t * c.x + t ** 3 * e.x, (1 - t) ** 3 * a.y + 3 * (1 - t) ** 2 * t * b.y + 3 * (1 - t) * t * t * c.y + t ** 3 * e.y) for t in np.linspace(0, 1, 9)]
def fiscom(ap):
    d = pdf('GEN_3.4'); K = 72 / 170; AFF, WAVE, HATCH = {}, {}, []
    for pn in (N_, S_):
        if 'FIS COM Chart' not in d[pn].get_text(): sys.exit('GEN 3.4: the FIS COM charts have moved: re-trace them')
        G = d[pn].get_drawings(); dots = [((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2) for x in G for q in [x['rect']] if x['fill'] and sum(x['fill']) < .6 and 2.8 < q.width < 5 and abs(q.width - q.height) < .25 and all(i[0] == 'c' for i in x['items'])]
        M = []
        for k, (px, py) in DOTS[pn].items():
            q = min(dots, key=lambda q: math.hypot(q[0] - px * K, q[1] - py * K))
            if math.hypot(q[0] - px * K, q[1] - py * K) > 3: sys.exit('GEN 3.4: no dot for ' + k + ': the chart has changed')
            M.append((k, *q, *lcc(ap[k]['la'], ap[k]['lo'])))
        P, T = np.array([[m[1], m[2], 1] for m in M]), np.array([[m[3], m[4]] for m in M]); c = np.linalg.lstsq(P, T, rcond=None)[0]; e = np.hypot(*(P @ c - T).T)
        print(f'FISCOM page {pn + 1}: {len(M)} aerodromes, median {np.median(e):.2f} NM, worst {e.max():.2f} NM ({M[int(e.argmax())][0]})')
        if e.max() > 2: sys.exit('GEN 3.4: calibration off')
        AFF[pn] = c; w = []
        for x in G:
            if x['color'] and sum(x['color']) < .6 and .4 < (x['width'] or 0) < .46:
                for i in x['items']:
                    if i[0] == 'c': w += bez(*i[1:])
            if pn == S_ and x['color'] and .18 < (x['width'] or 0) < .24:
                for i in x['items']:
                    if i[0] == 'l' and abs(abs(i[1].x - i[2].x) - abs(i[1].y - i[2].y)) < .3 and i[2].y != i[1].y and not (302 < i[1].x / K < 354 and i[1].y / K > 1100): HATCH.append(LineString([tuple(i[1]), tuple(i[2])]))
        WAVE[pn] = np.array(w)
    nm = lambda pn, p: tuple(np.array([p[0], p[1], 1]) @ AFF[pn])
    L, ends = [], {}
    for pn, ch, ext in CHAIN:
        g = LineString([(x * K, y * K) for x, y in ch]); n = max(2, round(g.length / 2)); Q = [g.interpolate(i / n, normalized=True).coords[0] for i in range(n + 1)]
        for _ in range(2): Q = [Q[0]] + [tuple(WAVE[pn][h].mean(0)) if (h := np.hypot(*(WAVE[pn] - q).T) < 4.2).sum() > 12 else q for q in Q[1:-1]] + [Q[-1]]
        q = [nm(pn, p) for p in Q]; q[0], q[-1] = nm(pn, Q[0]), nm(pn, Q[-1])
        for k, c in enumerate(ext.ljust(2)):
            if c == 'n': ends.setdefault('n', []).append((q[0] if k == 0 else q[-1])); continue
            if c not in 'ew': continue
            a, b = (q[0], q[min(6, len(q) - 1)]) if k == 0 else (q[-1], q[-min(7, len(q))]); u = np.array(a) - np.array(b); u /= np.hypot(*u)
            if c == 'w': u = np.array([-1.0, -.15])
            o = tuple(np.array(a) + u * 250); q = [o] + q if k == 0 else q + [o]
        L.append(LineString(q))
    L.append(LineString(ends['n']))   # Cook Strait: the 121.3 / 129.8 line runs off both charts, joined here
    land = unary_union([Point(*lcc(a['la'], a['lo'])).buffer(45) for a in ap.values() if -47.5 < a['la'] < -34.2]); frame = land.buffer(20).buffer(-20)
    frame = Polygon(frame.exterior) if frame.geom_type == 'Polygon' else unary_union([Polygon(q.exterior) for q in frame.geoms])
    edges = [frame.exterior] if frame.geom_type == 'Polygon' else [q.exterior for q in frame.geoms]; A = [p for p in polygonize(unary_union(L + [LineString(e) for e in edges])) if frame.contains(p.representative_point())]
    A = [q for p in A for q in (p.geoms if hasattr(p, 'geoms') else [p]) if q.area > 30]; out, used = [], set()
    ll = lambda p: [[round(v, 4) for v in lccInv(*c)] for c in p.simplify(.25).exterior.coords[:-1]]
    for pn, at, u, f, lrg, note in FIS:
        k = [i for i, p in enumerate(A) if p.contains(Point(nm(pn, (at[0] * K, at[1] * K))))]
        if len(k) != 1: sys.exit(f'FIS area {u} {f}: {len(k)} polygons')
        if k[0] in used: sys.exit(f'FIS area {u} {f} runs into another: a boundary is open')
        used.add(k[0]); out.append([u, f, lrg, ll(A[k[0]]), note])
    print('FIS areas', len(out), '; pieces with no name:', [(round(p.area), [round(v, 2) for v in lccInv(*p.representative_point().coords[0])]) for i, p in enumerate(A) if i not in used])
    h = unary_union([l.buffer(2.6, cap_style=2) for l in HATCH]).buffer(.8).buffer(-.8); h = [p for p in (h.geoms if hasattr(h, 'geoms') else [h]) if p.area > 150]
    bad = [ll(Polygon([nm(S_, c) for c in p.exterior.coords])) for p in h]; print('unreliable coverage areas', len(bad)); return out, bad

def main():
    j = json.load(open(NZ)); ap = {a['i']: a for a in j['ap']}; reg, bnd, eff = register(); fis, bad = fiscom(ap); cut = 0
    for i, b in bnd.items():
        try: p = shape(b)
        except ValueError as e: print('  ', i, e, ': left as it was'); p = None
        if not p and i.startswith('NZL'):   # a low flying zone along a river, road or shore: straight lines between its published points, marked approximate (no other source has these zones)
            p = shape([s[:4] + ['GRC'] + s[5:] if s[4] == 'FNT' else s for s in b]); p = p if len(p) > 2 and Polygon(p).is_valid else None
            if p: reg[i]['ap'] = 1
            else: print('   no usable shape for', i, reg[i]['n'])
        if p: reg[i]['p'] = p
        else: cut += 1
    print('boundaries built from the register', len(bnd) - cut, '· along a coast, river or not usable', cut)
    o = {'eff': eff, 'reg': reg, 'rh': righthand(), 'ats': services(), 'fis': fis, 'bad': bad}
    json.dump(o, open(os.path.join(HERE, 'nzaip.json'), 'w'), ensure_ascii=False, separators=(',', ':')); print('nzaip.json', os.path.getsize(os.path.join(HERE, 'nzaip.json')) // 1024, 'KB')
    json.dump(bnd, open('/tmp/nzbnd.json', 'w')) if '--bnd' in sys.argv else None
if __name__ == '__main__': main()
