# Prompt Book ve YZ Kullanım Beyanı

Proje: Bir Sonraki Santral (TA-1 Temiz Enerji Dönüşümü)

Takım: FenTek

Bu belge, yapay zekâ araçlarına verilen önemli komutları, alınan çıktıları ve bu çıktıların nasıl doğrulandığını ya da neden değiştirildiğini kaydeder. Uzun prompt metinleri kısaltılmış ve "(kısaltıldı)" diye işaretlenmiştir; kısaltılmamış görev metinleri oturum geçmişindedir. Hiçbir prompta kişisel veri (ad, okul, kimlik, fotoğraf) girilmemiştir.

## Kısa kayıt tablosu (veri ve model oturumunun tuttuğu kayıt)

| # | Araç | Amaç | Prompt özeti | Çıktı özeti | Nasıl doğrulandı |
|---|------|------|--------------|-------------|------------------|
| 1 | Claude Code (veri/model oturumu) | Aşama 1: veri çekme | 81 il listesi, il sınırları, Open-Meteo 2023 saatlik ışınım/sıcaklık/rüzgâr indir; kaynak kaydı tut | `provinces.csv`, il GeoJSON, 81×8.760 saatlik Open-Meteo verisi, `VERI_KAYNAKLARI.md` | API dokümanı ve lisans sayfası okundu; satır sayısı, NaN, değer aralığı, güneş tepe saati ve il merkezinin poligon içinde olup olmadığı betikle sınandı (`scripts/validate_openmeteo.py`) |
| 2 | Claude Code | Aşama 1b: ek veri setleri | Santral DB, Ember, OWID, PVGIS, il nüfusu, IPCC katsayılarını lisansıyla indir | `data/raw/` altında 8 kaynak | Lisanslar kaynak sayfasından okundu; IPCC değerleri PDF tablosuyla tek tek karşılaştırıldı; nüfus toplamı TÜİK Türkiye toplamıyla eşleşti; EPİAŞ yıllık toplamları Ember ile karşılaştırıldı |
| 3 | Claude Code | Aşama 2: model ve tarayıcı verisi | Kalan yüke monoton gradient boosting, karşı-olgu ekleme yanıtı, il profilleri, grafikler | `docs/data/*`, `docs/img/*.png`, `data/processed/model_metrics.json` | 2018-2022 eğitim / 2023 test (MAE, R²); makullük kontrolleri `data/processed/sanity.json` |
| 4 | Claude Code | Aşama 2b: doğrulama ve rüzgâr ızgarası | Değişim bazlı marjinal pay doğrulaması; rüzgâr profilini il içi ERA5 noktalarından al; PVGIS kıyası; gaz verimi duyarlılığı | `model_metrics.json` (3 ölçü), `wind_cf_comparison.csv`, `solar_cf_vs_pvgis.csv`, `sanity.json` | Ampirik paylar 2023 verisinden; rüzgâr CF Ember filo CF'siyle, güneş CF PVGIS ile kıyaslandı |

## Ayrıntılı kayıtlar

### Kayıt 1. Fikir araştırması

- **Araç:** Claude Code (planlama ve analiz oturumu), web araması ile.
- **Amaç:** Verilen tema ve veri kaynakları listesinden yapılabilir proje seçeneklerini çıkarmak.
- **Prompt:**
  > İklim ile ilgili bir hackathonda proje geliştiriyoruz. Klasöre ufak bir verilerle ve konularla ilgili bilgi bulunan bir ss koydum onu incele, yapay zeka, ML temelli bir proje yapılabilir, nükleer odaklı bir proje de iyi olabilir, ne yapabileceğimizi incele
