"""docs/data/nuclear_sites.json: nükleer sahalar (Wikidata) + kömür santralleri (GPPD v1.3.0).

Kaynaklar
- Nükleer: Wikidata SPARQL (CC0). Türkiye'deki (P17 = Q43) nükleer güç santralleri (P31/P279* Q134447);
  koordinat P625, kurulu güç P2109, durum P5817. Ham yanıt: data/raw/nuclear_wikidata_raw.json
- Kömür: data/raw/powerplants/gppd_turkey_coal.csv (WRI Global Power Plant Database v1.3.0, CC BY 4.0).
- Plaka: koordinatın düştüğü il poligonu (data/raw/tr_provinces_adm1_simplified.geojson, geoBoundaries ADM1).
  Sadeleştirilmiş sınırın dışında kalan kıyı noktası en yakın il merkezine atanır.
Kullanım: python scripts/build_sites.py          (Wikidata'yı sorgular)
          python scripts/build_sites.py --offline (kayıtlı ham yanıtı kullanır)
"""
import csv
import json
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "docs" / "data" / "nuclear_sites.json"
WD_RAW = RAW / "nuclear_wikidata_raw.json"

QUERY = """
SELECT ?p ?pLabel ?coord ?cap ?status ?statusLabel WHERE {
  ?p wdt:P31/wdt:P279* wd:Q134447 .
  ?p wdt:P17 wd:Q43 .
  OPTIONAL { ?p wdt:P625 ?coord . }
  OPTIONAL { ?p wdt:P2109 ?cap . }
  OPTIONAL { ?p wdt:P5817 ?status . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "tr,en". }
}
"""
IDS = {"Q1630042": "akkuyu", "Q13220866": "sinop", "Q110259610": "igneada"}
ORDER = {"akkuyu": 0, "sinop": 1, "igneada": 2}


def fetch_wikidata():
    r = requests.get(
        "https://query.wikidata.org/sparql",
        params={"query": QUERY, "format": "json"},
        headers={"User-Agent": "hackathon-data-fetch/0.1 (python-requests)"},
        timeout=60,
    )
    r.raise_for_status()
    data = r.json()
    WD_RAW.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return data


def rings(geom):
    return [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]


def inside(x, y, ring):
    c = False
    for i in range(len(ring)):
        x1, y1 = ring[i][:2]
        x2, y2 = ring[i - 1][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def main():
    offline = "--offline" in sys.argv
    wd = json.loads(WD_RAW.read_text(encoding="utf-8")) if offline else fetch_wikidata()
    geo = json.loads((RAW / "tr_provinces_adm1_simplified.geojson").read_text(encoding="utf-8"))
    plist = list(csv.DictReader(open(RAW / "provinces.csv", encoding="utf-8")))
    names = {int(r["plaka"]): r["il"] for r in plist}

    def plaka_of(lat, lon):
        for f in geo["features"]:
            for poly in rings(f["geometry"]):
                if inside(lon, lat, poly[0]) and not any(inside(lon, lat, h) for h in poly[1:]):
                    return int(f["properties"]["shapeISO"][3:])
        return min(plist, key=lambda r: (float(r["lat"]) - lat) ** 2 + (float(r["lon"]) - lon) ** 2)["plaka"]

    seen = {}
    for b in wd["results"]["bindings"]:
        q = b["p"]["value"].rsplit("/", 1)[1]
        if q in seen or "coord" not in b:
            continue
        lon, lat = map(float, b["coord"]["value"][6:-1].split())
        seen[q] = dict(name=b["pLabel"]["value"], lat=lat, lon=lon,
                       mw=float(b["cap"]["value"]) if "cap" in b else None,
                       status=b["statusLabel"]["value"] if "statusLabel" in b else None)
    sites = []
    for q, s in seen.items():
        sid = IDS.get(q, q)
        p = int(plaka_of(s["lat"], s["lon"]))
        sites.append(dict(id=sid, kind="nuclear", name=s["name"], plaka=p, il=names[p],
                          lat=round(s["lat"], 4), lon=round(s["lon"], 4), mw=s["mw"],
                          units=4 if sid == "akkuyu" else None,
                          unit_mw=1200 if sid == "akkuyu" else None,
                          status=s["status"], source="Wikidata " + q))
    sites.sort(key=lambda s: ORDER.get(s["id"], 9))
    for r in csv.DictReader(open(RAW / "powerplants" / "gppd_turkey_coal.csv", encoding="utf-8")):
        lat, lon = float(r["latitude"]), float(r["longitude"])
        p = int(plaka_of(lat, lon))
        sites.append(dict(id=r["gppd_idnr"], kind="coal", name=r["name"], plaka=p, il=names[p],
                          lat=lat, lon=lon, mw=float(r["capacity_mw"]), units=None, unit_mw=None,
                          status="işletmede (GPPD 2021)",
                          commissioning_year=int(float(r["commissioning_year"])) if r["commissioning_year"] else None,
                          source="GPPD v1.3.0 " + r["gppd_idnr"]))
    out = dict(version=1, notes_tr=[
        "Nükleer sahalar: Wikidata (CC0), koordinat P625, kurulu güç P2109, durum P5817; sorgu 14.12.2026.",
        "Akkuyu ünite sayısı 4 (4800 MW / 4 = 1200 MW ünite).",
        "Kömür santralleri: WRI Global Power Plant Database v1.3.0 (2021, CC BY 4.0), primary_fuel = Coal. 2021 sonrası değişiklikler yansımaz.",
        "Plaka: koordinatın düştüğü il sınırı (geoBoundaries ADM1, sadeleştirilmiş).",
        "Model nükleeri ulusal şebekeye sabit güç olarak ekler; konum yalnızca haritada gösterim içindir."],
        sites=sites)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    for s in sites:
        print(s["kind"], s["id"], s["plaka"], s["il"], s["mw"])


if __name__ == "__main__":
    main()
