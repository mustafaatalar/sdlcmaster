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