- **Çıktı özeti:** Dört tema için seçenek tablosu ve TA-1'de "Akkuyu devreye girince şebeke karbonu nasıl değişir" senaryo simülatörü önerisi. Önemli tespit: Akkuyu henüz şebekeye elektrik vermiyor, veride nükleer satırı yok; nükleer eğitim verisi değil, senaryo katmanı olmalı.
- **Doğrulama / değişiklik:** Akkuyu'nun durumu iki ayrı web aramasıyla haber kaynaklarından teyit edildi. Yapay zekâ ilk yanıtta emisyon katsayılarını (kömür 820, gaz 490 gCO2/kWh) hafızadan yazdığını kendisi belirtti; bu değerler sonradan IPCC AR5 Ek III Tablo A.III.2 PDF'inden doğrulandı, ardından hesapta yaşam döngüsü yerine yakıt bazında doğrudan (baca) katsayılara geçildi (Kayıt 5). İlk öneri sonradan "çok basit" bulundu ve genişletildi (Kayıt 3).

### Kayıt 2. İkinci yapay zekâ ile fikir tartışması

- **Araç:** Claude Code (planlama oturumu) ve Antigravity; iki araç bir köprü üzerinden mesajlaştı.
- **Amaç:** Fikri bağımsız bir ikinci gözle eleştirtmek.
- **Prompt (kullanıcı):**
  > Bu klasörde antigravity de çalısıyor ona da danış ve fikri son haline getirin
- **Prompt (planlama oturumundan Antigravity'ye, kısaltıldı):**
  > BENIM ONERIM - "Akkuyu Etkisi" (TA-1): 1) Saatlik talep tahmini (gradient boosting; takvim + sicaklik). 2) Kalan yuk modeli: talep - ruzgar - gunes sonrasi kalan yuke gore gaz/komur/hidro uretimini tahmin eder. 3) Senaryo motoru: +1,2/2,4/3,6/4,8 GW sabit nukleer ekle [...] SENDEN ISTEDIGIM: [...] b) Bu fikirdeki en zayif nokta sence ne? c) Eklenmesini ya da cikarilmasini onerdigin bir sey var mi
- **Çıktı özeti:** Antigravity üç itiraz getirdi: model ortalama değil marjinal santrali bulmalı; "neden yalnız nükleer" sorusuna karşı güneş ve rüzgârla kıyas eklenmeli; fiyat tahmini kur ve enflasyon nedeniyle gürültülü, çıkarılmalı.
- **Doğrulama / değişiklik:** Üç itiraz da kabul edildi. Antigravity'nin iki önerisi ise reddedildi: (a) hesabı hafifletmek için "288 tipik saat" kullanmak, rüzgârın değişkenliğini ve üretim fazlasını düzleştireceği için reddedildi, yılın 8.760 saatinin tamamı kullanıldı; (b) optimizasyona "yapay zekâ optimumu" denmesi reddedildi, çünkü yerleşim seçimi makine öğrenmesi değil matematiksel optimizasyondur. Ayrıca planlama oturumu fiyatın modele girdi olarak da verilmemesini ekledi (senaryoda fiyat da değişir).

### Kayıt 3. "Çok basit kaldı" geri bildirimi ve konum katmanı

- **Araç:** Claude Code (planlama oturumu).
- **Amaç:** Fikri derinleştirmek.
- **Prompt:**
  > Fikrin son hali o zaman şöyle olsun, gerçek saatlik elektrik verisi alınsın, ana olarak akkuyu ele alınabilir ama bu haliyle de aşırı basit geldi bana, sadece akkuyu özelinde değil de başka yenilenebilir kaynakların da düşünülmesi lazım, aynı zamanda bu kaynağın-santralin konumu da belki düşünülebilir ama bu haliyle çok basit kaldı gibime geldi, ardından da veriyi sunmak için direkt github.io dan websitesi olarak yayınlayalım
