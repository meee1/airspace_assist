"""Fuel at each aerodrome, from the ERSA -> tools/fuel.json (put into app.js by assemble.py at /*__FUEL__*/null).

    python3 tools/ersafuel.py [data/aip/txt/ersa_rds_index_<cycle>.txt] [app/ersa/<cycle>/index.json]

Each aerodrome's FAC entry is cut from the ERSA text (pdftotext -layout, the stored Linux copy in data/aip/txt) using the
FAC sheet page index (tools/facsplit.py) and the entry's own state/UTC/ICAO line to the next entry's. Fuel is listed under
HANDLING SERVICES AND FACILITIES (older ERSAs: FUEL). Output {cycle, n, items: {ICAO: {f: ['JET A1', 'AVGAS', 'AVGAS UL91',
'MOGAS'], no: [types the text says are not available], h24: bool, txt: the section's fuel-related text}}}. Types are only what
the text names; an entry that names no fuel is left out (the app says "ERSA lists no fuel", not "no fuel").
"""
import io, json, os, re, sys, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from facsplit import ICAOL

HEAD = re.compile(r'^[A-Z][A-Z /&,()-]{3,}$')
TYPES = [('JET A1', re.compile(r'\bJET\s*A-?1\b|\bJETA1\b|\bAVTUR\b', re.I)),
         ('AVGAS UL91', re.compile(r'\bAVPULP\b|\bUL\s?91\b|\bunleaded\b', re.I)),
         ('AVGAS', re.compile(r'\bAVGAS\b|\b100\s?LL\b', re.I)),
         ('MOGAS', re.compile(r'\bMOGAS\b', re.I))]
FUELY = re.compile(r'\b(FUEL|JET\s*A-?1|AVGAS|AVPULP|UL91|MOGAS|AVTUR|BOWSER|REFUEL)', re.I)
# a type the text says is not available ("JET A1 not AVBL", "AVGAS U/S") doesn't count, and is kept as a 'no' (26 Nov 2026: YMNG, YNTM)
NEG = re.compile(r'(JET\s*A-?1|AVGAS(?:\s*100\s?LL)?|MOGAS|AVPULP|UL\s?91)(?:\s+fuel)?\s+(?:is\s+)?(?:not\s+AVBL|not\s+available|unavailable|U/S|NIL)\b', re.I)

def entry(pages, icao, a, b):
    L = '\n'.join(pages[a - 1:b + 1]).split('\n')
    s = next((i for i, l in enumerate(L) if (m := ICAOL.search(l)) and m.group('i') == icao), None)
    if s is None: return []
    e = next((i for i in range(s + 1, len(L)) if (m := ICAOL.search(L[i])) and m.group('i') != icao), len(L))
    return L[s:e]

# ERSA FAC section names: also recognised when indented (30 Nov 2026: Mount Beauty's HANDLING SERVICES AND FACILITIES sits beside the
# runway diagram, indented, and was missed); other indented capitals (diagram labels such as FUEL FARM) aren't headings
KNOWN = {'HANDLING SERVICES AND FACILITIES', 'PASSENGER FACILITIES', 'APRONS AND TAXIWAYS', 'AERODROME OBSTACLES', 'PHYSICAL CHARACTERISTICS',
         'METEOROLOGICAL INFORMATION PROVIDED', 'AERODROME AND APPROACH LIGHTING', 'OTHER LIGHTING', 'ATS AND AERODROME COMMUNICATION FACILITIES',
         'RADIO NAVIGATION AND LANDING AIDS', 'LOCAL TRAFFIC REGULATIONS', 'FLIGHT PROCEDURES', 'NOISE ABATEMENT PROCEDURES', 'ADDITIONAL INFORMATION',
         'CHARTS RELATED TO THE AERODROME', 'REMARKS', 'FUEL', 'FUEL AND OIL', 'SURFACE MOVEMENT GUIDANCE', 'EMERGENCY AND OTHER SERVICES'}

# lines that aren't the entry's text: page footers/headers ("26 NOV 2026", "AIP Australia ... FAC M - 69") and runway-diagram labels
# ("14", "04 32", "18L") that sit beside the text in the layout
JUNK = re.compile(r'^(\d{1,2} [A-Z]{3} \d{4}|AIP Australia\b.*|.*\bFAC [A-Z] - \d+)$')
LEAD = re.compile(r'^(?:\d{2}[LRC]?\s+)+(?=\S)')

# a known section name at the end of a line, after a diagram label and a wide gap (30 Nov 2026: Port Lincoln's
# "Port Lincoln     HANDLING SERVICES AND FACILITIES")
TAILH = re.compile(r'\s{3,}(' + '|'.join(re.escape(k) for k in sorted(KNOWN, key=len, reverse=True)) + r')\s*$')

