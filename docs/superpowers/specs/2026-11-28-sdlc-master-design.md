# sdlcMaster — Ekip SDLC Eklentisi Tasarımı

Tarih: 2026-11-28 · Durum: Taslak (onay bekliyor)

## 1. Amaç ve neden

4 kişilik bir ekip (biri yazılımcı değil) Claude Code ile yazılım geliştiriyor. Bugün her kişinin Claude'u
kendi bildiği gibi çalışıyor: analiz yapıp yapmamak, test yazıp yazmamak, nereye deploy edileceği kişiye ve
prompta bağlı. Ekip şunu istiyor:

- Yeni proje ya da mevcut projede bir değişiklik talebi (CR), her zaman **aynı yoldan** ilerlesin:
  iş analizi → onay → geliştirme + test → önizleme → onay → merge → dev sunucuya deploy → deploy sonrası doğrulama.
- Kodlama bilmeyen ekip üyesi bu yolun tamamını sadece Claude ile konuşarak yürütebilsin.
- Kritik kurallar (test zorunluluğu, onaysız kod yazmama, test geçmeden deploy etmeme) **Claude'un insiyatifine
  bırakılmasın**; eklentinin hook'ları ve betikleri tarafından zorlansın.
- İş analizleri ve verilen geri bildirimler projede kalıcı olsun; sonraki CR'larda ve başka ekip üyelerinin
  Claude'larında da dikkate alınsın.
- **Claude Code dışında bir platforma bağımlılık olmasın**: GitHub Actions, Cloudflare, container registry vb.
  kullanılmaz; GitHub da şirket içi bir git sunucusu da aynı şekilde çalışmalı.

## 2. Hedefler, hedef olmayanlar, anti-hedefler

**Hedefler**
1. Her değişiklik için bütüncül iş analizi (etki analizi, kabul kriterleri dahil), repoda saklanır, git'e push edilir.
2. İş analizi dokümanı olmayan mevcut projede Claude önce sorar; onay gelirse mevcut koddan "as-is" (baseline)
   analiz dokümanı üretir, sonraki analizleri buna dayandırır.
3. Yeni CR analizi yazılırken baseline + önceki tüm CR analizleri okunur.
4. Her değişiklik ayrı branch'te; kullanıcı onayından sonra main'e merge.
5. Testler zorunlu: test geçmeden commit/push/merge/deploy yok. Her kabul kriteri için otomatik test var.
6. Deploy: branch → önizleme ortamı, main → dev ortamı. İlk deploy'da nginx + certbot HTTPS otomatik.
7. Deploy sonrası, değişikliğin canlıda gerçekleştiği Playwright kabul testleriyle doğrulanır.
8. Kullanıcının analiz/test hakkındaki düzeltmeleri hem o anda uygulanır hem de projeye özel kalıcı kural olarak
   repoya kaydedilir; sonraki çalışmalarda (Superpowers dahil) ve tüm ekip üyelerinde okunur.

**Hedef olmayanlar (şimdilik)**
- Production deploy, birden fazla sunucu, Kubernetes.
- Jira / Azure DevOps entegrasyonu, CI sunucusu.
- Gelişmiş izleme / loglama altyapısı.

**Anti-hedefler (teknik olarak çalışsa bile başarısızlık sayılır)**
- Testlerin bir prompt ile atlanabilmesi.
- Analizin yazılıp sonraki CR'da okunmaması.
- Sunucu root erişiminin dizüstülerde veya Claude'un elinde kalması.
- Yazılımcı olmayan üyenin git/terminal bilgisi gerektiren bir adıma takılması.
- Geri bildirimin sadece tek bir kişinin bilgisayarında kalması.
- Yeni bir projenin deploy'unun sunucudaki başka bir uygulamayı bozması.

## 3. Kısıtlar

