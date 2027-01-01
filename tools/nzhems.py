"""AIP New Zealand ENR 3.4 (helicopter route charts) -> tools/nzhems.json, put into nz/data.json as 'hr' by tools/nzdata.py.

  python3 tools/nzhems.py ENR_3.4.pdf [GEN_3.7.pdf] [-v]

The charts are IFR (RNP 2) routes, mostly "for HEMS NZ approved operators only". The app shows them so a VFR pilot knows where rescue helicopters
may be; they are not routes to fly. GEN 3.7 gives the position of an
NDB a route runs off the chart to (Whanganui). The PDF is CAA copyright and stays out of the repo; the owner has the CAA's permission to use the data.

Nothing is typed in: waypoints are the names and coordinates printed beside each symbol, a leg is a pair of symbols joined by the chart's heavy line,
and each leg's length is checked against the distance printed on it. Output: {eff: [dates], w: {name: [lat, lon]}, l: [[from, to, designator, minimum altitude ft, NM, hems 0/1]]}
"""
import itertools, json, math, os, re, subprocess, sys, warnings
import numpy as np
warnings.simplefilter('ignore')
import pymupdf
HERE = os.path.dirname(os.path.abspath(__file__)); D = pymupdf.open(sys.argv[1]); V = '-v' in sys.argv
def dms(t): m = re.match(r'([NSEW])(\d+) (\d\d) (\d\d)$', t); v = int(m[2]) + int(m[3]) / 60 + int(m[4]) / 3600; return -v if m[1] in 'SW' else v
def nm(a, b): p, q = math.radians(a[0]), math.radians(b[0]); return 2 * 3440.065 * math.asin(math.sqrt(math.sin((q - p) / 2) ** 2 + math.cos(p) * math.cos(q) * math.sin(math.radians(b[1] - a[1]) / 2) ** 2))
C0 = [-41, 174]
def flat(p):   # stereographic about the page's own middle, in degrees: shapes keep, so a chart is a turn and a scale of it
    a, b, l = math.radians(p[0]), math.radians(C0[0]), math.radians(p[1] - C0[1]); k = 2 / (1 + math.sin(b) * math.sin(a) + math.cos(b) * math.cos(a) * math.cos(l))
    return np.degrees(np.array([k * math.cos(a) * math.sin(l), k * (math.cos(b) * math.sin(a) - math.sin(b) * math.cos(a) * math.cos(l))]))

