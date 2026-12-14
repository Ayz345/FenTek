"""İl içi ERA5 ızgara noktalarından rüzgâr (100 m) profili.

Aşamalar (kaldığı yerden devam eder, her parti ayrı dosya):
  points : il poligonu içine ERA5 ile hizalı 0,25° noktalar (en az 3 nokta olana dek
           aralık 0,125 / 0,0625°'ye iner) -> data/raw/openmeteo_wind_grid/points.csv
  screen : her nokta için iki 7 günlük pencere (2023-02-06..12, 2023-08-07..13),
           yalnızca wind_speed_100m. Open-Meteo kotası (1 yıl/nokta ≈ 26 çağrı;
           günlük 10.000, saatlik 5.000) 1.300 noktanın tam yılına izin vermediği için
           tam yıl yalnızca eleme sonrası seçilen noktalar için çekilir.
  full   : il başına 1 seçilmiş nokta (eleme CF'sine göre ilk %20'lik grubun ortadaki
           noktası) için 2023 tam yıl saatlik wind_speed_100m. Eleme de nokta başına
           ≥1 çağrı saydığından (429 ile görüldü) il başına birden çok tam-yıl noktası
           günlük/saatlik kotaya sığmadı.
Kullanım: python scripts/fetch_wind_grid.py points|screen|select|full
"""
import csv
import json
import sys
import time
from pathlib import Path

import numpy as np
import requests

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = RAW / "openmeteo_wind_grid"
URL = "https://archive-api.open-meteo.com/v1/archive"
WINDOWS = [("2023-02-06", "2023-02-12"), ("2023-08-07", "2023-08-13")]
BATCH = 50
TOP_FRAC, MIN_PTS, MAX_PTS = 0.20, 1, 3


def inring(x, y, r):
    c = False
    for i in range(len(r)):
        x1, y1 = r[i]; x2, y2 = r[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def inside(x, y, geom):
    ps = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    return any(inring(x, y, p[0]) and not any(inring(x, y, h) for h in p[1:]) for p in ps)


def make_points():
    g = json.load(open(RAW / "tr_provinces_adm1_simplified.geojson", encoding="utf-8"))
    rows = []
    for f in g["features"]:
        plaka = int(f["properties"]["shapeISO"][3:])
        geom = f["geometry"]
        rings = [p[0] for p in (geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]])]
        xs = np.concatenate([np.array(r)[:, 0] for r in rings]); ys = np.concatenate([np.array(r)[:, 1] for r in rings])
        for step in (0.25, 0.125, 0.0625):
            off = step / 2 if step < 0.25 else 0
            pts = [(round(x, 4), round(y, 4))
                   for x in np.arange(np.floor(xs.min() / step) * step + off, xs.max(), step)
                   for y in np.arange(np.floor(ys.min() / step) * step + off, ys.max(), step)
                   if inside(x, y, geom)]
            if len(pts) >= 3:
                break
        for x, y in pts:
            rows.append({"pid": len(rows), "plaka": plaka, "lat": y, "lon": x, "step_deg": step})
    OUT.mkdir(parents=True, exist_ok=True)
    with open(OUT / "points.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
    print(len(rows), "nokta")


def get(lats, lons, start, end):
    params = {"latitude": ",".join(map(str, lats)), "longitude": ",".join(map(str, lons)),
              "start_date": start, "end_date": end, "hourly": "wind_speed_100m",
              "timezone": "Europe/Istanbul", "wind_speed_unit": "ms", "models": "era5"}
    wait = 20
    for attempt in range(8):
        try:
            r = requests.get(URL, params=params, timeout=180, headers={"User-Agent": "hackathon-data-fetch/0.1"})
            if r.status_code == 200:
                d = r.json()
                return d if isinstance(d, list) else [d]
            msg = f"HTTP {r.status_code} {r.text[:150]}"
            if r.status_code == 429:
                wait = max(wait, 65)
        except requests.RequestException as e:
            msg = repr(e)[:150]
        print("   yeniden dene:", msg, f"({wait}s)", flush=True)
        time.sleep(wait)
        wait = min(wait * 2, 600)
    raise RuntimeError("parti basarisiz")


def run(stage, pts, windows, pause, batch=BATCH):
    d = OUT / stage
    d.mkdir(parents=True, exist_ok=True)
    for i in range(0, len(pts), batch):
        part = pts[i:i + batch]
        for wi, (a, z) in enumerate(windows):
            f = d / f"b{i // batch:03d}_w{wi}.json"
            if f.exists():
                continue
            data = get([p["lat"] for p in part], [p["lon"] for p in part], a, z)
            assert len(data) == len(part)
            f.write_text(json.dumps({"pids": [int(p["pid"]) for p in part],
                                     "ws": [x["hourly"]["wind_speed_100m"] for x in data],
                                     "time": data[0]["hourly"]["time"],
                                     "grid": [[x["latitude"], x["longitude"], x.get("elevation")] for x in data]}),
                         encoding="utf-8")
            print(stage, f.name, flush=True)
            time.sleep(pause)


def pc(v):
    v = np.asarray(v, float)
    return np.where((v < 3) | (v >= 25), 0.0, np.where(v >= 12, 1.0, (v**3 - 27) / (12**3 - 27)))


def select():
    pts = list(csv.DictReader(open(OUT / "points.csv", encoding="utf-8")))
    cf = {}
    for f in sorted((OUT / "screen").glob("*.json")):
        j = json.load(open(f, encoding="utf-8"))
        for pid, ws in zip(j["pids"], j["ws"]):
            cf.setdefault(pid, []).append(float(np.nanmean(pc(np.array(ws, dtype=float)))))
    rows = []
    by = {}
    for p in pts:
        by.setdefault(int(p["plaka"]), []).append(p)
    for plaka, ps in sorted(by.items()):
        scored = sorted(ps, key=lambda p: -np.mean(cf[int(p["pid"])]))
        # Kota nedeniyle il başına tek tam-yıl noktası: eleme CF'sine göre ilk %20'lik
        # grubun (en az 1 nokta) ortadaki noktası; en iyi hücre değil (aşırı iyimserliği azaltır).
        n = int(max(MIN_PTS, round(TOP_FRAC * len(ps))))
        pick = n // 2
        for rank, p in enumerate(scored):
            rows.append({**p, "screen_cf": round(float(np.mean(cf[int(p["pid"])])), 4),
                         "rank": rank, "top_group_n": n, "selected": int(rank == pick), "n_in_province": len(ps)})
    with open(OUT / "selection.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys())); w.writeheader(); w.writerows(rows)
    print("secilen:", sum(r["selected"] for r in rows))


if __name__ == "__main__":
    st = sys.argv[1]
    if st == "points":
        make_points()
    elif st == "screen":
        run("screen", list(csv.DictReader(open(OUT / "points.csv", encoding="utf-8"))), WINDOWS, 3)
    elif st == "select":
        select()
    elif st == "full":
        sel = [r for r in csv.DictReader(open(OUT / "selection.csv", encoding="utf-8")) if r["selected"] == "1"]
        run("full", sel, [("2023-01-01", "2023-12-31")], 65, batch=20)  # 20 nokta x 26 ≈ 520 çağrı/parti (<600/dk)