- Git: herhangi bir git remote (GitHub veya şirket içi). Platforma özel özellik (PR, branch koruması, Actions) kullanılmaz.
- Herkeste Claude Code + Superpowers. Dizüstüler: Windows ve macOS (Claude Code Windows'ta Git Bash kullanır).
- Tek bir Linux dev sunucusu, gerçek (public) IP, başlangıçta temiz; başlangıçta root erişimi verilir.
- Tüm projeler container; reverse proxy nginx, sertifika certbot (Let's Encrypt, HTTP-01).
- Domain proje bazında kullanıcı tarafından söylenir; DNS kaydını kullanıcı açar.
- Varsayılan teknoloji (kullanıcı başka bir şey söylemezse): React + Vite ön yüz, .NET backend, PostgreSQL; testler Playwright.

## 4. Değerlendirilen yaklaşımlar

| Yaklaşım | Özet | Artı | Eksi |
|---|---|---|---|
| A. GitHub Actions merkezli | CI test + build + deploy | Kapı platform kuralında | GitHub'a bağımlılık — ekip istemedi |
| **B1. Kapı dizüstünde (SEÇİLDİ)** | Eklentinin hook'ları ve deploy betiği testleri yerelde zorunlu çalıştırır; geçerse SSH ile sunucuya deploy | Basit, Claude dışında bağımlılık yok, git'ten bağımsız | Kapı her kişinin kurulumuna bağlı; Claude dışından elle `ssh` ile atlatılabilir |
| B2. Kapı sunucuda | Sunucu kodu git'ten çeker, kendisi test eder, testsiz deploy'u reddeder; SSH anahtarı tek komuta kilitli | En güçlü zorunluluk | Sunucuda daha fazla iş, her repoya deploy key |
| C. Coolify/Dokploy | Hazır PaaS | Hazır panel | nginx/certbot yerine Traefik, ek bağımlılık |

Ekip **B1**'i seçti. Bilinen zayıflık (elle atlatma) kabul edildi; tüm işler Claude üzerinden yürüdüğü ve kapı
prompt değil betik olduğu için yeterli görülüyor.

## 5. Tasarım

### 5.1 Genel yapı

1. **`sdlcMaster` eklenti reposu** (ekip marketplace'i; herhangi bir git remote'tan kurulabilir): skill'ler,
   hook'lar, bash betikleri, proje şablonu, sunucu kurulum betiği. 4 kişi de bir kez kurar; güncellemeler herkese
   aynı gelir. Superpowers'a bağımlıdır, onu değiştirmez; önüne (analiz) ve arkasına (test kapısı, deploy,
   kalıcı geri bildirim) disiplin ekler.
2. **Her proje reposundaki SDLC dosyaları** (şablondan): `CLAUDE.md`, `.sdlc/config.yml`, `docs/analysis/`,
   `docs/sdlc/lessons.md`, Dockerfile'lar + `docker-compose.yml`, testler (birim + Playwright kabul).
3. **Dev sunucusu**: bir kez root ile hazırlanır; sonrası sınırlı yetkili `deploy` kullanıcısıyla.

### 5.2 Uçtan uca akış

```
Kullanıcı: "Fatura ekranına PDF indirme ekleyelim"
 1. sdlc giriş skill'i projeyi tanır:
    - Git reposu mu? .sdlc/ var mı? docs/analysis/baseline var mı?
    - SDLC dosyaları yoksa: "Projeyi SDLC'ye hazırlayayım mı?" → project-init (5.6).
    - Baseline yoksa: "Bu projede iş analizi dokümanı yok, mevcut koddan oluşturayım mı?" → baseline-analysis.
 2. git pull; branch: cr/<NNN>-<kisa-ad>  (NNN: docs/analysis/INDEX.md'deki sıradaki numara)
 3. CR analizi (5.3): baseline + önceki CR'lar okunur, sade Türkçe doküman, commit + push (branch remote'a).
 4. ONAY 1: Kullanıcı okur; düzeltme isterse güncellenir ve kalıcı ders kaydedilir (5.5).
    "Onaylıyorum" → durum "Onaylandı" + onaylayan (git user.name) + tarih; commit + push.
 5. Geliştirme: superpowers:writing-plans → subagent-driven-development + TDD.
    Her kabul kriteri (AC-NNN-xx) için en az bir Playwright testi; iş mantığı için birim testler.
 6. "Önizlemeye çıkar" (Claude otomatik önerir): sdlc-deploy preview → testler → sunucu → kabul testleri.
    Önizleme adresi ve sade test raporu kullanıcıya verilir.
 7. ONAY 2: Kullanıcı önizlemeyi dener. "Onaylıyorum / deploy et" →
    git pull main → cr branch main'e merge (--no-ff) → testler tekrar → push → sdlc-deploy dev.
 8. dev deploy sonrası kabul testleri + sağlık kontrolü; başarısızsa önceki sürüme otomatik dönüş + bildirim.
 9. Önizleme ortamı silinir; INDEX.md'de CR durumu "Canlıda (dev)", baseline güncellenir; commit + push.
```

Proje henüz git reposu değilse veya remote'u yoksa Claude sorar: repo oluşturulsun mu, remote adresi ne?
Remote yokken çalışılabilir ama "push" adımları atlanır ve kullanıcı bunun ekibi etkilediği konusunda uyarılır.

### 5.3 İş analizi dokümanları

Konum ve yapı (her proje reposunda):

```
docs/analysis/
  INDEX.md                      # tüm CR'lar: no, başlık, durum, tarih, etkilenen modüller
  baseline/
    00-sistem-ozeti.md          # sistem ne yapar, kullanıcılar/roller
    01-is-surecleri.md          # mevcut süreçler
    02-moduller-ve-veri.md      # modüller, veri varlıkları, entegrasyonlar
    03-is-kurallari.md          # kodda gömülü iş kuralları
  cr/
    CR-014-fatura-pdf-indirme.md
```

CR analiz dokümanı bölümleri (sade dil, kodlama bilmeyen biri okuyup onaylayabilmeli):
1. Özet ve iş ihtiyacı (neden)
2. Paydaşlar / etkilenen kullanıcı rolleri
3. Mevcut durum (as-is) → hedef durum (to-be)
4. Kapsam ve kapsam dışı
5. Fonksiyonel gereksinimler
6. Fonksiyonel olmayan gereksinimler (performans, güvenlik, yetki)
7. **Etki analizi**: etkilenen süreçler, modüller, veri, entegrasyonlar, **önceki CR'larla ilişki/çakışma**
8. **Kabul kriterleri**: `AC-014-01` gibi kimlikli, Given/When/Then, otomatik test edilebilir
9. Riskler ve varsayımlar
10. Açık sorular
11. Durum bloğu: Taslak / Onaylandı (kim, ne zaman) / Geliştirmede / Önizlemede / Canlıda (dev)

Merge sonrası baseline'ın etkilenen bölümü güncellenir (baseline "bugünkü sistem"i anlatır; CR dokümanları
"ne zaman, neden değişti"yi). Yeni projelerde ilk analiz bir BRD'dir (`BRD-001`; ayrıntı:
`2026-11-29-brd-ve-uzak-baglanti-engeli-design.md`); baseline birleştirmeden sonra BRD'den türetilir ve sonraki
her değişiklik bir CR'dır.