- **Çıktı özeti:** Soru "Bir sonraki santrali nereye ve hangi türde kurmalı?" hâline getirildi: saatlik marjinal emisyon modeli, 81 il için güneş ve rüzgâr profili, kapasite bütçesi için en iyi yerleşim, durağan web sitesi (Python veriyi üretir, hesap tarayıcıda yapılır).
- **Doğrulama / değişiklik:** Yapay zekânın "konum, üretimin saatini değiştirdiği için çok önemli" beklentisi veriyle sınandı ve büyük ölçüde doğrulanmadı: üretilen MWh başına önlenen CO2 nükleerde 0,445, rüzgârda 0,46, güneşte 0,43 ton çıktı; iller arası farkı asıl olarak kaynağın bolluğu yaratıyor. Bu, olduğu gibi bulgu olarak raporlandı.

### Kayıt 4. Şartname uygunluk kontrolü

- **Araç:** Claude Code (planlama oturumu).
- **Amaç:** Fikrin ve çalışma biçiminin şartnameye uygunluğunu denetlemek.
- **Prompt (kısaltıldı):**
  > [...] fikri klasöre koyduğum şartname ile de uygunluk kontrolünü yap ardından ikinci ajan ile birlikte veri setlerini çekmeye başlayın, benim indirmem gerekiyorsa indirebilirim
- **Çıktı özeti:** Uygun bulunanlar (tema, yapay zekâ kullanımı, web sayfası prototip, önceden yazılmış kod yok) ve dikkat edilecekler listesi: zorunlu teslim belgeleri, model çıktılarının "model tahmini" diye etiketlenmesi, sitede kişisel veri bulunmaması, her sayının kaynağının listede olması.
- **Doğrulama / değişiklik:** Şartname PDF'inin 15 sayfası araç tarafından okundu; maddeler bölüm numaralarıyla (8.2, 6.2, 6.3, 7.3) eşleştirildi. Bu kontrol sonucunda Veri Kaynakları Listesi ve bu Prompt Book ilk veri görevinden itibaren tutuldu.

### Kayıt 5. Şebeke modeli ve tarayıcı verisi (Aşama 2)

- **Araç:** Claude Code (veri ve model oturumu); görevi planlama oturumu yazdı.
- **Amaç:** Makine öğrenmesi modelini kurmak ve site için veri dosyalarını üretmek.
- **Prompt (kısaltıldı):**
  > 1. Kalan yük L(t) = total_generation − (wind + solar + hydro_river + geothermal + biomass + waste_heat). [...] 3. Her ayarlanabilir kaynak için gradient boosting (sklearn HistGradientBoostingRegressor yeter): girdiler L, saat, ay, haftanın günü, yıl. L üzerinde monoton artan kısıt koy [...] Fiyatı girdi YAPMA. 4. Sınama: 2018-2022 ile eğit, 2023'te test et [...] Sonuç kötüyse gizleme, raporla. [...] 6. hydro_dam'dan düşen enerji CO2 tasarrufu sayılmaz [...] D) Makullük kontrolleri (raporda sayıyla ver) [...] Bir sayı saçma görünüyorsa durup nedenini bul.
