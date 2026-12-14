"""81 il listesi: ad, plaka kodu, il merkezi (başkent ilçesi) enlem/boylamı.

Kaynak: Wikidata SPARQL (CC0). Sorgu: Türkiye'nin illeri (Q48336),
ISO 3166-2 kodu (P300, TR-01..TR-81 = plaka kodu), plaka kodu (P395),
il merkezi (P36) ve onun koordinatı (P625).
Çıktı: data/raw/provinces.csv, data/raw/provinces_wikidata_raw.json
"""
import csv
import json
import re
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"

QUERY = """
SELECT ?il ?ilLabel ?iso ?plate ?capital ?capitalLabel ?coord WHERE {
  ?il wdt:P31 wd:Q48336 .
  OPTIONAL { ?il wdt:P300 ?iso . }
  OPTIONAL { ?il wdt:P395 ?plate . }
  OPTIONAL { ?il wdt:P36 ?capital . ?capital wdt:P625 ?coord . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "tr,en". }
}
"""


def main():
    r = requests.get(
        "https://query.wikidata.org/sparql",
        params={"query": QUERY, "format": "json"},
        headers={"User-Agent": "hackathon-data-fetch/0.1 (python-requests)"},
        timeout=60,
    )
    r.raise_for_status()
    data = r.json()
    (RAW / "provinces_wikidata_raw.json").write_text(
        json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8"
    )

    by_code = {}
    for b in data["results"]["bindings"]:
        iso = b.get("iso", {}).get("value", "")
        m = re.fullmatch(r"TR-(\d{2})", iso)
        if not m:
            continue
        code = int(m.group(1))
        coord = b.get("coord", {}).get("value")
        if not coord:
            continue
        lon, lat = map(float, re.match(r"Point\(([-\d.]+) ([-\d.]+)\)", coord).groups())
        rec = {
            "plaka": code,
            "il": b["ilLabel"]["value"].removesuffix(" ili").removesuffix(" Province"),
            "merkez": b.get("capitalLabel", {}).get("value", ""),
            "lat": round(lat, 4),
            "lon": round(lon, 4),
            "wikidata_il": b["il"]["value"].rsplit("/", 1)[-1],
            "wikidata_merkez": b.get("capital", {}).get("value", "").rsplit("/", 1)[-1],
        }
        by_code.setdefault(code, []).append(rec)

    rows, notes = [], []
    for code in range(1, 82):
        recs = by_code.get(code, [])
        if not recs:
            notes.append(f"EKSIK: plaka {code:02d}")
            continue
        uniq = {(x["wikidata_merkez"], x["lat"], x["lon"]) for x in recs}
        if len(uniq) > 1:
            notes.append(f"COKLU: plaka {code:02d} -> {sorted(uniq)}; ilki alindi")
        rows.append(recs[0])

    with open(RAW / "provinces.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    print(f"{len(rows)} il yazildi")
    for n in notes:
        print(n)
    return 0 if len(rows) == 81 else 1


if __name__ == "__main__":
    sys.exit(main())