### 5.4 Zorunlu kurallar

| Kural | Nasıl zorlanır |
|---|---|
| main'e doğrudan commit yok | PreToolUse hook: main'deyken `git commit` engellenir (merge commit'i yalnız deploy akışının betiği yapar) |
| Onaylanmamış analizle kod yazılmaz | PreToolUse hook: `cr/*` branch'inde aktif CR dokümanı "Onaylandı" değilse `docs/` dışındaki dosyalara Write/Edit engellenir |
| Test geçmeden commit/push yok | PreToolUse hook: `git commit`/`git push` öncesi `.sdlc/config.yml`'deki test komutu çalışır; başarısızsa engellenir (sadece `docs/` değişen commit'lerde atlanır) |
| Her kabul kriterinin testi var | `sdlc-deploy` betiği: onaylı CR'daki tüm `AC-…` kimlikleri test kodunda geçmiyorsa durur |
| Test geçmeden deploy yok | `sdlc-deploy` betiği testleri kendisi çalıştırır; Claude'a sormaz, bayrakla atlanamaz |
| Deploy'a giden kod git'te olmalı | `sdlc-deploy`: çalışma dizini temiz ve commit remote'a push edilmiş olmalı (remote varsa) |
| Deploy sonrası doğrulama | `sdlc-deploy`'un son adımı; başarısızsa otomatik geri dönüş |
| Kim neyi deploy etti | Sunucuda deploy günlüğü: kişi (SSH anahtarı), proje, ortam, commit, test sonucu, zaman |

