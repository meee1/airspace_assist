#!/usr/bin/env python3
"""Build the app's terrain tiles from SRTM.

Run this on your own computer (it needs normal internet access). Standard library only.

Output: app/terrain/<S38E144>.bin.z  (zlib-compressed little-endian int16, (3600/res + 1)^2 posts:
        241 x 241 at the default 15 arc-seconds (--res 30 gives the old 121 x 121), row 0 = north edge, each post = MAX elevation in metres of the
        SRTM posts around it, so heights above ground are conservative)
        app/terrain/index.json  (tile list and metadata)

Sources (pick one):
  default    download SRTM 1 arc-second .hgt.gz tiles from the public AWS Terrain Tiles bucket
             (https://s3.amazonaws.com/elevation-tiles-prod/skadi/...)
  --from-dir use .hgt / .hgt.gz / .hgt.zip files you already have, e.g. NASA SRTMGL1 or SRTMGL3
             from https://search.earthdata.nasa.gov (free Earthdata login)

Area (pick one):
  --around=LAT,LON,KM    tiles within KM of a point  (e.g. --around=-38.15,144.36,300)
  --bbox=S,W,N,E         e.g. --bbox=-39.5,140.5,-33.5,150.5
  --australia            all Australian land tiles (about 900 tiles; the download is large)

Spacing: --res 15 (default, from 1 Dec 2026; ~460 m, ~48 MB for Australia) or 30 (~925 m, 13 MB) or 10.
  A different --res from the existing index.json rebuilds every tile. --jobs N downloads N tiles at once (default 6).
  NumPy is used when installed (much faster); the result is the same.

Examples:
  python fetch_srtm.py --around=-38.15,144.36,300
  python fetch_srtm.py --from-dir C:\\srtm --australia
"""
import argparse, array, gzip, io, json, math, os, struct, sys, time, urllib.request, urllib.error, zipfile, zlib

N = 240                       # cells per degree (set from --res: 3600 / res)
SKADI = 'https://s3.amazonaws.com/elevation-tiles-prod/skadi/{ns}{lat:02d}/{name}.hgt.gz'
AU_BOX = (-44.0, 112.0, -9.0, 154.0)

def tile_name(lat0, lon0):
    """lat0, lon0 = south-west corner (integers)."""
    ns = 'S' if lat0 < 0 else 'N'; ew = 'W' if lon0 < 0 else 'E'
    return f"{ns}{abs(lat0):02d}{ew}{abs(lon0):03d}", ns, abs(lat0)

