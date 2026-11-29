---
name: project-init
description: "Bir projeyi ekip SDLC sürecine hazırlar: gerekirse sürüm takibini başlatır, gerçek test komutunu bulur, SDLC dosyalarını (ayarlar, analiz klasörleri, ders dosyası, CLAUDE.md) ekler ve kullanıcı onayıyla ana sürüme alır. Tetikleyiciler: projeyi SDLC'ye hazırla, süreci kur, sdlc kurulumu, yeni proje, bu projeyi sürece al, set up sdlc, initialize project."
---

# Projeyi SDLC'ye hazırlama

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, branch, commit, push, merge, CLI gibi terimleri kullanma
  (kullanıcı teknik biriyse kullanabilirsin). Teknik adımları kendin yap; kullanıcıdan yalnızca karar iste.

## SDLC aracı

- Oturum bağlamında `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırı varsa birebir onu kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Hazır olmayan projelerde bu satır basılmaz; o zaman bu
  skill yüklenirken gösterilen skill klasörünün iki üst klasöründeki `bin/sdlc.mjs` dosyasını kullan.
  O dosya da yoksa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Adımlar

1. Sürüm takibi: `git rev-parse --show-toplevel` başarısızsa klasör sürüm takibinde değildir. Kullanıcıya
   "Bu klasörü sürüm takibine alayım mı?" diye sor. Evet derse: derleme çıktıları, `node_modules`, gizli
   ayar dosyaları (`.env` vb.) için `.gitignore` yoksa oluştur; sonra `git init -b main`, `git add -A`,
   `git commit -m "chore: ilk commit"`. Hayır derse dur.
2. `git config user.name` boşsa kullanıcının adını sor ve ayarla (onaylarda bu ad kullanılır).
3. Uzak depo: `git remote` çıktısında origin yoksa ekibin ortak depo adresini sor. Verirse
   `git remote add origin <adres>` ve `git push -u origin main`. Yoksa ekip arkadaşlarının bu çalışmayı
   göremeyeceğini açıkça uyar ve devam et.
4. Ana sürümde (main) ve kaydedilmemiş değişiklik olmadan başla. Kaydedilmemiş değişiklik varsa kullanıcıya
   sor ve önce kaydet. Kurulum yalnız `main` branch'inde çalışır:
   - Ana branch'in adı `master` (veya başka bir ad) ise kullanıcıya "Ana sürümün adını süreçteki standart
     ada (main) çevireyim mi?" diye sor. Onay verirse `git branch -m master main`; origin varsa
     `git push -u origin main`. Uzak depodaki varsayılan branch'i main yapmayı ekip deposunun yöneticisinin
     (GitHub, GitLab, Azure DevOps ayarlarından) yapması gerektiğini, eski `master`'ın orada kalabileceğini
     sade dille söyle. Onay vermezse dur; bu süreç ana sürüm adı olarak main bekler.
   - Başka bir branch'teysen önce `git checkout main` ile ana sürüme geç.
5. Proje adını, alan adını (domain) ve ekibin sunucusunun adresini (`deploy.host`) sor. Alan adı ve sunucu
   adresi henüz yoksa boş bırakılabilir; ancak deploy için sunucu adresi gerekir.
   - Alan adı verilirse DNS'te bir A kaydının sunucunun IP adresini göstermesi gerektiğini sade dille anlat;
     kaydı kullanıcı alan adını aldığı yerden ekler. Kayıt yoksa ilk deploy'un IP:port ile açılacağını söyle.
   - Sunucu adresini hazır bir IP varsayarak yazma; yalnız kullanıcının verdiği adresi kullan.
6. Kurulumdan ÖNCE gerçek test komutunu belirle:
   - `package.json` içinde `scripts.test` gerçek bir test çalıştırıyorsa → `npm test` (npm'in varsayılan
     "no test specified" satırı test sayılmaz).
   - `*.sln` / `*.csproj` ve bir test projesi (xunit, nunit, mstest, `Microsoft.NET.Test.Sdk`) → `dotnet test`.
   - `pytest.ini`, `pyproject.toml` içinde pytest veya `test_*.py` dosyaları → `python -m pytest`.
   - `go.mod` → `go test ./...`; `pom.xml` → `mvn test`; Gradle → `gradle test`; `Cargo.toml` → `cargo test`.
   Komutu bir kez çalıştır. Testlerin bulunduğu klasörleri de not et.
   - Komut hem bash'te hem Windows cmd.exe'de çalışmalı (Git Bash bulunamazsa testler cmd.exe ile çalışır):
     tek tırnak, `./` ile başlayan yollar, `VAR=değer komut` ve `export` kullanma; gerekirse komutu
     `npm test` gibi bir betik içine al. Gradle'da `gradle test` tercih et.
   - Testler başarısızsa kullanıcıya sade dille anlat (hangi davranışlar bozuk görünüyor) ve kurulumdan önce
     yol üzerinde anlaş: önerilen yol, kullanıcı onayıyla testleri kurulum değişiklik talebinde (CR-000)
     düzeltmektir; aksi halde kod kayıtları ve ana sürüme alma engellenir.
   - Test çalıştırmak klasörü kirletebilir (önbellek, rapor, derleme çıktıları). Sonra
     `git status --porcelain` ile kontrol et; yeni oluşan önbellek/çıktı klasörlerini `.gitignore`'a ekle ve
     `.gitignore` değişikliğini kurulumdan önce commit et (bu aşamada henüz SDLC kuralları devrede değil).
     Kurulum yalnızca çalışma klasörü temizken çalışır.
   Projede hiç test yoksa kullanıcıya açıkça söyle: bu süreçte testler zorunludur; ilk iş test altyapısını
   kurmak olacak, o zamana kadar kod kayıtları ve ana sürüme alma engellenir. Kullanılacak komutu
   (ör. `npm test`) yine de belirle.
7. Kurulumu çalıştır:
   `node "<eklenti>/bin/sdlc.mjs" init --name "<ad>" --test-command "<komut>" --domain "<alan adı>"`
   (alan adı yoksa `--domain` bayrağını hiç verme). Çıktıda `branch` (`cr/000-sdlc-kurulum`), `created` ve
   `skipped` listeleri gelir; kurulum kendi değişiklik talebinde (CR-000, onaylı) kaydedilir.
8. Gerekirse düzelt ve kaydet (kurulum branch'inde, onaylı CR olduğu için düzenleme serbesttir):
   - Testler `tests` klasöründe değilse `.sdlc/config.json` içindeki `testPaths` değerini gerçek klasörlere ayarla.
   - `skipped` içinde `CLAUDE.md` varsa mevcut dosyaya şablondaki çalışma kurallarını, `@docs/sdlc/lessons.md`
     satırını ve `## Tasarım kuralları` başlığıyla altındaki `@docs/design/kurallar.md` satırını ekle.
   - Hiç test yoksa kullanıcı onayıyla en küçük test altyapısını ve geçen tek bir örnek testi ekle; aksi
     halde ana sürüme alma testlerde takılır.
   - Testler başarısızsa ve kullanıcı 6. adımda düzeltmeyi onayladıysa testleri burada düzelt.
   - Sunucu adresi verildiyse `.sdlc/config.json` içindeki `deploy.host` alanına yaz; verilmediyse `null`
     bırak. Hazır bir IP varsayma.
   - Ön yüz klasörlerini kendin tespit et (ekran dosyalarının bulunduğu klasörler, ör. `web/`, `src/pages/`,
     `frontend/`; ipuçları `*.html`, `*.css`, `*.tsx`, `*.vue`, `*.svelte`, şablon klasörleri). Bir klasörde arka
     uç dosyaları da varsa daha dar önekler seç (ör. `app/` yerine `app/components/`; `app/api/` girmez). Varsa kullanıcıdan klasör adı doğrulamasını isteme; bulduğunu sade dille söyle ve
     varsayılan olarak öner ("Uygulamanın ekranlarının kodunu buldum; bundan sonra ekranlara yapılan
     değişiklikler önce onaylı tasarıma bakacak. Böyle ayarlayayım mı?"). Kullanıcı itiraz etmezse
     `node "<eklenti>/bin/sdlc.mjs" design-paths --set "<klasör>/,<klasör>/"` çalıştır.
   Bu değişiklikleri commit et (testler otomatik çalışır), origin varsa push et.
9. Oluşanları sade dille anlat: `.sdlc/config.json` (proje ayarları ve test komutu), `CLAUDE.md` (her
   oturumda Claude'a verilen kurallar), `docs/analysis/` (iş analizleri dizini, sistemin bugünkü
   halini anlatan dokümanlar, BRD ve CR şablonları), `docs/sdlc/lessons.md` (projeye özel dersler).
   `.gitignore` içine `.sdlc/secrets.env` (gizli değerler) ve `.sdlc/*.override.yml` (önizleme dosyası)
   satırlarının eklendiğini, bu dosyaların sürüm takibine girmeyeceğini söyle. `skipped` içindeki dosyalara
   dokunulmadığını söyle.
10. "Bu kurulumu ana sürüme alayım mı?" diye sor. Kullanıcı açıkça onaylarsa ("onaylıyorum", "evet, al")
    `node "<eklenti>/bin/sdlc.mjs" merge` çalıştır ve sonucu söyle. "Tamam", "olur" gibi belirsiz
    cevaplarda tekrar açıkça sor; onayı kendin çıkarma.
11. Kullanıcıya sıradaki adımı sade dille söyle:
    - Yeni ve boş bir proje (uygulama kodu yok ya da yalnızca boş bir iskelet): ilk adım ürünün iş
      gereksinimlerini birlikte yazmaktır; istediğinde `brd-analysis` ile ilk iş analizi (BRD) başlar.
    - Mevcut kodu olan proje: önce sistemin bugün ne yaptığını anlatan doküman çıkarılır
      (`baseline-analysis`); yeni değişiklikler bundan sonra açılır. Ön yüzü varsa ekranların görünümü de
      ilk ekran işinden önce mevcut koddan çıkarılıp onaylatılır (`ui-design`).
