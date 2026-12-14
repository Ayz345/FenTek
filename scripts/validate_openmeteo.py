"""Open-Meteo ham yanıtlarını doğrular ve tek tabloya (parquet yoksa csv.gz) çevirir.

Kontroller: her il 8760 satır, zaman dizisi tam ve tekrarsız, NaN yok,
ışınım 0-1100 W/m2, rüzgar(100 m) 0-40 m/s, sıcaklık -45..50 °C,
UTC ofseti 10800 s. Güneş tepe saati (ortalama) yerel öğlene yakın mı.
Çıktı: data/processed/openmeteo_2023_hourly.csv.gz, data/processed/openmeteo_validation.json
"""
import csv
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
PROC = ROOT / "data" / "processed"


def main():
    PROC.mkdir(parents=True, exist_ok=True)
    provs = list(csv.DictReader(open(RAW / "provinces.csv", encoding="utf-8")))
    man = json.load(open(RAW / "openmeteo" / "manifest.json", encoding="utf-8"))
    expected = pd.date_range("2023-01-01 00:00", "2023-12-31 23:00", freq="h")
    frames, report = [], {"provinces": {}, "problems": []}
    pmap = {int(p["plaka"]): p for p in provs}
    for b in man["batches"]:
        data = json.load(open(RAW / "openmeteo" / b["file"], encoding="utf-8"))
        assert len(data) == len(b["plaka"]), b["file"]
        for plaka, loc in zip(b["plaka"], data):
            h = loc["hourly"]
            df = pd.DataFrame({
                "time": pd.to_datetime(h["time"]),
                "ghi": h["shortwave_radiation"],
                "t2m": h["temperature_2m"],
                "ws100": h["wind_speed_100m"],
            })
            df.insert(0, "plaka", plaka)
            nan = df[["ghi", "t2m", "ws100"]].isna().sum().to_dict()
            time_ok = len(df) == 8760 and df["time"].is_unique and (df["time"].values == expected.values).all()
            mean_by_hour = df.groupby(df["time"].dt.hour)["ghi"].mean()
            peak_hour = int(mean_by_hour.idxmax())
            # yerel güneş öğlesi ≈ 12 + (45 - boylam)/15 saat (UTC+3 merkez boylamı 45°)
            solar_noon = 12 + (45 - float(pmap[plaka]["lon"])) / 15
            rec = {
                "rows": len(df), "time_ok": bool(time_ok), "nan": nan,
                "utc_offset_s": loc["utc_offset_seconds"],
                "grid_lat": loc["latitude"], "grid_lon": loc["longitude"], "elev_m": loc.get("elevation"),
                "ghi_min": float(df.ghi.min()), "ghi_max": float(df.ghi.max()),
                "ws_min": float(df.ws100.min()), "ws_max": float(df.ws100.max()), "ws_mean": round(float(df.ws100.mean()), 2),
                "t_min": float(df.t2m.min()), "t_max": float(df.t2m.max()),
                "ghi_annual_kwh_m2": round(float(df.ghi.sum()) / 1000, 1),
                "ghi_peak_hour_label": peak_hour, "solar_noon_local": round(solar_noon, 2),
            }
            report["provinces"][plaka] = rec
            probs = []
            if not time_ok: probs.append("zaman dizisi")
            if any(nan.values()): probs.append(f"NaN {nan}")
            if rec["utc_offset_s"] != 10800: probs.append("utc ofset")
            if not (0 <= rec["ghi_min"] and rec["ghi_max"] <= 1100): probs.append(f"ghi aralik {rec['ghi_min']}-{rec['ghi_max']}")
            if not (0 <= rec["ws_min"] and rec["ws_max"] <= 40): probs.append(f"ruzgar aralik {rec['ws_min']}-{rec['ws_max']}")
            if not (-45 <= rec["t_min"] and rec["t_max"] <= 50): probs.append(f"sicaklik {rec['t_min']}..{rec['t_max']}")
            if probs:
                report["problems"].append({"plaka": plaka, "il": pmap[plaka]["il"], "issues": probs})
            frames.append(df)
    allm = pd.concat(frames, ignore_index=True)
    allm.to_csv(PROC / "openmeteo_2023_hourly.csv.gz", index=False, compression="gzip")
    s = pd.DataFrame(report["provinces"]).T
    report["summary"] = {
        "provinces": len(report["provinces"]), "total_rows": len(allm),
        "all_8760": bool((s.rows == 8760).all()), "any_nan": bool(allm[["ghi", "t2m", "ws100"]].isna().any().any()),
        "ghi_max_overall": float(s.ghi_max.max()), "ws_max_overall": float(s.ws_max.max()),
        "ghi_annual_kwh_m2_range": [float(s.ghi_annual_kwh_m2.min()), float(s.ghi_annual_kwh_m2.max())],
        "ws_mean_range": [float(s.ws_mean.min()), float(s.ws_mean.max())],
        "peak_hour_label_counts": s.ghi_peak_hour_label.value_counts().to_dict(),
        "note": "shortwave_radiation onceki saatin ortalamasi: '13:00' etiketi 12:00-13:00 ortalamasidir.",
    }
    (PROC / "openmeteo_validation.json").write_text(json.dumps(report, indent=1, ensure_ascii=False, default=int), encoding="utf-8")
    print(json.dumps(report["summary"], indent=1, ensure_ascii=False, default=int))
    print("sorunlar:", report["problems"] or "yok")


if __name__ == "__main__":
    main()
