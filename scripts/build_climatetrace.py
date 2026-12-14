"""Climate TRACE santral tahminlerini illere toplar (yalnız electricity-generation).

Girdi: data/raw/climatetrace/tur_co2e_20yr_source.csv (takım üyesi indirip iletti, 14.12.2026)
Çıktı: data/processed/climatetrace_province_<yıl>.csv, data/processed/climatetrace_check.json
Not: CO2e 20 yıllık GWP; Climate TRACE tahmini (uydu ve model tabanlı), resmî envanter değildir.
"""
import ast
import json
import math
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW, PROC = ROOT / "data" / "raw", ROOT / "data" / "processed"
sys.path.insert(0, str(Path(__file__).parent))
from build_sites import inside, rings  # noqa: E402


def fuel_group(a):
    a = str(a)
    if "coal" in a:
        return "komur"
    if "gas" in a:
        return "gaz"
    if "oil" in a:
        return "petrol"
    if "biomass" in a:
        return "biyokutle"
    return "diger"


def main():
    d = pd.read_csv(RAW / "climatetrace" / "tur_co2e_20yr_source.csv")
    e = d[d.subsector == "electricity-generation"].copy()
    e["grp"] = e.assetType.map(fuel_group)
    c = e.centroid.map(ast.literal_eval)
    e["lon"], e["lat"] = c.map(lambda x: x["longitude"]), c.map(lambda x: x["latitude"])
    geo = json.loads((RAW / "tr_provinces_adm1_simplified.geojson").read_text(encoding="utf-8"))
    feats = [(int(f["properties"]["shapeISO"][3:]), rings(f["geometry"])) for f in geo["features"]]

    def assign(lat, lon):
        for pl, polys in feats:
            for poly in polys:
                if inside(lon, lat, poly[0]) and not any(inside(lon, lat, h) for h in poly[1:]):
                    return pl, False
        best, bd = None, 1e18                                         # poligon dışı: en yakın köşe noktası
        for pl, polys in feats:
            for poly in polys:
                for x, y in poly[0]:
                    dd = ((x - lon) * math.cos(math.radians(lat))) ** 2 + (y - lat) ** 2
                    if dd < bd:
                        best, bd = pl, dd
        return best, True

    pts = e.drop_duplicates("id")[["id", "lat", "lon"]]
    amap = {r.id: assign(r.lat, r.lon) for r in pts.itertuples()}
    e["plaka"] = e.id.map(lambda i: amap[i][0])
    e["nearest"] = e.id.map(lambda i: amap[i][1])
    names = {int(r.plaka): r.il for r in pd.read_csv(RAW / "provinces.csv").itertuples()}

    chk = {"rows": len(e), "plants": int(e.id.nunique()), "years": e.year.value_counts().sort_index().to_dict(),
           "outside_polygon_nearest": sorted({names[amap[i][0]] + ": " + n for i, n in zip(e.id, e.name) if amap[i][1]}),
           "by_year_group": {}}
    for (yr, g), x in e.groupby(["year", "grp"]):
        chk["by_year_group"].setdefault(int(yr), {})[g] = {
            "TWh": round(x.activity.sum() / 1e6, 2), "MtCO2e20": round(x.emissionsQuantity.sum() / 1e6, 2),
            "MW": round(x.capacity.sum(), 1),
            "t_per_MWh": round(x.emissionsQuantity.sum() / x.activity.sum(), 3) if x.activity.sum() else None}
    for yr in (2024, 2025):
        y = e[e.year == yr]
        rows = []
        for pl in range(1, 82):
            x = y[y.plaka == pl]
            fos = x[x.grp != "biyokutle"]
            r = {"plaka": pl, "il": names[pl], "fossil_plants": int(fos.id.nunique()),
                 "emissions_mtco2e20": round(x.emissionsQuantity.sum() / 1e6, 4)}
            for g in ("komur", "gaz", "petrol", "biyokutle"):
                xg = x[x.grp == g]
                r[f"gen_twh_{g}"] = round(xg.activity.sum() / 1e6, 4)
                r[f"cap_mw_{g}"] = round(xg.capacity.sum(), 1)
            rows.append(r)
        pd.DataFrame(rows).to_csv(PROC / f"climatetrace_province_{yr}.csv", index=False)
    top = e[e.year == 2025].nlargest(10, "emissionsQuantity")
    chk["top10_plants_2025"] = [{"name": r.name, "il": names[r.plaka], "assetType": r.assetType,
                                 "MtCO2e20": round(r.emissionsQuantity / 1e6, 2), "TWh": round(r.activity / 1e6, 2),
                                 "MW": r.capacity} for r in top.itertuples()]
    # 2023 API (gas=co2, electricity-generation): data/raw/climatetrace/api_2023/assets_2023_co2.json
    apip = RAW / "climatetrace" / "api_2023" / "assets_2023_co2.json"
    if apip.exists():
        api = json.loads(apip.read_text(encoding="utf-8"))["assets"]
        ar = []
        for a_ in api:
            lon, lat = a_["Centroid"]["Geometry"]
            es = [x for x in a_["EmissionsSummary"] if x["Gas"] == "co2"]
            ar.append({"name": a_["Name"], "plaka": assign(lat, lon)[0], "grp": fuel_group(a_["AssetType"]),
                       "co2": sum(x["EmissionsQuantity"] or 0 for x in es), "mwh": sum(x["Activity"] or 0 for x in es)})
        ad = pd.DataFrame(ar)
        chk["api_2023_co2"] = {
            "plants": len(ad), "MtCO2": round(ad.co2.sum() / 1e6, 2), "TWh": round(ad.mwh.sum() / 1e6, 2),
            "by_group": {g: {"MtCO2": round(x.co2.sum() / 1e6, 2), "TWh": round(x.mwh.sum() / 1e6, 2),
                             "t_per_MWh": round(x.co2.sum() / x.mwh.sum(), 3) if x.mwh.sum() else None}
                         for g, x in ad.groupby("grp")},
            "by_province_t": {int(k): float(v) for k, v in ad.groupby("plaka").co2.sum().items()}}
    (PROC / "climatetrace_check.json").write_text(json.dumps(chk, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(chk, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
