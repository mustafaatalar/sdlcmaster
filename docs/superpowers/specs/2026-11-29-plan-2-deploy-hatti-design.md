# Plan 2 — Lokal Önizleme ve Dev Deploy Hattı — Tasarım

Tarih: 2026-11-29 · Durum: Onaylandı (kullanıcı: "Onaylıyorum") · Ana tasarım: `2026-11-28-sdlc-master-design.md` (bu doküman 5.2 adım 6–9,
5.6 `deploy`/`server-setup` ve 5.7'yi değiştirir; çakışmada bu doküman geçerlidir)

## 1. Amaç ve neden

"Deploy et" bugün bilerek reddediliyor; yelken-egitim denemesinde Claude, deploy özelliği yokken sunucuya ssh ile
bağlanıp ön yüzü Docker'sız yayına koymuştu. Ekip, sunucuya Claude'un elle değil eklentinin deterministik bir
komutuyla, Docker ile, diğer uygulamaları bozmadan çıkmayı; çıktıktan sonra değişikliğin gerçekten canlıda
olduğunun testle doğrulanmasını ve başarısızlıkta uygulama + veritabanının birlikte geri dönmesini istiyor.

Ekip bu turda iki şeyi değiştirdi:
- **Önizleme sunucuda değil, dizüstünde** yapılır. Kullanıcı CR'ı kendi makinesinde dener ve onaylar.
- **Dev ortamı ekibin ortak gördüğü ve müşterinin test ortamı** olarak kullanılır; projede sunucuda tek ortam
  vardır: `dev`.

## 2. Hedefler, hedef olmayanlar, anti-hedefler

**Hedefler**
- `sdlc preview`: iş branch'indeki uygulamayı dizüstünde Docker ile, sunucudakiyle aynı compose dosyasıyla
  ayağa kaldırır, kabul testlerini ona karşı çalıştırır, kullanıcıya `http://localhost:<port>` verir.
- `sdlc deploy`: main'i dev ortamına çıkarır: testler → paketle → sunucuda build + yedek + başlat + nginx (+HTTPS)
  → sağlık kontrolü → yayındaki sürüm kontrolü → kabul testlerinin tamamı canlı adrese karşı → başarısızsa
  uygulama ve veritabanı geri döner.
- `sdlc server-setup`: temiz (ya da kısmen kullanılmış) bir Ubuntu/Debian sunucuyu bir kez hazırlar.
- Projenin Docker dosyalarının uyması gereken kurallar (sözleşme) ve bunları doğrulayan `sdlc docker-check`.
- Skill'ler ve proje şablonu yeni akışa göre güncellenir; "deploy henüz kurulu değil" kuralı kalkar, yerine
  "deploy yalnız `sdlc deploy` ile" kuralı gelir. Sunucuya elle bağlanma engeli (guard-remote) aynen kalır.

**Hedef olmayanlar**
- Sunucuda önizleme / CR başına ortam, wildcard DNS (ana tasarımdaki önizleme kısmı iptal).
- Üretim (production) ortamı, birden çok sunucu, yük dengeleme, sıfır kesintili deploy.
- Yığın şablonları (React/.NET/PostgreSQL iskeleti, Dockerfile şablonları) — Plan 3. Plan 2 yalnız sözleşmeyi
  ve doğrulamayı getirir; eksik dosyaları Claude sözleşmeye göre projeye özel yazar.
- Bakım sayfası (ekip kararı: gerek yok).
- Güvenlik duvarı yönetimi (yalnız aşağıdaki ufw istisnası).

**Anti-hedefler**
- Bir projenin deploy'unun sunucudaki başka bir projenin container'ına, portuna, nginx dosyasına, sertifikasına
  veya verisine dokunması.
- Testlerin (birim, kabul) deploy sırasında atlanabilmesi; atlatan bayrak olmaz.
- Claude'un sunucuya `sdlc` komutları dışında bağlanması (guard-remote bunu zaten engeller).
- Root erişiminin kurulumdan sonra deploy için kullanılması.
- Başarısız bir deploy'un yarım kalıp ne eski ne yeni sürümün çalıştığı bir durum bırakması.

## 3. Kısıtlar

- Ana tasarımın kısıtları geçerli: Claude dışında bağımlılık yok, git platformundan bağımsız, Windows + macOS
  dizüstü, tek Linux sunucu, gerçek IP, nginx + certbot, Cloudflare yok.
- Dizüstünde Docker Desktop gerekir (lokal önizleme ve `docker compose config` doğrulaması için). Kurulumu
  Plan 4'teki `workstation-setup` yapacak; Plan 2'de komutlar Docker yoksa açık bir Türkçe hatayla durur.
- Dizüstü tarafı Node ≥ 20, bağımlılıksız (Plan 1 ile aynı: `bin/sdlc.mjs` alt komutları, JSON/exit sözleşmesi).
  `ssh` ve `tar` sistemdekiler kullanılır (macOS'ta yerleşik; Windows'ta OpenSSH ve Git Bash ile gelir).
- Sunucu tarafı bash; sunucuda Node gerekmez.
- Mac'ler ARM, sunucu x86: imaj dizüstünde değil sunucuda build edilir.
- Sunucu artık tamamen temiz değil: dünkü elle yapılan yelken-egitim kurulumu (9100 portu, Docker'sız) duruyor.

## 4. Değerlendirilen yaklaşımlar

| Yaklaşım | Özet | Artı | Eksi |
|---|---|---|---|
| **A. Kaynağı gönder, sunucuda build et (SEÇİLDİ)** | `git archive` ile paket → ssh → sunucudaki `sdlc-remote` build eder, yedek alır, başlatır, nginx/certbot | Mimari farkı sorun değil, ek bağımlılık yok, sunucunun git erişimi gerekmez | Build sunucunun CPU'sunu kullanır |
| B. Dizüstünde imaj build edip `docker save | ssh docker load` | Sunucuda build yok | ARM → x86 çapraz build yavaş ve hataya açık; büyük aktarım |
| C. Ara imaj deposu (registry) | Standart yol | Claude dışında yeni bağımlılık — ekip istemedi |
| D. Sunucu kodu git'ten çeker | Basit gönderim | Her repoya sunucu erişim anahtarı; şirket içi git'te zor |

Önizleme için: **dizüstünde, aynı compose ile Docker (seçildi)** — sunucuyla eşdeğer, veritabanı kendiliğinden
gelir, Docker dosyası hataları sunucuya gitmeden yakalanır. Alternatif (Docker'sız `npm run dev`/`dotnet run`)
yerel PostgreSQL kurulumu ister ve sunucudaki gerçek yapıyı denemez; reddedildi.

Dizüstü tarafı dili: **Node (Claude kararı)**, Plan 1 ile tutarlı, Windows'ta da aynı çalışır.

## 5. Ekibin bu turda verdiği kararlar

- Lokal önizleme zorunlu değil: Claude önerir, ama `merge` ve `deploy` önizleme yapılmadan da çalışır
  (kabul testleri deploy sırasında dev ortamında yine koşar). `merge`'ün mevcut koşulları değişmez.
- Elle geri almada veritabanı yalnız kullanıcının açık onayıyla geri yüklenir; otomatik geri dönüşte her zaman.

- Önizleme lokalde; dev ortamı ekip + müşteri test ortamı; sunucuda proje başına tek ortam (`dev`).
- Deploy sırasında bakım sayfası yok; geri dönüşte deploy ile geri dönüş arasında yazılmış verinin kaybolması
  göze alındı.
- Deploy sonrası kabul testlerinin tamamı (kayıt oluşturanlar dahil) dev ortamına karşı çalışır; dev'de test
  verisi oluşması sorun değil.
- Yaklaşım A.

## 6. Tasarım

### 6.1 Uçtan uca akış (ana tasarım 5.2'nin yeni hali)

```
... 5. Geliştirme biter (testler, ac-check, baseline güncellemesi, commit + push)
 6. Claude: "Bilgisayarında açayım mı?" (önerilir, zorunlu değil) → sdlc preview
    → docker-check → lokal build + up → kabul testleri localhost'a karşı → http://localhost:<port>
    Başarılıysa durum "Önizlemede". Kullanıcı dener; düzeltme isterse geliştirmeye döner (preview tekrar).
 7. ONAY 2: "onaylıyorum" → sdlc merge (değişmedi). Lokal önizleme durdurulur (sdlc preview --stop).
 8. "deploy et" → sdlc deploy (main'den) → ... → başarılıysa dev adresi + sonuç raporu;
    birleştirilmiş ve henüz canlıda olmayan işlerin durumu "Canlıda (dev)" olur (commit + push, komutun içinde).
    Başarısızsa geri dönüş yapılmış olarak rapor; durumlar değişmez.
```

"Deploy et" iş branch'indeyken söylenirse: iş onaylı ve geliştirme bitmişse önce merge, sonra deploy (mevcut
6. adım mantığı). Onay yoksa ya da geliştirme bitmemişse deploy yapılmaz, nedeni söylenir.

### 6.2 Proje ayarları (`.sdlc/config.json` eklemeleri)

```json
{
  "domain": null,
  "deploy": {
    "host": "93.93.105.91",
    "user": "deploy",
    "service": "web",
    "port": 8080
  },
  "acceptanceCommand": "npx playwright test"
}
```

- `deploy.host` zorunlu (deploy için), `user` varsayılan `deploy`, `service` varsayılan `web`, `port`
  (container içinde `service`'in dinlediği port) varsayılan `8080`.
- Sunucu bilgisi projede (git'te) durur; ekipteki herkes aynı sunucuya deploy eder. Gizli bilgi içermez.
- `acceptanceCommand` deploy ve preview için **zorunlu**; yoksa iki komut da "Bu projede kabul testi komutu
  tanımlı değil; deploy (ve önizleme) kabul testleri olmadan yapılamaz." diye durur. Komut, hedef adres
  `BASE_URL` ortam değişkeniyle verilerek çalıştırılır (Playwright config'i `BASE_URL`'i okumalı — sözleşme).
- `healthPath` (mevcut, varsayılan `/`): sağlık kontrolünün istek yolu; 2xx/3xx sağlıklı sayılır.

### 6.3 Docker sözleşmesi ve `sdlc docker-check`

Proje kökünde `docker-compose.yml` (ya da `compose.yml`) olmalı ve:
1. `deploy.service` adında bir servis olmalı; uygulama container içinde `deploy.port`'ta HTTP dinlemeli.
2. Hiçbir serviste `ports:` olmamalı (portları deploy katmanı verir; böylece projeler çakışmaz).
3. `container_name` kullanılmamalı (compose proje adı `<proje>-dev` ile ayrışma bozulmasın).
4. Veritabanı varsa servis adı `db`, imaj `postgres:*`, verisi adlandırılmış bir volume'da; `POSTGRES_DB` ve
   `POSTGRES_USER` tanımlı. Yedek ve geri yükleme bu servise `docker compose exec` ile yapılır.
5. Bind mount (host yolu bağlama) olmamalı (sunucuda yol yok; yalnız adlandırılmış volume).
6. Migration'lar uygulama açılırken otomatik çalışmalı (örn. .NET'te `Database.Migrate()`); deploy ayrı bir
   migration komutu çalıştırmaz.
7. Gizli değerler compose'a yazılmaz; `env_file: .env` ile okunur (dosya yoksa da çalışabilmeli:
   `required: false`).

`sdlc docker-check` dizüstünde `docker compose config --format json` çıktısını okuyup bu kuralları denetler
(YAML ayrıştırıcısı gerekmez), ihlalleri Türkçe listeler, exit 1. `preview` ve `deploy` bunu ilk adımda çağırır.
Dosyalar yoksa ya da kurala uymuyorsa Claude (deploy skill'i) bunları projeye özel yazar; bu kod değişikliği
olduğu için bir CR içinde yapılır (yelken-egitim için ilk iş: "Docker ile yayın" CR'ı).

### 6.4 `sdlc preview` (dizüstü)

- İş branch'inde (cr/ veya brd/), onaylı işte çalışır; temiz ağaç şartı yok (geliştirici denemesi), ama
  "Önizlemede" durumuna yalnız temiz ve push edilmiş ağaçta geçirir.
- Compose proje adı `<proje-slug>-preview`; deploy katmanının ürettiği geçici override dosyası `web`'i
  `127.0.0.1:<boş port>`'a bağlar (port sabit değil; bulunan boş port). Override dosyası repoya girmez
  (`.sdlc/` altında, `.gitignore`'da).
- `docker compose build && up -d` → sağlık kontrolü → `acceptanceCommand` (`BASE_URL=http://localhost:<port>`).
- Testler geçerse `set-status Önizlemede` + commit + push, adres raporlanır; container'lar açık kalır.
  Geçmezse container'lar açık kalır (kullanıcı/Claude bakabilsin), durum değişmez, test özeti raporlanır.
- `sdlc preview --stop`: o projenin preview compose'unu `down` yapar (volume'lar kalır; `--clean` ile silinir).
- Lokal veritabanı her önizlemede sıfırlanmaz; projenin seed verisi (varsa) uygulama açılışında yüklenir.

### 6.5 `sdlc deploy` (dizüstü)

Ön kontroller (biri başarısızsa sunucuya hiç bağlanmadan durur):
1. Branch `main`, çalışma ağacı temiz, `main` = `origin/main` (önce fetch; origin yoksa deploy yapılmaz).
2. `deploy.host` ve `acceptanceCommand` tanımlı; `docker-check` temiz.
3. `testCommand` geçer.

Sunucu adımı: `git archive HEAD` tar akışı `ssh deploy@host sdlc-remote deploy <proje> <sürüm-id>`'nin stdin'ine
verilir (`sürüm-id` = `YYYYMMDD-HHMMSS-<kısa-sha>`). `sdlc-remote` çıktısı satır satır, son satırı JSON
(adres, port, sonuç) olacak şekilde okunur.

Sonrası:
4. Yayındaki sürüm kontrolü: genel adreste `GET /__sdlc/release` → dönen `sha` deploy edilen commit olmalı
   (nginx bu yolu sürüm klasöründeki `release.json`'dan sunar; uygulama değişikliği gerekmez).
5. `acceptanceCommand`, `BASE_URL=<dev adresi>` ile.
6. 4 veya 5 başarısızsa `ssh ... sdlc-remote rollback <proje>`; rapor "geri alındı" der.
7. Başarılıysa: main'e birleşmiş ve durumu `Onaylandı`/`Geliştirmede`/`Önizlemede` olan iş kalemleri `Canlıda (dev)` yapılır,
   INDEX güncellenir, komutun kendisi commit + push eder (main'e doğrudan commit yalnız bu komutun içinden; hook
   Claude'un elle commit'ini yine engeller).

Süre ve yarıda kalma: sunucu build'i ve kabul testleri uzun sürebilir; deploy skill'i komutu arka planda
çalıştırır (Claude'un komut zaman aşımı devreye girmez) ve bitince sonucu raporlar. Dizüstü süreci sunucu yeni
sürüme geçtikten sonra yarıda kesilirse (bilgisayar kapandı, kullanıcı durdurdu) sunucu bu sürümü
`doğrulanmadı` olarak işaretli tutar; sonraki `sdlc deploy` ya da `sdlc deploy --status` bunu söyler ve
kullanıcıya "doğrula" (kabul testlerini yeniden çalıştır) ya da "geri al" seçeneğini sunar. Yeni bir deploy,
`doğrulanmadı` durumdaki sürümün üstüne bu soru cevaplanmadan yapılmaz.

SSH: `BatchMode=yes` (şifre sorulmaz; anahtar yoksa açık hata ve kullanıcıya yapılacak adım), ilk bağlantıda
`StrictHostKeyChecking=accept-new`. guard-remote engellemez, çünkü Claude'un Bash komutunda `ssh` geçmez.

### 6.6 `sdlc-remote` (sunucu, `/srv/projects/.sdlc/bin/sdlc-remote`, bash, `deploy` kullanıcısıyla)

Dizin: `/srv/projects/<proje>/dev/` → `releases/<sürüm-id>/`, `current` (sembolik bağ), `previous`,
`backups/<sürüm-id>.dump`, `.env` (gizli değerler, 600), `deploy.log`.
`<proje>` = `config.name`'den türetilen slug (yelken-egitim).

Proje başına kilit (`flock`): aynı projeye aynı anda iki deploy olmaz; ikinci "başka bir deploy sürüyor" der.

`deploy <proje> <sürüm-id>` (stdin: tar):
1. Sürüm klasörüne aç; `.env`'i bağla; `release.json` yaz (sha, sürüm-id, tarih, deploy eden).
2. Port: `/srv/projects/ports.tsv` (`<proje>\t<ortam>\t<iç-port>\t<dış-port>`), kilitli okuma/yazma; projeye
   bir kez atanır, hep aynı kalır; aralık 20000–29999; sistemde dinlenen portlarla çakışanı atlar.
3. Çalışan sürüm ve `db` varsa: `pg_dump -Fc` yedeği `backups/`'a. Yedek alınamazsa deploy durur.
4. Override dosyası: `web` → `127.0.0.1:<iç-port>:<deploy.port>`. `docker compose -p <proje>-dev build`
   (başarısızsa çalışan sürüme dokunmadan durur) → `up -d --remove-orphans`.
5. Sağlık kontrolü `http://127.0.0.1:<iç-port><healthPath>`, 90 sn'ye kadar tekrar.
6. nginx: yalnız `/etc/nginx/sdlc-sites/<proje>-dev.conf` yazılır (dizinin sahibi `deploy`; kurulumda
   nginx'e tek bir `include /etc/nginx/sdlc-sites/*.conf;` satırı eklenir, böylece deploy kullanıcısı başka
   hiçbir nginx dosyasına yazamaz). Yazmadan önce çakışma kontrolü: aynı `server_name`'i ya da aynı dış portu
   kullanan sdlc dışı bir nginx sitesi veya dinleyen süreç varsa deploy durur ve çakışmayı raporlar (başkasının
   dosyasına dokunmaz). Eski dosya saklanır, `sudo nginx -t` başarısızsa geri konur ve deploy başarısız sayılır; `sudo systemctl reload nginx`.
   - Domain varsa ve DNS kaydı sunucu IP'sini gösteriyorsa: 80/443 `server_name <domain>`; sertifika yoksa
     `sudo certbot certonly --webroot` ile alınır; yenileme certbot'un zamanlayıcısıyla.
   - Domain yoksa ya da DNS henüz göstermiyorsa: `listen <dış-port>` (HTTP), adres `http://<ip>:<dış-port>`;
     rapor bunu ve DNS durumunu söyler. ufw etkinse dış port için izin eklenir (yalnız bu port).
   - Her iki durumda `location = /__sdlc/release` → `current/release.json`.
7. 5 veya 6 başarısızsa otomatik `rollback`.
8. `previous` ← eski `current`, `current` ← yeni; son 5 sürüm ve son 5 yedek tutulur. `deploy.log`'a satır.

`rollback <proje>`: yeni container'ları durdur → yedek varsa `db`'yi o yedekten geri yükle (`pg_restore --clean
--if-exists`, şema + veri) → `previous` sürümle `up -d` → sağlık kontrolü → nginx'i önceki dosyaya döndür →
`current` ← `previous` → günlük. İlk deploy'da `previous` yoksa: container'lar durdurulur, nginx dosyası
kaldırılır, rapor "ilk deploy başarısız, ortam kapatıldı" der.

`rollback <proje> --app-only`: aynı adımlar, veritabanı geri yüklenmeden (elle geri alma için).

**Otomatik ve elle geri alma (ekip kararı):** Deploy hemen başarısız olduğunda yapılan otomatik geri dönüş
veritabanını her zaman yedekten geri yükler. Kullanıcının sonradan istediği elle geri alma
(`sdlc deploy --rollback`) varsayılan olarak yalnız uygulamayı önceki sürüme döndürür; veritabanı yalnız
`--with-db` ile geri yüklenir. Deploy skill'i bunu kullanmadan önce yedeğin tarihini ve o tarihten sonra
girilen verilerin silineceğini sade dille söyler ve açık onay ister. (Uygulama önceki sürüme dönerken
veritabanı yeni şemada kalırsa önceki sürüm açılmayabilir; sağlık kontrolü başarısız olursa skill bunu söyler
ve `--with-db` seçeneğini önerir.)

`status <proje>`: çalışan sürüm, adres, son 5 deploy satırı (deploy skill'inin "canlıda hangi sürüm var?" cevabı).
`env-set <proje>` (stdin: KEY=VALUE satırları): `.env`'e ekler/günceller; bir sonraki deploy'da etkin olur.
`add-key` (stdin: public key): `deploy` kullanıcısının `authorized_keys`'ine ekler (ekibe yeni üye).

Sunucuya elle bağlanmadan işlem yapılabilsin diye dizüstünde karşılıkları: `sdlc deploy --status`,
`sdlc deploy --rollback`, `sdlc env set` (değerleri dizüstündeki gitignore'lu `.sdlc/secrets.env`
dosyasından okur; değerler sohbete yazılmaz), `sdlc server add-key <dosya>`.

### 6.7 `sdlc server-setup --host <ip> --email <e-posta>` (bir kez, root ile)

Ön koşul: kullanıcı kendi dizüstündeki SSH anahtarıyla sunucuya root girişini kendisi açmış olmalı (Claude şifre
girmez). Komut kurulum betiğini `ssh root@host bash -s` ile çalıştırır; betik idempotent:
1. Ubuntu 22.04/24.04 ya da Debian 12 değilse durur.
2. Docker Engine + compose eklentisi (Docker'ın resmi apt deposundan), nginx, certbot kurar (kuruluysa dokunmaz).
3. `deploy` kullanıcısı (docker grubunda), `/etc/sudoers.d/sdlc`: yalnız `nginx -t`, `systemctl reload nginx`,
   `certbot certonly --webroot ...`, `ufw allow <port>/tcp`.
4. `/srv/projects` (sahibi deploy), `ports.tsv`, `/srv/projects/.sdlc/bin/sdlc-remote`,
   `/etc/nginx/sdlc-sites/` (sahibi deploy) + nginx'e include satırı, `/var/www/sdlc-acme` (certbot webroot). Let's Encrypt hesabı `--email` ile (kullanım koşullarını kabul,
   komutu çalıştıran kullanıcının açık talebiyle).
5. Çalıştıran kişinin public key'ini `deploy`'a ekler.
6. Mevcut durumu raporlar ve **hiçbir şeyi silmez**: dinlenen portlar, nginx'teki sdlc dışı siteler, çalışan
   container'lar. (Dünkü yelken kurulumunu kaldırmak kullanıcının kararıdır; skill ne yapılacağını söyler.)
7. Rapor sonunda root SSH girişinin kapatılmasını önerir (kendisi kapatmaz).

`sdlc-remote` güncellemesi: betik deploy kullanıcısının dizininde durduğu için root gerekmez. `sdlc deploy` her
seferinde sunucudaki `sdlc-remote --version`'ı eklentideki betiğin sürümüyle karşılaştırır; farklıysa önce betiği
ssh ile günceller, sonra deploy'a geçer. Kurulum betiği (root işleri: paketler, sudoers, nginx include) değişirse
eklenti bunu ayrı bir "kurulum sürümü" ile işaretler ve `sdlc server-setup`'ın yeniden çalıştırılmasını ister.

Güvenlik notu: `deploy` kullanıcısı docker grubunda olduğu için pratikte sunucuda root'a yakın yetkiye sahiptir;
sudoers ve nginx dizini kısıtlamaları kazara zararı önler, kasıtlı kötüye kullanımı önlemez. Ekip içi dev
sunucusu için kabul edilen risk budur (ana tasarımdaki B1 kabulüyle aynı).

### 6.8 Skill ve şablon değişiklikleri

- Yeni `deploy` skill'i: preview / deploy / status / rollback / gizli değer akışlarını sade dille yürütür;
  docker-check ihlallerinde Docker dosyalarını sözleşmeye göre yazar (CR içinde); `acceptanceCommand` yoksa
  kabul testi altyapısını kurmayı önerir (CR içinde). Sonuçları raporlar: adres, sürüm, geçen/kalan testler,
  geri dönüş yapıldıysa ve veri kaybı olabileceği.
- Yeni `server-setup` skill'i: sunucu bilgisini ve e-postayı sorar, root SSH'nin nasıl açılacağını anlatır,
  komutu çalıştırır, raporu sade dille aktarır.
- `sdlc` skill'i: 5–6. adımlara preview, 8. adıma deploy; "deploy henüz kurulu değil" kuralı kaldırılır.
  "Sunucuya elle bağlanma; deploy, durum, geri alma yalnız `sdlc` komutlarıyla" kuralı kalır.
- `project-init`: `deploy.host`'u (ekipte bilinen sunucu), domain'i ve DNS kaydını sorar; `.gitignore`'a
  `.sdlc/secrets.env` ve `.sdlc/*.override.yml` ekler.
- `templates/project/CLAUDE.md` deploy satırı yeni kurala göre.

### 6.9 Hatalar ve raporlama

Her başarısızlıkta kullanıcıya: hangi adımda durduğu, sunucuda neyin değiştiği/değişmediği, geri dönüş yapıldıysa
çalışan sürüm, son 40 satır özet. Claude teknik ayrıntıyı özetler, ne yapacağını önerir.

## 7. Claude'un kararları (itiraz edilebilir)

- Sunucu bilgisi proje ayarında (`deploy.host`), git'te; ayrı ekip ayar dosyası yok.
- Domain yoksa `http://<ip>:<dış-port>`; domain + doğru DNS olunca bir sonraki deploy HTTPS'e geçer.
- Değişikliğin canlıda olduğunun kanıtı: `/__sdlc/release` sha kontrolü + yeni kabul testlerinin canlıda geçmesi.
- `acceptanceCommand` preview ve deploy için zorunlu; hedef `BASE_URL` ile verilir.
- Migration uygulama açılışında; deploy ayrı migration komutu çalıştırmaz.
- Gizli değerler dizüstünde gitignore'lu `.sdlc/secrets.env`, `sdlc env set` ile sunucuya; sohbete yazılmaz.
- Sürüm/yedek saklama: son 5. Sağlık bekleme süresi 90 sn. Port aralığı 20000–29999.
- Desteklenen sunucu: Ubuntu 22.04/24.04, Debian 12.
- Sunucu kurulumu mevcut hiçbir şeyi silmez; çakışmaları raporlar.
- Docker Desktop kurulumu Plan 4'te; Plan 2'de yalnız yokluğu tespit edilip söylenir.

## 8. Builder'a bırakılanlar

- `sdlc-remote` ve kurulum betiğinin iç yapısı, günlük ve `ports.tsv` ayrıntıları, nginx şablonunun tam metni.
- Lokal boş port bulma yöntemi, sağlık kontrolü tekrar aralığı.
- Testler: `sdlc-remote` için bash testleri (Docker gerektirmeyen kısımlar, sahte `docker`/`nginx`/`sudo` ile)
  ve CLI için `ssh`'i sahteleyen Node testleri; gerçek sunucuya karşı elle kabul senaryoları
  (`docs/elle-kabul.md`'ye eklenir).
- `docker-check` ihlal mesajlarının metni.
