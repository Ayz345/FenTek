"""Deney: hidroloji vekili girdisi (akarsu hidro üretiminin geriye dönük 30 günlük ortalaması).

Akarsu hidro ayarlanamaz bir kaynaktır; karşı-olguda sabit kalır. Barajlı hidronun kendi
ortalaması içsel olduğu için kullanılmaz.
Kıyas: eski girdiler [L, saat, ay, haftanın günü, yıl] ve yeni girdiler [... + river30].
  A) 2018-2022 eğitim -> 2023 test
  B) 2018-2023 eğitim -> 2024 test (Kaggle MIT seti)
Çıktı: data/processed/experiment_hydro.json
"""
import json
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_model as bm  # noqa: E402

WIN = 720  # 30 gün


def add_river30(df, prev=None):
    s = df["hydro_river"]
    if prev is not None:
        s = pd.concat([prev["hydro_river"].iloc[-WIN:], s])
    r = s.rolling(WIN, min_periods=24).mean()
    if prev is not None:
        r = r.iloc[WIN:]
    df = df.copy()
    df["river30"] = r.to_numpy()
    return df


def run(feats, d, t24):
    bm.FEATS = feats
    tr, te = d[d.year <= 2022], d[d.year == 2023].reset_index(drop=True)
    mA = {s: bm.fit(tr, s) for s in bm.DISP}
    A = bm.validate(mA, tr, te)
    mB = {s: bm.fit(d, s) for s in bm.DISP}
    B = bm.validate(mB, d, t24)
    return A, B


def summ(res):
    level, change, alt, flags = res
    sh = change["tum"]["shares"]
    return {
        "R2": {s: level[s]["R2"] for s in bm.DISP},
        "MAE_pct": {s: level[s]["MAE_pct_of_mean"] for s in bm.DISP},
        "share_model_norm": {s: sh[s]["model_normalized"] for s in bm.DISP},
        "share_emp_hourly": {s: sh[s]["empirical"] for s in bm.DISP},
        "share_emp_daily": alt["daily_mean_diffs"],
        "share_emp_anomaly": alt["anomaly_from_month_hour_mean"],
    }


def main():
    d = bm.load_grid()
    d = add_river30(d)
    t24, _ = bm.load_2024()
    t24 = add_river30(t24, prev=d[d.year == 2023])
    old = ["L", "hour", "month", "dow", "year"]
    new = old + ["river30"]
    out = {}
    for name, feats in (("old", old), ("new", new)):
        A, B = run(feats, d, t24)
        out[name] = {"test_2023": summ(A), "test_2024": summ(B)}
    # kabul ölçütü: gaz ve barajlı hidro model payının rampa ayıklanmış ampirik ölçülere (günlük, sapma ort.) uzaklığı
    def dist(o, yr):
        r = o[f"test_{yr}"]
        tgt = {s: (r["share_emp_daily"][s] + r["share_emp_anomaly"][s]) / 2 for s in ("natural_gas", "hydro_dam")}
        return {s: round(abs(r["share_model_norm"][s] - tgt[s]) * 100, 1) for s in tgt}
    out["distance_pts_to_ramp_removed_empirical"] = {
        f"{n}_{yr}": dist(out[n], yr) for n in ("old", "new") for yr in (2023, 2024)}
    (bm.PROC / "experiment_hydro.json").write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(out["distance_pts_to_ramp_removed_empirical"], indent=1))
    for n in ("old", "new"):
        for yr in (2023, 2024):
            r = out[n][f"test_{yr}"]
            print(n, yr, "R2", r["R2"], "\n    pay", r["share_model_norm"])


if __name__ == "__main__":
    main()
