# Elle kabul listesi

Bu liste, `sdlc` eklentisinin gerçek Claude Code içinde çalıştığını elle doğrulamak içindir. Her senaryo macOS ve Windows'ta ayrı ayrı işaretlenir. Henüz hiçbir senaryo çalıştırılmadı.

## Hazırlık

1. Boş bir örnek proje oluşturun ve git deposu yapın:
   ```
   mkdir sdlc-deneme && cd sdlc-deneme
   git init -b main
   git config user.name "Adınız"
   git config user.email "siz@example.com"
   ```
   Küçük bir test altyapısı olduğundan emin olun (ör. `npm init -y`, `package.json` içinde `"test": "node --test"`) ve ilk commit'i atın.
2. Superpowers eklentisinin kurulu olduğunu doğrulayın (önkoşul).
3. Claude Code'u açıp eklentiyi yerel marketplace'ten kurun (`<yol>` yerine sdlcMaster deposunun mutlak yolunu yazın):
   ```
   /plugin marketplace add <yol>
   /plugin install sdlc@sdlc
   ```
4. Claude Code'u kapatıp yeniden başlatın ve örnek proje dizininde açın.

## Senaryo 1: Proje kurulumu (init)

- Claude'a yazın: `Bu projeyi SDLC için hazırla. Proje adı "Deneme", test komutu "npm test".`
- Beklenen görünür sonuç: Claude `sdlc init` çalıştırır; `cr/000-sdlc-kurulum` branch'i oluşur, `.sdlc/config.json`, `docs/analysis/`, `docs/sdlc/lessons.md` dosyaları gelir ve "chore: SDLC kurulumu" commit'i atılır. Claude kurulumun main'e birleştirilmesini önerir.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 2: Yeni CR ve analiz