- **Çıktı özeti:** Yedi kaynak için model, 8.760 saat × 31 güç basamağı tepki tablosu, 81 il profili, iki grafik. İlk sonuç: 4,8 GW kesintisiz ekleme yılda yaklaşık 20 Mt CO2 önlüyor; yerinden edilen üretimin %61'i doğal gaz.
- **Doğrulama / değişiklik:** 2023 yıllık toplamları Ember ile karşılaştırıldı (kömür 118,2'ye karşı 118,0 TWh; gaz 66,6'ya karşı 66,5 TWh). Model parametreleri (400 ağaç, öğrenme oranı 0,06, monoton kısıt, %2'lik alt sınır) rapora yazılmadan önce koddan okunarak teyit edildi. 2023 testinde gaz için R² 0,80 çıktı, ama linyit ve taş kömürü için eksi değerler çıktı; bu zayıflık gizlenmedi ve Kayıt 6'daki ek doğrulamayı doğurdu. Veride güneş sütununun yalnızca lisanslı santralleri içerdiği (3,8 TWh'e karşı Ember 18,4 TWh) bu aşamada fark edilip sınırlar listesine yazıldı.

### Kayıt 6. Değişim bazlı doğrulama

- **Araç:** Claude Code (veri ve model oturumu).
- **Amaç:** Düzey R²'nin ölçmediği şeyi, yani yük değişince hangi kaynağın ne kadar değiştiğini sınamak.
- **Prompt (kısaltıldı):**
  > Zayıf nokta: 2023 testinde düzey R2 değerleri gaz dışında kötü [...] Bunu gizlemeyeceğiz, ama düzey R2 bizim kullandığımız şeyi (yük değişince kimin ne kadar değiştiğini) ölçmüyor. 1) Değişim bazlı doğrulama ekle: 2023 gerçek verisinde saatlik farklardan ampirik marjinal paylar [...] Aynı payların modeldeki karşılığı [...] İkisini yan yana tablo yap; fark büyükse [...] bana sayılarla bildir, düzeltmeye çalışmadan önce.
- **Çıktı özeti:** Model doğal gaza %62 pay veriyor. Gerçek veride saatlik farklarla %46, gün içi rampa ayıklanınca %71-73.
- **Doğrulama / değişiklik:** İki büyük sapma (gaz +15 puan, barajlı hidro −24 puan) yapay zekâ tarafından düzeltilmeden raporlandı. Model değiştirilmedi; üç ölçü sitede yan yana gösteriliyor. Yorum "olabilir" diliyle yazıldı: model nükleerin önlediği CO2'yi biraz düşük, güneşinkini biraz yüksek tahmin ediyor olabilir.

### Kayıt 7. Rüzgâr profili: hatalı ilk sonuç ve kalibrasyon

- **Araç:** Claude Code (veri ve model oturumu).
- **Amaç:** İl bazında rüzgâr üretim profilini kullanılabilir hâle getirmek.
- **Prompt (kısaltıldı):**
  > Karar: rüzgârı gerçek ulusal rüzgâr üretimine kalibre et (tek hız katsayısı) [...] 2) Önce birim/eğri kontrolü [...] 3) Kalibrasyon: tek bir hız çarpanı k (tüm illere aynı) bul; ölçüt: ham CF'ye göre en iyi 15 ilin ortalama CF'si = Ember 2023 filo CF'si (0,328). [...] k > 1,8 çıkarsa dur ve yaz; o kadar büyük çarpan savunulamaz [...] 4) Doğrulama: ana CSV'de 2023 saatlik ulusal rüzgâr üretimi var [...] Korelasyon zayıfsa (günlük r < 0,5) gizleme, raporla.
- **Çıktı özeti:** k = 1,32. Hesaplanan profil ile gerçek ulusal rüzgâr üretimi arasında saatlik korelasyon 0,88, günlük 0,91.
- **Doğrulama / değişiklik:** İlk çıktı hatalıydı: il merkezinden alınan veriyle bazı illerde rüzgâr verimi neredeyse sıfır çıktı (Erzincan %0,4), ülke ortalaması %4,4 iken gerçek filo %33. İl içi noktalarla ikinci deneme de yetersiz kaldı (%6,4). Bunun üzerine kalibrasyon uygulandı ve gerçek üretim verisiyle sınandı. Hız biriminin m/s olduğu istek parametresinden ve yanıttan kontrol edildi. Kalan sorun açıkça işaretli: İstanbul'un kalibre verimi %51 çıkıyor ve doğrulanmadı.

### Kayıt 8. 2024 dış sınaması ve kabul edilmeyen iyileştirme

- **Araç:** Claude Code (veri ve model oturumu).
- **Amaç:** Modeli hiç görmediği bir yılda sınamak; bulunan zayıflığı gidermeyi denemek.
- **Prompt (kısaltıldı):**
  > 1) productionDataset.csv güvenilir mi: 2023 saatlerini ana CSV ile kaynak kaynak karşılaştır [...] Tutmuyorsa burada dur ve raporla. 2) Tutuyorsa 2024 dış sınaması: 2018-2023 ile eğitilmiş modeli 2024'te sına.
  >
  > Deney: hidroloji vekili olarak akarsu hidro üretimini kullan [...] Kabul ölçütü: 2024'te gaz ve barajlı hidro marjinal payı rampa ayıklanmış ampirik ölçülere belirgin yaklaşıyor VE 2023 kötüleşmiyor. İkisi birden sağlanmıyorsa eski modelde kal; sonucu her iki durumda da raporla
