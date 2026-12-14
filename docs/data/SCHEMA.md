# docs/data şeması (v1.3)

v1.3: `province_energy.json` eklendi (bölüm 8). `costs.json`'a `lifetime_years`, `lifetime_kaynak` ve `lifetime_note_tr` eklendi.

v1.1: `model_metrics.json` eklendi (bölüm 6). Diğer dosyalar v1 ile aynıdır.
v1.2: `costs.json` eklendi (bölüm 7). `provinces.json`'a rüzgâr alanları eklendi: `wind_series`, `cf_wind_raw`, `tco2_per_mw_wind_raw`, `cf_wind_center`, `cf_wind_grid`; üst düzeyde `wind_calibration {k, label_tr}`. `cf_wind` ve `tco2_per_mw_wind` artık kalibre değerlerdir.

Üreten: `scripts/build_model.py` (veri/model oturumu). Site bu dosyaları yalnızca okur.
Şema değişirse sürüm numarası artar ve site oturumuna haber verilir.

Ortak kurallar
- Zaman: 2023-01-01 00:00 ile 2023-12-31 23:00 arası, yerel saat (Europe/Istanbul, sabit UTC+3, yaz saati yok). 8.760 saat; saat indeksi `h = 0..8759`, `h = (gün_no * 24) + saat`.
- Enerji: saatlik MWh. Bir saatlik MWh, o saatteki ortalama MW'a eşittir.
- İl sırası: plaka kodu 1..81. Dizi indeksi `p = plaka - 1`.
- İkili dosyalar little-endian, başlıksız. Boyut ve ölçek bilgisi yanındaki `*_meta.json` dosyasında.

---

## 1. `response.bin` + `response_meta.json`

