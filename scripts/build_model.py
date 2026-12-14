"""Aşama 2: şebeke karbon davranışı modeli ve tarayıcı verileri.

Girdi:
  data/raw/kaggle/full_data.csv           saatlik üretim (EPİAŞ derlemesi, Kaggle)
  data/raw/emission_factors_direct.csv    yakıt bazında doğrudan CO2 (t/MWh_e)
  data/processed/openmeteo_2023_hourly.csv.gz
  data/raw/provinces.csv, data/raw/province_population.csv
  data/raw/tr_provinces_adm1_simplified.geojson
Çıktı: docs/data/* (şema: docs/data/SCHEMA.md), docs/img/*.png,
       data/processed/model_metrics.json, data/processed/sanity.json

Yöntem (özet):
  L = toplam üretim − (rüzgâr + güneş + akarsu hidro + jeotermal + biyokütle + atık ısı)
  Her ayarlanabilir kaynak s için f_s(L, saat, ay, haftanın günü, yıl), L'de monoton artan.
  Saat h'de x MW sıfır emisyonlu ek üretim: ham düşüş d_s = f_s(L) − f_s(L − x) ≥ 0.
  Düşüşler, s'nin gerçek 2023 üretimi ile 2023 %2'lik dilimi arasındaki pay ile sınırlanır,
  toplamı x'e normalize edilir (su doldurma). Sığmayan kısım "üretim fazlası" sayılır.
"""
import csv
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, r2_score

ROOT = Path(__file__).resolve().parents[1]
RAW, PROC = ROOT / "data" / "raw", ROOT / "data" / "processed"
DOCS = ROOT / "docs"
DD, IMG = DOCS / "data", DOCS / "img"
H, S, STEP = 8760, 31, 1000.0

NONDISP = ["wind", "solar", "hydro_river", "geothermal", "biomass", "waste_heat"]
DISP = ["natural_gas", "coal_imported", "lignite", "hard", "hydro_dam", "international", "fuel_oil"]
FOSSIL = ["natural_gas", "coal_imported", "lignite", "hard", "fuel_oil"]
LABEL_TR = {
    "natural_gas": "Doğal gaz", "coal_imported": "İthal kömür", "lignite": "Linyit",
    "hard": "Taş kömürü + asfaltit", "hard_coal": "Taş kömürü + asfaltit", "hydro_dam": "Barajlı hidro",
    "hydro_river": "Akarsu hidro", "wind": "Rüzgâr", "solar": "Güneş (lisanslı)",
    "geothermal": "Jeotermal", "biomass": "Biyokütle", "fuel_oil": "Fuel-oil",
    "international": "Net ithalat", "waste_heat": "Atık ısı",
}


# ---------------------------------------------------------------- veri
def load_grid():
    d = pd.read_csv(RAW / "kaggle" / "full_data.csv")
    d["t"] = pd.to_datetime(d["time"], format="%d:%m:%Y:%H:%M")
    d = d.sort_values("t").reset_index(drop=True)
    d["hard"] = d["hard_coal"] + d["asphaltite_coal"]
    d["fuel_oil"] = d["fuel_oil"] + d["naphtha"] + d["LNG"]  # nafta ve LNG 2018-2023'te 0
    d["L"] = d["total_generation_MWh"] - d[NONDISP].sum(axis=1)
    d["hour"], d["month"], d["dow"], d["year"] = d.t.dt.hour, d.t.dt.month, d.t.dt.dayofweek, d.t.dt.year
    return d


def load_ef():
    import os
    p = Path(os.environ.get("EF_PATH", RAW / "emission_factors_direct.csv"))
    if not p.exists():
        sys.exit("emission_factors_direct.csv yok")
    ef = {r["fuel_key"]: float(r["tco2_per_mwh"]) for r in csv.DictReader(open(p, encoding="utf-8"))}
    return ef


FEATS = ["L", "hour", "month", "dow", "year"]


def fit(df, s):
    m = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.06, max_leaf_nodes=31,
                                      min_samples_leaf=40, l2_regularization=1.0,
                                      monotonic_cst=[1] + [0] * (len(FEATS) - 1), random_state=0)
    m.fit(df[FEATS].to_numpy(float), df[s].to_numpy(float))
    return m


# ---------------------------------------------------------------- dağıtım
def allocate(raw, cap, x):
    """raw, cap: (n_src, n) ; x: (n,) -> alloc (n_src, n), surplus (n,)."""
    alloc = np.zeros_like(raw)
    for weights in (raw, cap):  # önce model payları, sığmazsa kalan boş kapasite
        for _ in range(12):
            rem = x - alloc.sum(0)
            spare = cap - alloc
            w = np.where(spare > 1e-6, weights, 0.0)
            ws = w.sum(0)
            act = (rem > 1e-3) & (ws > 0)
            if not act.any():
                break
            add = np.where(act, rem / np.where(ws > 0, ws, 1), 0) * w
            alloc = np.minimum(alloc + add, cap)
    surplus = np.maximum(x - alloc.sum(0), 0)
    return alloc, surplus


def validate(models, tr, te):
    """Düzey metrikleri + değişim bazlı marjinal paylar (te üzerinde, models ile)."""
    level = {}
    for s in DISP:
        p = models[s].predict(te[FEATS].to_numpy(float))
        y = te[s].to_numpy(float)
        level[s] = {"MAE_MWh": round(float(mean_absolute_error(y, p)), 1),
                    "R2": round(float(r2_score(y, p)), 3),
                    "mean_test_MWh": round(float(y.mean()), 1),
                    "std_test_MWh": round(float(y.std()), 1),
                    "mean_train_MWh": round(float(tr[s].mean()), 1),
                    "MAE_pct_of_mean": round(float(mean_absolute_error(y, p) / max(abs(y.mean()), 1) * 100), 1)}
    slices = {"tum": (0, 23), "gece_0_6": (0, 6), "gunduz_7_17": (7, 17), "aksam_18_23": (18, 23)}
    dL = te["L"].diff().to_numpy()
    hr = te["hour"].to_numpy()
    X = te[FEATS].to_numpy(float)
    Xm = X.copy(); Xm[:, 0] -= STEP
    mdiff = {s: (models[s].predict(X) - models[s].predict(Xm)) / STEP for s in DISP}
    change = {}
    for name, (a, z) in slices.items():
        msk_e = (hr >= a) & (hr <= z) & ~np.isnan(dL)
        msk_m = (hr >= a) & (hr <= z)
        rows = {}
        x = dL[msk_e]
        for s in DISP:
            y = te[s].diff().to_numpy()[msk_e]
            slope = float(np.cov(y, x)[0, 1] / np.var(x, ddof=1))
            rows[s] = {"empirical": round(slope, 3), "model": round(float(mdiff[s][msk_m].mean()), 3)}
        se = sum(r["empirical"] for r in rows.values()); sm = sum(r["model"] for r in rows.values())
        for s in DISP:  # model payını toplamı 1'e normalize (karşı-olguda da öyle)
            rows[s]["model_normalized"] = round(rows[s]["model"] / sm, 3) if sm > 0 else None
            rows[s]["diff_pts"] = round((rows[s]["model_normalized"] - rows[s]["empirical"]) * 100, 1) if sm > 0 else None
        change[name] = {"shares": rows, "sum_empirical": round(se, 3), "sum_model": round(sm, 3),
                        "n_hours": int(msk_e.sum())}

    def slopes(df):
        return {s: round(float(np.cov(df[s], df["L"])[0, 1] / np.var(df["L"], ddof=1)), 3) for s in DISP}
    day = te.set_index("t")[DISP + ["L"]].resample("D").mean().diff().dropna()
    k = te["month"] * 100 + te["hour"]
    anom = te[DISP + ["L"]] - te.groupby(k)[DISP + ["L"]].transform("mean")
    alt_emp = {"daily_mean_diffs": slopes(day), "anomaly_from_month_hour_mean": slopes(anom)}
    flags = [f"{sl}: {s} {r['diff_pts']:+.1f} puan" for sl, v in change.items()
             for s, r in v["shares"].items() if r["diff_pts"] is not None and abs(r["diff_pts"]) > 15]
    return level, change, alt_emp, flags