def section(L, names):
    out, on, col = [], False, 0
    for l in L:
        h = l.strip() if (HEAD.match(l.rstrip()) or l.strip() in KNOWN) else ((m := TAILH.search(l)) and m.group(1))
        if h: on = h in names; col = l.index(h); continue
        # an indented section (beside the runway diagram): the text starts at the heading's column; labels left of it, or
        # after a wide gap on the right, are the diagram's
        if col and len(l) > col and l[col - 1] == ' ': l = l[col:]
        if col: l = re.split(r'\s{6,}', l.strip())[0]
        t = l.strip()
        if not on or not t or JUNK.match(t) or re.fullmatch(r'(\d{2}[LRC]?\s*)+', t): continue
        t = re.sub(r'\s+\d{1,2} [A-Z]{3} \d{4}\b.*$', '', LEAD.sub('', t))   # a diagram label or a footer run into the line
        if t: out.append(t)
    return out

def build(txt, idxp):
    pages = io.open(txt, encoding='utf-8', errors='replace').read().split('\f')
    idx = json.load(open(idxp)); items = {}
    for icao, (a, b) in idx.items():
        sec = section(entry(pages, icao, a, b), ('HANDLING SERVICES AND FACILITIES', 'FUEL', 'FUEL AND OIL'))
        if not sec: continue
        # paragraphs: a line that starts a new supplier/sentence block joins the previous; keep the paragraphs that talk about fuel
        paras, cur = [], ''
        for l in sec:
            if cur and (re.match(r"^[A-Z][\w&/ .'-]{1,40}:", l) or cur.endswith('.') and re.match(r'^[A-Z]', l)): paras.append(cur); cur = l
            else: cur = (cur + ' ' + l).strip()
        if cur: paras.append(cur)
        fp = [p for p in paras if FUELY.search(p)]
        if not fp: continue
        t = re.sub(r'[\x00-\x08\x0b-\x1f]', '', ' '.join(fp).replace('�', '"')).strip()   # control characters from the PDF text (YBLC)
        neg = [n for n, r in TYPES if any(r.search(m.group(1)) for m in NEG.finditer(t))]
        tp = NEG.sub(' ', t)
        f = [n for n, r in TYPES if r.search(tp)]
        # no fuel at the aerodrome itself ("Fuel not AVBL. AVGAS AVBL 9NM to the north at Arkaroola", "Nil fuel AVBL"): the types that
        # follow are somewhere else, so none here; ERSA's text is kept for the pointer (30 Nov 2026: YBLC)
        # only a statement that ends there ("Nil fuel AVBL.", "No fuel at airport.", "Nil fuel onsite,"): "Fuel not AVBL whilst RPT ACFT
        # on APN" (Burketown) is a condition, and the fuel that follows is there
        nofuel = bool(re.match(r'^(?:Nil fuel|No fuel|Fuel not AVBL|Fuel NIL|Fuel: Nil)(?:\s+(?:AVBL|onsite|on site|at (?:the )?(?:airport|aerodrome|AD|airstrip)))?\s*(?:[.,;]|$)', t, re.I))
        if nofuel: f = []
        if 'AVGAS UL91' in f and 'AVGAS' in f and not re.search(r'\bAVGAS\b(?!\s*UL)|\b100\s?LL\b', tp, re.I): f.remove('AVGAS')   # AVPULP only
        if not f and not re.search(r'\bfuel\b', t, re.I): continue
        items[icao] = {'f': f, 'h24': bool(re.search(r'\bH24\b', t)) and not nofuel, 'txt': t[:700]}
        if nofuel: items[icao]['none'] = True
        if neg: items[icao]['no'] = [n for n in neg if n not in f]
        if not items[icao].get('no'): items[icao].pop('no', None)
    return items

if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..')
    txt = sys.argv[1] if len(sys.argv) > 1 else max(glob.glob(os.path.join(root, 'data', 'aip', 'txt', 'ersa_rds_index_*.txt')), key=os.path.getmtime)
    cyc = re.search(r'(\d{2}[A-Z]{3}\d{4})', os.path.basename(txt)).group(1)
    idxp = sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, 'app', 'ersa', cyc, 'index.json')
    items = build(txt, idxp)
    out = {'cycle': cyc[:2] + ' ' + cyc[2:5] + ' ' + cyc[5:], 'n': len(items), 'items': items}
    json.dump(out, open(os.path.join(here, 'fuel.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    from collections import Counter
    c = Counter(t for v in items.values() for t in v['f'])
    print(f"{out['cycle']}: fuel listed at {len(items)} aerodromes; {dict(c)}; named fuel but no type: {sum(1 for v in items.values() if not v['f'])}; "
          f"a type said not available at {sum(1 for v in items.values() if v.get('no'))}")
