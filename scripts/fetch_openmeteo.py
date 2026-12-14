"""Open-Meteo Historical Weather API: 81 il merkezi, 2023, saatlik.

Doğrulanan noktalar (dokümantasyon, 14.12.2026):
- Uç nokta: https://archive-api.open-meteo.com/v1/archive
- Çoklu koordinat virgülle ayrılır; yanıt bir liste olur (istek sırasıyla).
- shortwave_radiation: önceki saatin ortalaması, W/m2 (GHI)
- temperature_2m: anlık, °C
- wind_speed_100m: anlık; varsayılan km/h, burada wind_speed_unit=ms
- timezone: istek anındaki UTC ofseti tüm aralığa uygulanır (DST yok sayılır).
  Türkiye 2016'dan beri sabit UTC+3 olduğundan 2023 için sorun yok.
- Model: ERA5 (yeniden analiz, 0.25°) açıkça seçildi: models=era5
- Ücretsiz API: <600/dk, <5000/saat, <10000/gün çağrı; >2 hafta veya >10
  değişkenli istekler kesirli olarak çoklu çağrı sayılır (1 yıl/il ≈ 26 çağrı).
Çıktı: data/raw/openmeteo/batch_XX.json (ham yanıt) + manifest.json
"""
import csv
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = RAW / "openmeteo"
URL = "https://archive-api.open-meteo.com/v1/archive"
HOURLY = "shortwave_radiation,temperature_2m,wind_speed_100m"
BATCH = int(sys.argv[1]) if len(sys.argv) > 1 else 10
PAUSE_S = 40  # 10 il ≈ 260 çağrı; iki parti/dk < 600 sınırı
LIMIT = int(sys.argv[2]) if len(sys.argv) > 2 else None  # test için


def fetch(lats, lons):
    params = {
        "latitude": ",".join(lats),
        "longitude": ",".join(lons),
        "start_date": "2023-01-01",
        "end_date": "2023-12-31",
        "hourly": HOURLY,
        "timezone": "Europe/Istanbul",
        "wind_speed_unit": "ms",
        "models": "era5",
    }
    wait = 60
    for attempt in range(6):
        r = requests.get(URL, params=params, timeout=180,
                         headers={"User-Agent": "hackathon-data-fetch/0.1"})
        if r.status_code == 200:
            return r.json(), r.url
        print(f"  HTTP {r.status_code}: {r.text[:200]} -> {wait}s bekle", flush=True)
        time.sleep(wait)
        wait = min(wait * 2, 600)
    raise RuntimeError("istek basarisiz")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    provs = list(csv.DictReader(open(RAW / "provinces.csv", encoding="utf-8")))
    if LIMIT:
        provs = provs[:LIMIT]
    manifest = {"retrieved_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "endpoint": URL, "hourly": HOURLY, "model": "era5",
                "timezone": "Europe/Istanbul", "wind_speed_unit": "ms", "batches": []}
    for i in range(0, len(provs), BATCH):
        part = provs[i:i + BATCH]
        n = i // BATCH + 1
        path = OUT / f"batch_{n:02d}.json"
        if path.exists() and not LIMIT:
            print(f"parti {n}: zaten var, atlandi", flush=True)
        else:
            print(f"parti {n}: plaka {part[0]['plaka']}-{part[-1]['plaka']}", flush=True)
            data, url = fetch([p["lat"] for p in part], [p["lon"] for p in part])
            if isinstance(data, dict):
                data = [data]
            path.write_text(json.dumps(data), encoding="utf-8")
            if i + BATCH < len(provs):
                time.sleep(PAUSE_S)
        manifest["batches"].append({"file": path.name,
                                    "plaka": [int(p["plaka"]) for p in part]})
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    print("bitti", flush=True)


if __name__ == "__main__":
    main()