PROD_MAP = {"naturalGasTotal": "natural_gas", "importCoalTotal": "coal_imported", "ligniteTotal": "lignite",
            "blackCoalTotal": "hard_coal", "asphaltiteCoalTotal": "asphaltite_coal", "dammedHydroTotal": "hydro_dam",
            "riverTotal": "hydro_river", "windTotal": "wind", "sunTotal": "solar", "geothermalTotal": "geothermal",
            "biomassTotal": "biomass", "fueloilTotal": "fuel_oil", "importExportTotal": "international",
            "wasteheatTotal": "waste_heat", "totalTotal": "total_generation_MWh", "naphtaTotal": "naphtha",
            "lngTotal": "LNG", "gasOilTotal": "gas_oil", "nuclearTotal": "nuclear"}


def load_2024():
    """Kaggle 'Hourly Electricity Production & Weather of Turkey' (MIT): tekrarlı damgalarda ilk satır."""
    f = RAW / "kaggle" / "hourly-electricity-production-and-weather-of-turkey" / "productionDataset.csv"
    if not f.exists():
        return None, None
    p = pd.read_csv(f, parse_dates=["datetime"])
    n_dup = int(p.datetime.duplicated().sum())
    p = p.drop_duplicates("datetime", keep="first").rename(columns=PROD_MAP)
    p = p[p.datetime.dt.year == 2024].sort_values("datetime").reset_index(drop=True)
    p["t"] = p["datetime"]
    p["hard"] = p["hard_coal"] + p["asphaltite_coal"]
    p["fuel_oil"] = p["fuel_oil"] + p["naphtha"] + p["LNG"] + p["gas_oil"]
    p["L"] = p["total_generation_MWh"] - p[NONDISP].sum(axis=1)
    p["hour"], p["month"], p["dow"], p["year"] = p.t.dt.hour, p.t.dt.month, p.t.dt.dayofweek, p.t.dt.year
    return p, n_dup