Hook'lar ve betikler bash (macOS ve Windows/Git Bash'te aynı). Hook ayarları eklentiyle gelir; proje
`.claude/settings.json`'unda da eklentinin kurulu olması zorunlu kılınır (eksikse Claude kurulumu önerir).

### 5.5 Kalıcı geri bildirim (projeye özel)

- Kullanıcı analizde veya testte bir hata söylediğinde Claude: (1) hatayı düzeltir, (2) genellenebilir bir kural
  olarak `docs/sdlc/lessons.md`'ye ekler (tarih, kim, bağlam, kural), (3) commit + push eder.
- Projenin `CLAUDE.md`'si `@docs/sdlc/lessons.md`'yi içe aktarır; her oturumda, her ekip üyesinin Claude'unda
  ve Superpowers skill'leri çalışırken de yüklenir.
- `CLAUDE.md` ayrıca: CR'lar için `superpowers:brainstorming` yerine `sdlc:cr-analysis` kullanılır; onaydan sonra
  `superpowers:writing-plans` ile devam edilir; deploy yalnız `sdlc-deploy` ile yapılır, elle ssh/docker yok.
- Kişisel Claude hafızası bu iş için kullanılmaz (paylaşılmıyor).

### 5.6 Eklentinin içeriği

Skill'ler:
- `sdlc` (giriş): proje durumunu tanır, doğru adıma yönlendirir, kullanıcıya nerede olduğunu sade dille söyler.
- `workstation-setup`: dizüstüne bir kez gerekenleri kurar/kontrol eder (git, Node, .NET SDK, Playwright
  tarayıcıları, SSH anahtarı); yazılımcı olmayan üye için adım adım.
- `project-init`: yeni proje ise teknolojiyi sorar (cevap yoksa varsayılan yığın), iskeleti oluşturur; mevcut
  projede SDLC dosyalarını ekler (Dockerfile/compose yoksa üretir). Proje domain'ini sorar ve DNS kaydının
  sunucu IP'sini gösterdiğini doğrular.
- `baseline-analysis`: mevcut koddan as-is analiz dokümanı (önce sorar).
- `cr-analysis`: 5.3'teki CR dokümanı ve onay döngüsü.
- `project-feedback`: 5.5'teki geri bildirim kaydı.
- `deploy`: önizleme / dev deploy'u `sdlc-deploy` ile yürütür, merge adımını yapar, sonucu sade dille raporlar;
  "canlıda mı?", "hangi sürüm çalışıyor?" sorularını yanıtlar.
- `server-setup`: sunucunun bir kerelik hazırlığı (5.7).

Betikler (eklenti içinde, bash): `sdlc-deploy` (yerel taraf), hook betikleri, AC izlenebilirlik kontrolü.

Proje ayarları `.sdlc/config.yml`: proje adı, domain, birim test komutu, kabul testi komutu, servisler ve
portları, sağlık kontrol yolu.