Şebekeye bir saatte `x` MW ek, sıfır emisyonlu ve zorunlu alınan üretim eklendiğinde (2023'ün gerçek saatine göre) neyin azaldığını verir.

- Tür: `Uint16`
- Boyut: `C × H × S` = 8 kanal × 8760 saat × 31 basamak
- Basamaklar: `s = 0..30`, eklenen güç `x = s × 1000` MW (0 ile 30 GW arası, 1 GW adım). `s = 0` her zaman 0'dır.
- Düzen (kanal öncelikli): `index = (c * H + h) * S + s`
- Değer: `gerçek = uint16 * meta.channels[c].scale`. Tüm kanallar pozitif büyüklüktür: düşüş miktarıdır, işareti yoktur.

Kanallar (sıra sabittir):

| c | key | birim | anlamı |
|---|-----|-------|--------|
| 0 | `avoided_co2_t` | t CO2 / saat | önlenen CO2 (ertelenen hidro hariç) |
| 1 | `natural_gas_mwh` | MWh | doğal gaz üretimindeki düşüş |
| 2 | `coal_imported_mwh` | MWh | ithal kömür düşüşü |
| 3 | `lignite_mwh` | MWh | linyit düşüşü |
| 4 | `hard_coal_mwh` | MWh | taş kömürü + asfaltit düşüşü |
| 5 | `other_mwh` | MWh | fuel-oil + net ithalat düşüşü |
| 6 | `hydro_deferred_mwh` | MWh | barajlı hidrodan düşen enerji (CO2 sayılmaz, su sonra kullanılır) |
| 7 | `surplus_mwh` | MWh | yerinden edilemeyen kısım, yani üretim fazlası |

Denklik: `kanal 1..7 toplamı ≈ x` (yuvarlama payı içinde).

Ara değer: `x` iki basamak arasındaysa doğrusal ara değer alınır. `x > 30000` MW ise 30 GW basamağı kullanılır ve fazla `surplus` sayılır.
```js
const H = 8760, S = 31;
function lookup(u16, meta, c, h, xMW) {
  const f = Math.min(xMW / 1000, S - 1), s0 = Math.floor(f), s1 = Math.min(s0 + 1, S - 1), w = f - s0;
  const b = (c * H + h) * S;
  return ((1 - w) * u16[b + s0] + w * u16[b + s1]) * meta.channels[c].scale;
}
```

`response_meta.json`:
```json
{
  "version": 1, "hours": 8760, "steps": 31, "step_mw": 1000,
  "layout": "index = (c*hours + h)*steps + s", "dtype": "uint16", "endianness": "little",
  "time_start": "2023-01-01T00:00", "timezone": "Europe/Istanbul (UTC+3)",
  "channels": [ { "key": "avoided_co2_t", "unit": "tCO2/h", "scale": 0.05, "label_tr": "Önlenen CO2" }, ... ],
  "emission_factors_t_per_mwh": { "natural_gas": 0.0, "coal_imported": 0.0, "lignite": 0.0, "hard_coal": 0.0, "fuel_oil": 0.0, "international": 0.0 },
  "notes_tr": ["..."]
}
```
Değerler örnektir; gerçek ölçekler dosyadan okunmalıdır.

---

## 2. `grid_2023.json`

```json
{
  "version": 1, "hours": 8760, "time_start": "2023-01-01T00:00", "timezone": "Europe/Istanbul (UTC+3)",
  "unit": "MWh",
  "consumption": [8760 sayı],
  "total_generation": [8760],
  "residual_load": [8760],
  "carbon_intensity_g_per_kwh": [8760],
  "sources": {
    "natural_gas": [8760], "coal_imported": [8760], "lignite": [8760], "hard_coal": [8760],
    "hydro_dam": [8760], "hydro_river": [8760], "wind": [8760], "solar": [8760],
    "geothermal": [8760], "biomass": [8760], "fuel_oil": [8760], "international": [8760], "waste_heat": [8760]
  },
  "source_labels_tr": { "natural_gas": "Doğal gaz", ... },
  "annual_totals_twh": { "natural_gas": 66.6, ... },
  "notes_tr": ["Güneş yalnızca lisanslı santralleri içerir; lisanssız (çatı vb.) güneş veride yok.", "..."]
}
```
- `hard_coal`, taş kömürü ile asfaltitin toplamıdır.
- `international` net ithalattır ve negatif olabilir (ihracat).
- `residual_load = total_generation − (wind + solar + hydro_river + geothermal + biomass + waste_heat)`.
- Sayılar tam MWh'e, yoğunluk 1 g/kWh'e yuvarlanır.

---

## 3. `profiles.bin` + `profiles_meta.json`

İl bazında saatlik kapasite faktörü (CF).

- Tür: `Uint8`
- Boyut: 81 il × 8760 saat × 2
- Düzen: `index = (p * 8760 + h) * 2 + k`. `k = 0` güneş, `k = 1` rüzgâr. `p = plaka − 1`.
- Değer: `CF = uint8 / 255` (0..1).
- 1 MW kurulu güç o saatte `CF` MWh üretir.

`profiles_meta.json`: `{ "version":1, "provinces":81, "hours":8760, "kinds":["solar","wind"], "layout":"index=(p*hours+h)*2+k", "dtype":"uint8", "scale":1/255, "order":"plaka 1..81", "method_tr":{...}, "source":"Open-Meteo ERA5 yeniden analiz, 2023" }`

---

## 4. `provinces.json`

```json
{
  "version": 1,
  "nuclear": { "cf": 0.90, "tco2_per_mw_year": 0.0, "mwh_per_mw_year": 7884 },
  "units": { "tco2_per_mw_year": "t CO2 / (MW kurulu güç · yıl), 2023 şebekesi, ilk basamak (marjinal)" },
  "provinces": [
    { "plaka": 1, "il": "Adana", "lat": 36.9864, "lon": 35.3253,
      "nufus": 2280484, "nufus_yil": 2024,
      "cf_solar": 0.18, "cf_wind": 0.22,
      "mwh_per_mw_solar": 1577, "mwh_per_mw_wind": 1927,
      "tco2_per_mw_solar": 0.0, "tco2_per_mw_wind": 0.0 }
  ]
}
```
- `provinces` dizisi plaka sırasındadır.
- `tco2_per_mw_*`, küçük ekleme için şu toplamdır: `Σ_h CF(h) × (avoided_co2 basamak 1 / 1000)`.
- Büyük eklemeler için sitenin `response.bin` üzerinden hesap yapması gerekir. Doymayı (üretim fazlası) yalnızca o hesap gösterir.

---

## 5. `provinces.geojson`

81 il sınırı (geoBoundaries gbOpen TUR ADM1, sadeleştirilmiş, CC BY-SA 2.0, kaynak OpenStreetMap).

Her özelliğin `properties` alanı:
- `shapeName`: il adı
- `shapeISO`: `"TR-01"`..`"TR-81"`
- `plaka`: tamsayı (bizim eklediğimiz alan)

Koordinatlar boyut için 3 ondalığa yuvarlanmıştır.

---

## 6. `model_metrics.json` (v1.1'de eklendi)

"Model doğrulama" bölümü için. Kaynak anahtarları: `natural_gas`, `coal_imported`, `lignite`, `hard` (taş kömürü + asfaltit), `hydro_dam`, `international`, `fuel_oil`.
```json
{
  "level_test_2023": { "<kaynak>": { "MAE_MWh", "R2", "mean_2023_MWh", "std_2023_MWh", "mean_train_MWh", "MAE_pct_of_mean" } },
  "marginal_shares_2023": {
    "tum" | "gece_0_6" | "gunduz_7_17" | "aksam_18_23": {
      "shares": { "<kaynak>": { "empirical", "model", "model_normalized", "diff_pts" } },
      "sum_empirical", "sum_model", "n_hours"
    }
  },
  "marginal_shares_2023_alt_empirical": {
    "daily_mean_diffs": { "<kaynak>": pay },
    "anomaly_from_month_hour_mean": { "<kaynak>": pay }
  },
  "large_deviations_gt15pts": ["metin", ...],
  "notes_tr": ["metin", ...]
}
```
- Paylar 0..1 arasındadır, `diff_pts` puan cinsindendir.
- Önerilen tablo: satırlar kaynak; sütunlar `empirical` (saatlik fark), `daily_mean_diffs`, `anomaly_from_month_hour_mean` ve `model_normalized`.

v1.3 eki (model_metrics.json):
- `baseline_comparison`: `rows[]` {added_GW, added_TWh, simple_avg_intensity_MtCO2, model_MtCO2, model_over_simple, surplus_TWh, hydro_deferred_TWh}, `avg_intensity_t_per_mwh_2023`, `note_tr`. Yalnız bu tabloda sabit güç %100 KF'dir.
- `mae_label_tr`: `MAE_MWh` saatlik ortalama mutlak hatadır, MW ile aynı sayıdır; sitede "ortalama saatlik hata, MW" diye gösterilir.

## 7. `costs.json` (v1.2'de eklendi)

Teknoloji başına yatırım maliyeti, "eşit yatırım" kıyası için.
```json
{
  "version": 1, "unit": "USD/kW ...", "note_tr": "Yalnızca yatırım maliyetidir; ...",
  "technologies": {
    "solar" | "wind" | "nuclear": {
      "capex_usd_per_kw": sayı|null, "low": sayı|null, "high": sayı|null, "turkiye_usd_per_kw": sayı|null,
      "kaynak": "metin", "sayfa_tablo": "metin", "yil": sayı, "para_birimi_yili": "USD 2023", "not": "metin",
      "lifetime_years": sayı, "lifetime_kaynak": "metin"
    }
  },
  "akkuyu": { "toplam_usd": sayı|null, "kapasite_mw": 4800, "capex_usd_per_kw": sayı|null, "kaynak": "metin", "tarih": "metin", "not": "metin" }
}
```
- `null` değer bulunamadı demektir; `not` alanında "doğrulanamadı" yazar.
- Eşit yatırımda kurulu güç (MW) = `yatırım_USD / (capex_usd_per_kw × 1000)`.
- `solar` şebeke ölçekli PV, `wind` kara rüzgârıdır.

## 8. `province_energy.json` (v1.3'te eklendi)

Üreten: `scripts/build_province_energy.py`.
```json
{
  "version": 1, "year": 2025, "source_tr": "metin", "note_tr": ["metin", ...],
  "data_years": { "consumption": 2025, "consumption_prev": 2024, "population": 2025, "capacity": "2025 yıl sonu",
                  "unlicensed_capacity_by_source": "Aralık 2025 sonu", "generation": 2025, "grid_model": 2023 },
  "model_year_note_tr": "metin",
  "renewable_share_national_check": { "derived_2025", "ct_fossil_twh", "epdk_generation_twh", "ember_2025_renewables_share", "note_tr" },
  "ct_sector_labels_tr": { "agriculture": "Tarım", ... },   // sektör anahtarlarının Türkçe adları   // sitede gösterilmeli: il verisi 2025, model 2023
  "provinces": [  // plaka 1..81 sırası
    { "plaka": 1, "il": "Adana",
      "consumption_mwh": sayı, "consumption_year": 2025, "consumption_prev_year": 2024, "consumption_mwh_prev_year": sayı,
      "consumption_by_sector_mwh": { "mesken", "kamu_ozel_hizmet_diger", "sanayi", "tarimsal_faaliyetler", "aydinlatma" },
      "population": sayı, "population_year": 2025, "per_capita_kwh": sayı,
      "capacity_mw": { "lisansli": MW, "lisanssiz": MW, "toplam": MW } | null, "capacity_year": 2025,
      "unlicensed_capacity_by_source_mw": { "biyokutle", "dogalgaz", "gunes", "hidro", "ruzgar", "linyit" } | null, "unlicensed_capacity_by_source_period": "Aralık 2025 sonu",
      "unlicensed_renewable_capacity_mw": sayı | null,
      "generation_mwh": sayı | null, "generation_licensed_mwh": sayı | null, "generation_year": 2025,
      "renewable_generation_mwh": null, "renewable_share_of_consumption": null,   // il × kaynak üretim verisi yok
      "consumption_minus_generation_mwh": sayı | null, "generation_over_consumption": sayı | null,
      "ct_year": 2025, "ct_fossil_plants": sayı,
      "ct_generation_twh_by_fuel": { "komur", "gaz", "petrol", "biyokutle" }, "ct_capacity_mw_by_fuel": { aynı anahtarlar, MW },
      "ct_emissions_mtco2e20_plants_in_province": Mt,          // ilde BULUNAN santrallerin emisyonu; santral yoksa 0
      "ct_generation_intensity_gco2e20_per_kwh": sayı | null,  // ct emisyonu / EPDK il üretimi; ilde ÜRETİLEN elektrik
      "ct_power_co2_mt_2023": Mt, "ct_power_plants_2023": sayı,   // elektrik üretimi DOĞRUDAN CO2, 2023 (modelle aynı yıl ve ölçü); tesis yoksa 0
      "ct_all_sectors_co2e20_mt_2025": Mt,                      // tüm sektörler net, CO2e20
      "ct_sectors_co2e20_mt_2025": { "agriculture", "buildings", "fluorinated-gases", "forestry-and-land-use" (negatif olabilir),
                                     "fossil-fuel-operations", "manufacturing", "mineral-extraction", "power", "transportation", "waste" },
      "fossil_generation_twh_ct_2025": TWh | null, "total_generation_twh_epdk_2025": TWh | null,
      "renewable_share_of_generation_2025_est": 0..1 | null,   // TAHMİN: 1 − CT fosil / EPDK üretim; ilde ÜRETİLEN elektrik. CT fosil > EPDK ise null + bayrak
      "flags_tr": ["metin", ...] }   // boş değilse il katmanında uyarı olarak gösterilmeli
  ]
}
```
- Tüketim faturalanan tüketimdir (kayıplar ve iç ihtiyaç hariç).
- Üretim alanları EPDK il tablolarından gelir (lisanslı + lisanssız brüt); kurulu güçten türetilmez. Kırşehir, Niğde, Aksaray ve Karaman'da `generation_mwh` null (lisanssız üretim ayrı verilmemiş).
- Kaynak kırılımı yalnız lisanssız kurulu güç için vardır; lisanslı santraller il başına yalnız toplamdır.
- `consumption_minus_generation_mwh > 0` ise il net alıcıdır (açık); bu bir göstergedir, elektrik ulusal şebekede dolaşır.
- `ct_*` alanları Climate TRACE santral tahminleridir (uydu ve model tabanlı, resmî envanter değil), CO2e 20 yıllık GWP; modelimizin doğrudan CO2 değerleriyle doğrudan kıyaslanamaz. İlin tükettiği elektriğin emisyonu değildir. Etiketler `note_tr` içinde; sitede gösterilmesi zorunlu.
- Üretici: önce `scripts/build_climatetrace.py`, sonra `scripts/build_province_energy.py`.

## Atıf (sitede gösterilmeli)
Open-Meteo (CC BY 4.0, ERA5 yeniden analiz; Copernicus), EPİAŞ verisinin Kaggle derlemesi, geoBoundaries/OpenStreetMap (CC BY-SA), Ember (CC BY 4.0), IPCC AR5 WGIII Ek III. Ayrıntı: `VERI_KAYNAKLARI.md`.