def read_hgt_bytes(raw):
    n = int(round(math.sqrt(len(raw) // 2)))
    if n * n * 2 != len(raw): raise ValueError('not an HGT grid')
    a = array.array('h'); a.frombytes(raw)
    if sys.byteorder == 'little': a.byteswap()      # HGT is big-endian
    return n, a

def load_local(path):
    with open(path, 'rb') as f: data = f.read()
    if path.endswith('.gz'): data = gzip.decompress(data)
    elif path.endswith('.zip'):
        z = zipfile.ZipFile(io.BytesIO(data))
        data = z.read(next(n for n in z.namelist() if n.lower().endswith('.hgt')))
    return read_hgt_bytes(data)

def fetch(name, ns, alat, retries=3):
    url = SKADI.format(ns=ns, lat=alat, name=name)
    for k in range(retries):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                return read_hgt_bytes(gzip.decompress(r.read()))
        except urllib.error.HTTPError as e:
            if e.code in (403, 404): return None          # no tile (ocean)
            err = e
        except Exception as e:
            err = e
        time.sleep(2 + 3 * k)
    raise RuntimeError(f'{name}: {err}')

def decimate(n, a):
    """Max-pool an n x n HGT (n = 3601 or 1201) to (N+1) x (N+1) posts. Voids are ignored."""
    try:
        import numpy as np
    except ImportError:
        np = None
    step = (n - 1) / N
    if np is not None:   # same windows and rule as the loop below
        A = np.frombuffer(a.tobytes(), dtype=np.int16).reshape(n, n).astype(np.int32)
        A[A < -1000] = -32768
        W = [(max(0, int(round(j * step - step / 2))), min(n - 1, int(round(j * step + step / 2)))) for j in range(N + 1)]
        rows = np.stack([A[r0:r1 + 1].max(0) for r0, r1 in W])
        o = np.stack([rows[:, c0:c1 + 1].max(1) for c0, c1 in W], axis=1)
        o[o < -1000] = 0
        return array.array('h', o.astype(np.int16).tobytes())
    out = array.array('h', [0] * ((N + 1) * (N + 1)))
    half = step / 2
    for j in range(N + 1):
        r0 = max(0, int(round(j * step - half))); r1 = min(n - 1, int(round(j * step + half)))
        for i in range(N + 1):
            c0 = max(0, int(round(i * step - half))); c1 = min(n - 1, int(round(i * step + half)))
            m = -32768
            for r in range(r0, r1 + 1):
                row = r * n
                seg = a[row + c0: row + c1 + 1]
                v = max(seg)
                if v > m: m = v
            out[j * (N + 1) + i] = m if m > -1000 else 0      # all-void cell -> 0 (sea)
    return out

def wanted(args):
    if args.bbox:
        s, w, n, e = [float(x) for x in args.bbox.split(',')]
    elif args.around:
        la, lo, km = [float(x) for x in args.around.split(',')]
        dl = km / 111.0; dlo = km / (111.0 * math.cos(math.radians(la)))
        s, w, n, e = la - dl, lo - dlo, la + dl, lo + dlo
    else:
        s, w, n, e = AU_BOX
    return [(la, lo) for la in range(math.floor(s), math.ceil(n)) for lo in range(math.floor(w), math.ceil(e))]

def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument('--around'); g.add_argument('--bbox'); g.add_argument('--australia', action='store_true')
    p.add_argument('--from-dir', help='folder of .hgt/.hgt.gz/.hgt.zip files (instead of downloading)')
    p.add_argument('--res', type=int, default=15, choices=(10, 15, 30), help='post spacing in arc-seconds (default 15)')
    p.add_argument('--jobs', type=int, default=6, help='tiles downloaded at once')
    p.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'terrain'))
    args = p.parse_args()
    global N
    N = 3600 // args.res
    os.makedirs(args.out, exist_ok=True)
    idx_path = os.path.join(args.out, 'index.json')
    idx = json.load(open(idx_path)) if os.path.exists(idx_path) else {'agg': 'max', 'unit': 'm', 'tiles': []}
    if idx.get('res') != args.res:   # another spacing: every tile is rebuilt (the sea list still holds)
        if idx.get('tiles'): print(f"index.json is at {idx.get('res')}\" spacing: rebuilding every tile at {args.res}\"")
        idx['tiles'] = []
    idx['res'] = args.res; idx['n'] = N + 1
    have = set(idx['tiles']); sea = set(idx.get('sea', []))
    local = {}
    if args.from_dir:
        for root, _, files in os.walk(args.from_dir):
            for f in files:
                key = f.upper().split('.')[0][:7]
                if f.lower().endswith(('.hgt', '.hgt.gz', '.hgt.zip')): local[key] = os.path.join(root, f)
        idx['source'] = 'SRTM (local files)'
    else:
        idx['source'] = 'SRTM 1" via AWS Terrain Tiles (skadi)'
    todo = wanted(args)
    print(f'{len(todo)} candidate tiles, {len(have)} already built')
    jobs = []
    for k, (la, lo) in enumerate(todo, 1):
        name, ns, alat = tile_name(la, lo)
        outf = os.path.join(args.out, name + '.bin.z')
        if (name in have and os.path.exists(outf)) or name in sea: continue
        if args.from_dir and name not in local: continue
        jobs.append((k, name, ns, alat, outf))
    # downloads run a few at once (--jobs); each tile is pooled and written here as it arrives, in order
    from concurrent.futures import ThreadPoolExecutor
    get = (lambda j: load_local(local[j[1]])) if args.from_dir else (lambda j: fetch(j[1], j[2], j[3]))
    pool = ThreadPoolExecutor(max(1, args.jobs))
    from collections import deque
    ahead = max(2, args.jobs * 2)   # at most this many downloaded grids (~26 MB each) waiting
    futs, it = deque(), iter(jobs)
    for j in it:
        futs.append((j, pool.submit(get, j)))
        if len(futs) >= ahead: break
    while futs:
        (k, name, ns, alat, outf), fu = futs.popleft()
        nj = next(it, None)
        if nj: futs.append((nj, pool.submit(get, nj)))
        t0 = time.time()
        grid = fu.result()
        if not args.from_dir:
            if grid is None:
                print(f'[{k}/{len(todo)}] {name}: no data (sea)')
                sea.add(name); idx['sea'] = sorted(sea); json.dump(idx, open(idx_path, 'w')); continue
        d = decimate(*grid)
        if max(d) <= 0:
            print(f'[{k}/{len(todo)}] {name}: all sea, skipped')
            sea.add(name); idx['sea'] = sorted(sea); json.dump(idx, open(idx_path, 'w')); continue
        if sys.byteorder != 'little': d.byteswap()
        with open(outf, 'wb') as f: f.write(zlib.compress(d.tobytes(), 9))
        have.add(name); idx['tiles'] = sorted(have)
        idx['built'] = time.strftime('%Y-%m-%d')
        json.dump(idx, open(idx_path, 'w'))
        print(f'[{k}/{len(todo)}] {name}: max {max(d)} m, {os.path.getsize(outf)//1024} KB, {time.time()-t0:.1f}s', flush=True)
    print(f'done: {len(have)} tiles in {os.path.abspath(args.out)}')

if __name__ == '__main__':
    main()
