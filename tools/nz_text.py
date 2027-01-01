"""New Zealand build of the app: what `assemble.py --nz` changes in the text of template.html (29 Dec 2026).

The app logic asks the NZ constant; this file only holds wording, and what to hide because it has no New Zealand data yet
(ERSA sheets, AIP supplements, AIRAC comparison, NAIPS, VTC/VNC charts, fuel). Every replacement must match: when the template's
wording changes, the NZ build stops and names the line, so an Australian source is never quoted in the New Zealand app by accident."""
import re, sys

# no New Zealand data or service behind these
HIDE = ['#adFac', '#facDlg', '#ersaProc', '#fuelLeg', '#adSup', '#adFuel', '#bAirac', '#airacBar', '#mapChart', '#mapFuel', '#mapWx', '#chartBox', '#os-chart',
        '#optsNav [data-os="os-chart"]', '#bAll', '#ntSet .nbget', '#ntSet .nzoff', '#adNotam', '#fpNotam', '#mapLeg [data-leg="E"]',
        '#mapLeg [data-leg="VFR"]', '#mapLeg [data-leg="VOR"]', 'label:has(>#optCtafSplit127)', 'label:has(>[data-say="sig"])', '#chPlan']

LEG = ('<span data-leg="BA"><i class="sw dash" style="border-color:var(--freq)"></i>MBZ / CFZ (frequency)</span>'
       '<span data-leg="I"><i class="sw dot" style="border-color:var(--dim)"></i>GAA / transit lane</span><span data-leg="LFZ"><i class="sw dot" style="border-color:var(--lfz)"></i>low flying zone</span><span data-leg="PLA"><b style="color:var(--lfz)">☂</b> parachute landing area</span>')

