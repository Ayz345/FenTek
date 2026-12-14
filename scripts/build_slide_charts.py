"""Sunum grafikleri (teslim/img/*.png). Yalnız mevcut veri dosyalarından çizer; elle sayı yok.

G1: 2023 ortalama gün, kaynak bazında yığılmış alan (docs/data/grid_2023.json, EPİAŞ verisi)
G2: aylık rüzgâr kapasite faktörü 2023, gerçek ulusal ile hesabımız (docs/data/model_metrics.json → wind_calibration.monthly)
G3: basit yöntem ile model, eklenen sabit güç (docs/data/model_metrics.json → baseline_comparison)
"""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
DD, OUT = ROOT / "docs" / "data", ROOT / "teslim" / "img"
OUT.mkdir(parents=True, exist_ok=True)
INK, TEAL, MUTED, GRID = "#14212b", "#0f6b7c", "#4a5c6a", "#d5dde3"
plt.rcParams.update({"font.family": ["Segoe UI", "DejaVu Sans"], "font.size": 13, "axes.edgecolor": MUTED,
                     "axes.labelcolor": INK, "xtick.color": INK, "ytick.color": INK, "axes.titleweight": "bold",
                     "axes.titlesize": 15, "axes.titlecolor": INK, "axes.titlelocation": "left"})


def tr(x, nd=1):
    return f"{x:,.{nd}f}".replace(",", "X").replace(".", ",").replace("X", ".")


def clean(ax):
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.grid(axis="y", color=GRID, lw=0.8)
    ax.set_axisbelow(True)


def g1():
    g = json.loads((DD / "grid_2023.json").read_text(encoding="utf-8"))
    S = {k: np.array(v, dtype=float) for k, v in g["sources"].items()}
    hr = np.arange(len(S["wind"])) % 24
    groups = [("Kömür", ["lignite", "coal_imported", "hard_coal"], "#5b5b5b"),
              ("Barajlı hidro", ["hydro_dam"], "#2f6fa8"),
              ("Diğer (akarsu, jeotermal, biyokütle vb.)", ["hydro_river", "geothermal", "biomass", "fuel_oil", "waste_heat"], "#8fb9a8"),
              ("Rüzgâr", ["wind"], "#4fa3b5"),
              ("Güneş (lisanslı)", ["solar"], "#e3b23c"),
              ("Doğal gaz", ["natural_gas"], "#d9822b")]
    ys = [np.array([sum(S[k][hr == h].mean() for k in ks) / 1000 for h in range(24)]) for _, ks, _ in groups]
    fig, ax = plt.subplots(figsize=(7.4, 3.5), dpi=100)
    ax.stackplot(range(24), ys, labels=[n for n, _, _ in groups], colors=[c for _, _, c in groups], alpha=0.95)
    ax.set_xlim(0, 23)
    ax.set_xticks(range(0, 24, 3), [f"{h:02d}" for h in range(0, 24, 3)])
    ax.set_xlabel("Saat")
    ax.set_ylabel("Ortalama üretim (GW)")
    ax.set_title("Gün içinde değişen dilim doğal gaz")
    clean(ax)
    h_, l_ = ax.get_legend_handles_labels()
    ax.legend(h_[::-1], l_[::-1], loc="center left", bbox_to_anchor=(1.01, 0.5), frameon=False, fontsize=12)
    fig.tight_layout()
    fig.savefig(OUT / "g1_ortalama_gun_2023.png", dpi=200)
    plt.close(fig)


def g2():
    w = json.loads((DD / "model_metrics.json").read_text(encoding="utf-8"))["wind_calibration"]
    mo = sorted(w["monthly"], key=int)
    nat = [w["monthly"][m]["national"] for m in mo]
    ours = [w["monthly"][m]["top15_calibrated"] for m in mo]
    ay = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"]
    fig, ax = plt.subplots(figsize=(11.6, 1.75), dpi=100)
    ax.plot(range(12), nat, color=INK, lw=2.6, marker="o", ms=5, label="Gerçek ulusal rüzgâr üretimi (EPİAŞ)")
    ax.plot(range(12), ours, color=TEAL, lw=2.6, marker="o", ms=5, ls="--", label="Hesabımız (en iyi 15 il, kalibre)")
    ax.set_xticks(range(12), ay)
    ax.set_ylabel("Kapasite faktörü")
    ax.yaxis.set_major_formatter(matplotlib.ticker.FuncFormatter(lambda v, _: f"%{v * 100:.0f}"))
    ax.set_title(f"Rüzgâr hesabımız gerçek üretimi izliyor (günlük korelasyon {tr(w['daily_r_calibrated'], 2)})", fontsize=14)
    clean(ax)
    ax.legend(loc="upper right", frameon=False, fontsize=12, ncol=2)
    lo, hi = min(nat + ours), max(nat + ours)
    ax.set_ylim(lo - 0.03, hi + 0.08)
    fig.tight_layout(pad=0.4)
    fig.savefig(OUT / "g2_ruzgar_aylik_2023.png", dpi=200)
    plt.close(fig)


def g3():
    b = json.loads((DD / "model_metrics.json").read_text(encoding="utf-8"))["baseline_comparison"]["rows"]
    gw = [r["added_GW"] for r in b]
    simple = [r["simple_avg_intensity_MtCO2"] for r in b]
    model = [r["model_MtCO2"] for r in b]
    sur = [r["surplus_TWh"] for r in b]
    fig, ax = plt.subplots(figsize=(7.0, 2.45), dpi=100)
    ax2 = ax.twinx()
    ax2.bar(gw, sur, width=1.6, color="#e7c88f", alpha=0.8, label="Üretim fazlası (TWh, sağ)", zorder=1)
    ax2.set_ylabel("Fazla (TWh)", color="#8a5600")
    ax2.tick_params(axis="y", colors="#8a5600")
    ax.set_zorder(ax2.get_zorder() + 1)
    ax.patch.set_visible(False)
    ax.plot(gw, simple, color=MUTED, lw=2.4, marker="o", ms=5, ls="--", label="Basit hesap (ortalama yoğunluk)")
    ax.plot(gw, model, color=TEAL, lw=2.8, marker="o", ms=5, label="Model")
    ax.set_xticks(gw)
    ax.set_xlabel("Eklenen sabit güç (GW)")
    ax.set_ylabel("Önlenen Mt CO₂/yıl")
    ax.set_title(f"Çok ekleyince fayda doyuyor:\n30 GW'ta basit hesap {tr(simple[-1], 0)} Mt, model {tr(model[-1], 0)} Mt",
                 fontsize=13)
    for s in ("top",):
        ax.spines[s].set_visible(False)
        ax2.spines[s].set_visible(False)
    ax.grid(axis="y", color=GRID, lw=0.8)
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc="upper left", frameon=False, fontsize=10.5, borderaxespad=0.2)
    fig.tight_layout(pad=0.4)
    fig.savefig(OUT / "g3_basit_vs_model.png", dpi=200)
    plt.close(fig)


if __name__ == "__main__":
    g1()
    g2()
    g3()
    print("ok", sorted(p.name for p in OUT.glob("*.png")))