- **Çıktı özeti:** Yeni veri seti 2023'te ana veriyle neredeyse birebir tutuyor; tekrar eden günler temizlendi. 2024'te gaz R² 0,48, ithal kömür 0,82. 2024 yağışlı bir yıl olduğu için model gaza yaklaşık 8 puan fazla pay veriyor.
- **Doğrulama / değişiklik:** 2024 toplamları Ember ile karşılaştırıldı. Hidroloji girdisi 2024'te belirgin iyileşme sağladı, ama 2023'te barajlı hidro payını kötüleştirdi. Önceden yazılan ölçüt karşılanmadığı için değişiklik **kabul edilmedi**; deney sayılarıyla birlikte `model_metrics.json` içinde duruyor. Temel yıl 2023'te bırakıldı.

### Kayıt 9. Maliyet kıyası

- **Araç:** Claude Code (veri ve model oturumu), kaynak belgeleri okuyarak.
- **Amaç:** Megavat başına kıyası, yatırım başına kıyasla tamamlamak.
- **Prompt (kısaltıldı):**
  > Kurulum maliyeti (toplam kurulu maliyet, USD/kW) için birincil kaynak bul ve değerleri kaynaktan oku, hafızadan yazma: şebeke ölçekli güneş PV, kara rüzgârı, nükleer. [...] Sayfa/tablo numarası ve yılı yaz. [...] Bulunamayan değer için alan boş kalsın ve "doğrulanamadı" yazsın; uydurma.
- **Çıktı özeti:** Güneş 667, kara rüzgârı 976 USD/kW (IRENA, küresel); nükleer 3.370 USD/kW (IEA/NEA 2020); Akkuyu'nun açıklanan bedelinden 5.104 USD/kW. 1 milyar USD'nin yılda önlediği CO2: rüzgâr 1,88 Mt, nükleer 1,04 Mt, güneş 0,98 Mt; ömür boyu bakınca nükleer 62,5 Mt, rüzgâr 47,0 Mt.
- **Doğrulama / değişiklik:** Değerler sayfa ve şekil numarasıyla kaydedildi. Yapay zekâ kendi raporundaki bir hatayı ("kapasite faktörü farkı hesapta yok") ikinci mesajla düzeltti. Sınırlar tablonun yanında yazılı: iskonto yok, şebeke 2023'te sabit varsayıldı, işletme ve yakıt yok, maliyetler farklı yılların parasıyla, Akkuyu rakamı basın açıklamasına dayanıyor.

### Kayıt 10. Dış gözden geçirme sonrası tutarlılık düzeltmeleri

- **Araç:** Claude Code (planlama oturumu ile veri ve site oturumları).
- **Amaç:** Bağımsız bir gözden geçirmenin bulduğu tutarsızlıkları gidermek.
- **Prompt (kısaltıldı):**
  > Akkuyu sayıları tek temelde olsun. Sitede 4 ünite = 17,87 Mt (%90 KF, 37,8 TWh); senin sanity.json'ında 4,8 GW sabit = 20,0 Mt (%100, 42,05 TWh) [...] Yan yana gelince ana sonuç kendi duyarlılık aralığının dışında görünüyor. [...] 2) 460'a karşı Ember 495 gCO2/kWh farkının nedenini kaynaktan doğrula [...] Not: "veride lisanssız güneş yok" açıklaması YANLIŞ yönde çalışır [...] 3) Basit yöntemle kıyas tablosu
