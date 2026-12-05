"""DAH airspace whose lateral limits follow a shoreline ("then along SY Darling Harbour"): the DAH gives only the end points, so
dah.py can't make an area of them. This traces the shoreline between the DAH's points from OpenStreetMap and writes
tools/shore.json, which dah.py uses for those entries (and only when the DAH's own points don't make an area).

    python3 tools/shore.py            # downloads OSM relation 1252425 (Sydney Harbour water area) once, writes tools/shore.json

5 Dec 2026, Michael: "Commit and fix" after the data audit found SYDNEY CTA C01B (class C 500-1000) and R407A SYDNEY (SFC-500,
helicopters & seaplanes) missing. Both are 335115S 1511137E (Balmain East) and 335120S 1511201E (Millers Point) joined along the
shore of Darling Harbour (Johnstons, White, Rozelle and Blackwattle Bays and Cockle Bay inside it) and straight back across the
mouth. The shoreline is OpenStreetMap's (ODbL, (c) OpenStreetMap contributors): the app tags these two areas with that source.
Re-run when the DAH changes these entries; check the picture it reports (area, extent) against the VTC.
"""
import json, math, os, sys, urllib.request, xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
REL = '1252425'   # OSM relation 'Sydney Harbour' (natural=water, water=harbour)
dms = lambda d, m, s: d + m / 60 + s / 3600
# DAH name -> (from, to): the lateral limits are from -> along the shore -> to -> straight back to from
AREAS = {'SYDNEY CTA C01B': ((-dms(33, 51, 15), dms(151, 11, 37)), (-dms(33, 51, 20), dms(151, 12, 1))),
         'R407A SYDNEY': ((-dms(33, 51, 15), dms(151, 11, 37)), (-dms(33, 51, 20), dms(151, 12, 1)))}

def dist(a, b): return math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * math.cos(math.radians(a[0])))

def fetch(path):
    if not os.path.exists(path):
        req = urllib.request.Request(f'https://api.openstreetmap.org/api/0.6/relation/{REL}/full', headers={'User-Agent': 'radio-au-build/1.0'})
        open(path, 'wb').write(urllib.request.urlopen(req, timeout=120).read())
    r = ET.parse(path).getroot()
    nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in r.iter('node')}
    ways = {w.get('id'): [nd.get('ref') for nd in w.iter('nd')] for w in r.iter('way')}
    rel = next(x for x in r.iter('relation') if x.get('id') == REL)
    segs = [ways[m.get('ref')][:] for m in rel.iter('member') if m.get('type') == 'way' and m.get('role') == 'outer' and m.get('ref') in ways]
    rings = []
    while segs:   # join the outer ways end to end
        c = segs.pop(0); grew = True
        while grew:
            grew = False
            for s in segs:
                if s[0] == c[-1]: c += s[1:]
                elif s[-1] == c[-1]: c += s[::-1][1:]
                elif s[-1] == c[0]: c = s + c[1:]
                elif s[0] == c[0]: c = s[::-1] + c[1:]
                else: continue
                segs.remove(s); grew = True; break
        rings.append([nodes[n] for n in c])
    return rings

def trace(rings, P1, P2, near=40):
    """Shore from near P1 to near P2: from the shore point nearest P2, walk each way round until within `near` m of P1 (the
    nearest shore point to P1 can be across a peninsula); the shorter walk wins."""
    best = None
    for pts in rings:
        closed = pts[0] == pts[-1]; n = len(pts) - (1 if closed else 0)
        i2 = min(range(n), key=lambda i: dist(pts[i], P2))
        if dist(pts[i2], P2) > 100: continue
        for step in ((1, -1) if closed else (1,)):
            w = [pts[i2]]; k = i2
            for _ in range(n):
                k = (k + step) % n; w.append(pts[k])
                if dist(pts[k], P1) <= near: break
            else: continue
            L = sum(dist(w[j], w[j + 1]) for j in range(len(w) - 1))
            if best is None or L < best[0]: best = (L, w)
    if not best: raise SystemExit('no shoreline found near both points')
    return [P1] + best[1][::-1] + [P2]

def simplify(pts, tol_m=10):   # Douglas-Peucker in metres
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; cl = math.cos(math.radians(a[0]))
    def d(p):
        x, y = (p[1] - a[1]) * cl, p[0] - a[0]; dx, dy = (b[1] - a[1]) * cl, b[0] - a[0]
        L2 = dx * dx + dy * dy
        t = max(0, min(1, (x * dx + y * dy) / L2)) if L2 else 0
        return math.hypot(x - t * dx, y - t * dy) * 111195
    i, dm = max(((i, d(p)) for i, p in enumerate(pts[1:-1], 1)), key=lambda t: t[1])
    if dm <= tol_m: return [a, b]
    return simplify(pts[:i + 1], tol_m)[:-1] + simplify(pts[i:], tol_m)

if __name__ == '__main__':
    cache = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'shore_osm_' + REL + '.osm')
    rings = fetch(cache)
    out = {'src': f'OpenStreetMap relation {REL} (Sydney Harbour), (c) OpenStreetMap contributors, ODbL; traced by tools/shore.py', 'areas': {}}
    for name, (P1, P2) in AREAS.items():
        poly = simplify(trace(rings, P1, P2), 10)
        A = abs(sum(poly[k][1] * poly[k + 1][0] - poly[k + 1][1] * poly[k][0] for k in range(-1, len(poly) - 1))) / 2 * 111195 ** 2 * math.cos(math.radians(P1[0]))
        print(f'{name}: {len(poly)} points, {A / 1e6:.2f} km2, lat {min(p[0] for p in poly):.4f}..{max(p[0] for p in poly):.4f}, lon {min(p[1] for p in poly):.4f}..{max(p[1] for p in poly):.4f}')
        out['areas'][name] = [[round(a, 6), round(o, 6)] for a, o in poly]
    json.dump(out, open(os.path.join(HERE, 'shore.json'), 'w'), separators=(',', ':'))