### 5.7 Deploy ve dev sunucusu

**Bir kerelik sunucu kurulumu** (`server-setup`): Kullanıcı root için SSH anahtar erişimini kendisi açar
(Claude şifre girmez). Betik: Docker + compose, nginx, certbot kurar; `deploy` kullanıcısını oluşturur (docker
grubunda; sudo yalnız `nginx -t`, nginx reload ve certbot için); `/srv/projects` dizinini ve sunucu tarafı
yardımcı betiği (`sdlc-remote`) kurar; her ekip üyesinin SSH anahtarını `deploy` kullanıcısına ekler (kişi
bazında iptal edilebilir). Kurulum sonrası root SSH erişimi kapatılması önerilir.

*Not:* İstekte örnek olarak `/root/projects` geçiyordu; root olmayan `deploy` kullanıcısı `/root`'a erişemediği
için `/srv/projects/<proje>/<ortam>/` kullanılır (ortam: `dev` veya `cr-014`).

**`sdlc-deploy <preview|dev>` (dizüstünde çalışır):**
1. Ön kontroller: çalışma dizini temiz, commit push edilmiş, CR onaylı, AC izlenebilirliği tam.
2. Birim testleri çalıştırır; başarısızsa durur.
3. Kaynak kodu `git archive` ile paketleyip SSH üzerinden sunucuya gönderir (sunucunun git'e erişmesi gerekmez,
   dizüstünde Docker gerekmez, Mac ARM / sunucu x86 farkı sorun olmaz).
4. Sunucuda `sdlc-remote` çağrılır (aşağıda).
5. Kabul testlerini (Playwright) dizüstünden canlı adrese karşı çalıştırır.
6. Başarısızsa `sdlc-remote rollback` çağırır. Sonucu sade dille raporlar.

**`sdlc-remote` (sunucuda, idempotent):**
1. Ortam dizinini hazırlar, yeni sürümü ayrı bir klasöre açar (önceki sürüm geri dönüş için saklanır).
2. Ortama sunucudaki kayıt dosyasından port atar (aynı ortam hep aynı portu alır; başka projelerin portlarına
   dokunmaz).
