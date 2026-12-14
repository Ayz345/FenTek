# Prompt Book

| # | Araç | Amaç | Prompt özeti | Çıktı özeti | Nasıl doğrulandı |
|---|------|------|--------------|-------------|------------------|
| 1 | Claude Code (veri/model oturumu) | Aşama 1: veri çekme | 81 il listesi, il sınırları, Open-Meteo 2023 saatlik ışınım/sıcaklık/rüzgâr indir; kaynak kaydı tut | `provinces.csv`, il GeoJSON, 81×8.760 saatlik Open-Meteo verisi, `VERI_KAYNAKLARI.md` | API dokümanı ve lisans sayfası okundu; satır sayısı, NaN, değer aralığı, güneş tepe saati ve il merkezinin poligon içinde olup olmadığı betikle sınandı (`scripts/validate_openmeteo.py`) |
| 2 | Claude Code | Aşama 1b: ek veri setleri | Santral DB, Ember, OWID, PVGIS, il nüfusu, IPCC katsayılarını lisansıyla indir | `data/raw/` altında 8 kaynak | Lisanslar kaynak sayfasından okundu; IPCC değerleri PDF tablosuyla tek tek karşılaştırıldı; nüfus toplamı TÜİK Türkiye toplamıyla eşleşti; EPİAŞ yıllık toplamları Ember ile karşılaştırıldı |
| 3 | Claude Code | Aşama 2: model ve tarayıcı verisi | Kalan yüke monoton gradient boosting, karşı-olgu ekleme yanıtı, il profilleri, grafikler | `docs/data/*`, `docs/img/*.png`, `data/processed/model_metrics.json` | 2018-2022 eğitim / 2023 test (MAE, R²); makullük kontrolleri `data/processed/sanity.json` |