T = [
  ('<!--NZLEG-->', LEG),
  ('<!--NZHEMS-->', '<button class="btn" id="mapHems" aria-pressed="false" title="Rescue helicopter IFR routes (AIP NZ ENR 3.4): where rescue helicopters may be. Awareness only, not for navigation">Rescue</button>'),
  # page
  ('ground and approach from ERSA. Tap', 'ground and approach from AIP NZ GEN 3.7. Tap'),
  ('(DAH limits; status from the ERSA SUA list)', '(CAA NZ limits; check NOTAMs for its status)'),
  ('Power lines: Geoscience Australia transmission lines (66 kV and up;', 'Power lines: Transpower transmission lines (CC BY 4.0;'),
  ('Coastline: Geoscience Australia 1:100,000 coast and islands (CC BY 4.0)', 'Coastline: LINZ NZ Coastline, mean high water springs (CC BY 4.0)'),
  ('are labelled from the AIP. The next', 'are labelled with it. The next'),
  ('SRTM terrain and DAH airspace', 'SRTM terrain and CAA NZ airspace'),
  ('placeholder="ABC or VH-ABC"', 'placeholder="ABC or ZK-ABC"'),
  ('Only the 66 kV+ network from Geoscience Australia: local distribution lines are not included', 'Only the Transpower grid: local distribution lines are not included'),
  ('Class D ahead, 3 miles, Moorabbin Tower, one two three decimal zero', 'Class D ahead, 3 miles, Tauranga Tower, one one eight decimal three'),
  ('not your NAIPS login or keys', 'not your keys'), ('(NAIPS, Esri, Drive)', '(Esri, Drive)'),
  ('Empty: CASA Part 91 MOS 19.02 by category and day/night (helicopter 20/', 'Empty: CAA rule 91.305 by category and day/night (helicopter 20/'),
  ('placeholder="CASA"', 'placeholder="CAA"'),
  ('else CASA\'s final reserve (helicopter 20 / 30 min', 'else the CAA rule 91.305 reserve (helicopter 20 min'),
  ('Airservices (SARTIME)', 'ATS flight plan (SARTIME)'), ('(numbers in ERSA)', '(numbers in AIP NZ)'),
  ('NOTAMs (NAIPS) and traffic</span>', 'Traffic</span>'),
  ('<label><span class="lbl">NAIPS briefing</span>', '<label class="nzoff"><span class="lbl">Briefing</span>'),
  ('<div class="ctl"><button class="btn" id="nbPaste">', '<div class="ctl nzoff"><button class="btn" id="nbPaste">'),
  ('<div class="vnote" id="nbStat">', '<div class="vnote nzoff" id="nbStat">'),
  ('NOTAMs come only from the NAIPS briefing you load here, kept for use offline. Get a fresh one before each flight.', 'This app has no New Zealand NOTAMs or weather yet: get a briefing before each flight.'),
  ("placeholder=\"-38.04, 144.47 · YMAV · CARR · AV · town\"", "placeholder=\"-38.74, 176.08 · NZAP · Turangi\""),
  ('placeholder="Name or code: CARR, Lilydale, Geelong, AV"', 'placeholder="Name or code: NZAP, Taupo, Turangi"'),
  ('or NOTAM obstacle within 2 NM', 'within 2 NM'),
  # map, profile, calls
  ("`<br>ERSA also lists ", "`<br>Also lists "), ("cur.unit||'see ERSA'", "cur.unit||'frequency on the chart'"),
  ('(CASR 91.265/91.267: 1,000 ft over populous areas', '(rule 91.311: 1,000 ft over populous areas'),
  ("(ABS urban areas, grey strip)", "(Stats NZ urban areas, grey strip)"),
  ('airspace is from the DAH along', 'airspace is from CAA NZ data along'),
  ('CASA ${casa} min for', 'CAA ${casa} min for'), ('CASA Part 91 MOS 19.02)`', 'CAA rule 91.305)`'),
  ('ERSA lists more than one tower frequency: the ATIS says', 'More than one tower frequency is listed: the ATIS says'),
  ("' ERSA lists more than one tower frequency; the ATIS says", "' More than one tower frequency is listed; the ATIS says"),
  ("`ERSA tower hours today ${ts.today||'none'} local", "`Tower: ${ts.today||'none'}"),
  ('Tower hours not found in ERSA: <b>tower assumed active</b>; confirm on the ATIS or switch to CTAF below.',
   'This tower is part-time and its hours (AIP supplement, NOTAM) are not in this app: <b>tower assumed on watch</b>. Confirm on the ATIS or by NOTAM, or mark it off watch on the aerodrome card.'),
  ('Nominate your landing site or aiming point on first contact if ERSA requires it', 'Nominate your landing site or aiming point on first contact'),
  ('Follow ATC instructions; VFR in class G or E: squawk 1200 unless ATC says otherwise.', 'Follow ATC instructions, and ask for the frequency and transponder code to use next if you are not told.'),
  ('ATC gives the frequency and squawk for after the zone; without one, squawk 1200 in class G or E.', 'ATC gives the frequency and code for after the zone: ask if you are not told.'),
  ('Controlled aerodrome calls (AIP ENR 1.1). Read back', 'Controlled aerodrome calls. Frequencies from AIP NZ GEN 3.7: the chart or the ATIS may give another first. Read back'),
  ("` · ERSA tower hours today ${ts.today||'none'} local: <b>", "` · tower ${ts.today||'none'}: <b>"),
  ("'<i>[or helicopter arrival per ERSA]</i>'", "'<i>[or helicopter arrival per AIP NZ Vol 4]</i>'"),
  ('<b>CTAF procedures</b>', '<b>Uncontrolled aerodrome</b>'),
  ('Tower procedures (Class D)', 'Controlled aerodrome'),
  ("['Inbound · by 10 NM'", "['Inbound · before you enter the zone or join'"),
  ("'Non-controlled aerodrome calls (AIP ENR 1.1). Inbound call by 10 NM; position", "'Uncontrolled aerodrome calls. In an MBZ, calls are required on entry, joining, entering a runway and at the interval published for the zone. Check AIP NZ Vol 4 for this aerodrome\\'s own procedures. Position"),
  ('make the call by 10 NM with your actual distance', 'make the call with your actual distance'),
  ("['Straight-in · 3 NM final'", "['Straight-in · final'"),
  ("L.push(fq('AWIS',ad.w))", "L.push(fq('AWIB',ad.w))"), ("freqRow('AWIS',a.w,", "freqRow('AWIB',a.w,"),
  # examples in Options
  ('<small class="cn">Barwon Heads traffic</small><small class="nx">next <b>126.7</b> in 9.0 NM · YTQY</small>', '<small class="cn">Taupo traffic</small><small class="nx">next <b>120.9</b> in 9.0 NM · Tarawera</small>'),
  ('(ENR 1.7 Table B by magnetic track', '(rule 91.313 by magnetic track'),
  ('Not in the ERSA SUA list: check NOTAMs.', 'Its hours and activation are not in this app: see AIP NZ, the chart and NOTAMs.'),
  ("ERSA SUA ${esc(META.ersa||'')} · limits from the DAH. Activation", "Limits from CAA NZ data. Activation"),
  # coast, lines, plan check
  ("j.src||'Geoscience Australia'", "j.src||'Transpower'"),
  ("<div class=\"pc-sec\">NAIPS briefing</div>", "<div class=\"pc-sec\">Briefing</div>"),
  ('No NAIPS briefing loaded: get one before flight', 'No NOTAMs or weather in this app yet: get a briefing before flight'),
  ("ok_(false,'No NAIPS briefing loaded'", "ok_(false,'No NOTAMs or weather in this app'"),
  ("'No NAIPS briefing loaded: load one for NOTAMs, area status and obstacles.'", "'This app has no New Zealand NOTAMs: get a briefing.'"),
  ("' <span class=\"w\">No NAIPS briefing loaded, so there are no TAFs.</span>'", "' <span class=\"w\">There are no TAFs in this app yet.</span>'"),
  ("'No NAIPS briefing loaded.'", "'Not in this app: get a briefing.'"),
  ('check the ATIS, NOTAMs and ERSA before flight', 'check the ATIS, NOTAMs, AIP NZ and the chart before flight'),
  ('not an authoritative source: check the AIP (ERSA, DAH), NOTAMs', 'not an authoritative source: check AIP NZ, the charts, NOTAMs'),
  # arrival card: circuit directions and heights are in Vol 4, which isn't in this app
  ("'left-hand circuit'}", "'no right-hand circuit listed (NZANR Part 93)'}"),
  ("no ERSA right-hand circuit for this end: standard left-ha", "no right-hand circuit listed in NZANR Part 93 for this end: standard left-ha"),
  ('<div class="arr-sec">ERSA</div>', '<div class="arr-sec">AIP NZ Vol 4</div>'),
  ("No circuit height or helicopter notes picked out of the ERSA entry: check it (ERSA button).", "This app has no Vol 4 pages yet: read this aerodrome\\'s procedures and circuit height there."),
  (', the circuit side for runway ${esc(r.x)}: joining downwind (at 45°) is the usual choice.', ', the circuit side for runway ${esc(r.x)}.'),
  ('along the runway: a straight-in approach needs the conditions in AC 91-10; otherwise join crosswind or downwind.', 'along the runway.'),
  ('Standard ways to join (CASA AC 91-10): crosswind, downwind (45°), base, or straight-in. ${ht}. Check ERSA, NOTAMs and local procedures.',
   'Right-hand circuits are from NZANR Part 93; other ends are drawn left-hand. Height and joining procedure are in AIP NZ Vol 4 (standard overhead join when unsure, unless Vol 4 says otherwise). Check NOTAMs and local procedures.'),
  ('check the VTC/VNC. `', 'check the VNC. `'),
  ('Class D ahead, 3 miles, Moorabbin Tower, \'+sayFreq(\'123.0\')', 'Class D ahead, 3 miles, Tauranga Tower, \'+sayFreq(\'118.3\')'),
  ('set the proxy (NOTAMs (NAIPS) and traffic) first', 'set the proxy (Traffic) first'), ('under NOTAMs (NAIPS) and traffic)', 'under Traffic)'),
  ("ci.src==='ERSA'?'':'*'", "ci.src==='CAA NZ'?'':'*'"),
  ('app and AIP data stored', 'app and airspace data stored'), ('App and AIP data stored', 'App and airspace data stored'),
  ("['NOTAMs','ntSet']", "['Traffic','ntSet']"),
]

