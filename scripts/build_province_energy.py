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
KONYA_GROUP = {40, 51, 68, 70}   # Kırşehir, Niğde, Aksaray, Karaman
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
    up = RAW / "province_capacity_unlicensed_by_source.csv"
    uns = pd.read_csv(up).set_index("plaka") if up.exists() else None
    team = None
    tp = RAW / "takim_veri" / "FenTek-Il-Verileri.json"
    if tp.exists():
        tj = json.loads(tp.read_text(encoding="utf-8"))
        m = pd.DataFrame(tj["il_aylik"])
        m["co2e20_t"] = pd.to_numeric(m["co2e20_t"], errors="coerce")
        y = m[m.yil == 2025].groupby(["plaka", "sektor"]).co2e20_t.sum()
        sec = {}
        for (pl_, sk), v in y.items():
            sec.setdefault(int(pl_), {})[sk] = round(float(v) / 1e6, 3)
        team = {"il": {int(r_["plaka"]): r_ for r_ in tj["iller"]}, "sec": sec, "labels": tj["sektorler"]}
    CT_YEAR = 2025
    ctp = ROOT / "data" / "processed" / f"climatetrace_province_{CT_YEAR}.csv"
    ct = pd.read_csv(ctp).set_index("plaka") if ctp.exists() else None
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
            "consumption_prev_year": 2024,
            "consumption_mwh_prev_year": round(num(c["tuketim_mwh_2024"])) if "tuketim_mwh_2024" in c and num(c["tuketim_mwh_2024"]) is not None else None,
            "consumption_by_sector_mwh": {k.removesuffix("_mwh"): round(num(c[k])) for k in sector_cols},
            "population": int(pop.loc[pl, "nufus"]),
            "population_year": int(pop.loc[pl, "yil"]),
            "per_capita_kwh": round(cmwh * 1000 / int(pop.loc[pl, "nufus"])) if cmwh is not None else None,
            "capacity_mw": None, "capacity_year": None,
            "unlicensed_capacity_by_source_mw": None, "unlicensed_capacity_by_source_period": None, "unlicensed_renewable_capacity_mw": None,
            "generation_mwh": None, "generation_licensed_mwh": None, "generation_year": None,
            "renewable_generation_mwh": None, "renewable_share_of_consumption": None,
            "consumption_minus_generation_mwh": None, "generation_over_consumption": None,
        }
        if cap is not None and pl in cap.index:
            k = cap.loc[pl]
            r["capacity_mw"] = {"lisansli": round(num(k["lisansli_mw"]), 1), "lisanssiz": round(num(k["lisanssiz_mw"]), 1),
                                "toplam": round(num(k["toplam_mw"]), 1)}
            r["capacity_year"] = int(k["yil"])
        if uns is not None and pl in uns.index:
            u = uns.loc[pl]
            src = {c.removeprefix("lisanssiz_").removesuffix("_mw"): round(num(u[c]), 1)
                   for c in uns.columns if c.startswith("lisanssiz_") and c != "lisanssiz_toplam_mw"}
            r["unlicensed_capacity_by_source_mw"] = src
            r["unlicensed_capacity_by_source_period"] = str(u["donem"])
            r["unlicensed_renewable_capacity_mw"] = round(sum(v for k_, v in src.items() if k_ in ("biyokutle", "gunes", "hidro", "ruzgar")), 1)
        if gen is not None and pl in gen.index:
            g = gen.loc[pl]
            r["generation_year"] = int(g["yil"])
            r["generation_licensed_mwh"] = round(num(g["lisansli_mwh"])) if num(g["lisansli_mwh"]) is not None else None
            tot = num(g["toplam_mwh"])
            r["generation_mwh"] = round(tot) if tot is not None else None
            if tot is not None and cmwh:
                r["consumption_minus_generation_mwh"] = round(cmwh - tot)
                r["generation_over_consumption"] = round(tot / cmwh, 3)
        r["ct_fossil_plants"] = r["ct_generation_twh_by_fuel"] = r["ct_capacity_mw_by_fuel"] = None
        r["ct_emissions_mtco2e20_plants_in_province"] = r["ct_generation_intensity_gco2e20_per_kwh"] = None
        if ct is not None and pl in ct.index:
            t = ct.loc[pl]
            r["ct_year"] = CT_YEAR
            r["ct_fossil_plants"] = int(t["fossil_plants"])
            r["ct_generation_twh_by_fuel"] = {g: round(float(t[f"gen_twh_{g}"]), 3) for g in ("komur", "gaz", "petrol", "biyokutle")}
            r["ct_capacity_mw_by_fuel"] = {g: round(float(t[f"cap_mw_{g}"]), 1) for g in ("komur", "gaz", "petrol", "biyokutle")}
            em = float(t["emissions_mtco2e20"])
            r["ct_emissions_mtco2e20_plants_in_province"] = round(em, 3)
            if r["generation_mwh"]:
                r["ct_generation_intensity_gco2e20_per_kwh"] = round(em * 1e6 / r["generation_mwh"] * 1000)
        r["ct_power_co2_mt_2023"] = r["ct_power_plants_2023"] = None
        r["ct_all_sectors_co2e20_mt_2025"] = r["ct_sectors_co2e20_mt_2025"] = None
        if team is not None:
            tr = team["il"].get(pl)
            if tr is not None:
                v = num(tr.get("elektrik_co2_t_2023"))
                r["ct_power_co2_mt_2023"] = round(v / 1e6, 4) if v is not None else 0.0      # null = eşleşen tesis yok
                r["ct_power_plants_2023"] = int(num(tr.get("tesis_2023")) or 0)
                nv = num(tr.get("net_co2e20_t_2025"))
                r["ct_all_sectors_co2e20_mt_2025"] = round(nv / 1e6, 3) if nv is not None else None
                r["ct_sectors_co2e20_mt_2025"] = team["sec"].get(pl)
        r["fossil_generation_twh_ct_2025"] = r["total_generation_twh_epdk_2025"] = r["renewable_share_of_generation_2025_est"] = None
        if r["ct_generation_twh_by_fuel"] is not None and r["generation_mwh"]:
            fos = sum(r["ct_generation_twh_by_fuel"][g] for g in ("komur", "gaz", "petrol"))
            tot = r["generation_mwh"] / 1e6
            r["fossil_generation_twh_ct_2025"] = round(fos, 3)
            r["total_generation_twh_epdk_2025"] = round(tot, 3)
            sh = 1 - fos / tot
            r["renewable_share_of_generation_2025_est"] = round(sh, 3) if sh >= 0 else None
        flags = []
        if r["fossil_generation_twh_ct_2025"] is not None and r["renewable_share_of_generation_2025_est"] is None:
            flags.append("Kaynaklar uyuşmuyor: Climate TRACE fosil üretimi EPDK il toplam üretiminden büyük; yenilenebilir payı hesaplanmadı.")
        if pl in KONYA_GROUP:
            flags.append("Lisanssız üretim EPDK Tablo 1.8'de bu il için ayrı verilmemiş; muhtemelen Konya altında (dağıtım bölgesi). "
                         "Bu ilin toplam üretimi ve farkı boş; Konya'nınki fazla olabilir.")
        if pl == 42:
            flags.append("Lisanssız üretim muhtemelen Kırşehir, Niğde, Aksaray ve Karaman'ınkini de içeriyor (kaynakta belirtilmemiş); fark eksik çıkabilir.")
        if pl == 79:
            flags.append("Lisanslı kurulu güç ve üretim tablolarında Kilis yok; diğer 80 ilin toplamı tablo toplamına eşit olduğundan 0 alındı.")
        r["flags_tr"] = flags
        rows.append(r)
    out = {
        "version": 1,
        "year": int(cons["yil"].iloc[0]),
        "source_tr": ("Tüketim: EPDK, 2025 Yılı Elektrik Piyasası Gelişim Raporu eki, Tablo 3 (Faturalanan tüketimin illere ve tüketici "
                      "türüne göre dağılımı; PDF Tablo 1.14), MWh. Nüfus: TÜİK ADNKS 2025."
                      + (" Kurulu güç (yıl sonu) ve üretim: aynı rapor, Tablo 1.3 (lisanslı MW), 1.6 (lisanssız MW), 1.2 (lisanslı üretim), "
                         "1.8 (lisanssız brüt üretim). Lisanssız kaynak kırılımı: EPDK Aralık 2025 Aylık Sektör Raporu, Tablo 1.9." if cap is not None else "")),
        "note_tr": [
            "Faturalanan tüketimdir: şebeke kayıpları, üreticilerin kendi tüketimi ve santral iç ihtiyacı hariç.",
            "Elektrik ulusal şebekede dolaşır; il üretimi ile il tüketimi arasındaki fark bir 'açık' ya da 'fazla' göstergesidir, ilin kendi elektriğini kullandığı anlamına gelmez.",
            "İl bazında karbon emisyonu için resmî veri yoktur; ulusal şebeke yoğunluğu × il tüketimi il emisyonu değildir ve hesaplanmadı.",
            "Kamu/özel hizmet ve diğer: ticarethane ile resmi daireler ayrı verilmemiştir (EPDK sınıflaması).",
            "Kaynak türüne göre il kurulu gücü/üretimi yalnız lisanssız santraller için yayımlanıyor; lisanslı santraller (Türkiye kurulu gücünün ~%80'i) il başına yalnız toplam olarak var. Bu yüzden il yenilenebilir üretimi, 'yenilenebilir / tüketim' oranı ve yenilenebilir kurulu güç payı hesaplanmadı (null). EPDK lisans veritabanındaki santral listesi doğrulama kodu (reCAPTCHA) arkasında olduğundan alınamadı.",
            "Lisanssız kaynak kırılımı aylık rapordan (toplam 23,3 GW), lisanssız toplam yıllık rapordan (24,0 GW); EPDK düzeltmeler nedeniyle raporlar arası fark olabileceğini belirtiyor.",
            "Üretim − tüketim farkı fiziksel bir 'açık' değildir: üretim brüt (lisanssızda) ve santral iç tüketimi dahil, tüketim faturalanandır (kayıplar hariç). Ülke toplamında üretim (354,6 TWh) tüketimden (288,5 TWh) büyüktür.",
            "ct_* alanları: Climate TRACE tahmini (uydu ve model tabanlı), resmî envanter değildir. Santral bazlı tahminler santral konumuna göre illere toplandı (2025; 149 santral, 1'i kıyı/deniz noktası olduğu için en yakın ile atandı).",
            "ct_* emisyonları CO2e'dir, 20 yıllık küresel ısınma potansiyeliyle; bizim model doğrudan CO2 kullanır, sayılar doğrudan kıyaslanamaz.",
            "ct_emissions: ilde BULUNAN santrallerin emisyonudur, ilin tükettiği elektriğin emisyonu değildir. ct_generation_intensity = bu emisyon / EPDK il üretimi (ilde üretilen elektriğin yoğunluğu; tüketilen değil); yalnız ikisi de varsa hesaplandı.",
            ("ct_power_co2_mt_2023, ct_all_sectors_co2e20_mt_2025, ct_sectors_co2e20_mt_2025: Climate TRACE verisinden takım üyesinin türettiği tablo "
             "(data/raw/takim_veri/FenTek-Il-Verileri.json). Geçtiği denetimler: 2023 elektrik CO2'si Climate TRACE API v6 ile 149 santral ve 81 il bazında "
             "birebir aynı (150,79 Mt); 2025 il × sektör aylık toplamları il ve ülke toplamlarıyla aynı (858,5 Mt CO2e20; tablonun kendi iç tutarlılığı, "
             "kaynağa karşı bağımsız denetim değil). Denetlenemeyen: idari (il) CSV'lerinin il ataması; power sektörü 2025 değeri (166,6 Mt) santral bazlı "
             "toplamdan (157,5 Mt, ct_emissions_mtco2e20_plants_in_province) %6 büyük ve bazı illerde farklı (ör. Ankara +2,0, Ordu +1,5, Kırıkkale −1,4 Mt); "
             "nedeni doğrulanamadı. Power harita katmanı için santral bazlı değer kullanılır; sektör kırılımındaki 'power' yalnız tüm sektörlerin içinde gösterilir."),
            "Climate TRACE tahmini, resmî envanter değildir; ilde BULUNAN kaynakların emisyonudur. CO2 (2023 elektrik) ile CO2e20 (2025 tüm sektörler) ayrı ölçülerdir, toplanmaz ve birbiriyle kıyaslanmaz; CH4 ayrı bir ölçüdür (kullanılmadı). Ormancılık ve arazi kullanımı negatif olabilir.",
            ("renewable_share_of_generation_2025_est: iki ayrı kaynaktan türetilmiş TAHMİN = 1 − Climate TRACE fosil üretimi (kömür+gaz+petrol; biyokütle yenilenebilir sayıldı) / "
             "EPDK il toplam üretimi (lisanslı + lisanssız), 2025. EPDK resmî il üretimidir, Climate TRACE santral tahminidir. Climate TRACE 149 santrali kapsar; küçük fosil "
             "santraller eksikse pay olduğundan yüksek çıkar. Climate TRACE gaz üretimi Ember'e göre %7-8 yüksektir (pay düşük çıkabilir)."),
            "Yenilenebilir payı ilde ÜRETİLEN elektriğin payıdır, ilin TÜKETTİĞİ elektriğin değil; elektrik ulusal şebekede dolaşır.",
            "EPDK: 'Bu raporda yer alan tüm bilgi, tablo ve şekillerin her hakkı saklıdır. Kaynak gösterilmeden kullanılamaz.'",
        ],
        "data_years": {"consumption": 2025, "consumption_prev": 2024, "population": 2025, "capacity": "2025 yıl sonu",
                       "unlicensed_capacity_by_source": "Aralık 2025 sonu", "generation": 2025, "grid_model": 2023,
                       "climatetrace": 2025, "ct_power_co2": 2023, "ct_all_sectors": 2025},
        "ct_sector_labels_tr": team["labels"] if team else None,
        "model_year_note_tr": "İl verileri 2025 yılına aittir; önlenen CO2 hesabındaki şebeke modeli 2023 saatlik verisine dayanır.",
        "provinces": rows,
    }
    fos_all = sum(sum(r["ct_generation_twh_by_fuel"][g] for g in ("komur", "gaz", "petrol")) for r in rows if r["ct_generation_twh_by_fuel"])
    gen_nat = 354.58   # EPDK 2025 ulusal üretim (lisanslı 325,71 + lisanssız 28,88 TWh), rapor toplamı
    out["renewable_share_national_check"] = {
        "derived_2025": round(1 - fos_all / gen_nat, 3), "ct_fossil_twh": round(fos_all, 1), "epdk_generation_twh": gen_nat,
        "ember_2025_renewables_share": 0.433,
        "note_tr": "Ember 2025: hidro 57,27 + rüzgâr 39,42 + güneş 37,25 + biyoenerji 8,48 + diğer yenilenebilir 10,65 = 153,07 / 353,86 TWh."}
    (DD / "province_energy.json").write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    tot = sum(r["consumption_mwh"] for r in rows)
    print("iller", len(rows), "toplam tuketim TWh", round(tot / 1e6, 2),
          "kapasite", cap is not None, "uretim", gen is not None)
    pc = sorted(rows, key=lambda r: -r["per_capita_kwh"])
    print("kisi basi en yuksek", [(r["il"], r["per_capita_kwh"]) for r in pc[:5]])
    print("kisi basi en dusuk", [(r["il"], r["per_capita_kwh"]) for r in pc[-5:]])


if __name__ == "__main__":
    main()
