"""PVGIS 5.3 PVcalc: 81 il merkezi için 1 kWp sistemin yıllık PV üretimi.

Amaç: Open-Meteo'dan hesaplanan güneş kapasite faktörünü doğrulamak.
İki kurulum: yatay (angle=0, bizim GHI tabanlı modelle aynı geometri) ve
optimum eğim/azimut (optimalangles=1). loss=14 (PVGIS varsayılanı), c-Si.
Hız sınırı: 30 çağrı/sn/IP (dokümantasyon); burada ~4 çağrı/sn.
Çıktı: data/raw/pvgis/pvgis_raw.json, data/raw/pvgis/pvgis_yearly.csv
"""
import csv
import json
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "raw" / "pvgis"
URL = "https://re.jrc.ec.europa.eu/api/v5_3/PVcalc"


def call(lat, lon, **extra):
    p = {"lat": lat, "lon": lon, "peakpower": 1, "loss": 14, "outputformat": "json", **extra}
    err = None
    for attempt in range(6):
        try:
            r = requests.get(URL, params=p, timeout=60, headers={"User-Agent": "hackathon-data-fetch/0.1"})
            if r.status_code == 200:
                return r.json()
            err = f"HTTP {r.status_code}: {r.text[:200]}"
        except requests.RequestException as e:
            err = repr(e)
        time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"PVGIS basarisiz: {err}")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    provs = list(csv.DictReader(open(ROOT / "data" / "raw" / "provinces.csv", encoding="utf-8")))
    rawp = OUT / "pvgis_raw.json"
    raw = json.loads(rawp.read_text(encoding="utf-8")) if rawp.exists() else {}
    for p in provs:  # kaldığı yerden devam; her ilden sonra kaydet
        if p["plaka"] in raw:
            continue
        try:
            h = call(p["lat"], p["lon"], angle=0, aspect=0)
            o = call(p["lat"], p["lon"], optimalangles=1)
        except RuntimeError as e:
            print(p["plaka"], "atlandi:", e, flush=True)
            continue
        raw[p["plaka"]] = {"horizontal": h, "optimal": o}
        rawp.write_text(json.dumps(raw), encoding="utf-8")
        time.sleep(0.25)
    rows = []
    for p in provs:
        if p["plaka"] not in raw:
            continue
        h, o = raw[p["plaka"]]["horizontal"], raw[p["plaka"]]["optimal"]
        eh = h["outputs"]["totals"]["fixed"]["E_y"]
        eo = o["outputs"]["totals"]["fixed"]["E_y"]
        mo = o["inputs"]["mounting_system"]["fixed"]
        rows.append({
            "plaka": p["plaka"], "il": p["il"],
            "E_y_horizontal_kWh_per_kWp": eh,
            "CF_horizontal": round(eh / 8760, 4),
            "E_y_optimal_kWh_per_kWp": eo,
            "CF_optimal": round(eo / 8760, 4),
            "optimal_slope_deg": mo["slope"]["value"],
            "optimal_azimuth_deg": mo["azimuth"]["value"],
            "radiation_db": o["inputs"]["meteo_data"]["radiation_db"],
            "years": f'{o["inputs"]["meteo_data"]["year_min"]}-{o["inputs"]["meteo_data"]["year_max"]}',
        })
    with open(OUT / "pvgis_yearly.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(len(rows), "il yazildi")


if __name__ == "__main__":
    main()