FOOT_OLD = re.compile(r"<b>Not an authoritative source\.</b> Always confirm.*?Terrain: \$\{")
FOOT = ("<b>Not an authoritative source.</b> Always confirm against AIP New Zealand, the current VNC charts and NOTAMs. Airspace, MBZ and CFZ (with their frequencies): derived from "
        "CAA NZ data effective ${META.nz} (NZANR Part 71), simplified for the map. Tower, approach, ATIS and flight service frequencies and FIS areas: AIP New Zealand GEN 3.7 and 3.4, effective ${META.aip}; FIS area edges are approximate. Right-hand circuits: NZANR Part 93. "
        "Runways, aerodrome positions and unattended aerodrome frequencies: OurAirports (${META.oa}), <b>unofficial</b>. "
        "CTA frequencies, part-time tower hours, aerodrome procedures, NOTAMs and weather are not in this app. Coastline LINZ, urban areas Stats NZ, place names NZ Gazetteer (LINZ), power lines Transpower (all CC BY 4.0). Terrain: ${")

BANNER_OLD = re.compile(r"  const eff=META\.ersa\|\|META\.dah; if\(!eff\) return;")
BANNER = "  const eff=META.nz; if(!eff) return;"
BT = [("'Until then the current ERSA and DAH apply, and some frequencies or steps here may not be in force yet.'", "'Until then the earlier airspace applies, and some zones or frequencies here may not be in force yet.'"),
      ("'Rebuild with the current ERSA and DAH.'", "'Check the current AIP New Zealand and charts: airspace and frequencies may have changed.'"),
      ('<b>AIP data effective', '<b>Airspace data effective'), ('<b>AIP data from', '<b>Airspace data from'),
      ('0.25° grid, Australia)', '0.25° grid)'), (' Populous areas: ABS Urban Centres and Localities 2021 (CC BY 4.0).', '')]


def apply(s):
    bad = []
    for a, b in T + BT:
        if a not in s: bad.append(a)
        s = s.replace(a, b)
    for rx, b in ((FOOT_OLD, FOOT), (BANNER_OLD, BANNER)):
        s, n = rx.subn(lambda m: b, s)
        if n != 1: bad.append(rx.pattern)
    if bad: sys.exit('nz_text.py: wording no longer in template.html (update tools/nz_text.py):\n  ' + '\n  '.join(bad))
    css = '<style>' + ','.join(HIDE) + '{display:none!important}</style>\n</head>'
    return s.replace('</head>', css, 1).replace('const NZ = /*__NZ__*/false;', 'const NZ = true;')


def names(s):
    """storage, caches and database names of its own: both apps are served from one origin, so localStorage, Cache Storage and
    IndexedDB are shared; the NZ app must not read or clear the Australian app's flight plan, settings, log or offline files"""
    for a, b in (('rc_', 'rcnz_'), ('radio-au', 'radio-nz'), ('Radio Calls AU', 'Radio Calls NZ'), ('Radio AU', 'Radio NZ'), ('lib/', '../app/lib/')):
        s = s.replace(a, b)
    return s
