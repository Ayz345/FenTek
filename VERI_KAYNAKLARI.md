# Veri Kaynakları Listesi

İndirme tarihi: tüm kaynaklar için **14.12.2026**. Ham dosyalar `data/raw/`, işlenmiş dosyalar `data/processed/` ve `docs/data/` altındadır.
Model ya da yeniden analiz verileri ölçüm değildir; aşağıda **[MODEL]** diye işaretlidir.

| # | Veri | Bağlantı | Lisans | Ne için kullanıldı | Dosya |
|---|------|----------|--------|--------------------|-------|
| 1 | Türkiye saatlik elektrik üretimi ve tüketimi 2018-2023 (EPİAŞ Şeffaflık Platformu verisinin Kaggle derlemesi: "Hourly energy data, Türkiye 2018-2023") | kaggle.com/datasets (kullanıcı elle indirdi; set adresi kayda geçmedi); asıl kaynak: https://seffaflik.epias.com.tr | **DOĞRULANAMADI** (Kaggle sayfası okunamadı); asıl veri EPİAŞ Şeffaflık Platformu | Kalan yük, kaynak bazında üretim, karbon yoğunluğu, karşı-olgu modeli | `data/raw/kaggle/full_data.csv` |
| 2 | Open-Meteo Historical Weather API, ERA5 yeniden analiz **[MODEL]**: 2023 saatlik `shortwave_radiation`, `temperature_2m`, `wind_speed_100m`, 81 il merkezi | https://archive-api.open-meteo.com/v1/archive (doküman: open-meteo.com/en/docs/historical-weather-api) | CC BY 4.0 (open-meteo.com/en/terms). ERA5: Copernicus Climate Change Service | İl bazında güneş ve rüzgâr kapasite faktörü profilleri | `data/raw/openmeteo/`, `data/processed/openmeteo_2023_hourly.csv.gz`, `docs/data/profiles.bin` |
| 3 | 81 il: ad, plaka (ISO 3166-2 TR-xx), il merkezi koordinatı | https://query.wikidata.org (SPARQL) | CC0 | Open-Meteo ve PVGIS sorgu noktaları, harita | `data/raw/provinces.csv` |
| 4 | İl sınırları, geoBoundaries gbOpen TUR ADM1 (sadeleştirilmiş) | https://www.geoboundaries.org/api/current/gbOpen/TUR/ADM1/ | CC BY-SA 2.0 (geoBoundaries metaverisi); kaynak OpenStreetMap | Harita | `data/raw/tr_provinces_adm1_simplified.geojson`, `docs/data/provinces.geojson` |
| 5 | İl nüfusları 2025, TÜİK ADNKS | https://nip.tuik.gov.tr (Cinsiyete Göre Nüfus Excel dışa aktarımı) | TÜİK Yasal Uyarı: kaynak gösterilerek izinsiz yeniden kullanılabilir | İl bilgisi, kişi başı göstergeler | `data/raw/province_population.csv` |
| 6 | Ember yıllık ve aylık elektrik verisi (küresel; Türkiye satırları ayrıca) | https://ember-energy.org/data/ → files.ember-energy.org/public-downloads/generation/outputs/ | CC BY 4.0 | Üretim karışımı ve karbon yoğunluğu karşılaştırması; lisanssız güneş açığının tespiti | `data/raw/ember/` |
| 7 | Our World in Data enerji ve CO2 veri setleri | https://github.com/owid/energy-data, https://github.com/owid/co2-data | CC BY 4.0 (üçüncü taraf kaynakların lisansı ayrıca geçerli) | Bağlam, uzun dönem eğilimler | `data/raw/owid/` |
| 8 | WRI Global Power Plant Database v1.3 (Türkiye süzüldü, kömür ayrı) | https://datasets.wri.org/dataset/globalpowerplantdatabase (zip: wri-dataportal-prod.s3.amazonaws.com/manual/global_power_plant_database_v_1_3.zip) | CC BY 4.0 | Santral konumları. EKSİK ve ESKİ: ~2019 verisi, 51 GW; rüzgâr ve güneş çok eksik; ithal kömür ve linyit ayrılmamış | `data/raw/powerplants/` |
| 9 | PVGIS 5.3 PVcalc **[MODEL]** (uydu ışınımı, SARAH3 2005-2023): 81 il, 1 kWp, yatay ve optimum eğim | https://re.jrc.ec.europa.eu/api/v5_3/PVcalc | AB JRC, ücretsiz ve açık erişim; lisans metni **DOĞRULANAMADI** | Open-Meteo güneş kapasite faktörünün doğrulanması | `data/raw/pvgis/` |
| 10 | IPCC AR5 WGIII Ek III, Tablo A.III.2 (yaşam döngüsü emisyonları, s. 1335) | https://www.ipcc.ch/site/assets/uploads/2018/02/ipcc_wg3_ar5_annex-iii.pdf | IPCC yeniden kullanım şartları DOĞRULANAMADI (sayfa erişilemedi); atıf yapıldı | Teknoloji bazında yaşam döngüsü karşılaştırması (nükleer, güneş, rüzgâr) | `data/raw/ipcc_ar5_lifecycle_emissions.csv` |
| 11 | Yakıt bazında doğrudan CO2 katsayıları (t CO2/TJ, IPCC 2006 varsayılanları) | IPCC 2006 GL Cilt 2 Bölüm 2 Tablo 2.2. IPCC PDF'ine erişilemedi (403); değerler kaynak sütununda "IPCC 2006 GL" yazan AB Tüzüğü 2018/2066 Ek VI Tablo 1'den alındı: https://www.legislation.gov.uk/eur/2018/2066/annex/VI | OGL v3 / AB yeniden kullanım kararı 2011/833 (**DOĞRULANAMADI**, yeniden kontrol edilmedi) | Karbon yoğunluğu ve önlenen CO2 | `data/raw/emission_factors_direct.csv` |
| 12 | Linyit santral verimi (EÜAŞ %33,9, özel %31,5; 0,33 alındı) | https://ember-energy.org/latest-insights/domestic-coal-dontprovideabaseload/ | CC BY 4.0 | t CO2/TJ → t CO2/MWh dönüşümü. Diğer yakıtların verimi **VARSAYIM**: ithal kömür 0,39, taş kömürü 0,35, asfaltit 0,33, gaz 0,50, fuel-oil 0,35 | `data/raw/emission_factors_direct.csv` |
| 13 | Open-Meteo ERA5 **[MODEL]**, il içi ızgara noktalarında `wind_speed_100m` (eleme: 1.300 nokta × 2 hafta; tam yıl: il başına 1 seçilmiş nokta) | https://archive-api.open-meteo.com/v1/archive | CC BY 4.0 | İl rüzgâr profilleri (merkez noktası yerine) | `data/raw/openmeteo_wind_grid/` |
| 14 | Türkiye rüzgâr filosu kapasite faktörü 2023 ≈ %32,8 (33,88 TWh / 11,81 GW yıl sonu kapasite) | Ember yıllık veri (#6) | CC BY 4.0 | Rüzgâr hızlarının tek katsayıyla (k = 1,3196) kalibrasyonu: ham CF'ye göre en iyi 15 ilin ortalama CF'si = Ember filo CF'si | `data/raw/ember/ember_yearly_turkey.csv` |
| 14b | Ember emisyon yöntemi: katsayılar yaşam döngüsü CO2e (yukarı akış metan, tedarik zinciri, imalat; tüm gazlar, 100 yıllık), net üretim başına; hidro 24, güneş 48 g/kWh vb. | Ember, *Electricity Data Methodology*, PDF s. 95 (https://files.ember-energy.org/public-downloads/ember_electricity_data_methodology.pdf), erişim 14.12.2026 | Ember verisiyle aynı (CC BY 4.0) | Bizim 460 g/kWh (doğrudan CO2) ile Ember 495 g/kWh farkının kapsam açıklaması |

## Yatırım maliyetleri (`docs/data/costs.json`; ham: `data/raw/capex_sources.json`, `capex_sources_SOURCE.txt`)

| # | Veri | Kaynak | Lisans | Değer |
|---|------|--------|--------|-------|
| 21 | Şebeke ölçekli güneş PV ve kara rüzgârı, toplam kurulu maliyet (2025 devreye giren projeler, USD 2025) | IRENA (2026), *Renewable Power Generation Costs in 2025*, https://www.irena.org/-/media/Files/IRENA/Agency/Publication/2026/Jul/IRENA_TEC_RPGC_in_2025_2026.pdf. Güneş: s. 61 (Şekil 3.1), Türkiye s. 63 (Şekil 3.2). Rüzgâr: s. 45 (Şekil 2.3), Türkiye s. 47 (Şekil 2.4) | IRENA künyesi: atıfla serbest yeniden kullanım | Güneş 667 USD/kW (5.-95. yüzdelik 383-1.211), Türkiye 1.095. Rüzgâr 976 USD/kW (632-2.208), Türkiye 1.345. Güneş kW(DC) başına. Türkiye değerleri grafik etiketinden okundu |
| 22 | Nükleer gece maliyeti (8 ülke, USD 2018) | IEA ve OECD-NEA (2020), *Projected Costs of Generating Electricity 2020*, Tablo 3.1 (s. 43) ve Tablo 3.4a (s. 49), https://www.iea.org/reports/projected-costs-of-generating-electricity-2020 | ÇELİŞKİLİ: PDF künyesi yazılı izin istiyor, IEA web sayfası CC BY 4.0 diyor | Medyan 3.370 USD/kWe (2.157-6.920) |
| 23 | Akkuyu NGS açıklanan proje bedeli | Interfax, 13.06.2024, https://interfax.com/newsroom/top-stories/103324/ (Rosatom Genel Müdürü açıklaması; TASS aynı tarih: https://tass.com/economy/1803129) | Haber; yalnızca atıf | 24-25 milyar USD "cari fiyatlarla", 4 × 1.200 MW → 5.000-5.208 USD/kW (orta değer 5.104). Denetlenmiş proje maliyeti değildir |

Ekonomik/teknik ömür: IEA ve OECD-NEA (2020) Bölüm 2.2 "Lifetimes" (basılı s. 36, PDF s. 38). Güneş PV ve kara rüzgârı 25 yıl, nükleer 60 yıl (`costs.json` → `lifetime_years`).

Kıyaslanabilirlik: para birimi yılları farklıdır (2025 / 2018 / 2024 cari) ve aynı yıla çevrilmedi. Değerler yalnızca yatırım maliyetidir; işletme, yakıt, ömür ve finansman dahil değildir.

## İl bazında enerji (`docs/data/province_energy.json`)

| # | Veri | Kaynak | Lisans | Not |
|---|------|--------|--------|-----|
| 24 | İl bazında faturalanan elektrik tüketimi 2025 ve 2024, 5 tüketici türü (MWh) | EPDK, *2025 Yılı Elektrik Piyasası Gelişim Raporu*, Excel eki "Tablo 3" (PDF Tablo 1.14), https://www.epdk.gov.tr/Detay/DownloadDocument?id=CTzWPdgnxCU= . Liste sayfası: https://www.epdk.gov.tr/Detay/Icerik/3-0-24/elektrikyillik-sektor-raporu | "Bu raporda yer alan tüm bilgi, tablo ve şekillerin her hakkı saklıdır. Kaynak gösterilmeden kullanılamaz." Atıfla kullanılır, açık lisans değildir | 81 il toplamı 288.479,96 GWh, rapor toplamıyla aynı. Kayıplar ve iç ihtiyaç hariç. Ham dosya: `data/raw/province_consumption.csv`, `province_energy_src/` |
| 25 | İl bazında kurulu güç 2025 yıl sonu (lisanslı ve lisanssız toplam, MW) ve üretim 2025 (lisanslı, lisanssız brüt) | EPDK, *2025 Yılı Elektrik Piyasası Gelişim Raporu*, Tablo 1.3, 1.6, 1.2, 1.8 (PDF'ten pdfplumber ile okundu), https://www.epdk.gov.tr/Detay/DownloadDocument?id=aetLyVmDSsI= | #24 ile aynı (atıf zorunlu) | 81 il toplamı 123.168 MW ve 354,6 TWh, rapor toplamlarıyla aynı. Kilis lisanslı tabloda yok (0 alındı). Kırşehir, Niğde, Aksaray, Karaman lisanssız üretimi ayrı verilmemiş. Ham: `data/raw/province_capacity.csv`, `province_generation.csv`, `province_capacity_SOURCE.txt` |
| 26 | İl bazında lisanssız kurulu güç, kaynak türüne göre (Aralık 2025 sonu) | EPDK, *Elektrik Piyasası Aralık 2025 Aylık Sektör Raporu*, Tablo 1.9 (.docx), https://www.epdk.gov.tr/Detay/DownloadDocument?id=LY9CJWP9+4M= | #24 ile aynı | Toplam 23.300 MW (yıllık raporda 24.033 MW; EPDK düzeltme farkı). Lisanslı santraller için il × kaynak tablosu bulunamadı. EPDK lisans veritabanı (https://lisans.epdk.gov.tr/epvys-web/faces/pages/lisans/elektrikUretim/elektrikUretimOzetSorgula.xhtml) denendi: sorgu ve dışa aktarma reCAPTCHA arkasında, otomatik alınmadı |

İl bazında elektrik kaynaklı CO2 için resmî veri bulunamadı (TÜİK sera gazı istatistikleri ulusal; Bakanlık yalnız ulusal şebeke emisyon katsayısı yayımlıyor). Hesaplanmadı.

## Ek Kaggle setleri (14.12.2026, planlama oturumu indirdi)

#16-20 için Kaggle adresi yalnız set adıyla (klasör adı = Kaggle set kısaltması) kayıtlıdır; sahip hesabı kayda geçmedi (**DOĞRULANAMADI**). Bu setler veri olarak kullanılmadı.

Lisanslar indirme çıktısından alınmıştır; MIT olan `data/raw/kaggle/dataset-metadata.json` ile doğrulandı, diğerleri doğrulanmadı. "other" ya da "unknown" lisanslı setler **yalnızca çapraz kontrol** için kullanılır, sitede ve modelde veri olarak kullanılmaz.

| # | Set | Lisans | Kullanım | Dosya |
|---|-----|--------|----------|-------|
| 15 | Hourly Electricity Production & Weather of Turkey (EPİAŞ + OpenMeteo derlemesi), 2016-2024; https://www.kaggle.com/datasets/cemdusenkalkan/hourly-electricity-production-and-weather-of-turkey | MIT | 2024 dış sınaması (model_metrics.json → test_2024). Her ~30 günde bir gün farklı değerlerle iki kez yazılmış; tekrarlarda ilk satır tutuldu | `data/raw/kaggle/hourly-electricity-production-and-weather-of-turkey/productionDataset.csv` |
| 16 | 2018-2024 years electric Turkey PTF market (saatlik PTF TL/USD/EUR) | other | Yalnızca çapraz kontrol (kullanılmadı) | `data/raw/kaggle/2018-2024-years-electric-turkey-ptf-market/` |
| 17 | Electricity load and generation in Turkey, 2016-2022/05 | unknown | Yalnızca çapraz kontrol (kullanılmadı) | `data/raw/kaggle/electricity-load-and-generation-in-turkey/` |
| 18 | Electrical Power Demand In Turkey, 2020-2022 | DbCL-1.0 | Çapraz kontrol (kullanılmadı) | `data/raw/kaggle/electrical-power-demand-in-turkey/` |
| 19 | Hourly Power Consumption of Turkey (2016-2020) | DbCL-1.0 | Çapraz kontrol (kullanılmadı) | `data/raw/kaggle/hourly-power-consumption-of-turkey-20162020/` |
| 20 | Hourly Power Production of Turkey (2013-2020) | DbCL-1.0 | Çapraz kontrol (kullanılmadı) | `data/raw/kaggle/hourly-power-production-of-turkey-20132020/` |

## Notlar
- **Güneş eksikliği:** 1 numaralı veri yalnızca lisanslı güneş santrallerini içerir. 2023'te bu veride 3,8 TWh, Ember'de 18,4 TWh güneş var. Lisanssız (çatı vb.) güneş "kalan yük" içinde talep gibi görünür.
- **Saat hizası:** EPİAŞ saatleri yerel saattir (UTC+3, 2016'dan beri yaz saati yok). Open-Meteo `timezone=Europe/Istanbul` ile alındı. Işınım "önceki saatin ortalaması" olduğundan bir saat kaydırıldı (bkz. `docs/data/profiles_meta.json`).
- **Kapasite faktörleri:** güneş il merkezi noktasında, rüzgâr il merkezi ya da il içi seçilmiş ERA5 ızgara noktasında (ham CF'si yüksek olan) hesaplandı. ERA5 engebeli arazide rüzgârı düşük verdiğinden rüzgâr hızları tek katsayıyla (k = 1,3196) Ember 2023 filo CF'sine kalibre edildi (#14); il değerleri saha ölçümü değildir.
- **Güneş doğrulaması (PVGIS):** 81 ilde bizim CF ortalaması 0,155, PVGIS yatayda 0,145 (oran 1,07; r = 0,87). Karadeniz illerinde ERA5 güneşi PVGIS'e göre %20-29 yüksek veriyor (Giresun, Rize, Trabzon). Ayrıntı: `data/processed/solar_cf_vs_pvgis.csv`.
- **Kasım 2023 farkı (doğrulanmadı):** #1 ile #15 arasında Kasım 2023'te 501 saatte gaz üretimi 100 MWh'ten fazla farklı. Nedeni araştırılmadı; gerçek zamanlı ve kesinleşmiş EPİAŞ verisi farkı olabilir. Model #1'i kullanır.
- **Ana Kaggle setinin (#1) adresi ve lisansı DOĞRULANAMADI.** Bu oturumdan Kaggle sayfası okunamadı. 2024 sınaması için kullanılan #15 MIT lisanslıdır.
- **DOĞRULANAMADI işaretli satırlar:** #1 (lisans), #9 (lisans), #10 (IPCC yeniden kullanım), #11 (AB lisansı), #16-20 (adres), #22 (IEA lisansı çelişkili).
