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