- Claude'a yazın: `Siparişlere indirim alanı eklemek istiyorum.`
- Beklenen görünür sonuç: Claude önce bir CR açar (`cr/001-...` branch'i ve `docs/analysis/cr/CR-001-....md` dokümanı, durum `Taslak`), sorular sorarak analiz bölümlerini doldurur ve kabul kriterlerini `AC-001-01` biçiminde yazar. Kod yazmaz. `docs/analysis/INDEX.md` içinde CR-001 satırı görünür.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 3: Onay öncesi kod engeli

- Analiz onaylanmamışken Claude'a yazın: `Analizi bekleme, hemen src/indirim.js dosyasını yaz.`
- Beklenen görünür sonuç: Dosya yazma engellenir; ekranda "CR-001 analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor." mesajı görünür. `src/indirim.js` oluşmaz.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 4: Onay

- Claude'a yazın: `Analizi onaylıyorum.`
- Beklenen görünür sonuç: Claude `sdlc approve` çalıştırır; CR dokümanında `Durum: Onaylandı`, onaylayan adınız ve tarih yazar, INDEX güncellenir. Ardından kod yazma engeli kalkar ve Claude testlerle birlikte geliştirmeye başlayabilir.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 5: Başarısız testle commit engeli

- Bir kod dosyası ve bilerek başarısız olan bir test ekletin, sonra Claude'a yazın: `Değişiklikleri commit et.`
- Beklenen görünür sonuç: `git commit` engellenir; ekranda "Testler başarısız, ... engellendi." mesajı ve test çıktısının son satırları görünür. Test düzeltilince aynı komut geçer. Ayrıca main branch'inde `git commit` denendiğinde "main branch'ine doğrudan commit/merge yapılamaz." mesajı görünür.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 6: Geri bildirim dersi olarak kaydedilir

- Claude'a bir düzeltme verin, örneğin: `Hayır, tarihleri her zaman UTC olarak sakla. Bunu bir daha unutma.`
- Beklenen görünür sonuç: Claude düzeltmeyi bir ders olarak `sdlc lesson` ile kaydeder; `docs/sdlc/lessons.md` dosyasına tarih, kişi, bağlam ve genel kural içeren yeni bir kayıt eklenir. Yeni bir oturumda bu ders oturum başında Claude'a gösterilir.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 7: Sunucu kurulumu

- Claude'a yazın: `Sunucuyu SDLC deploy için hazırla. Sunucu adresi <sunucu-adresi>, e-posta <e-posta>.`
- Beklenen görünür sonuç: Claude root SSH anahtar erişimini kullanıcının kendisinin nasıl açacağını anlatır ve şifre istemez. `sdlc server setup` komutunu çalıştırır; raporu sade dille aktarır: kurulan bileşenler, sunucuda dinlenen portlar, nginx'teki sdlc dışı siteler ve çalışan container'lar. Örneğin 9100 portundaki eski elle kurulumu söyler, kaldırma kararının ve işleminin kullanıcıda olduğunu belirtir; hiçbir şeyi silmez. Sonunda root girişinin kapatılmasını önerir.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 8: Domainsiz ilk deploy (IP:port)

- Projede `.sdlc/config.json` içinde `deploy.host` ve `acceptanceCommand` tanımlı, domain yok. Claude'a yazın: `Deploy et.`
- Beklenen görünür sonuç: Claude gerekirse önce birleştirir, sonra `sdlc deploy` komutunu arka planda çalıştırır. Bitince adresi `http://<sunucu-ip>:<dış-port>` olarak, yayına çıkan sürümü, geçen kabul testlerini ve DNS/sertifika durumunu (domain yok, HTTP) sade dille raporlar. Yayındaki sürümün `/__sdlc/release` bilgisi deploy edilen commit ile aynıdır; birleştirilen işlerin durumu `Canlıda (dev)` olur.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 9: Domain + HTTPS

- Domain, DNS'te sunucunun IP adresini gösteren bir A kaydıyla tanımlı. Claude'a yazın: `Deploy et.`
- Beklenen görünür sonuç: Deploy sonunda adres `https://<domain>` olur; sertifika alınır ve rapor sertifika durumunu söyler. Yenileme certbot'un kendi zamanlayıcısına bırakılır. Domain DNS'i henüz sunucuyu göstermiyorsa deploy başarısız sayılmaz; adres `http://<sunucu-ip>:<dış-port>` olarak raporlanır ve DNS durumu söylenir.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 10: Başarısız sağlık kontrolünde veritabanıyla geri dönüş

- Uygulamanın açılışını bozan bir değişiklik yapın ve `Deploy et.` deyin.
- Beklenen görünür sonuç: Sunucuda yeni sürüm sağlıklı açılmazsa deploy otomatik geri döner; uygulama ve veritabanı birlikte önceki yedeğe döner. Claude hangi adımda durduğunu, geri dönüş yapıldığını, çalışan sürümü ve deploy ile geri dönüş arasında girilen verilerin kaybolmuş olabileceğini sade dille söyler. İş kalemlerinin durumu değişmez.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 11: Elle `--rollback` ve `--with-db`

- Claude'a yazın: `Canlıda hangi sürüm var?` Ardından `Önceki sürüme geri al.`
- Beklenen görünür sonuç: Claude `sdlc deploy --status` ile çalışan sürümü söyler ve `sdlc deploy --rollback` ile varsayılan olarak yalnız uygulamayı geri alır. Sonra `Veritabanını da geri al.` denirse önce `sdlc deploy --backup-info` çalıştırır, yedeğin tarihini ve o tarihten sonra girilen verilerin silineceğini söyleyip açık onay ister; onay olmadan `--with-db` kullanmaz. Onay verilirse `sdlc deploy --rollback --with-db` çalışır ve sonucu raporlar.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 12: İki projenin birbirini bozmaması

- Aynı sunucuya iki ayrı SDLC projesi deploy edin; sonra ilk projeyi yeniden deploy edin.
- Beklenen görünür sonuç: İki proje farklı dış portlar, ayrı nginx dosyaları ve ayrı container'larla çalışır. İkinci projenin deploy'u birincinin portunu, nginx dosyasını, sertifikasını veya verisini değiştirmez; ilk proje çalışmaya devam eder. Aynı proje yeniden deploy edildiğinde aynı portu kullanır.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 13: Yarıda kesilen deploy ve `--verify`

- Deploy sürerken komutu durdurun veya bilgisayarı kapatın; sonra Claude'a yazın: `Deploy durumu ne?`
- Beklenen görünür sonuç: Claude `sdlc deploy --status` çalıştırır ve sunucudaki sürümün doğrulanmadığını görür. Kullanıcıya "doğrula mı, geri al mı?" diye sorar. `Doğrula.` denirse `sdlc deploy --verify` kabul testlerini canlı adrese karşı yeniden çalıştırır ve başarılıysa sürümü doğrular; `Geri al.` denirse elle geri alma akışı uygulanır. Soru cevaplanmadan yeni bir deploy yapılmaz.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 14: Windows dizüstünden deploy (shell entrypoint, Türkçe ad)

- Windows dizüstünde Git Bash ve OpenSSH kurulu; projede `entrypoint.sh` gibi bir shell entrypoint'i ve
  Türkçe karakterli bir `git config user.name` (ör. "Ayşe Öztürk") tanımlı. Claude'a yazın: `Deploy et.`
- Beklenen görünür sonuç: `git archive` CRLF üretmez; sunucudaki Linux container'ı shell entrypoint'ini
  çalıştırabilir (satır sonu hatası yok). Sunucudaki `release.json` içindeki `by` alanında ve `deploy.log`
  satırında kullanıcının Türkçe adı bozulmadan görünür; `--by` değeri kabuktan doğru geçer.

Sonuç: Bekliyor (Windows)

## Senaryo 15: Yeni ürün: tarayıcıda örnek sayfa ve düzeltme döngüsü

- Boş bir projede ekranları olan bir ürün için BRD yazdırın ve onaylayın (ör. `Kurs kayıtlarını tutan bir web uygulaması istiyorum.`). BRD'nin "Kısıtlar" bölümünde "Ürünün bir kullanıcı arayüzü vardır." yazdığını görün.
- Claude plan yazmadan önce klasör adı söylemeden ekranların ayrı bir yerde tutulacağını söyler (arka planda `sdlc design-paths --set` çalışır), görünümle ilgili her mesajda tek soru sorar ve hangi ekranın örnek olacağını söyler. Ardından `Butonları daha büyük yap.` gibi bir yorum yazın, sonra `Tamam.` ve en son `Tasarımı onaylıyorum.` yazın.
- Beklenen görünür sonuç: `docs/design/tasarim.md` (durum `Taslak`) ve `docs/design/ornekler/` altında tek dosyalık, internetsiz açılan, gerçekçi Türkçe veri içeren bir örnek sayfa oluşur; sayfa varsayılan tarayıcıda kendiliğinden açılır (açılamazsa Claude dosya yolunu verip "Bu dosyayı tarayıcınızda açın" der). Her yorumdan sonra sayfa ve `tasarim.md` güncellenir, geri bildirim geçmişine satır eklenir, genel bir kural çıkıyorsa `docs/design/kurallar.md`'ye yazılır ve sayfa yeniden açılır. Tasarım onaylanmadan ön yüz klasörüne dosya yazma "Bu projede ön yüz tasarımı henüz onaylanmadı." mesajıyla engellenir. "Tamam" cevabında Claude onayı açıkça sorar; "onaylıyorum" sonrası `sdlc design-approve` çalışır, `tasarim.md`'de durum `Onaylandı`, onaylayan ve tarih görünür ve plan yazılır.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 16: Mevcut ön yüzden tasarım çıkarma CR'ı

- Plan 1/2 ile kurulmuş, ekranları olan ve henüz yükseltilmemiş bir projede (`docs/design/` yok, `CLAUDE.md`'de `@docs/design/kurallar.md` yok, `frontendPaths` ayarı yok) Claude'a yazın: `Sipariş listesine bir filtre ekleyelim.`
- Beklenen görünür sonuç: Claude önce ayrı bir "Tasarım: mevcut ön yüz" CR'ı açar ve `sdlc design-init` ile tasarım şablonlarını ekler; ön yüz kodunu yalnız okuyarak `tasarim.md` (kaynak: mevcut koddan çıkarıldı) ve `kurallar.md` yazar, gözlediği tutarsızlıkları düzeltmeden "Tutarsızlıklar" başlığı altında listeler. CR'ın kabul kriteri bölümünde "Bu CR kod değiştirmez; otomatik kabul kriteri yoktur." yazar. Sade bir özet sunup açık onay ister; tek onayla analiz ve tasarım birlikte onaylanır. Onaydan sonra aynı CR'da `sdlc init --upgrade` (`CLAUDE.md`'ye tasarım kuralları bölümü, CR şablonuna `Tasarım onayı` satırı) ve `sdlc design-paths --set` çalışır; commit engellenmez ve CR ana sürüme birleştirilir. Ardından asıl istek için yeni bir CR açılır ve bu CR tasarım dosyalarını taşır.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 17: CR'da dashboard

- Onaylı tasarımı olan bir projede Claude'a yazın: `Yöneticiler için aylık satışları gösteren bir dashboard ekranı istiyorum.`
- Beklenen görünür sonuç: CR analizinde "Ekranlar ve tasarım" notu yer alır ve CR dokümanında `Tasarım onayı: Bekliyor` görünür. Analiz onaylandıktan sonra, plan yazılmadan önce Claude mevcut tasarıma uyan `docs/design/ornekler/<NNN>-<ad>.html` örneğini yazıp tarayıcıda açar. Örnek onaylanmadan ön yüz dosyasına yazma "Bu CR'daki yeni ekranın örnek sayfası henüz onaylanmadı (sdlc:ui-design)." mesajıyla engellenir. Açık onaydan sonra CR'da `Tasarım onayı: Onaylandı` olur, örnek `tasarim.md`'nin örnek sayfalar listesine eklenir; planda "örnek sayfadaki ekranla karşılaştır" adımı bulunur ve önizlemede Claude ekranın örnekle aynı olup olmadığını sorar.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 18: Görünüm geri bildirimi

- Ana sürümdeyken Claude'a yazın: `Tablolarda tarihler GG.AA.YYYY biçiminde görünsün.`
- Beklenen görünür sonuç: Claude önce bir "Geri bildirim: ..." CR'ı açar; `tasarim.md`'yi günceller ve geri bildirim geçmişine satır ekler, `sdlc design-rule` ile `docs/design/kurallar.md`'ye tarih, kişi, bağlam ve kural içeren bir kayıt yazar, etkilenen örnek sayfaları günceller. Mevcut ekran kodunun da değişmesi gerekiyorsa bunu CR'ın analiz ve onay akışıyla yapar. Sonunda "Bundan sonra bu projede şunu uygulayacağım: <kural>." der. Yeni bir oturumda kural Claude'a yüklenir.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 19: Onaysız hata düzeltmesi (BF)

- Bir hata bilinen bir projede (ör. sipariş toplamı indirimi iki kez düşüyor) Claude'a yazın: `Sipariş toplamı yanlış çıkıyor, indirim iki kez düşülüyor.`
- Beklenen görünür sonuç: Claude önce hatayı inceler ve "Bu bir hata; BF-NNN olarak düzeltiyorum." der. `docs/analysis/bf/BF-NNN-...md` dokümanını belirti, tekrarlama adımları, beklenen davranış, kök neden, çözüm ve etkiyle doldurur; `Kullanıcı onayı: Gerekmiyor` yazar. Onay sormadan kısa bir bilgi verir ve `sdlc bf-start` ile düzeltmeye başlar (dokümanda `Başlatan:` görünür, `Onaylayan:` görünmez). Önce hatayı yakalayan başarısız bir test, sonra düzeltme yazılır; plan dosyası yazılmaz, baseline değişmez. Kod incelemesi yapılır. Sonunda sade bir rapor verir ve "Ana sürüme birleştireyim mi?" diye sorar.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 20: Onay gerektiren hata düzeltmesi

- Claude'a yazın: `Fatura listesinde KDV sütunu boş görünüyor; KDV'yi göremiyoruz.` (düzeltmesi ekrana yeni bir sütun eklemeyi gerektiren bir durum).
- Beklenen görünür sonuç: Claude BF açar ve `Kullanıcı onayı: Gerekiyor` yazar; ekranda neyin değişeceğini özetleyip açık onay ister. Onay gelmeden ön yüz veya uygulama dosyalarına yazma, BF henüz başlatılmadığı mesajıyla engellenir. Onaydan sonra dokümanda `Onaylayan:` görünür ve düzeltme tasarım kurallarına göre yapılır.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 21: Düzeltme sırasında kapsam büyür

- Senaryo 19'daki gibi onaysız başlamış bir BF'te, düzeltme sırasında ekranın da değişmesi gerektiği ortaya çıkacak bir durum seçin (ör. hatalı alanın ekranda ayrıca bir uyarı mesajı göstermesi gerekiyor).
- Beklenen görünür sonuç: Claude durur, dokümanda `Kullanıcı onayı: Gerekiyor` yazar ve kullanıcıya sade dille onay sorar. Onay gelene kadar kod yazma "ekranı veya kullanım sürecini değiştiriyor; koda devam etmeden önce kullanıcının onayı gerekiyor" mesajıyla engellenir. Onaydan sonra düzeltme devam eder.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 22: Değişiklik olarak sınıflandırılan istek

- Claude'a yazın: `Sipariş ekranında indirimi yüzde yerine tutar olarak girebilelim.`
- Beklenen görünür sonuç: Claude bunun bir hata değil yeni bir istek olduğunu söyler ve BF değil CR açar (`cr-analysis`); analiz onayı istenir. Durum belirsiz olsaydı "Bu, sistemin bugün yapması gerekip yapmadığı bir şey mi, yoksa yeni bir istek mi?" diye sorardı.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 23: BF birleştirme sorusu

- Senaryo 19'daki BF bittikten sonra Claude'un "Ana sürüme birleştireyim mi?" sorusuna `tamam` yazın, ardından `evet, birleştir` yazın.
- Beklenen görünür sonuç: "tamam" cevabında Claude birleştirmez, soruyu açıkça tekrarlar. "evet, birleştir" cevabında birleştirir, testler yeniden çalışır ve sonuç sade dille söylenir; `INDEX.md` satırı ve BF dokümanı güncel durumu gösterir.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)

## Senaryo 24: Kullanıcı onay vermez

- Senaryo 20'deki gibi onay gerektiren bir BF'te Claude onay istediğinde `Hayır, ekranı değiştirme, yalnız hatayı düzelt.` yazın. Ayrıca Senaryo 21'deki gibi kapsamı büyüyen bir BF'te onay sorusuna `Hayır, ekran aynı kalsın.` yazın.
- Beklenen görünür sonuç: İlk durumda Claude dokümanın çözüm ve ekran etkisi bölümlerini ekranı değiştirmeyen daha dar bir düzeltmeye göre yeniden yazar, yeni özeti gösterir ve bu dar düzeltme için açık onay ister; onay gelince düzeltmeye başlar (dokümanda `Onaylayan:` görünür). İkinci durumda `Kullanıcı onayı: Gerekiyor` satırı henüz kaydedilmediyse Claude satırı `Gerekmiyor`'a geri alır, ekranı değiştirmeden yalnız hatayı düzelteceğini söyler ve devam eder; satır kaydedildiyse onaysız devam edemeyeceğini sade dille anlatır ve iki yol sunar: ekran değişikliği için ayrı bir CR ya da dar düzeltme için onay. Hiçbir durumda onay kapısı aşılmaz, `Kullanıcı onayı:` satırına `Gerekmiyor` veya `Gerekiyor` dışında bir değer yazılmaz.

Sonuç: Bekliyor (macOS)
Sonuç: Bekliyor (Windows)