def page(p):
    txt = []
    for b in p.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ''.join(s['text'] for s in l['spans']).replace('ï»¿', '').strip(); x0, y0, x1, y1 = l['bbox']
            if re.match(r'[\d ]+$', t): t = t.replace(' ', '')
            if t: txt.append((re.sub(' +', ' ', t), np.array([(x0 + x1) / 2, (y0 + y1) / 2]), np.array(l['dir']), l['bbox']))
    G = p.get_drawings(); sym, seg = [], []
    for g in G:
        k = ''.join(i[0] for i in g['items']); r = g['rect']
        if g['type'] == 's' and k == 'cc' and abs(g['width'] - .48) < .02 and abs(r.width - 5.13) < .15 and abs(r.height - 5.13) < .15:
            c = np.array([(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2])
            sym.append(c)
        if g['type'] == 's' and abs(g['width'] - 1.56) < .02 and sum(g['color']) < .1:
            seg += [(np.array([*i[1]]), np.array([*i[2]])) for i in g['items'] if i[0] == 'l']
    o = []   # each ring is drawn as two arcs, or twice
    for c in sym:
        m = [q for q in o if np.hypot(*(np.mean(q, 0) - c)) < 4.5]; m[0].append(c) if m else o.append([c])
    sym = [np.mean(q, 0) for q in o]; lab = []   # name / S.. / E.. stacked lines; "down" the stack is the text direction turned a right angle
    for t, c, d, bb in txt:
        if not re.match(r'S\d\d \d\d \d\d$', t): continue
        dn = np.array([-d[1], d[0]]); nr = [(x, (c2 - c) @ dn, abs((c2 - c) @ d), c2) for x, c2, d2, b2 in txt if d2 @ d > .99 and np.hypot(*(c2 - c)) < 30]
        e = [x for x in nr if re.match(r'E\d{3} \d\d \d\d$', x[0]) and 2 < x[1] < 8 and x[2] < 6]; n = [x for x in nr if 2 < -x[1] < 9 and x[2] < 14 and re.search('[A-Z]{2}', x[0])]
        if not e or not n: print('   label not read near', t, [x[0] for x in nr]); continue
        n = min(n, key=lambda x: -x[1]); lab.append((re.sub(r'\s', '', n[0]) if not re.search('NDB|VOR|DME', n[0].replace(' ', '')) else re.sub(r'(NDB|VOR|DME)', r' \1', n[0].replace(' ', '')), (dms(t), dms(min(e, key=lambda x: x[1])[0])), c))
    return txt, sym, seg, lab

def frames(sym, lab):   # the chart and each inset has its own scale: fit a similarity by voting, then an affine, and take the labels it explains
    left, out = list(range(len(lab))), []
    while len(left) >= 2:
        best = (0, None)
        F = [flat(l[1]) for l in lab]
        for i, j in itertools.combinations(left, 2):
            a, b = F[i], F[j]
            if np.hypot(*(a - b)) < .02: continue
            for s in [s for s in sym if np.hypot(*(s - lab[i][2])) < 34]:
                for t in [s2 for s2 in sym if np.hypot(*(s2 - lab[j][2])) < 34]:
                    z = complex(*(t - s)) / complex(*((b - a) * [1, -1])); w = complex(*s) - z * complex(*(a * [1, -1]))
                    if not 60 < abs(z): continue
                    q = {k: z * complex(*(F[k] * [1, -1])) + w for k in left}; hit = {}
                    for k, c in q.items():
                        c = np.array([c.real, c.imag]); m = min(sym, key=lambda s: np.hypot(*(s - c)))
                        if np.hypot(*(m - c)) < 2.5 and np.hypot(*(m - lab[k][2])) < 40: hit[k] = m
                    if len(hit) > best[0]: best = (len(hit), hit)
            if best[0] == len(left): break
        if best[0] < 2 or (best[0] < 3 and out and len(left) > 3): break
        h = best[1]; out.append(h); left = [k for k in left if k not in h]
    return out, left

W, L, eff, PG, bad = {}, {}, set(), [], []
for pn, p in enumerate(D):   # first every waypoint printed anywhere: an inset's points are on the chart itself as bare symbols
    eff |= set(re.findall(r'Effective: (\d+ [A-Z]{3} \d\d)', p.get_text())); txt, sym, seg, lab = page(p)
    if not seg: continue
    C0[:] = np.mean([l[1] for l in lab], 0).tolist(); fr, left = frames(sym, lab); PG.append((pn, txt, sym, seg, lab, list(C0), fr, left, any('HEMS' in x[0].replace(' ', '') for x in txt)))
    for n, ll, _ in lab:
        if n in W and nm(W[n], ll) > .05: bad.append((n, W[n], ll))
        W.setdefault(n, ll)
if len(sys.argv) > 2 and sys.argv[2].endswith('.pdf'):   # "To/From WU NDB": a navaid off the chart, from Table GEN 3.7-1
    T = subprocess.run(['pdftotext', '-layout', sys.argv[2], '-'], capture_output=True, text=True, check=True).stdout
    for pn, txt, *_ in PG:
        for t in (re.sub(r'\s', '', x[0]) for x in txt):
            m = re.match(r'([A-Z]{2})NDB$', t); q = m and re.search(r'NDB +' + m[1] + r' +\d+ +S(\d\d) (\d\d) ([\d.]+).*\n.*?E(\d{3}) (\d\d) ([\d.]+)', T)
            if q and m[1] + ' NDB' not in W: v = [float(x) for x in q.groups()]; W[m[1] + ' NDB'] = (-(v[0] + v[1] / 60 + v[2] / 3600), v[3] + v[4] / 60 + v[5] / 3600)
if bad: sys.exit(f'two positions for one name: {bad}')
for pn, txt, sym, seg, lab, c0, fr, left, hems in PG:
    C0[:] = c0; used, got, res, lost = [False] * len(seg), [], [], []
    for h in fr:
        if len(h) < 3: print('   a frame of only', len(h), 'points left out', [lab[i][0] for i in h]); continue
        A = np.array([[*flat(lab[i][1]), 1] for i in h]); B = np.array([h[i] for i in h]); z = np.array([(1, 0), (0, -1)])   # a similarity: turn, scale, shift
        M = np.array([r for (x, y, _) in A for r in ((x, y, 1, 0), (-y, x, 0, 1))]); q = np.linalg.lstsq(M, B.ravel(), rcond=None)[0]; put = lambda ll, q=q: (lambda f: np.array([q[0] * f[0] + q[1] * f[1] + q[2], -q[0] * f[1] + q[1] * f[0] + q[3]]))(flat(ll))
        res.append(round(float(max(np.hypot(*(put(lab[i][1]) - h[i])) for i in h)), 1)); P, free = {}, set()
        for n, ll in W.items():
            c = put(ll); m = min(sym, key=lambda s: np.hypot(*(s - c)))
            if np.hypot(*(m - c)) < 2.5: P[n] = m
            elif any(lab[i][0] == n for i in left): print('   ', n, 'is', round(float(np.hypot(*(m - c))), 1), 'pt from the nearest symbol, at', c.round(), m.round())
            if n not in P and h is fr[0]: P[n] = c; free.add(n)
        for (i, a), (j, b) in itertools.combinations(P.items(), 2):
            d = b - a; n = np.hypot(*d)
            if n < 8: continue
            u = d / n; off = lambda q: abs((q - a) @ [-u[1], u[0]]); iv = []
            if any(off(s) < 1.5 and 4 < (s - a) @ u < n - 4 for s in sym): continue
            for k, (q_, r) in enumerate(seg):
                if off(q_) < .9 and off(r) < .9:
                    s, e = sorted([(q_ - a) @ u, (r - a) @ u])
                    if s > -2 and e < n + 2: iv.append((s, e, k))
            out = [x for x in (i, j) if x in free]
            if len(out) == 2 or out and any(off(c) < 2 and 4 < (c - a) @ u < n - 4 for c in map(put, W.values())): continue   # the nearest point beyond the frame is the one meant
            iv.sort(); iv = [(s, max(e for _, e, _ in iv[:q_ + 1]), k) for q_, (s, e, k) in enumerate(iv)]; gaps = [y - x for x, y in zip([0] + [e for _, e, _ in iv], [s for s, _, _ in iv] + [n])]
            if out: gaps = gaps[1:] if out[0] == i else gaps[:-1]   # the far end is past the frame
            if not iv or max(gaps or [0]) > 46 or (not out and sum(e - s for s, e, _ in iv) < .07 * n): continue
            for _, _, k in iv: used[k] = True
            ends = [iv[0][0], iv[-1][1]] if out else [0, n]; got.append([i, j, '', None, round(nm(W[i], W[j]), 1), False, a, u, n, (a + b) / 2 if not out else a + u * sum(ends) / 2, bool(out)])
    # the texts: distance and minimum altitude are printed one above the other beside the leg, the designator in a black box; each belongs to one leg
    num = [(int(t), c, d) for t, c, d, _ in txt if re.match(r'\d{1,3}$', t)]; alt = [(int(t), c, d) for t, c, d, _ in txt if re.match(r'\d{1,2}00$|\d{3}00$', t) and int(t) >= 500]; kq = [(re.sub(' ', '', t), c, d) for t, c, d, _ in txt if re.match(r'K[A-Z] ?\d ?\d?\d? ?\d?$', t)]
    def give(T, r, fit, put_):
        C = sorted((off_ + .15 * al, ti, gi) for ti, (v, c, d) in enumerate(T) for gi, g in enumerate(got) for off_, al in [(abs((c - g[6]) @ [-g[7][1], g[7][0]]), abs((c - g[9]) @ g[7]))] if abs(d @ g[7]) > .97 and off_ < r and -2 < (c - g[6]) @ g[7] < g[8] + 2 and fit(v, g)); ut, ug = set(), set()
        for _, ti, gi in C:
            if ti not in ut and gi not in ug: ut.add(ti); ug.add(gi); put_(got[gi], T[ti][0])
    pair = [((v, w), (c + c2) / 2, d) for v, c, d in num for w, c2, d2 in alt if d @ d2 > .99 and abs((c2 - c) @ d) < 6 and 3 < (c2 - c) @ [-d[1], d[0]] < 13]
    def p_(g, v): g[3] = v[1]; g[5] = True
    give(pair, 24, lambda v, g: abs(v[0] - g[4]) < 1.01, p_); give(kq, 17, lambda v, g: True, lambda g, v: g.__setitem__(2, v)); got = [g[:6] + [g[10]] for g in got if g[5] or not g[10]]
    print(f'page {pn + 1}: {len(lab)} labels, {len(sym)} symbols, frames {[len(h) for h in fr]} worst {res} pt, unmatched {[lab[i][0] for i in left]}, {len(got)} legs, {sum(g[5] for g in got)} lengths agree, heavy lines left over {used.count(False)} of {len(seg)}', 'HEMS' if hems else '')
    for g in got:
        if V and not (g[5] and g[2]): print('     ', g)
    if V:
        for k, s in enumerate(seg):
            if not used[k]: print('      left', s[0].round(), s[1].round())
    for a, b, des, msa, dist, ok, _ in got:
        k = tuple(sorted((a, b))); o = L.get(k)
        if o and o[2] and des and o[2] != des: sys.exit(f'two designators for one leg: {o} {des}')
        if o and o[3] and msa and msa not in (o[3] if isinstance(o[3], list) else [o[3]]): print('   the charts give different altitudes: both are kept', o, msa); o[3] = [o[3], msa]
        if not o: L[k] = [a, b, des, msa, dist, int(hems)]
        else: o[2] = o[2] or des; o[3] = o[3] or msa; o[5] = min(o[5], int(hems))
none = [l for l in L.values() if not (l[2] and l[3])]; print('no designator or altitude read:', none)
for e in (e for l in L.values() for e in l[:2] if e not in W): sys.exit(e)
W = {n: W[n] for n in {e for l in L.values() for e in l[:2]}}
print(len(W), 'waypoints,', len(L), 'legs')
json.dump({'eff': sorted(eff), 'w': {k: [round(x, 5) for x in v] for k, v in W.items()}, 'l': list(L.values())}, open(os.path.join(HERE, 'nzhems.json'), 'w'), separators=(',', ':'))
