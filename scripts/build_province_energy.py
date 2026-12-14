"""İl bazında enerji katmanı: docs/data/province_energy.json (şema: docs/data/SCHEMA.md bölüm 8).

Girdi (data/raw):
  province_consumption.csv   EPDK 2025 Gelişim Raporu eki Tablo 3 (faturalanan tüketim, MWh)
  province_population.csv    TÜİK ADNKS 2025
  province_capacity.csv      (varsa) il × kaynak kurulu güç, MW
  province_generation.csv    (varsa) il × kaynak üretim, MWh; yoksa üretim alanları null kalır
Kurulu güçten üretim TÜRETİLMEZ; ulusal şebeke yoğunluğu × il tüketimi il emisyonu sayılmaz.
"""
import json
import math
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
DD = ROOT / "docs" / "data"
RENEW_KEYS = ("hidro", "hydro", "ruzgar", "wind", "gunes", "solar", "jeotermal", "geothermal", "biyo", "bio")
META_COLS = {"plaka", "il", "il_kaynakta", "yil", "kaynak", "toplam_mw", "toplam_mwh", "toplam"}


def num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(f) else f


def main():
    cons = pd.read_csv(RAW / "province_consumption.csv").set_index("plaka")
    pop = pd.read_csv(RAW / "province_population.csv").set_index("plaka")
    cap = pd.read_csv(RAW / "province_capacity.csv").set_index("plaka") if (RAW / "province_capacity.csv").exists() else None
    gen = pd.read_csv(RAW / "province_generation.csv").set_index("plaka") if (RAW / "province_generation.csv").exists() else None
    sector_cols = [c for c in cons.columns if c.endswith("_mwh") and c not in ("tuketim_mwh", "tuketim_mwh_2024")]
    rows = []
    for pl in range(1, 82):
        c = cons.loc[pl]
        cmwh = num(c["tuketim_mwh"])
        r = {
            "plaka": pl,
            "il": c["il"],
            "consumption_mwh": round(cmwh) if cmwh is not None else None,
            "consumption_year": int(c["yil"]),
            "consumption_mwh_prev_year": round(num(c["tuketim_mwh_2024"])) if "tuketim_mwh_2024" in c and num(c["tuketim_mwh_2024"]) is not None else None,
            "consumption_by_sector_mwh": {k.removesuffix("_mwh"): round(num(c[k])) for k in sector_cols},
            "population": int(pop.loc[pl, "nufus"]),
            "population_year": int(pop.loc[pl, "yil"]),
            "per_capita_kwh": round(cmwh * 1000 / int(pop.loc[pl, "nufus"])) if cmwh is not None else None,
            "capacity_mw": None, "capacity_year": None, "renewable_capacity_mw": None,
            "generation_mwh": None, "renewable_generation_mwh": None, "generation_year": None,
            "renewable_share_of_consumption": None, "consumption_minus_generation_mwh": None,
        }
        if cap is not None and pl in cap.index:
            k = cap.loc[pl]
            cols = [x for x in cap.columns if x not in META_COLS and num(k[x]) is not None]
            r["capacity_mw"] = {x: round(num(k[x]), 1) for x in cols}
            r["renewable_capacity_mw"] = round(sum(num(k[x]) for x in cols if any(t in x for t in RENEW_KEYS)), 1)
            r["capacity_year"] = int(k["yil"]) if "yil" in cap.columns else None
            if "toplam_mw" in cap.columns:
                r["capacity_mw"]["toplam"] = round(num(k["toplam_mw"]), 1)
        if gen is not None and pl in gen.index:
            g = gen.loc[pl]
            cols = [x for x in gen.columns if x not in META_COLS and num(g[x]) is not None]
            tot = num(g["toplam_mwh"]) if "toplam_mwh" in gen.columns else sum(num(g[x]) for x in cols)
            ren = sum(num(g[x]) for x in cols if any(t in x for t in RENEW_KEYS))
            r["generation_mwh"], r["renewable_generation_mwh"] = round(tot), round(ren)
            r["generation_year"] = int(g["yil"]) if "yil" in gen.columns else None
            if cmwh:
                r["renewable_share_of_consumption"] = round(ren / cmwh, 4)
                r["consumption_minus_generation_mwh"] = round(cmwh - tot)
        rows.append(r)
    out = {
        "version": 1,
        "year": int(cons["yil"].iloc[0]),
        "source_tr": ("Tüketim: EPDK, 2025 Yılı Elektrik Piyasası Gelişim Raporu eki, Tablo 3 (Faturalanan tüketimin illere ve tüketici "
                      "türüne göre dağılımı; PDF Tablo 1.14), MWh. Nüfus: TÜİK ADNKS 2025."
                      + (" Kurulu güç: bkz. data/raw/province_capacity_SOURCE.txt." if cap is not None else "")
                      + (" Üretim: bkz. data/raw/province_generation_SOURCE.txt." if gen is not None else "")),
        "note_tr": [
            "Faturalanan tüketimdir: şebeke kayıpları, üreticilerin kendi tüketimi ve santral iç ihtiyacı hariç.",
            "Elektrik ulusal şebekede dolaşır; il üretimi ile il tüketimi arasındaki fark bir 'açık' ya da 'fazla' göstergesidir, ilin kendi elektriğini kullandığı anlamına gelmez.",
            "İl bazında karbon emisyonu için resmî veri kullanılmadı; ulusal şebeke yoğunluğu × il tüketimi il emisyonu değildir ve burada hesaplanmadı.",
            "Kamu/özel hizmet ve diğer: ticarethane ile resmi daireler ayrı verilmemiştir (EPDK sınıflaması).",
            "EPDK: 'Bu raporda yer alan tüm bilgi, tablo ve şekillerin her hakkı saklıdır. Kaynak gösterilmeden kullanılamaz.'",
        ],
        "provinces": rows,
    }
    (DD / "province_energy.json").write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    tot = sum(r["consumption_mwh"] for r in rows)
    print("iller", len(rows), "toplam tuketim TWh", round(tot / 1e6, 2),
          "kapasite", cap is not None, "uretim", gen is not None)
    pc = sorted(rows, key=lambda r: -r["per_capita_kwh"])
    print("kisi basi en yuksek", [(r["il"], r["per_capita_kwh"]) for r in pc[:5]])
    print("kisi basi en dusuk", [(r["il"], r["per_capita_kwh"]) for r in pc[-5:]])


if __name__ == "__main__":
    main()