def main():
    DD.mkdir(parents=True, exist_ok=True)
    IMG.mkdir(parents=True, exist_ok=True)
    PROC.mkdir(parents=True, exist_ok=True)
    d = load_grid()
    ef = load_ef()
    ef_hard = (ef["hard_coal"] * d.loc[d.year == 2023, "hard_coal"].sum()
               + ef["asphaltite"] * d.loc[d.year == 2023, "asphaltite_coal"].sum()) / d.loc[d.year == 2023, "hard"].sum()
    EF = {"natural_gas": ef["natural_gas"], "coal_imported": ef["coal_imported"], "lignite": ef["lignite"],
          "hard": ef_hard, "fuel_oil": ef["fuel_oil"], "international": 0.0, "hydro_dam": 0.0}

    # --- 1) sınama: 2018-2022 eğit, 2023 test
    tr, te = d[d.year <= 2022], d[d.year == 2023].reset_index(drop=True)
    train_models = {s: fit(tr, s) for s in DISP}
    level, change, alt_emp, flags = validate(train_models, tr, te)
    for v_ in level.values():  # şema v1.1 alan adları (site bunları okuyor)
        v_["mean_2023_MWh"], v_["std_2023_MWh"] = v_["mean_test_MWh"], v_["std_test_MWh"]
    exp_p = PROC / "experiment_hydro.json"
    exp_h = None
    if exp_p.exists():
        eh = json.loads(exp_p.read_text(encoding="utf-8"))
        exp_h = {"distance_pts_to_ramp_removed_empirical": eh["distance_pts_to_ramp_removed_empirical"],
                 "R2_old_new": {yr: {s_: [eh["old"][f"test_{yr}"]["R2"][s_], eh["new"][f"test_{yr}"]["R2"][s_]] for s_ in DISP}
                                for yr in ("2023", "2024")},
                 "share_model_old_new": {yr: {s_: [eh["old"][f"test_{yr}"]["share_model_norm"][s_], eh["new"][f"test_{yr}"]["share_model_norm"][s_]]
                                              for s_ in DISP} for yr in ("2023", "2024")},
                 "decision_tr": ("DENENDİ, KABUL EDİLMEDİ: akarsu hidro üretiminin geriye dönük 30 günlük ortalaması (hidroloji vekili) ek girdi olarak denendi. "
                                 "2024'te gaz ve barajlı hidro payları rampa ayıklanmış ampirik ölçülere belirgin yaklaştı (gaz 8,2→4,7, hidro 6,2→1,0 puan), "
                                 "ancak temel yıl 2023'te barajlı hidro uzaklaştı (8,6→11,4 puan; gaz 10,4→8,5) ve gaz/linyit düzey R2 düştü; "
                                 "ölçüt (2023 kötüleşmesin) sağlanmadığından eski model kullanılıyor. Karar sınırdadır: 2024'te belirgin iyileşme, "
                                 "2023'te barajlı hidro payında kötüleşme (toplam uzaklık 19,0→19,9 puan); barajlı hidro düzey R2 iki yılda da yükseldi."),
                 "script": "scripts/experiment_hydro.py"}
    metrics = {
        "level_test_2023": level,
        "marginal_shares_2023": change,
        "marginal_shares_2023_alt_empirical": alt_emp,
        "large_deviations_gt15pts": flags,
        "experiment_hydro": exp_h,
        "notes_tr": [
            "Eğitim 2018-2022, test 2023. Karşı-olgu için modeller 2018-2023'ün tamamıyla yeniden eğitildi. Fiyat girdi değil; L üzerinde monoton artan kısıt.",
            "Düzey R2 kömür ve ithalatta düşük: bu kaynaklar dar bantta neredeyse sabit çalışıyor (küçük std) ve 2023 ortalaması eğitim yıllarından kaydı (mean_train vs mean_2023); küçük varyansta küçük bir düzey kayması R2'yi negatife iter.",
            "Ampirik pay: 2023 saatlik farklarında Δkaynak'ın ΔL üzerine eğimi (toplam = 1, çünkü ayarlanabilirlerin toplamı L'ye eşit). Saatten saate değişim günlük rampayı da içerir; model payı ise saat/ay sabitken L'nin 1 GW azalmasına tepkidir. İkisi aynı şeyi ölçmez, yön ve büyüklük kıyası içindir.",
            "Alternatif ampirik paylar gün içi rampayı ayıklar: (a) günlük ortalamaların günden güne farkı, (b) aynı ay-saat ortalamasından sapma. Saatlik farkta barajlı hidronun payı yüksek çıkar, çünkü gün içi puantı hidro takip eder; günlük ve sapma ölçülerinde gaz payı artar, hidro payı düşer.",
            "Sabit üretim (ör. nükleer) için sürekli tepkiyi ölçen günlük ortalama farkı, gün içi şekli olan güneş için saatlik fark daha ilgili ölçü olabilir; model ikisinin arasında kaldığından nükleerin önlediği CO2'yi biraz düşük, güneşinkini biraz yüksek tahmin ediyor olabilir (kesin değil).",
            "Model payı: 2018-2022 modelinde [f(L) − f(L − 1000 MW)] / 1000, 2023 saatleri ortalaması; model_normalized toplamı 1'e ölçeklenmiş halidir.",
        ],
    }
    (PROC / "model_metrics.json").write_text(json.dumps(metrics, indent=1, ensure_ascii=False), encoding="utf-8")
    (DD / "model_metrics.json").write_text(json.dumps(metrics, indent=1, ensure_ascii=False), encoding="utf-8")
    print("duzey:", json.dumps(level, ensure_ascii=False))
    for sl, v in change.items():
        print(sl, "toplam emp/model:", v["sum_empirical"], v["sum_model"])
        for s, r in v["shares"].items():
            print(f"   {s:14s} emp {r['empirical']:+.3f}  model {r['model']:+.3f}  norm {r['model_normalized']}  fark {r['diff_pts']}")
    print("15 puandan buyuk sapma:", flags or "yok")

    # --- 2) karşı-olgu (tam veriyle eğitilmiş modeller, 2023 temel)
    models = {s: fit(d, s) for s in DISP}

    # --- 2b) 2024 dış sınaması: 2018-2023 modelleri, 2024 verisi (Kaggle MIT seti, yalnız doğrulama)
    t24, n_dup = load_2024()
    test_2024 = None
    if t24 is not None:
        lv24, ch24, alt24, fl24 = validate(models, d, t24)
        ey = pd.read_csv(RAW / "ember" / "ember_yearly_turkey.csv")
        e24 = ey[ey.Year == 2024].set_index("Electricity source")["Generation (TWh)"]
        ours = {
            "Coal": float((t24.coal_imported + t24.lignite + t24.hard).sum()) / 1e6,
            "Gas": float(t24.natural_gas.sum()) / 1e6,
            "Hydro": float((t24.hydro_dam + t24.hydro_river).sum()) / 1e6,
            "Wind": float(t24.wind.sum()) / 1e6, "Solar": float(t24.solar.sum()) / 1e6,
            "Total generation": float((t24.total_generation_MWh - t24.international).sum()) / 1e6,
        }
        test_2024 = {
            "source": "Kaggle 'Hourly Electricity Production & Weather of Turkey' (MIT), EPİAŞ derlemesi",
            "hours": int(len(t24)), "duplicate_timestamps_dropped_all_years": n_dup,
            "train_years": "2018-2023",
            "level": lv24, "marginal_shares": ch24, "marginal_shares_alt_empirical": alt24,
            "large_deviations_gt15pts": fl24,
            "ember_2024_twh_check": {k_: {"dataset": round(v_, 2), "ember": round(float(e24.get(k_, float("nan"))), 2)}
                                     for k_, v_ in ours.items()},
            "notes_tr": [
                "Tekrarlı zaman damgalarında (her ~30 günde bir gün, değerler farklı) ilk satır tutuldu; 2023'te ilk satır ana veriyle daha iyi uyuşuyor.",
                "2023 çakışma kontrolü: kaynak bazında yıllık fark ≤ %0,5 (net ithalat %1,1), saatlik r ≥ 0,97.",
                "Model 2018-2023 ile eğitildi; 'year' girdisi 2024 için ağaçlarda 2023 gibi işlenir.",
                "Rüzgâr kalibrasyonu 2024'te sınanmadı (yeni Open-Meteo çağrısı yapılmadı, kota).",
                "Güneş Ember'e göre çok düşükse neden yine lisanssız güneşin veride olmamasıdır.",
            ],
        }
        print("2024 duzey:", json.dumps({k_: (v_["R2"], v_["MAE_pct_of_mean"]) for k_, v_ in lv24.items()}))
        print("2024 tum paylar:", {k_: (v_["empirical"], v_["model_normalized"], v_["diff_pts"]) for k_, v_ in ch24["tum"]["shares"].items()})
        print("2024 alt:", alt24, "sapma:", fl24)
        print("2024 ember:", test_2024["ember_2024_twh_check"])
        for mp in (PROC / "model_metrics.json", DD / "model_metrics.json"):
            mm = json.loads(mp.read_text(encoding="utf-8"))
            mm["test_2024"] = test_2024
            mp.write_text(json.dumps(mm, indent=1, ensure_ascii=False), encoding="utf-8")
    b = d[d.year == 2023].reset_index(drop=True)
    assert len(b) == H
    X0 = b[FEATS].to_numpy(float)
    xs = np.arange(S) * STEP
    # her basamak için L - x
    Xk = np.repeat(X0[None, :, :], S, axis=0).copy()   # (S, H, F)
    Xk[:, :, 0] -= xs[:, None]
    flat = Xk.reshape(-1, len(FEATS))
    pred = {s: models[s].predict(flat).reshape(S, H) for s in DISP}
    actual = np.stack([b[s].to_numpy(float) for s in DISP])            # (n_src, H)
    floor = np.array([np.quantile(b[s], 0.02) for s in DISP])[:, None]
    cap = np.maximum(actual - floor, 0)                                 # (n_src, H)
    ns = len(DISP)
    red = np.zeros((ns, H, S))
    surplus = np.zeros((H, S))
    for k in range(1, S):
        raw = np.stack([np.maximum(pred[s][0] - pred[s][k], 0) for s in DISP])
        a, sp = allocate(raw, cap, np.full(H, xs[k]))
        red[:, :, k] = a
        surplus[:, k] = sp
    idx = {s: i for i, s in enumerate(DISP)}
    co2 = sum(red[idx[s]] * EF[s] for s in FOSSIL)                     # t/saat (H,S)

    # --- 3) response.bin
    chans = [
        ("avoided_co2_t", "tCO2/h", co2, "Önlenen CO2"),
        ("natural_gas_mwh", "MWh", red[idx["natural_gas"]], LABEL_TR["natural_gas"]),
        ("coal_imported_mwh", "MWh", red[idx["coal_imported"]], LABEL_TR["coal_imported"]),
        ("lignite_mwh", "MWh", red[idx["lignite"]], LABEL_TR["lignite"]),
        ("hard_coal_mwh", "MWh", red[idx["hard"]], LABEL_TR["hard"]),
        ("other_mwh", "MWh", red[idx["fuel_oil"]] + red[idx["international"]], "Fuel-oil + net ithalat"),
        ("hydro_deferred_mwh", "MWh", red[idx["hydro_dam"]], "Ertelenen barajlı hidro"),
        ("surplus_mwh", "MWh", surplus, "Üretim fazlası"),
    ]
    buf = np.zeros((len(chans), H, S), dtype="<u2")
    meta_ch = []
    for c, (key, unit, arr, lab) in enumerate(chans):
        mx = float(arr.max())
        scale = max(mx / 65000.0, 1e-6)
        buf[c] = np.clip(np.round(arr / scale), 0, 65535).astype("<u2")
        meta_ch.append({"key": key, "unit": unit, "scale": scale, "label_tr": lab, "max": round(mx, 2)})
    buf.tofile(DD / "response.bin")
    # ölçek kaybını sına
    deq = buf.astype(float) * np.array([m["scale"] for m in meta_ch])[:, None, None]
    q_err = float(np.abs(deq[0] - co2).max())
    meta = {
        "version": 1, "hours": H, "steps": S, "step_mw": STEP,
        "layout": "index = (c*hours + h)*steps + s", "dtype": "uint16", "endianness": "little",
        "time_start": "2023-01-01T00:00", "timezone": "Europe/Istanbul (UTC+3)",
        "channels": meta_ch,
        "emission_factors_t_per_mwh": {k: round(v, 4) for k, v in EF.items()},
        "floor_quantile": 0.02,
        "floors_mwh": {s: round(float(floor[i, 0]), 1) for i, s in enumerate(DISP)},
        "notes_tr": [
            "Ek üretim sıfır emisyonlu ve zorunlu alınan (öncelikli) kabul edilir.",
            "Düşüş payları 2018-2023 verisiyle eğitilmiş, kalan yükte monoton gradient boosting modellerinden gelir; toplam x'e normalize edilir.",
            "Her kaynak 2023'teki %2'lik diliminin altına inemez; sığmayan kısım üretim fazlasıdır.",
            "Barajlı hidrodan düşen enerji CO2 tasarrufu sayılmaz (su sonra kullanılır).",
            "Net ithalattaki düşüşe Türkiye emisyonu atanmaz (0).",
            "Katsayılar doğrudan (baca) CO2'dir, yaşam döngüsü değildir.",
        ],
    }
    (DD / "response_meta.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False), encoding="utf-8")

    # --- 4) grid_2023.json
    gen_dom = b["total_generation_MWh"] - b["international"]
    emis = sum(b[s] * EF[s] for s in FOSSIL)
    ci = (emis / gen_dom * 1000).to_numpy()   # g/kWh
    srcs = ["natural_gas", "coal_imported", "lignite", "hard", "hydro_dam", "hydro_river", "wind", "solar",
            "geothermal", "biomass", "fuel_oil", "international", "waste_heat"]
    grid = {
        "version": 1, "hours": H, "time_start": "2023-01-01T00:00", "timezone": "Europe/Istanbul (UTC+3)",
        "unit": "MWh",
        "consumption": b["consumption_MWh"].round().astype(int).tolist(),
        "total_generation": b["total_generation_MWh"].round().astype(int).tolist(),
        "residual_load": b["L"].round().astype(int).tolist(),
        "carbon_intensity_g_per_kwh": np.round(ci).astype(int).tolist(),
        "sources": {("hard_coal" if s == "hard" else s): b[s].round().astype(int).tolist() for s in srcs},
        "source_labels_tr": {("hard_coal" if s == "hard" else s): LABEL_TR[s] for s in srcs},
        "annual_totals_twh": {("hard_coal" if s == "hard" else s): round(float(b[s].sum()) / 1e6, 2) for s in srcs},
        "emission_factors_t_per_mwh": {("hard_coal" if k == "hard" else k): round(v, 4) for k, v in EF.items()},
        "notes_tr": [
            "Güneş yalnızca lisanslı santralleri içerir; lisanssız (çatı vb.) güneş veride yok. Ember 2023: 18,4 TWh, bu veri: 3,8 TWh.",
            "Karbon yoğunluğu = fosil doğrudan CO2 / yurt içi üretim (net ithalat hariç).",
            "hard_coal = taş kömürü + asfaltit. international = net ithalat (negatif = ihracat).",
            "Kaynak: EPİAŞ Şeffaflık Platformu verisinin Kaggle derlemesi (Hourly energy data, Türkiye 2018-2023).",
        ],
    }
    (DD / "grid_2023.json").write_text(json.dumps(grid, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # --- 5) profiles.bin
    provs = list(csv.DictReader(open(RAW / "provinces.csv", encoding="utf-8")))
    pop = {int(r["plaka"]): r for r in csv.DictReader(open(RAW / "province_population.csv", encoding="utf-8"))}
    om = pd.read_csv(PROC / "openmeteo_2023_hourly.csv.gz", parse_dates=["time"])
    prof = np.zeros((81, H, 2), dtype=np.float64)
    for p in range(81):
        g = om[om.plaka == p + 1].sort_values("time")
        G = g.ghi.to_numpy(float); T = g.t2m.to_numpy(float); V = g.ws100.to_numpy(float)
        # Open-Meteo GHI "önceki saatin ortalaması": etiket h+1 -> CSV aralığı [h, h+1)
        Gs = np.append(G[1:], 0.0)
        Ts = np.append((T[:-1] + T[1:]) / 2, T[-1])
        Tc = Ts + 0.03 * Gs
        cf_s = np.clip(Gs / 1000 * (1 - 0.004 * (Tc - 25)) * 0.85, 0, 1)

        def pc(v):
            return np.where((v < 3) | (v >= 25), 0.0, np.where(v >= 12, 1.0, (v**3 - 27) / (12**3 - 27)))
        V1 = np.append(V[1:], V[-1])
        cf_w = (pc(V) + pc(V1)) / 2   # anlık hız, aralığın iki ucunun ortalaması
        prof[p, :, 0], prof[p, :, 1] = cf_s, cf_w
    # rüzgâr: iki seri (il merkezi, il içi ızgara noktası); il başına ham CF'si yüksek olan seçilir,
    # sonra tüm illere aynı tek hız çarpanı k ile ulusal filo CF'sine kalibre edilir.
    def pc2(v):
        return np.where((v < 3) | (v >= 25), 0.0, np.where(v >= 12, 1.0, (v**3 - 27) / (12**3 - 27)))

    def cfw(V, k=1.0):
        V = V * k
        V1 = np.append(V[1:], V[-1])
        return (pc2(V) + pc2(V1)) / 2   # anlık hız, aralığın iki ucunun ortalaması
    Vc = {p: om[om.plaka == p + 1].sort_values("time").ws100.to_numpy(float) for p in range(81)}
    Vg = {}
    gdir = RAW / "openmeteo_wind_grid"
    if (gdir / "selection.csv").exists() and list((gdir / "full").glob("*.json")):
        sel = {int(r["pid"]): int(r["plaka"]) for r in csv.DictReader(open(gdir / "selection.csv", encoding="utf-8"))
               if r["selected"] == "1"}
        for f in sorted((gdir / "full").glob("*.json")):
            j = json.load(open(f, encoding="utf-8"))
            assert len(j["time"]) == H and j["time"][0] == "2023-01-01T00:00"
            for pid, ws in zip(j["pids"], j["ws"]):
                Vg[sel[pid] - 1] = np.array(ws, dtype=float)
    WIND_GRID = bool(Vg)
    wind_series, Vs, cf_center, cf_grid = {}, {}, {}, {}
    for p in range(81):
        cf_center[p] = float(cfw(Vc[p]).mean())
        cf_grid[p] = float(cfw(Vg[p]).mean()) if p in Vg else None
        if cf_grid[p] is not None and cf_grid[p] > cf_center[p]:
            wind_series[p], Vs[p] = "izgara", Vg[p]
        else:
            wind_series[p], Vs[p] = "merkez", Vc[p]
    cf_raw = {p: cfw(Vs[p]) for p in range(81)}
    raw_mean = pd.Series({p: v.mean() for p, v in cf_raw.items()})
    TOPN = 15
    top = list(raw_mean.sort_values(ascending=False).index[:TOPN])
    fleet_cf = 33.88e6 / (11.81e3 * H)   # Ember 2023: rüzgâr üretimi / yıl sonu kapasite
    lo, hi = 1.0, 3.0
    for _ in range(40):
        mid = (lo + hi) / 2
        if np.mean([cfw(Vs[p], mid).mean() for p in top]) < fleet_cf:
            lo = mid
        else:
            hi = mid
    K_WIND = round((lo + hi) / 2, 4)
    if K_WIND > 1.8:
        sys.exit(f"k={K_WIND} > 1,8: kalibrasyon savunulamaz, durduruldu")
    for p in range(81):
        prof[p, :, 1] = cfw(Vs[p], K_WIND)
    # doğrulama: en iyi 15 ilin kalibre ortalaması vs ulusal rüzgâr CF (kapasite 2022→2023 doğrusal)
    ycap = pd.read_csv(RAW / "ember" / "ember_yearly_turkey.csv")
    wcap = ycap[ycap["Electricity source"] == "Wind"].set_index("Year")["Capacity (GW)"]
    capt = np.linspace(float(wcap[2022]), float(wcap[2023]), H) * 1000
    nat = b["wind"].to_numpy(float) / capt
    sim = np.mean([prof[p, :, 1] for p in top], axis=0)
    simraw = np.mean([cf_raw[p] for p in top], axis=0)
    dmean = lambda x: pd.Series(x).groupby(np.arange(H) // 24).mean()
    wind_validation = {
        "k": K_WIND, "target_fleet_cf": round(fleet_cf, 4), "top_n": TOPN,
        "top_provinces": [provs[p]["il"] for p in top],
        "top_raw_mean_cf": round(float(raw_mean[top].mean()), 4),
        "national_cf_mean_linear_capacity": round(float(nat.mean()), 4),
        "capacity_gw_2022_end": float(wcap[2022]), "capacity_gw_2023_end": float(wcap[2023]),
        "hourly_r_calibrated": round(float(np.corrcoef(sim, nat)[0, 1]), 3),
        "hourly_r_raw": round(float(np.corrcoef(simraw, nat)[0, 1]), 3),
        "daily_r_calibrated": round(float(np.corrcoef(dmean(sim), dmean(nat))[0, 1]), 3),
        "monthly": {int(m): {"national": round(float(a), 3), "top15_calibrated": round(float(c), 3)}
                    for m, a, c in zip(range(1, 13), pd.Series(nat).groupby(b.month).mean(),
                                       pd.Series(sim).groupby(b.month).mean())},
        "note_tr": ("Ulusal CF = EPİAŞ saatlik rüzgâr üretimi / kurulu güç (Ember yıl sonu 2022 → 2023 doğrusal ara değer). "
                    "Kalibrasyon ölçütü: ham CF'ye göre en iyi 15 ilin ortalama yıllık CF'si = Ember 2023 filo CF'si."),
    }
    WIND_LABEL = ("Rüzgâr hızları, iller arası sıralama korunarak, ülke filo kapasite faktörüne (Ember 2023) "
                  f"tek katsayıyla (k = {K_WIND}) kalibre edilmiştir; il değerleri saha ölçümü değildir.")
    LIMITS = [
        WIND_LABEL,
        f"Rüzgâr doğrulaması: en iyi 15 ilin kalibre saatlik CF'si ile ulusal rüzgâr CF'si arasında saatlik r = {wind_validation['hourly_r_calibrated']}, günlük r = {wind_validation['daily_r_calibrated']}.",
        "Güneş: Open-Meteo/ERA5 tabanlı CF, PVGIS'e göre ortalamada %7 yüksek; Karadeniz illerinde %20-29 yüksek tahmin (Giresun, Rize, Trabzon).",
        "Güneş verisi yalnızca lisanslı santralleri içerir; lisanssız güneş kalan yükte talep gibi görünür.",
        "Emisyon katsayıları doğrudan (baca) CO2'dir; gaz ve ithal kömür verimleri varsayımdır.",
        ("Şebeke yoğunluğumuz (2023: 460 g/kWh) yalnız fosil yakıtların doğrudan baca CO2'si / yurt içi üretimdir; Ember'in 495 g/kWh değeri "
         "yaşam döngüsü CO2e'dir (yukarı akış metan, tedarik zinciri ve imalat dahil, yenilenebilir ve nükleere de sıfırdan büyük katsayı; "
         "net üretim başına; Ember Electricity Data Methodology, PDF s. 95). Fark bu kapsam farkıyla tutarlıdır; bileşenlerine ayrıştırılmadı."),
        ("Model yılın hidroloji (yağış) koşulunu bilmiyor. Yağışlı 2024'te gazın marjinal payını rampa ayıklanmış ampirik ölçülere göre "
         "yaklaşık 8 puan fazla, barajlı hidronunkini az veriyor; bu tür yıllarda önlenen CO2 kabaca %5-10 fazla tahmin ediliyor olabilir "
         "(model_metrics.json → test_2024)."),
    ]
    for mp in (PROC / "model_metrics.json", DD / "model_metrics.json"):
        mm = json.loads(mp.read_text(encoding="utf-8"))
        mm["wind_calibration"] = wind_validation
        mm["limits_tr"] = LIMITS
        mp.write_text(json.dumps(mm, indent=1, ensure_ascii=False), encoding="utf-8")
    q = np.clip(np.round(prof * 255), 0, 255).astype(np.uint8)
    q.tofile(DD / "profiles.bin")
    prof_q = q.astype(float) / 255
    (DD / "profiles_meta.json").write_text(json.dumps({
        "version": 1, "provinces": 81, "hours": H, "kinds": ["solar", "wind"],
        "layout": "index=(p*hours+h)*2+k", "dtype": "uint8", "scale": 1 / 255, "order": "plaka 1..81",
        "source": "Open-Meteo Historical Weather API, ERA5 yeniden analiz (0,25°), 2023; güneş: il merkezi, rüzgâr: il merkezi ya da il içi ızgara noktası (ham CF'si yüksek olan)",
        "wind_calibration": {"k": K_WIND, "label_tr": WIND_LABEL, "validation": wind_validation},
        "method_tr": {
            "solar": "CF = G/1000 × (1 − 0,004 × (T_hücre − 25)) × 0,85; T_hücre = T + 0,03 × G. G yatay toplam ışınım (GHI); eğim/izleme yok, yaklaşık.",
            "wind": ("100 m rüzgâr hızı; devreye girme 3, anma 12, kesme 25 m/s, arası kübik. Kayıp, yoğunluk ve yükseklik düzeltmesi yok. "
                     + "İl başına iki seriden (il merkezi; il poligonundaki ERA5 noktalarından iki haftalık elemede ilk %20'lik grubun ortadaki noktası) ham yıllık CF'si yüksek olan seçildi (provinces.json: wind_series). "
                     + WIND_LABEL + " Ham (kalibrasyonsuz) değerler provinces.json'da cf_wind_raw / tco2_per_mw_wind_raw."),
            "alignment": "Saat h = [h, h+1) yerel saat (EPİAŞ ile aynı). GHI etiketi h+1 olan değer kullanıldı.",
        },
        "note_tr": "Yeniden analiz (model) verisidir, ölçüm değildir.",
    }, indent=1, ensure_ascii=False), encoding="utf-8")

    # --- 6) provinces.json
    marg = deq[0][:, 1] / STEP          # t/MWh, ilk basamak (kuantize edilmiş değerle tutarlı)
    nuc = 0.90 * marg.sum()
    plist = []
    for p, r in enumerate(provs):
        pl = int(r["plaka"])
        cs, cw = prof_q[p, :, 0], prof_q[p, :, 1]
        plist.append({
            "plaka": pl, "il": r["il"], "lat": float(r["lat"]), "lon": float(r["lon"]),
            "nufus": int(pop[pl]["nufus"]), "nufus_yil": int(pop[pl]["yil"]),
            "cf_solar": round(float(cs.mean()), 4), "cf_wind": round(float(cw.mean()), 4),
            "mwh_per_mw_solar": round(float(cs.sum())), "mwh_per_mw_wind": round(float(cw.sum())),
            "tco2_per_mw_solar": round(float((cs * marg).sum()), 1),
            "tco2_per_mw_wind": round(float((cw * marg).sum()), 1),
            "wind_series": wind_series[p],
            "wind_points": 1 if wind_series[p] == "izgara" else 0,
            "cf_wind_raw": round(float(cf_raw[p].mean()), 4),
            "tco2_per_mw_wind_raw": round(float((cf_raw[p] * marg).sum()), 1),
            "cf_wind_center": round(cf_center[p], 4),
            "cf_wind_grid": round(cf_grid[p], 4) if cf_grid[p] is not None else None,
        })
    pj = {"version": 1,
          "nuclear": {"cf": 0.90, "tco2_per_mw_year": round(float(nuc), 1), "mwh_per_mw_year": round(0.9 * H)},
          "units": {"tco2_per_mw_year": "t CO2 / (MW kurulu güç · yıl), 2023 şebekesi, ilk basamak (marjinal)"},
          "wind_calibration": {"k": K_WIND, "label_tr": WIND_LABEL},
          "provinces": plist}
    (DD / "provinces.json").write_text(json.dumps(pj, ensure_ascii=False, indent=0), encoding="utf-8")

    # --- 7) GeoJSON (3 ondalık, plaka alanı)
    gj = json.load(open(RAW / "tr_provinces_adm1_simplified.geojson", encoding="utf-8"))

    def rnd(c):
        if isinstance(c[0], (int, float)):
            return [round(c[0], 3), round(c[1], 3)]
        out = [rnd(x) for x in c]
        if out and isinstance(out[0][0], float):  # halka: ardışık tekrarları at
            ded = [out[0]] + [pt for i, pt in enumerate(out[1:], 1) if pt != out[i - 1]]
            return ded if len(ded) >= 4 else out
        return out
    for f in gj["features"]:
        f["geometry"]["coordinates"] = rnd(f["geometry"]["coordinates"])
        pr = f["properties"]
        f["properties"] = {"shapeName": pr["shapeName"], "shapeISO": pr["shapeISO"], "plaka": int(pr["shapeISO"][3:])}
    (DD / "provinces.geojson").write_text(json.dumps(gj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # --- 8) makullük
    def const_add(xmw):
        f = xmw / STEP; s0 = int(np.floor(f)); s1 = min(s0 + 1, S - 1); w = f - s0
        lin = lambda a: (1 - w) * a[:, s0] + w * a[:, s1]
        return {c[0]: float(lin(deq[i]).sum()) for i, c in enumerate(chans)}
    NUC_CF = 0.90
    AKK_MW = 4800 * NUC_CF                                      # Akkuyu 4 × 1200 MW, %90 KF → sabit 4320 MW
    add48 = const_add(4800)
    addak = const_add(AKK_MW)
    onset = None
    for k in range(1, S):
        if deq[7][:, k].sum() > 0.001 * xs[k] * H:
            onset = int(xs[k]); break
    pdf = pd.DataFrame(plist)
    sanity = {
        "ci_2023_mean_g_per_kwh_hourly_avg": round(float(ci.mean()), 1),
        "ci_2023_annual_g_per_kwh": round(float(emis.sum() / gen_dom.sum() * 1000), 1),
        "ember_2023_g_per_kwh": 494.9,
        "fossil_co2_2023_Mt": round(float(emis.sum()) / 1e6, 2),
        "marginal_mean_t_per_mwh": round(float(marg.mean()), 3),
        "akkuyu_4x1200MW_cf90": {"label_tr": "Akkuyu 4 ünite (4,8 GW), %90 kapasite faktörü (sabit 4,32 GW) — ana değer",
                                 "avoided_MtCO2": round(addak["avoided_co2_t"] / 1e6, 2),
                                 "TWh_added": round(AKK_MW * H / 1e6, 2),
                                 "by_channel_TWh": {k: round(v / 1e6, 2) for k, v in addak.items() if k != "avoided_co2_t"}},
        "const_4800MW_cf100_comparison": {"label_tr": "4,8 GW kesintisiz (%100), yalnız kıyas için",
                                          "avoided_MtCO2": round(add48["avoided_co2_t"] / 1e6, 2),
                                          "TWh_added": round(4800 * H / 1e6, 2),
                                          "by_channel_TWh": {k: round(v / 1e6, 2) for k, v in add48.items() if k != "avoided_co2_t"}},
        "surplus_onset_const_MW": onset,
        "nuclear_1MW_tco2": round(float(nuc), 1),
        "best_solar": pdf.nlargest(5, "tco2_per_mw_solar")[["il", "cf_solar", "tco2_per_mw_solar"]].to_dict("records"),
        "worst_solar": pdf.nsmallest(5, "tco2_per_mw_solar")[["il", "cf_solar", "tco2_per_mw_solar"]].to_dict("records"),
        "best_wind": pdf.nlargest(5, "tco2_per_mw_wind")[["il", "cf_wind", "tco2_per_mw_wind"]].to_dict("records"),
        "worst_wind": pdf.nsmallest(5, "tco2_per_mw_wind")[["il", "cf_wind", "tco2_per_mw_wind"]].to_dict("records"),
        "quant_err_co2_t_max": round(q_err, 3),
        "csv_solar_peak_hour": int(b.groupby("hour").solar.mean().idxmax()),
        "profile_solar_peak_hour_ankara": int(pd.Series(prof[5, :, 0]).groupby(np.arange(H) % 24).mean().idxmax()),
    }
    # gaz verimi duyarlılığı (Akkuyu %90 KF = sabit 4,32 GW): yalnız gaz katsayısı değişir, dağıtım aynı
    f = AKK_MW / 1000; s0, w = int(f), f - int(f)
    red48 = {s_: float(((1 - w) * red[idx[s_]][:, s0] + w * red[idx[s_]][:, s0 + 1]).sum()) for s_ in FOSSIL}
    base_other = sum(red48[s_] * EF[s_] for s_ in FOSSIL if s_ != "natural_gas")
    sanity["gas_efficiency_sensitivity_akkuyu_cf90"] = {
        f"eta_{eta:.2f}": {"gas_t_per_mwh": round(ef["natural_gas"] * 0.50 / eta, 4),
                           "avoided_MtCO2": round((base_other + red48["natural_gas"] * ef["natural_gas"] * 0.50 / eta) / 1e6, 2)}
        for eta in (0.45, 0.50, 0.55)}
    ci_ann = float(emis.sum() / gen_dom.sum())                  # t/MWh, 2023 yıllık ortalama
    bl_rows = []
    for gw in (1, 5, 10, 20, 30):
        r_ = const_add(gw * 1000)
        mwh = gw * 1000 * H
        bl_rows.append({"added_GW": gw, "added_TWh": round(mwh / 1e6, 2),
                        "simple_avg_intensity_MtCO2": round(mwh * ci_ann / 1e6, 2),
                        "model_MtCO2": round(r_["avoided_co2_t"] / 1e6, 2),
                        "model_over_simple": round(r_["avoided_co2_t"] / (mwh * ci_ann), 3),
                        "surplus_TWh": round(r_["surplus_mwh"] / 1e6, 2),
                        "hydro_deferred_TWh": round(r_["hydro_deferred_mwh"] / 1e6, 2)})
    baseline = {"rows": bl_rows, "avg_intensity_t_per_mwh_2023": round(ci_ann, 4),
                "note_tr": ("Sabit (%100 KF) eklenen güç, yalnız bu tabloda. Basit yöntem = eklenen MWh × 2023 ortalama şebeke yoğunluğu "
                            "(doğrudan CO2 / yurt içi üretim). Model = saatlik marjinal tepki (yerinden edilebilecek fosil, barajlı hidro "
                            "ertelemesi ve üretim fazlası ayrıldıktan sonra).")}
    sanity["baseline_comparison"] = baseline
    MAE_LABEL = ("MAE_MWh saatlik ortalama mutlak hatadır; saatlik MWh ortalama MW'a eşittir. "
                 "Sitede 'ortalama saatlik hata, MW' olarak gösterilir.")
    ct_chk = None
    ctp = PROC / "climatetrace_check.json"
    if ctp.exists() and "api_2023_co2" in json.loads(ctp.read_text(encoding="utf-8")):
        api = json.loads(ctp.read_text(encoding="utf-8"))["api_2023_co2"]
        grp = {"komur": ["coal_imported", "lignite", "hard"], "gaz": ["natural_gas"], "petrol": ["fuel_oil"]}
        ours = {g: {"TWh": round(float(sum(b[s_].sum() for s_ in ss)) / 1e6, 2),
                    "MtCO2": round(float(sum(b[s_].sum() * EF[s_] for s_ in ss)) / 1e6, 2)} for g, ss in grp.items()}
        for g in ours:
            ours[g]["t_per_MWh"] = round(ours[g]["MtCO2"] / ours[g]["TWh"], 3) if ours[g]["TWh"] else None
        ct_chk = {"climatetrace_2023": {"MtCO2": api["MtCO2"], "plants": api["plants"],
                                        "by_fuel": {g: api["by_group"].get(g) for g in grp}},
                  "model_2023": {"MtCO2": round(float(emis.sum()) / 1e6, 2), "by_fuel": ours},
                  "note_tr": ("Bağımsız çapraz kontrol: Climate TRACE API v6, electricity-generation, gas=co2, 2023 (santral bazlı tahmin, "
                              "resmî envanter değil) ile bizim 2023 doğrudan CO2'miz. Fark kömürde emisyon katsayısından "
                              "(Climate TRACE ~1,01 t/MWh, bizim karışım ~0,96), gazda üretim miktarından gelir.")}
        sanity["climatetrace_2023_check"] = ct_chk
    for mp in (PROC / "model_metrics.json", DD / "model_metrics.json"):
        mm = json.loads(mp.read_text(encoding="utf-8"))
        mm["baseline_comparison"] = baseline
        if ct_chk:
            mm["climatetrace_2023_check"] = ct_chk
        mm["mae_label_tr"] = MAE_LABEL
        mp.write_text(json.dumps(mm, indent=1, ensure_ascii=False), encoding="utf-8")
    sanity["gas_efficiency_note_tr"] = "Gaz verimi 0,50 varsayımdır; Ember ile gaz farkının (0,404 vs 0,508 t/MWh) nedeni doğrulanmadı."
    # rüzgâr: merkez vs ızgara, filo CF kıyası (Ember 2023: 33,88 TWh / 11,81 GW yıl sonu kapasite)
    sanity["wind_cf"] = {
        "mean_center_raw": round(float(pdf.cf_wind_center.mean()), 4),
        "mean_grid_raw": round(float(pdf.cf_wind_grid.mean()), 4),
        "mean_selected_raw": round(float(pdf.cf_wind_raw.mean()), 4),
        "mean_calibrated": round(float(pdf.cf_wind.mean()), 4),
        "calibrated_distribution": {k_: round(float(v_), 4) for k_, v_ in pdf.cf_wind.describe().items() if k_ != "count"},
        "series_choice": pdf.wind_series.value_counts().to_dict(),
        "fleet_cf_ember_2023": round(fleet_cf, 4),
        "validation": wind_validation,
        "label_tr": WIND_LABEL,
    }
    sanity["best_wind_raw"] = pdf.nlargest(5, "tco2_per_mw_wind_raw")[["il", "cf_wind_raw", "tco2_per_mw_wind_raw"]].to_dict("records")
    # MWh başına önlenen CO2 (t/MWh): kaynak bazında, üretim ağırlıklı marjinal değer
    sanity["avoided_t_per_mwh"] = {
        "nuclear_flat": round(float(marg.mean()), 3),
        "solar_mean_81": round(float((pdf.tco2_per_mw_solar / pdf.mwh_per_mw_solar).mean()), 3),
        "wind_mean_81_calibrated": round(float((pdf.tco2_per_mw_wind / pdf.mwh_per_mw_wind).mean()), 3),
        "wind_top15_calibrated": round(float((pdf.tco2_per_mw_wind / pdf.mwh_per_mw_wind)[pdf.plaka.isin([t + 1 for t in top])].mean()), 3),
    }
    pdf[["plaka", "il", "wind_series", "cf_wind_center", "cf_wind_grid", "cf_wind_raw", "cf_wind", "tco2_per_mw_wind_raw", "tco2_per_mw_wind"]].to_csv(
        PROC / "wind_cf_comparison.csv", index=False, encoding="utf-8")
    # PVGIS kıyası (yatay 1 kWp, %14 kayıp, SARAH3 2005-2023 ortalaması) — bizim: ERA5 2023, yatay GHI
    pvp = RAW / "pvgis" / "pvgis_yearly.csv"
    if pvp.exists():
        pv = pd.read_csv(pvp)
        cmp_ = pdf[["plaka", "il", "cf_solar"]].merge(pv[["plaka", "CF_horizontal", "CF_optimal"]], on="plaka")
        cmp_["ratio_vs_pvgis_horizontal"] = (cmp_.cf_solar / cmp_.CF_horizontal).round(3)
        cmp_.to_csv(PROC / "solar_cf_vs_pvgis.csv", index=False, encoding="utf-8")
        sanity["solar_vs_pvgis"] = {
            "n": int(len(cmp_)),
            "mean_ours": round(float(cmp_.cf_solar.mean()), 4),
            "mean_pvgis_horizontal": round(float(cmp_.CF_horizontal.mean()), 4),
            "mean_pvgis_optimal": round(float(cmp_.CF_optimal.mean()), 4),
            "ratio_mean": round(float(cmp_.ratio_vs_pvgis_horizontal.mean()), 3),
            "ratio_min_max": [float(cmp_.ratio_vs_pvgis_horizontal.min()), float(cmp_.ratio_vs_pvgis_horizontal.max())],
            "pearson_r": round(float(cmp_.cf_solar.corr(cmp_.CF_horizontal)), 3),
            "note_tr": "Yıllar farklı (bizim 2023 ERA5, PVGIS 2005-2023 SARAH3 uydu ortalaması); kayıp varsayımları farklı (bizde 0,85 + sıcaklık, PVGIS %14 + sıcaklık/açısal). Optimum eğim yatayın üzerindedir; sitedeki güneş değerleri yatay kurulum için muhafazakârdır.",
        }
    # yatırım maliyeti (kaynaklı, data/raw/capex_sources.json) -> docs/data/costs.json + eşit yatırım tablosu
    cxp = RAW / "capex_sources.json"
    if cxp.exists():
        cx = json.loads(cxp.read_text(encoding="utf-8"))
        keys = {"solar_pv_utility": "solar", "wind_onshore": "wind", "nuclear": "nuclear"}
        # IEA/NEA Projected Costs 2020, Bölüm 2.2 "Lifetimes" (basılı s. 36, PDF s. 38): uyumlaştırılmış teknik ömür
        LIFETIME = {"solar": 25, "wind": 25, "nuclear": 60}
        LIFETIME_SRC = ("IEA & OECD-NEA (2020), Projected Costs of Generating Electricity 2020, Bölüm 2.2 'Lifetimes', "
                        "basılı s. 36 (PDF s. 38): 'Solar PV, onshore and offshore wind: 25 years ... Nuclear power plants: 60 years'")
        costs = {"version": 1, "unit": "USD/kW (toplam kurulu maliyet / gece maliyeti)",
                 "note_tr": "Yalnızca yatırım (kurulum) maliyetidir; işletme-bakım, yakıt, ömür, finansman ve şebeke bağlantısı dahil değildir.",
                 "lifetime_note_tr": ("Ömür boyu = yıllık değer × teknik ömür (güneş/rüzgâr 25, nükleer 60 yıl; IEA/NEA 2020). İskonto yok; "
                                      "şebeke 2023'teki gibi sabit varsayıldı. Şebeke temizlendikçe gerçek ömür boyu değer düşer. "
                                      "Nükleer LTO (ömür uzatma) dahil değil; bozulma ve bakım duruşları dahil değil."),
                 "technologies": {}}
        for src, k_ in keys.items():
            r = cx.get(src, {})
            costs["technologies"][k_] = {
                "capex_usd_per_kw": r.get("capex_usd_per_kw"), "low": r.get("low"), "high": r.get("high"),
                "turkiye_usd_per_kw": r.get("turkiye_usd_per_kw"),
                "kaynak": r.get("kaynak"), "sayfa_tablo": r.get("sayfa_tablo"), "yil": r.get("yil"),
                "para_birimi_yili": r.get("para_birimi_yili"),
                "not": r.get("not") or ("" if r.get("capex_usd_per_kw") else "doğrulanamadı"),
                "lifetime_years": LIFETIME[k_],
                "lifetime_kaynak": LIFETIME_SRC,
            }
        ak = cx.get("akkuyu", {})
        costs["akkuyu"] = {k_: ak.get(k_) for k_ in ("toplam_usd", "toplam_usd_low", "toplam_usd_high", "kapasite_mw",
                                                     "capex_usd_per_kw", "capex_usd_per_kw_low", "capex_usd_per_kw_high",
                                                     "kaynak", "tarih", "alinti", "not")}
        costs["comparability_tr"] = [
            "Para birimi yılları farklı: IRENA USD 2025, IEA/NEA nükleer USD 2018, Akkuyu cari (2024) fiyatlar; aynı yıla çevrilmedi.",
            "IRENA güneş maliyeti kW(DC) başınadır; rüzgâr ve nükleer kW(AC)/kWe başınadır.",
            "Nükleer değeri gece maliyetidir (inşaat süresi faizi hariç). Akkuyu rakamı bir yönetici açıklamasıdır, denetlenmiş proje maliyeti değildir; finansmanın dahil olup olmadığı belirtilmemiştir.",
            "Türkiye güneş ve rüzgâr değerleri IRENA raporundaki grafik etiketlerinden okunmuştur.",
        ]
        (DD / "costs.json").write_text(json.dumps(costs, indent=1, ensure_ascii=False), encoding="utf-8")

        def mt_per_bn(capex, t_per_mw):
            if not capex:
                return None
            mw = 1e9 / (capex * 1000)
            return round(mw * t_per_mw / 1e6, 3)
        t = costs["technologies"]
        # il alanı (km²): sadeleştirilmiş geoBoundaries poligonu, enlem ölçekli düzlem yaklaşımı
        def ring_area(rg):
            lat0 = np.radians(np.mean([pt[1] for pt in rg]))
            xs_ = [np.radians(pt[0]) * 6371.0 * np.cos(lat0) for pt in rg]
            ys_ = [np.radians(pt[1]) * 6371.0 for pt in rg]
            return 0.5 * abs(sum(xs_[i] * ys_[i + 1] - xs_[i + 1] * ys_[i] for i in range(len(rg) - 1)))
        area = {}
        for f_ in json.loads((RAW / "tr_provinces_adm1_simplified.geojson").read_text(encoding="utf-8"))["features"]:
            g_ = f_["geometry"]
            polys = [g_["coordinates"]] if g_["type"] == "Polygon" else g_["coordinates"]
            area[int(f_["properties"]["shapeISO"][3:])] = sum(ring_area(pg[0]) - sum(ring_area(h) for h in pg[1:]) for pg in polys)
        pdf["area_km2"] = pdf.plaka.map(area)
        pdf["density"] = pdf.nufus / pdf.area_km2
        DENSE = 1000                                                  # kişi/km²; site motorundaki "yoğun kent" kuralı
        wsel = pdf[pdf.density <= DENSE].nlargest(5, "tco2_per_mw_wind")
        wall = pdf.nlargest(5, "tco2_per_mw_wind")
        best_w = float(wsel.tco2_per_mw_wind.mean())
        best_w_all = float(wall.tco2_per_mw_wind.mean())
        best_s = float(pdf.nlargest(5, "tco2_per_mw_solar").tco2_per_mw_solar.mean())
        sanity["mtco2_per_bn_usd_year"] = {
            "nuclear": mt_per_bn(t["nuclear"]["capex_usd_per_kw"], nuc),
            "nuclear_akkuyu_cost": mt_per_bn(costs["akkuyu"].get("capex_usd_per_kw"), nuc),
            "wind_best5_mean": mt_per_bn(t["wind"]["capex_usd_per_kw"], best_w),
            "solar_best5_mean": mt_per_bn(t["solar"]["capex_usd_per_kw"], best_s),
            "wind_best5_turkiye_cost": mt_per_bn(t["wind"].get("turkiye_usd_per_kw"), best_w),
            "solar_best5_turkiye_cost": mt_per_bn(t["solar"].get("turkiye_usd_per_kw"), best_s),
            "wind_best5_mean_incl_istanbul": mt_per_bn(t["wind"]["capex_usd_per_kw"], best_w_all),
            "wind_best5_turkiye_cost_incl_istanbul": mt_per_bn(t["wind"].get("turkiye_usd_per_kw"), best_w_all),
            "wind_rule_tr": (f"Rüzgâr 'en iyi 5 il': nüfus yoğunluğu {DENSE} kişi/km² üstündeki iller hariç (yalnız İstanbul; varsayım, "
                             "İstanbul'un kalibre rüzgâr verimi doğrulanmadı). İstanbul dahil eski değer *_incl_istanbul alanlarında."),
            "wind_best5_provinces": [{"il": r_.il, "tco2_per_mw": round(float(r_.tco2_per_mw_wind), 1)} for r_ in wsel.itertuples()],
            "excluded_dense": [{"il": r_.il, "density": round(float(r_.density))} for r_ in pdf[pdf.density > DENSE].itertuples()],
            "inputs": {"tco2_per_mw_year": {"nuclear": round(float(nuc), 1), "wind_best5": round(best_w, 1),
                                            "wind_best5_incl_istanbul": round(best_w_all, 1), "solar_best5": round(best_s, 1)},
                       "capex_usd_per_kw": {k_: v_["capex_usd_per_kw"] for k_, v_ in t.items()} | {"akkuyu": costs["akkuyu"].get("capex_usd_per_kw")}},
            "lifetime_MtCO2": {
                "nuclear": None, "nuclear_akkuyu_cost": None, "wind_best5_mean": None, "solar_best5_mean": None,
                "wind_best5_turkiye_cost": None, "solar_best5_turkiye_cost": None,
            },
            "lifetime_note_tr": ("Ömür boyu = yıllık değer × teknik ömür (güneş/rüzgâr 25, nükleer 60 yıl; IEA/NEA 2020). İskonto yok; "
                                 "şebeke 2023'teki gibi sabit varsayıldı. Şebeke temizlendikçe gerçek ömür boyu değer düşer. "
                                 "Nükleer LTO (ömür uzatma) dahil değil; bozulma ve bakım duruşları dahil değil."),
            "note_tr": ("1 milyar USD yatırımın kurduğu kapasitenin yılda önlediği MtCO2 (2023 şebekesi, ilk basamak marjinal değer). "
                        "Yalnızca yatırım maliyetidir; işletme, yakıt, ömür ve finansman dahil değildir. Rüzgâr değerleri kalibre (k) profillerdendir."),
        }
    if "mtco2_per_bn_usd_year" in sanity:
        mt = sanity["mtco2_per_bn_usd_year"]
        life = {"nuclear": 60, "nuclear_akkuyu_cost": 60, "wind_best5_mean": 25, "solar_best5_mean": 25,
                "wind_best5_turkiye_cost": 25, "solar_best5_turkiye_cost": 25,
                "wind_best5_mean_incl_istanbul": 25, "wind_best5_turkiye_cost_incl_istanbul": 25}
        mt["lifetime_MtCO2"] = {k_: (round(mt[k_] * L_, 2) if mt.get(k_) is not None else None) for k_, L_ in life.items()}
    (PROC / "sanity.json").write_text(json.dumps(sanity, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(sanity, indent=1, ensure_ascii=False))

    # --- 9) grafikler
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    order = ["lignite", "coal_imported", "hard", "natural_gas", "fuel_oil", "geothermal", "biomass", "waste_heat",
             "hydro_river", "hydro_dam", "wind", "solar", "international"]
    colors = ["#6b4f3a", "#3b3b3b", "#7a7a7a", "#e07b39", "#a0522d", "#c9a227", "#7da84a", "#bbbbbb",
              "#6fb7d6", "#2a6f97", "#5cb85c", "#f2c12e", "#b39ddb"]
    prof_day = b.groupby("hour")[order].mean() / 1000
    fig, ax = plt.subplots(figsize=(10, 5.5), dpi=130)
    pos = prof_day.clip(lower=0)
    ax.stackplot(prof_day.index, [pos[c] for c in order], labels=[LABEL_TR[c] for c in order], colors=colors)
    ax.plot(prof_day.index, b.groupby("hour").consumption_MWh.mean() / 1000, "k--", lw=1.3, label="Tüketim")
    ax.set_xlim(0, 23); ax.set_xticks(range(0, 24, 2))
    ax.set_xlabel("Saat (yerel, UTC+3)"); ax.set_ylabel("Ortalama güç (GW)")
    ax.set_title("Türkiye 2023 — ortalama gün: kaynak bazında saatlik üretim")
    ax.legend(loc="upper left", bbox_to_anchor=(1.01, 1), fontsize=8, frameon=False)
    ax.text(0, -0.16, "Kaynak: EPİAŞ verisi (Kaggle derlemesi). Güneş yalnızca lisanslı santraller.",
            transform=ax.transAxes, fontsize=7.5, color="#555")
    fig.tight_layout(); fig.savefig(IMG / "gunluk_uretim_2023.png"); plt.close(fig)

    fig, axs = plt.subplots(1, 2, figsize=(11, 4.6), dpi=130, gridspec_kw={"width_ratios": [1.3, 1]})
    hb = axs[0].hexbin(b.L / 1000, ci, gridsize=45, cmap="viridis", mincnt=1)
    axs[0].set_xlabel("Kalan yük (GW)"); axs[0].set_ylabel("Karbon yoğunluğu (gCO₂/kWh)")
    axs[0].set_title("Saatlik karbon yoğunluğu ve kalan yük, 2023")
    fig.colorbar(hb, ax=axs[0], label="Saat sayısı")
    mon = pd.Series(ci).groupby(b.month).mean()
    axs[1].bar(mon.index, mon.values, color="#2a6f97")
    axs[1].set_xticks(range(1, 13), ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"], fontsize=8)
    axs[1].set_ylabel("gCO₂/kWh"); axs[1].set_title("Aylık ortalama karbon yoğunluğu, 2023")
    fig.text(0.01, 0.01, "Doğrudan (baca) CO₂, yakıt bazında IPCC 2006 katsayıları. Kaynak: EPİAŞ (Kaggle), hesap: bu proje.",
             fontsize=7.5, color="#555")
    fig.tight_layout(rect=(0, 0.04, 1, 1)); fig.savefig(IMG / "karbon_yogunlugu_2023.png"); plt.close(fig)
    print("bitti")


if __name__ == "__main__":
    main()