3. Migration öncesi ortamın PostgreSQL veritabanının tam yedeğini alır (`pg_dump`), sürüm klasörüne bağlar.
4. `docker compose -p <proje>-<ortam> build && up -d` (her ortam kendi ağı, kendi veritabanı volume'u).
5. nginx: yalnız kendi `sites-available/<proje>-<ortam>.conf` dosyasını yazar; `nginx -t` başarısızsa dosyayı
   geri alır ve durur; sertifika yoksa certbot ile alır; reload.
6. Sağlık kontrolü; başarısızsa geri dönüş yapar (aşağıda).
7. Deploy günlüğüne yazar.
`sdlc-remote remove <proje> <ortam>` önizlemeyi container, volume, nginx tanımı, sertifika ve portla birlikte siler.

**Adresler (Claude kararı):** dev → kullanıcının verdiği domain (ör. `fatura.sirket.com`).
Önizleme → `cr-014.fatura.sirket.com`; bunun için `project-init` kullanıcıdan bir kez `*.fatura.sirket.com`
wildcard DNS kaydı açmasını ister. Wildcard kaydı yoksa önizleme `http://<sunucu-ip>:<port>` üzerinden
(HTTPS'siz) açılır ve kullanıcıya bu söylenir.

**Veri:** Önizlemeler kendi veritabanıyla, projenin seed verisiyle açılır. Migration'lar deploy sırasında
otomatik çalışır.

**Geri dönüş (ekip kararı: şema da geri alınmalı):** Sağlık kontrolü veya kabul testleri başarısız olursa
`sdlc-remote rollback` uygulamayı **ve veritabanını** birlikte geri alır: yeni container'ları durdurur,
veritabanını adım 3'teki yedekten geri yükler (`pg_restore`, şema + veri), önceki sürümün container'larını
başlatır, sağlık kontrolünü tekrar yapar. Yöntem (Claude kararı): migration'ların "down" adımlarına güvenmek
yerine yedekten geri yükleme; her yığında aynı çalışır ve daha güvenilirdir. Bedeli: deploy ile geri dönüş
arasındaki birkaç dakikada yazılmış veri kaybolur; dev ortamı için kabul edilebilir ve raporda söylenir.
Son N (varsayılan 5) yedek saklanır.

**Erişim:** Önizleme ve dev siteleri herkese açıktır (ek erişim koruması yok — ekip kararı).

**Gizli değerler:** Uygulama gizli değerleri (API anahtarları vb.) sunucuda ortam bazında `.env` dosyasında
durur; `deploy` skill'i ilk deploy'da kullanıcıdan ister ve sunucuya yazar. Repoya girmez.

### 5.8 Yazılımcı olmayan kullanıcı deneyimi

- Tüm iletişim sade Türkçe; Claude git, branch, merge, test, deploy işlerini kendisi yapar. Kullanıcıya sadece
  "analiz hazır, onaylıyor musun?", "önizleme adresi şu, deneyip onaylar mısın?", "dev'e çıktı, adres şu" der.
- İlk kurulum `workstation-setup` ile Claude eşliğinde yapılır.
- Testler veya deploy başarısız olursa Claude ayrıntıyı özetler, ne yapacağını önerir; kod bilgisi beklemez.

## 6. Ekibin karar verdikleri

- Yaklaşım B1: kapı dizüstünde, Claude dışında platform bağımlılığı yok, git platformundan bağımsız.
- Her değişiklik ayrı branch, onaydan sonra merge. Herkes kendi işini "onaylıyorum" diyerek onaylayabilir.
- Tüm projeler container; nginx + certbot; ilk deploy'da otomatik HTTPS. Cloudflare yok.
- Domain proje bazında kullanıcı tarafından verilir; sunucunun gerçek IP'si var.
- Sunucu temiz; ileride eklenen uygulamaları bozmamalı.
- Teknoloji proje bazında sorulur; varsayılan React+Vite / .NET / PostgreSQL; testler Playwright.
- Dizüstüler Windows ve macOS.
- Deploy sonrası değişikliğin gerçekleştiği test edilir.
- Başarısız deploy'da veritabanı şeması da otomatik geri alınır.
- Önizleme ve dev siteleri için ek erişim koruması (basic auth) yok.

## 7. Claude'un önerdiği kararlar (itiraz edilebilir)

- Branch başına önizleme ortamı; ikinci onay önizleme üzerinden.
- Root yerine `deploy` kullanıcısı, `/srv/projects` dizini, kişi başı SSH anahtarı, sunucuda deploy günlüğü.
- Build sunucuda (kaynak `git archive` + SSH ile gönderilir); dizüstünde Docker gerekmez.
- Önizleme adresi için proje başına wildcard DNS kaydı; yoksa IP:port yedeği.
- Önizlemede seed veri, otomatik migration.
- Veritabanı geri dönüşü migration "down" adımlarıyla değil, deploy öncesi alınan yedekten geri yükleyerek.
- Kalıcı geri bildirim için `docs/sdlc/lessons.md` + `CLAUDE.md` içe aktarma.
- Hook ve betikler bash.

## 8. Builder'a bırakılanlar

- Betiklerin iç yapısı, port kayıt formatı, deploy günlüğü formatı.
- Varsayılan yığın ve diğer yığınlar için Dockerfile/compose/iskelet şablonlarının içeriği.
- AC izlenebilirlik kontrolünün ayrıntısı; doküman şablonlarının tam metni.
- CR numaralandırmasında iki kişinin aynı anda numara alması durumunun çözümü.