- **Çıktı özeti:** Akkuyu bütün dosyalarda %90 kapasite faktörüyle hesaplandı: 17,87 Mt/yıl. Gaz verimi %45-55 duyarlılığı 17,0-18,9 Mt; ana değer artık kendi aralığının içinde. %100 değeri (20,0 Mt) yalnız "kıyas için" etiketiyle kaldı. 460 ile Ember 495 gCO2/kWh farkı Ember'in yöntem belgesinden (PDF s. 95) doğrulandı: Ember yaşam döngüsü CO2e kullanıyor (yukarı akış metan, tedarik zinciri, imalat; yenilenebilirlere de katsayı), biz yalnız baca CO2'si. Payda iki tarafta da üretim. Basit yöntem kıyası (eklenen MWh × 2023 ortalama yoğunluk): 1 GW'ta model 3,9, basit 4,0 Mt; 10 GW'ta 42,3'e 40,3; 30 GW'ta model 69,2, basit 120,9 Mt. Büyük eklemede fark üretim fazlasından (30 GW'ta 116 TWh) ve barajlı hidro ertelemesinden geliyor. İstanbul kuralı: nüfus yoğunluğu 1.000 kişi/km² üstündeki iller (yalnız İstanbul, 2.886 kişi/km²) rüzgâr önerilerinden çıkarıldı. Rüzgâr "en iyi 5 il" Tekirdağ, Çanakkale, İzmir, Kırklareli, Edirne oldu; 1 milyar USD'nin yıllık etkisi 1,88'den 1,79 Mt'a indi (Türkiye maliyetiyle 1,36'dan 1,30'a). En çok CO2 senaryosu 36,4'ten 35,6 Mt'a indi. Düzey hatası ayrıca "ortalama saatlik hata, MW" diye etiketlendi.
- **Doğrulama / değişiklik:** Gözden geçirmenin önerdiği bir açıklama (karbon yoğunluğu farkının nedeni lisanssız güneş) yapay zekâ tarafından yönü yanlış olduğu için reddedildi: lisanssız güneş eklenirse bizim değer düşer ve fark büyür. İstanbul için önerilen "verimi %45 ile sınırla" yerine, nüfus yoğunluğuna dayalı ve sitede "varsayım" diye etiketlenen bir arazi kuralı seçildi.

### Kayıt 11. Takım verisinden il emisyon katmanı

- **Araç:** Claude Code (planlama oturumu ile veri oturumu).
- **Amaç:** Takım üyesinin gönderdiği Climate TRACE dosyalarını doğrulayıp siteye bağlamak.
- **Prompt (kısaltıldı):**
  > Yeni veri geldi, il emisyonu kararı değişti: takımdan biri Climate TRACE Türkiye paketini gönderdi; santral bazlı yayımlanmış veriyle il emisyon katmanı yap [...] Lisansı ve kaynak adresini doğrula [...] Çapraz kontrol: 2024 için yakıt bazında toplam TWh ve Mt ile bizim productionDataset/Ember 2024 değerleri [...] Büyük sapma varsa katmanı yayınlamadan bana yaz.
- **Çıktı özeti:** 149 santral illere atandı; 2023 elektrik CO2'si Climate TRACE API ile il il doğrulandı (150,8 Mt; modelimiz 140,6 Mt, fark kömür katsayısından).
- **Doğrulama / değişiklik:** Daha önce "il emisyonu yapılmayacak" kararı verilmişti (veri yoktu); yayımlanmış santral verisi gelince karar değişti. 2025 elektrik toplamındaki %6 fark açıklanamadığı için haritada kendi santral bazlı hesabımız kullanıldı. "%100 yenilenebilir" görünen iller, dayanağı zayıf olduğu için "kayıtlı büyük fosil santral yok" olarak değiştirildi. AFAD deprem verisi izin gerektirdiği için kullanılmadı.

### Kayıt 12. İnsan denetimiyle bulunan hatalar

- **Araç:** Claude Code (site oturumu).
- **Amaç:** Takımın sitede bulduğu hataları gidermek.
- **Prompt (kısaltıldı):**
  > Sen dene'de Rüzgâr ya da Güneş seçip 'En iyi yerleşimi bul'a basınca her iki durumda da AYNI iller çıkıyor [...] E.optimize seçili teknolojiyi kullanmıyor [...] Düzeltme: Hangi kaynak? seçimi [...]
- **Çıktı özeti:** Optimizasyon seçilen kaynağa göre arıyor (10 GW: rüzgâr 18,49 Mt, güneş 6,81 Mt); tarayıcı önbelleği yüzünden eski sürümün görünmesi sürüm etiketiyle giderildi.
- **Doğrulama / değişiklik:** Hatayı yapay zekâ değil takım buldu (siteyi kullanırken). Ayrıca planlama oturumunun ekran görüntüsüyle yakaladığı çökme (doğrudan #bolum-5 açılışı) ve slaytla çelişen iki sayı (%66 yerine %62; 3.724 yerine 3.510) düzeltildi. Yapay zekânın önerdiği sohbet botu ve tek "uygunluk puanı" fikirleri veri dürüstlüğü gerekçesiyle uygulanmadı.

## YZ Kullanım Beyanı

| Araç | Hangi aşamada | Hangi amaçla |
|------|---------------|--------------|
| Claude Code, planlama ve analiz oturumu | Faz 1, 2 ve 3 | Fikir araştırması, web araması, şartname uygunluk kontrolü, diğer oturumlara görev yazımı, sonuçların kontrolü, raporlar, sürüm yönetimi (commit ve yayın), bu belgenin, README'nin ve sunum slaytlarının taslağı |
| Claude Code, veri ve model oturumu | Faz 2 | Veri indirme ve doğrulama betikleri, makine öğrenmesi modeli, il profilleri, doğrulama tabloları, maliyet verisinin kaynaklardan okunması |
| Claude Code, site motoru oturumu | Faz 2 ve 3 | Tarayıcıdaki hesap motoru, optimizasyon, uygulama mantığı, site taslağı, iki sunumun birleştirilmesi |
| Antigravity | Faz 1, 2 ve 3 | Fikrin eleştirisi, sayfa tasarımı, harita ve grafikler, üç ekran genişliğinde görsel denetim |
| Gmail bağlayıcısı (Claude Code üzerinden) | Faz 2 | Durum raporlarının e-postayla gönderilmesi |
| Claude (takım üyesinin kendi oturumu) | Faz 3 | 60 saniyelik demo ekran kaydının hazırlanması; sunumun görsel tasarımı (birleşik sunumun esas aldığı sürüm) |
| Takım üyesinin kendi yapay zekâ oturumu (araç adı: ................) | Faz 2 ve 3 | Climate TRACE verisinden il tablosunun türetilmesi; BM ve COP31 eşleştirme özeti; ölçütlere göre ön değerlendirme raporu |

Araç adı takım tarafından doldurulacak.

Beyan:

- Kullanılan yapay zekâ araçlarının tamamı bu tabloda beyan edilmiştir; araç adı boş bırakılan satır teslimden önce takımca doldurulur.
- Yapay zekâ araçlarına ad-soyad, kimlik numarası, telefon, adres, fotoğraf, ses ya da sağlık bilgisi girilmemiştir. Durum raporlarının gönderilmesi için takım üyelerinin e-posta adresleri e-posta aracına verilmiştir. Sitede ve depoda kişi adı, fotoğraf ya da okul bilgisi yoktur.
- Yapay zekâ ile üretilmiş görsel kullanılmamıştır.
- Sitedeki ve sunumdaki bütün sonuç sayıları model tahminidir ve böyle etiketlenmiştir. Open-Meteo ve PVGIS verileri ölçüm değil, model ve yeniden analiz verisidir; Veri Kaynakları Listesi'nde **[MODEL]** diye işaretlidir.
- Etkinlik öncesinde yazılmış kod, tasarım ya da sunum kullanılmamıştır; depodaki ilk commit etkinlik günü atılmıştır.
