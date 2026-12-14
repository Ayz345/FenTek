# Bir Sonraki Santral

Türkiye için temiz enerji yerleşim simülatörü

Türkiye'nin gerçek saatlik elektrik verisinden şebekenin davranışını öğrenip, bir sonraki temiz santralin nereye ve hangi türde kurulması gerektiğini harita üzerinde gösteren araç.

- **Takım:** FenTek
- **Tematik alan:** TA-1 Temiz Enerji Dönüşümü
- **Canlı site:** https://ayz345.github.io/FenTek/
- **Kod deposu:** https://github.com/Ayz345/FenTek

**Bütün sonuçlar model tahminidir, ölçüm değildir.**

## Ne yapar

- Şebekeye temiz üretim eklendiğinde hangi santralin (doğal gaz, ithal kömür, linyit, barajlı hidro) ne kadar devreden çıktığını, 2018-2023 saatlik verisinden öğrenen bir makine öğrenmesi modeliyle tahmin eder.
- 81 il için güneş ve rüzgâr santrallerinin, ayrıca nükleer santrallerin (Akkuyu, Sinop, İğneada) yılda ne kadar CO2 önleyeceğini hesaplar.
- Verilen bir kapasite ya da yatırım bütçesini, önlenen CO2'yi en çok artıracak şekilde illere dağıtır (matematiksel optimizasyon).
- Sonucu yalnız önlenen CO2 olarak değil, üretim fazlası (boşa giden üretim) ve devreden çıkan yakıtlarla birlikte gösterir.

Hesap, 2023 yılının 8.760 saatinin tamamı üzerinden ziyaretçinin tarayıcısında yapılır; sunucu tarafında hesap yoktur.

## Klasör yapısı

```
scripts/            Veri indirme, doğrulama ve model betikleri (Python)
data/raw/           Ham veri (depoya alınmaz; kaynaklar VERI_KAYNAKLARI.md'de)
data/processed/     Ara çıktılar: model_metrics.json, sanity.json, karşılaştırma tabloları
docs/               Yayınlanan site (GitHub Pages)
docs/data/          Sitenin okuduğu veri dosyaları; şema: docs/data/SCHEMA.md
docs/img/           Doğrulama grafikleri
teslim/             Sunum: sunum.pdf, sunum.html, fonts/ (yerel yazı tipleri), fentek-demo.mp4 (demo kaydı)
VERI_KAYNAKLARI.md  Her veri için bağlantı, indirme tarihi, lisans
PROMPT_BOOK.md      Prompt kayıtları ve YZ Kullanım Beyanı
```

## Yeniden üretme

Gereken: Python 3.13 ile `pandas`, `numpy`, `scikit-learn`, `requests`, `matplotlib`. Betikler `C:\Hackathon` (depo kökü) klasöründen çalıştırılır; Windows konsolunda Türkçe çıktı için `PYTHONIOENCODING=utf-8` gerekir.

Zincir baştan sona tek seferde yeniden çalıştırılarak sınanmamıştır; 7-10. adımlar teslimden önce bu sırayla çalıştırıldı.

