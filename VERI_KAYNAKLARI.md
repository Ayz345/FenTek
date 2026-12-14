# Veri Kaynakları Listesi

İndirme tarihi: tüm kaynaklar için **14.12.2026**. Ham dosyalar `data/raw/`, işlenmiş dosyalar `data/processed/` ve `docs/data/` altındadır.
Model ya da yeniden analiz verileri ölçüm değildir; aşağıda **[MODEL]** diye işaretlidir.

| # | Veri | Bağlantı | Lisans | Ne için kullanıldı | Dosya |
|---|------|----------|--------|--------------------|-------|
| 1 | Türkiye saatlik elektrik üretimi ve tüketimi 2018-2023 (EPİAŞ Şeffaflık Platformu verisinin Kaggle derlemesi: "Hourly energy data, Türkiye 2018-2023") | kaggle.com/datasets (kullanıcı elle indirdi); asıl kaynak: seffaflik.epias.com.tr | Kaggle sayfasındaki lisans ayrıca kontrol edilmeli (BELİRSİZ); asıl veri EPİAŞ | Kalan yük, kaynak bazında üretim, karbon yoğunluğu, karşı-olgu modeli | `data/raw/kaggle/full_data.csv` |
| 2 | Open-Meteo Historical Weather API, ERA5 yeniden analiz **[MODEL]**: 2023 saatlik `shortwave_radiation`, `temperature_2m`, `wind_speed_100m`, 81 il merkezi | https://archive-api.open-meteo.com/v1/archive (doküman: open-meteo.com/en/docs/historical-weather-api) | CC BY 4.0 (open-meteo.com/en/terms). ERA5: Copernicus Climate Change Service | İl bazında güneş ve rüzgâr kapasite faktörü profilleri | `data/raw/openmeteo/`, `data/processed/openmeteo_2023_hourly.csv.gz`, `docs/data/profiles.bin` |
| 3 | 81 il: ad, plaka (ISO 3166-2 TR-xx), il merkezi koordinatı | https://query.wikidata.org (SPARQL) | CC0 | Open-Meteo ve PVGIS sorgu noktaları, harita | `data/raw/provinces.csv` |
| 4 | İl sınırları, geoBoundaries gbOpen TUR ADM1 (sadeleştirilmiş) | https://www.geoboundaries.org/api/current/gbOpen/TUR/ADM1/ | CC BY-SA 2.0 (geoBoundaries metaverisi); kaynak OpenStreetMap | Harita | `data/raw/tr_provinces_adm1_simplified.geojson`, `docs/data/provinces.geojson` |
| 5 | İl nüfusları 2025, TÜİK ADNKS | https://nip.tuik.gov.tr (Cinsiyete Göre Nüfus Excel dışa aktarımı) | TÜİK Yasal Uyarı: kaynak gösterilerek izinsiz yeniden kullanılabilir | İl bilgisi, kişi başı göstergeler | `data/raw/province_population.csv` |
| 6 | Ember yıllık ve aylık elektrik verisi (küresel; Türkiye satırları ayrıca) | https://ember-energy.org/data/ → files.ember-energy.org/public-downloads/generation/outputs/ | CC BY 4.0 | Üretim karışımı ve karbon yoğunluğu karşılaştırması; lisanssız güneş açığının tespiti | `data/raw/ember/` |
| 7 | Our World in Data enerji ve CO2 veri setleri | https://github.com/owid/energy-data, https://github.com/owid/co2-data | CC BY 4.0 (üçüncü taraf kaynakların lisansı ayrıca geçerli) | Bağlam, uzun dönem eğilimler | `data/raw/owid/` |
| 8 | WRI Global Power Plant Database v1.3 (Türkiye süzüldü, kömür ayrı) | https://datasets.wri.org/dataset/globalpowerplantdatabase (zip: wri-dataportal-prod.s3.amazonaws.com/manual/global_power_plant_database_v_1_3.zip) | CC BY 4.0 | Santral konumları. EKSİK ve ESKİ: ~2019 verisi, 51 GW; rüzgâr ve güneş çok eksik; ithal kömür ve linyit ayrılmamış | `data/raw/powerplants/` |
| 9 | PVGIS 5.3 PVcalc **[MODEL]** (uydu ışınımı, SARAH3 2005-2023): 81 il, 1 kWp, yatay ve optimum eğim | https://re.jrc.ec.europa.eu/api/v5_3/PVcalc | AB JRC, ücretsiz ve açık erişim; lisans metni ayrıca doğrulanmadı | Open-Meteo güneş kapasite faktörünün doğrulanması | `data/raw/pvgis/` |
| 10 | IPCC AR5 WGIII Ek III, Tablo A.III.2 (yaşam döngüsü emisyonları, s. 1335) | https://www.ipcc.ch/site/assets/uploads/2018/02/ipcc_wg3_ar5_annex-iii.pdf | IPCC yeniden kullanım şartları DOĞRULANAMADI (sayfa erişilemedi); atıf yapıldı | Teknoloji bazında yaşam döngüsü karşılaştırması (nükleer, güneş, rüzgâr) | `data/raw/ipcc_ar5_lifecycle_emissions.csv` |
| 11 | Yakıt bazında doğrudan CO2 katsayıları | IPCC 2006 Ulusal Envanter Kılavuzu Cilt 2 Bölüm 2 Tablo 2.2 (+ verim kaynağı) | Bkz. `data/raw/emission_factors_direct_SOURCE.txt` | Karbon yoğunluğu ve önlenen CO2 | `data/raw/emission_factors_direct.csv` |

## Notlar
- **Güneş eksikliği:** 1 numaralı veri yalnızca lisanslı güneş santrallerini içerir. 2023'te bu veride 3,8 TWh, Ember'de 18,4 TWh güneş var. Lisanssız (çatı vb.) güneş "kalan yük" içinde talep gibi görünür.
- **Saat hizası:** EPİAŞ saatleri yerel saattir (UTC+3, 2016'dan beri yaz saati yok). Open-Meteo `timezone=Europe/Istanbul` ile alındı. Işınım "önceki saatin ortalaması" olduğundan bir saat kaydırıldı (bkz. `docs/data/profiles_meta.json`).
- **Kapasite faktörleri** il merkezi noktası için hesaplandı. Rüzgârda en iyi sahaları temsil etmez.