1. Elle indirilen girdiler (`data/raw/`, kaynakları `VERI_KAYNAKLARI.md`'de):
   - Kaggle ana set → `data/raw/kaggle/full_data.csv` (2018-2023, #1)
   - Kaggle 2024 seti → `data/raw/kaggle/hourly-electricity-production-and-weather-of-turkey/productionDataset.csv` (#15, 2024 dış sınaması)
   - `province_population.csv` (TÜİK), `emission_factors_direct.csv`, `ember/`, `capex_sources.json` (maliyetler; yoksa `costs.json` üretilmez)
   - İl enerji tabloları `province_consumption.csv`, `province_capacity.csv`, `province_generation.csv`, `province_capacity_unlicensed_by_source.csv` (EPDK raporlarından okundu; okuma betikleri depoda değildir)
2. `python scripts/fetch_provinces.py`: 81 il ve merkez koordinatları (Wikidata).
3. `python scripts/fetch_openmeteo.py [il_sayısı_parti]`: 81 il merkezi, 2023 saatlik ERA5 (varsayılan parti 10 il, partiler arası bekleme var).
4. `python scripts/validate_openmeteo.py`: doğrulama ve `data/processed/openmeteo_2023_hourly.csv.gz`.
5. `python scripts/fetch_wind_grid.py points`, sonra aynı betik `screen`, `select`, `full`: il içi ERA5 rüzgâr noktaları (eleme, il başına bir nokta seçimi, tam yıl).
6. `python scripts/fetch_pvgis.py`: güneş hesabının bağımsız kıyası için PVGIS (kaldığı yerden devam eder).
7. `python scripts/experiment_hydro.py`: denenen ve kabul edilmeyen hidroloji girdisi. `build_model.py`'den önce çalışırsa sonucu `model_metrics.json`'a yazılır; isteğe bağlı.
8. `python scripts/build_model.py`: modeller, 2023 ve 2024 sınaması, `response.bin`, il profilleri, **rüzgâr kalibrasyonu (k katsayısı bu betikte, profil adımında hesaplanır)**, `provinces.json`, `costs.json`, `model_metrics.json`, `data/processed/sanity.json` ve grafikler. Yaklaşık 2 dakika.
9. `python scripts/build_sites.py` (`--offline` ile kayıtlı yanıtı kullanır): nükleer sahalar ve kömür santralleri.
10. `python scripts/build_climatetrace.py`: Climate TRACE santral tahminlerini illere toplar (girdi `data/raw/climatetrace/tur_co2e_20yr_source.csv`, elle iletildi).
11. `python scripts/build_province_energy.py`: il tüketimi, kurulu güç, üretim ve Climate TRACE katmanı → `docs/data/province_energy.json`.
12. Sunum: güncel sürüm `teslim/sunum.html` içinde grafikler satır içi duruyor. `python scripts/build_slide_charts.py` yalnız `teslim/img/` altındaki yedek PNG'leri üretir. PDF komutu `teslim/README-sunum.txt`'te.

Notlar:

- Open-Meteo'nun ücretsiz kullanımında dakikalık, saatlik ve günlük istek sınırı vardır; 3. ve 5. adımlar bu sınıra takılabilir.
- Siteyi yerelde açmak için `docs/` klasöründe basit bir sunucu yeterlidir: `python -m http.server 8765 --directory docs`.

## Yöntem ve doğrulama

Yöntemin ayrıntısı ve doğrulama tabloları sitenin yöntem bölümünde ve `docs/data/model_metrics.json` dosyasındadır. Özet:

- **Model:** her ayarlanabilir kaynak için ayrı gradient boosting modeli (`HistGradientBoostingRegressor`); girdiler kalan yük, saat, ay, haftanın günü, yıl; kalan yükte monoton artan kısıt. 2018-2022 ile eğitim, 2023'te sınama; ayrıca 2024'te dış sınama.
- **Rüzgâr profili:** gerçek 2023 ulusal rüzgâr üretimiyle saatlik korelasyon 0,88, günlük 0,91.
- **Güneş profili:** PVGIS ile 81 ilde ortalamada %7 fark, korelasyon 0,87.
- **Yük değişince doğal gazın payı:** model %62; gerçek veride iki ölçüyle %46 ve %73.

Veri kaynakları ve lisansları: `VERI_KAYNAKLARI.md`.

## Bilinen sınırlar

- Rüzgâr hızları, iller arası sıralama korunarak, ülke filo kapasite faktörüne (Ember 2023) tek katsayıyla (1,32) kalibre edilmiştir; il değerleri saha ölçümü değildir. İstanbul'un rüzgâr verimi (%51) doğrulanmamıştır.
- Güneş: hava verisinden hesaplanan verim PVGIS'e göre ortalamada %7 yüksektir; Karadeniz illerinde (Giresun, Rize, Trabzon) %20-29 yüksek tahmin edilmektedir.
- Elektrik verisindeki güneş sütunu yalnızca lisanslı santralleri içerir; lisanssız güneş kalan yükte talep gibi görünür.
- Emisyon katsayıları doğrudan (baca) CO2'dir; doğal gaz ve ithal kömür santrali verimleri varsayımdır.
- Model yılın yağış koşulunu bilmez. Yağışlı 2024'te doğal gazın payını yaklaşık 8 puan fazla vermektedir; bu tür yıllarda önlenen CO2 kabaca %5-10 fazla tahmin ediliyor olabilir.
- İletim hatları modellenmemiştir; bir ile konabilecek kapasite sınırı varsayımdır.
- Model doğal gaz dışındaki kaynaklarda zayıf sınanmaktadır (2023'te linyit ve taş kömürü için R² eksi).
- Maliyet kıyası yalnızca kurulum maliyetini içerir; işletme, yakıt, finansman ve iskonto yoktur.
- Akkuyu henüz şebekeye elektrik vermediği için nükleer bir senaryo olarak modellenmiştir.

## Yapay zekâ kullanımı

Projede Claude Code ve Antigravity kullanılmıştır. Hangi aracın hangi aşamada ne için kullanıldığı ve çıktıların nasıl doğrulandığı `PROMPT_BOOK.md` içindedir.
