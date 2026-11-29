# Plan 2 — Lokal Önizleme ve Dev Deploy Hattı Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `sdlc preview` (dizüstünde Docker ile önizleme), `sdlc deploy` (main → sunucudaki dev ortamı, doğrulama ve uygulama + veritabanı geri dönüşü), `sdlc server-setup` ve bunları yürüten skill'ler.

**Architecture:** Dizüstü tarafı mevcut `bin/sdlc.mjs`'e yeni alt komutlar ve `lib/` altında odaklı modüller olarak eklenir (Node, bağımlılıksız). Sunucu tarafı iki bash betiği: `server/sdlc-remote` (deploy kullanıcısıyla, her işi yapan tek giriş noktası) ve `server/setup.sh` (root ile bir kez). Dizüstü ile sunucu arasında tek kanal sistemdeki `ssh`; kaynak `git archive` tar akışıyla stdin'den gider, `sdlc-remote`'un son çıktı satırı JSON'dur.

**Tech Stack:** Node.js ≥ 20 (`node --test`), bash (sunucu), Docker Engine + compose v2 (≥ 2.24), nginx, certbot, OpenSSH.

**Spec:** `docs/superpowers/specs/2026-11-29-plan-2-deploy-hatti-design.md` (ana: `2026-11-28-sdlc-master-design.md`)

## Global Constraints

- Plan 1 ve 1b'nin tüm Global Constraints'i geçerli: bağımlılık yok, Node ≥ 20, macOS + Windows dizüstü, SDLC olmayan projede hook'lar `exit 0`, Türkçe mesajlar, testi atlatan bayrak yok, CLI sözleşmesi (başarı: stdout JSON + exit 0; hata: Türkçe stderr + exit 1), `gitRun` tek git çalıştırıcısı.
- Sunucuda proje başına tek ortam: `dev`. Dizin `/srv/projects/<proje>/dev/`; `<proje>` = `slugify(config.name)`.
- Sunucu betiği yolu `/srv/projects/.sdlc/bin/sdlc-remote`; nginx dizini `/etc/nginx/sdlc-sites/` (sahibi `deploy`); certbot webroot `/var/www/sdlc-acme`; port kaydı `/srv/projects/ports.tsv`, aralık 20000–29999.
- Saklama: son 5 sürüm, son 5 yedek. Sağlık bekleme süresi 90 sn; 2xx/3xx sağlıklı.
- Sürüm kimliği `YYYYMMDD-HHMMSS-<kısa-sha>`; yayındaki sürüm yolu `/__sdlc/release` (JSON: `sha`, `release`, `date`, `by`).
- Compose proje adları: sunucuda `<proje>-dev`, dizüstünde `<proje>-preview`.
- `acceptanceCommand` preview ve deploy için zorunlu; hedef adres `BASE_URL` ortam değişkeniyle verilir.
- Otomatik geri dönüş veritabanını her zaman geri yükler; elle geri alma yalnız `--with-db` ile.
- Önizleme zorunlu değil; `merge`'ün koşulları değişmez.
- Sunucu kurulumu hiçbir şeyi silmez. Desteklenen sunucu: Ubuntu 22.04/24.04, Debian 12.
- Gizli değerler `.sdlc/secrets.env` (gitignore'lu) → `sdlc env set`; değerler stdout'a/JSON'a hiç yazılmaz.
- Test dikişleri (yalnız testler için, kullanıcıya belgelenmez): `SDLC_SSH` (ssh yerine çalıştırılacak program), `SDLC_DOCKER` (docker yerine), sunucu betiğinde `SDLC_ROOT` (varsayılan `/srv/projects`), `SDLC_NGINX_DIR` (varsayılan `/etc/nginx/sdlc-sites`), `SDLC_ACME_DIR` (varsayılan `/var/www/sdlc-acme`). Bunlar testleri atlatmaz.
- Bash testleri Windows'ta `skip` edilir (`process.platform === 'win32'`); Node tarafı testleri her yerde çalışır.
- Mevcut 221 test yeşil kalmalı.

## Review Focus

1. İkinci bir proje deploy edildiğinde ilk projenin portu, nginx dosyası ve container'ları değişmemeli; aynı proje tekrar deploy edildiğinde aynı portu almalı.
2. Domain tanımlı ama DNS sunucuyu göstermiyorsa deploy başarısız sayılmamalı; `http://<host>:<dış-port>` ile açılmalı ve rapor DNS durumunu söylemeli. certbot başarısız olursa da aynı şekilde `http://<domain>` ile devam etmeli.
3. İlk deploy başarısız olursa (önceki sürüm yok) container'lar durmalı, nginx dosyası kaldırılmalı, rapor "ilk deploy başarısız, ortam kapatıldı" demeli.
4. Build başarısız olursa çalışan sürüme hiç dokunulmamalı: yedek geri yüklenmez, container'lar durdurulmaz, nginx değişmez.
5. Önceki sürüm `doğrulanmadı` durumundayken yeni deploy, sorulmadan yapılmamalı; `--verify` ya da `--rollback` sonrasında açılmalı.

---

### Task 1: Ayarlar, komut ortamı ve Docker sözleşmesi denetimi

**Files:**
- Modify: `lib/config.mjs`, `lib/run.mjs`, `bin/sdlc.mjs`, `templates/project/.sdlc/config.json`, `lib/init.mjs`
- Create: `lib/docker.mjs`, `templates/project/.gitignore`
- Test: `tests/config.test.mjs`, `tests/run.test.mjs`, `tests/docker.test.mjs`, `tests/init.test.mjs`

**Interfaces:**
- Produces:
  - `loadConfig(root)` dönüşüne `deploy: { host: string|null, user: string, service: string, port: number }` (varsayılanlar `null`, `'deploy'`, `'web'`, `8080`); `deploy` nesne değilse ya da `port` 1–65535 tamsayı değilse hata.
  - `projectSlug(config) -> string` (`lib/config.mjs`; `slugify(config.name)`).
  - `runCommand(cmd, cwd, env = {}) -> { ok, output }` — `env` süreç ortamına eklenir (Windows bash yolu dahil).
  - `lib/docker.mjs`:
    - `dockerBin() -> string` (`process.env.SDLC_DOCKER || 'docker'`)
    - `composeFile(root) -> string|null` (`docker-compose.yml` öncelikli, yoksa `compose.yml`)
    - `composeConfig(root, files = [composeFile(root)]) -> object` (`docker compose -f ... config --format json`; Docker yoksa/çalışmıyorsa `DockerError` mesajı "Docker kurulu değil veya çalışmıyor. Docker Desktop'ı açıp tekrar deneyin.")
    - `checkCompose(cfg, { service, port }) -> string[]` (ihlal listesi, Türkçe; spec 6.3'ün 1–5 ve 7. kuralları)
    - `hasDb(cfg) -> boolean` (`db` servisi var ve imajı `postgres` ile başlıyor)
  - CLI `docker-check` → `{ file, service, db: boolean, violations: [] }`; ihlal varsa exit 1, stderr'de her ihlal bir satır.
  - Proje şablonu `.gitignore`: `.sdlc/secrets.env` ve `.sdlc/*.override.yml`; `initProject`, `.gitignore` için `.gitattributes`'taki eksik satır ekleme davranışını kullanır.

- [ ] **Step 1: Testleri yaz**
  - `config`: `deploy` yokken varsayılanlar; `{"deploy":{"host":"1.2.3.4","port":3000}}` → `host '1.2.3.4'`, `port 3000`, `user 'deploy'`, `service 'web'`; `port: "80"` ve `port: 0` → hata; `projectSlug({name:'Yelken Eğitim'}) === 'yelken-egitim'`.
  - `run`: `runCommand('node -e "process.exit(process.env.X===\'1\'?0:1)"', dir, { X: '1' }).ok === true`.
  - `docker` (`checkCompose` saf JSON girdisiyle; Docker gerekmez):
    - Geçerli: `{services:{web:{image:'x',expose:['8080']},db:{image:'postgres:16',environment:{POSTGRES_DB:'a',POSTGRES_USER:'b'},volumes:[{type:'volume',source:'pg',target:'/var/lib/postgresql/data'}]}}}` → `[]`.
    - `web` yok → ihlal metni `"web"` içerir. `ports` olan servis → ihlal servis adını içerir. `container_name` → ihlal. `type:'bind'` volume → ihlal. `db` var ama `POSTGRES_USER` yok → ihlal. `env_file` dışında `environment` içinde `PASSWORD`/`SECRET`/`KEY` geçen anahtar → ihlal ("gizli değer compose'a yazılmamalı").
    - `hasDb`: `postgres:16` → true; `mysql` → false.
  - `docker` (sahte docker): `SDLC_DOCKER` bir betiğe işaret eder (`config --format json` → sabit JSON yazar); CLI `docker-check` geçerli JSON'da exit 0 ve `violations: []`; sahte docker exit 1 ise CLI exit 1 ve mesaj "Docker kurulu değil".
  - `init`: mevcut `.gitignore`'a (`node_modules`) iki satır eklenir, `node_modules` korunur; ikinci çalıştırmada değişmez.
- [ ] **Step 2: Çalıştır, FAIL gör** — `node --test tests/config.test.mjs tests/run.test.mjs tests/docker.test.mjs tests/init.test.mjs`
- [ ] **Step 3: Uygula** (yukarıdaki imzalarla; `docker-check` COMMANDS tablosuna).
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: deploy ayarları ve Docker sözleşmesi denetimi`

### Task 2: `sdlc preview`

**Files:**
- Create: `lib/preview.mjs`, `lib/health.mjs`
- Modify: `bin/sdlc.mjs`
- Test: `tests/preview.test.mjs`, `tests/health.test.mjs`

**Interfaces:**
- Consumes: Task 1'in `loadConfig`, `projectSlug`, `runCommand(cmd, cwd, env)`, `dockerBin`, `composeFile`, `composeConfig`, `checkCompose`; mevcut `crState`, `setStatus`, `upsertIndexRow`.
- Produces:
  - `lib/health.mjs`: `waitHealthy(url, { timeoutMs = 90000, intervalMs = 2000 }) -> Promise<{ ok: boolean, status: number|null }>` (2xx/3xx; `redirect: 'manual'`). CLI işleyicileri async olabilir: `main()` dönen Promise'i bekleyecek şekilde güncellenir (mevcut senkron komutlar etkilenmez).
  - `freePort() -> Promise<number>` (`lib/preview.mjs`; `net` ile 127.0.0.1:0).
  - `writeOverride(file, { service, hostPort, containerPort, bindHost = '127.0.0.1', envFile = null }) -> void` — compose override YAML'ı (elle yazılmış küçük metin; YAML kütüphanesi yok). Sunucu betiği aynı biçimi bash'te üretir (Task 3).
  - CLI `preview` → `{ url, project: '<slug>-preview', tests: 'passed'|'failed', status: 'Önizlemede'|null }`; `preview --stop` → `{ stopped: true }`; `preview --stop --clean` → volume'lar da silinir.
  - Akış: iş branch'i ve onaylı iş şartı (`approvalError`); `acceptanceCommand` yoksa hata (metin spec 6.2); `docker-check`; override `.sdlc/preview.override.yml` (secrets dosyası varsa `envFile: '.sdlc/secrets.env'`); `compose -p <slug>-preview -f <base> -f <override> build` → `up -d`; `waitHealthy(http://127.0.0.1:<port><healthPath>)`; `acceptanceCommand` `BASE_URL=http://localhost:<port>`; geçti + ağaç temiz + push edilmiş (`unpushedFiles` boş) → `set-status Önizlemede` + INDEX + commit + (origin varsa) push. Testler başarısızsa exit 1, container'lar açık kalır, stderr son 40 satır.
- [ ] **Step 1: Testleri yaz**
  - `health`: yerel `http.createServer` 200 → `ok: true`; 500 dönen sunucu, `timeoutMs: 300` → `ok: false, status: 500`; kapalı port → `ok: false, status: null`.
  - `writeOverride`: çıktıda `"127.0.0.1:23456:8080"` ve servis adı; `envFile` verilince `env_file` satırı; verilmezse yok.
  - CLI (sahte docker: alt komutları bir log dosyasına yazar, `config` için geçerli JSON döner; `up -d`'de override dosyasındaki `127.0.0.1:<port>` değerini okuyup o porta arka planda küçük bir node HTTP sunucusu başlatır, `down`'da durdurur):
    - Onaylı `cr/002-x` + `acceptanceCommand: 'node -e "process.exit(process.env.BASE_URL.startsWith(\'http://localhost:\')?0:1)"'` → exit 0, `tests: 'passed'`, doküman `Durum: Önizlemede`, docker log'unda `-p deneme-preview` ve `build` önce `up -d` sonra.
    - `acceptanceCommand: null` → exit 1, stderr "kabul testi komutu tanımlı değil".
    - Taslak CR → exit 1 (onay mesajı).
    - Kabul komutu exit 1 → CLI exit 1, durum değişmez, docker log'unda `down` yok.
    - `preview --stop` → log'da `down`; `--clean` → `down -v`.
- [ ] **Step 2: FAIL gör** — `node --test tests/health.test.mjs tests/preview.test.mjs`
- [ ] **Step 3: Uygula**
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: sdlc preview ile dizüstünde Docker önizleme`

### Task 3: `sdlc-remote` — deploy çekirdeği

**Files:**
- Create: `server/sdlc-remote`, `tests/remote/fakes/{docker,sudo,curl,ss,nginx,systemctl,certbot,ufw}` (çalıştırılabilir sahte betikler), `tests/remote-deploy.test.mjs`

**Interfaces:**
- Produces (betik sözleşmesi; Task 5 ve 6 bunlara dayanır):
  - `sdlc-remote --version` → tek satır `SDLC_REMOTE_VERSION` (betikteki sabit; ilk değer `1`).
  - `sdlc-remote deploy <proje> <sürüm-id> --service <ad> --port <n> --health <yol> [--domain <d> --https] --by <isim>`; stdin: tar.
  - Çıktı: ilerleme satırları (`> ...`, Türkçe) ve **son satır** tek satır JSON: `{"ok":true,"release":"…","url":"…","port":<dış>,"https":bool,"dns":"ok"|"yok"|"tanımsız","cert":"var"|"alındı"|"alınamadı"|null,"verified":false}` ya da `{"ok":false,"stage":"lock|unpack|backup|build|up|health|nginx","rolledBack":bool,"firstDeploy":bool,"message":"…"}`. Exit kodu `ok` ile tutarlı (0/1).
  - Durum dosyası `<ortam>/state.json`: `{"current":"<id>","previous":"<id>|null","verified":bool,"ports":{"internal":n,"external":n}}`.
- Davranış (spec 6.6 adım 1–8, otomatik rollback dahil):
  - Sürüm klasörü: tar `releases/<id>/`'e açılır; `<ortam>/.env` (yoksa boş, 600) sürüm klasörüne `.env` sembolik bağıyla bağlanır; `release.json` yazılır; override dosyası (`web` → `127.0.0.1:<iç>:<port>`) Task 2'deki `writeOverride` ile aynı biçimde `releases/<id>/sdlc.override.yml`.
  - Kilit: `mkdir <ortam>/.lock` (+ içine pid); varsa ve pid yaşıyorsa `stage:"lock"`, mesaj "Bu projede başka bir deploy sürüyor."; pid ölüyse kilidi devral. Çıkışta trap ile kaldır.
  - `state.json`'da `verified:false` varsa: `stage:"lock"`, mesaj "Önceki sürüm doğrulanmadı; önce doğrulayın ya da geri alın." (Task 6'nın `confirm`/`rollback`'i açar).
  - Port: `ports.tsv` kilitli (`mkdir ports.lock`); yoksa iç ve dış port için aralıktan `ss -ltn`'de dinlenmeyen ve dosyada olmayan ilk iki port.
  - Yedek: yalnız çalışan sürüm varsa ve compose'ta `db` varsa: `docker compose -p <p>-dev exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > backups/<id>.dump`; boş/başarısız → `stage:"backup"`, hiçbir şey değişmez.
  - Build başarısız → `stage:"build"`, `rolledBack:false`, çalışan sürüme dokunulmaz.
  - nginx dosyası `<NGINX_DIR>/<proje>-dev.conf`; çakışma kontrolü: `/etc/nginx` altında (`SDLC_NGINX_ETC`, varsayılan `/etc/nginx`) `<NGINX_DIR>` dışındaki dosyalarda aynı `server_name <domain>` ya da `listen <dış-port>` → `stage:"nginx"` ve çakışan dosya yolu mesajda.
  - Domain + `--https`: önce 80 bloğu (`/.well-known/acme-challenge/` → `SDLC_ACME_DIR`), reload, sertifika yoksa `sudo certbot certonly --webroot -w <acme> -d <domain> --non-interactive`; başarılıysa 443 + 80→443 yönlendirme; başarısızsa `cert:"alınamadı"` ve `http://<domain>` (başarısızlık değil). Domain yoksa ya da `--https` yoksa `listen <dış>`; ufw etkinse (`sudo ufw status` "active") `sudo ufw allow <dış>/tcp`.
  - Her blokta `location = /__sdlc/release { alias <ortam>/current/release.json; }`.
  - Sağlık ya da nginx başarısız → otomatik rollback (veritabanı dahil); önceki sürüm yoksa container'lar `down`, nginx dosyası silinir, reload, `firstDeploy:true`.
  - Başarı: `current`/`previous` sembolik bağları, `state.json` `verified:false`, son 5 sürüm/yedek dışındakiler silinir, `deploy.log`'a tek satır (`tarih\tsürüm\tby\tsonuç`).
- [ ] **Step 1: Testleri yaz** (`tests/remote-deploy.test.mjs`; her test geçici `SDLC_ROOT`/`SDLC_NGINX_DIR`/`SDLC_NGINX_ETC`/`SDLC_ACME_DIR`, `PATH=<fakes>:$PATH`; sahte `docker` davranışı ve log'u ortam değişkenleriyle (`FAKE_DOCKER_LOG`, `FAKE_BUILD_FAIL=1`, `FAKE_HAS_DB=1`); sahte `curl` `FAKE_HEALTH=200|500` döner; sahte `sudo` argümanlarını çalıştırır ve log'lar; tar girdisi testte `git archive` ile üretilir)
  - İlk deploy başarılı: son satır `ok:true`, `port` 20000–29999 aralığında, `ports.tsv`'de bir satır, `<NGINX_DIR>/deneme-dev.conf` `listen <port>` ve `/__sdlc/release` içerir, `current/release.json` `sha` içerir, `state.json` `verified:false`.
  - Aynı proje ikinci deploy (`state.json` önce `verified:true` yapılarak): aynı `port`; `previous` ilk sürüm; `db` varken `backups/<id>.dump` oluşur.
  - İkinci proje `diger`: farklı port; `deneme-dev.conf` içeriği değişmez.
  - `FAKE_BUILD_FAIL=1`: `stage:"build"`, `rolledBack:false`, `current` değişmez, docker log'unda `down` ve `pg_restore` yok.
  - `FAKE_HEALTH=500` ikinci deploy'da: `rolledBack:true`, docker log'unda `pg_restore` ve önceki sürümle `up`; `current` = önceki.
  - `FAKE_HEALTH=500` ilk deploy'da: `firstDeploy:true`, nginx dosyası yok, log'da `down`.
  - `verified:false` iken deploy: `stage:"lock"`, mesaj "doğrulanmadı".
  - Başka bir nginx dosyasında `server_name ornek.com` varken `--domain ornek.com --https`: `stage:"nginx"`, mesaj dosya yolunu içerir, o dosya değişmez.
  - `--domain ornek.com --https` + sahte certbot başarısız: `ok:true`, `cert:"alınamadı"`, `url` `http://ornek.com`.
  - 7 başarılı deploy sonrası `releases/` altında 5 klasör.
  - `--version` → `1`.
- [ ] **Step 2: FAIL gör** — `node --test tests/remote-deploy.test.mjs`
- [ ] **Step 3: Uygula** (`set -euo pipefail`; JSON'u `printf` ile, değerleri kaçışlayan küçük bir bash fonksiyonu üzerinden; jq kullanılmaz)
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: sunucu deploy betiği (sdlc-remote deploy)`

### Task 4: `sdlc-remote` — geri alma, doğrulama, durum, gizli değer, anahtar

**Files:**
- Modify: `server/sdlc-remote`
- Test: `tests/remote-ops.test.mjs`

**Interfaces:**
- Consumes: Task 3'ün dizin düzeni, `state.json`, son satır JSON kuralı, sahte betikler.
- Produces:
  - `rollback <proje> [--app-only]` → `{"ok":bool,"current":"<id>","dbRestored":bool,"backup":"<id>|null","backupDate":"…|null","message":"…"}`. `previous` yoksa `ok:false`, "Geri dönülecek önceki sürüm yok." Varsayılan (bayraksız) veritabanını `previous`'a geçilirken alınmış yedekten geri yükler (`backups/<current-id>.dump`); `--app-only` yüklemez. Geri dönüşten sonra `state.json` `current`←`previous`, `previous`←null, `verified:true`.
  - `confirm <proje>` → `state.json` `verified:true`; `{"ok":true}`.
  - `status <proje>` → `{"ok":true,"current":…,"previous":…,"verified":bool,"url":…,"log":[son 5 satır]}`; ortam yoksa `{"ok":true,"current":null}`.
  - `backup-info <proje>` → `{"ok":true,"backup":"<id>|null","date":"…|null"}` (elle `--with-db` öncesi skill'in söyleyeceği tarih).
  - `env-set <proje>` (stdin `KEY=VALUE` satırları; `#` ve boş satırlar atlanır; geçersiz anahtar `^[A-Za-z_][A-Za-z0-9_]*$` değilse `ok:false`) → `.env` (izin 600) içinde anahtar başına günceller/ekler; `{"ok":true,"keys":["A","B"]}` — değerler hiçbir çıktıda yer almaz.
  - `add-key` (stdin tek satır public key; `ssh-` ya da `ecdsa-` ile başlamalı) → `~/.ssh/authorized_keys`'e (testte `SDLC_AUTH_KEYS`) yoksa ekler; `{"ok":true,"added":bool}`.
- [ ] **Step 1: Testleri yaz**
  - İki başarılı deploy (Task 3 yardımcılarıyla) sonrası `rollback deneme --app-only`: `dbRestored:false`, `current` = ilk sürüm, docker log'unda `pg_restore` yok.
  - Aynı kurulumda bayraksız `rollback`: `dbRestored:true`, log'da `pg_restore --clean --if-exists`.
  - `previous` yokken `rollback`: `ok:false`, mesaj "önceki sürüm yok".
  - `verified:false` → `confirm` → `verified:true`; ardından `deploy` açılır.
  - `env-set`: stdin `A=1\nB=x y\n#c\n` → `keys:["A","B"]`, dosya izni `600`, stdout'ta `x y` geçmez; ikinci `A=2` → dosyada tek `A=2`. Geçersiz `1A=2` → `ok:false`.
  - `add-key`: aynı anahtar iki kez → `added:true` sonra `added:false`, dosyada tek satır; `merhaba` → `ok:false`.
  - `status` ortam yokken `current:null`.
- [ ] **Step 2: FAIL gör** — `node --test tests/remote-ops.test.mjs`
- [ ] **Step 3: Uygula**
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: sunucu betiğinde geri alma, doğrulama, durum ve gizli değerler`

### Task 5: `sdlc deploy` — ana akış

**Files:**
- Create: `lib/remote.mjs`, `lib/deploy.mjs`
- Modify: `bin/sdlc.mjs`, `lib/analysis.mjs`
- Test: `tests/deploy.test.mjs`, `tests/analysis.test.mjs`

**Interfaces:**
- Consumes: Task 1 (`loadConfig().deploy`, `projectSlug`, `runCommand(…, env)`, `composeConfig`, `checkCompose`, `hasDb`), Task 2 (`waitHealthy`), Task 3/4 betik sözleşmesi.
- Produces:
  - `lib/remote.mjs`:
    - `sshBin() -> string` (`process.env.SDLC_SSH || 'ssh'`)
    - `sshArgs({ host, user }) -> string[]` (`-o BatchMode=yes -o StrictHostKeyChecking=accept-new <user>@<host>`)
    - `runRemote(deployCfg, remoteArgs: string[], { input?: Buffer|string, onLine?: (l) => void }) -> Promise<{ code, lines: string[], result: object|null }>` — `result` son satırın JSON'u; JSON değilse `null`. Uzak komut tek bir argüman olarak `'/srv/projects/.sdlc/bin/sdlc-remote' + kaçışlanmış argümanlar` geçer.
    - `ensureRemoteScript(deployCfg) -> Promise<{ updated: boolean }>` — `--version` eklentideki `server/sdlc-remote`'un `SDLC_REMOTE_VERSION`'ıyla aynı değilse betiği stdin ile `cat > …new && chmod 755 && mv` komutuyla yükler. Ayrıca `/srv/projects/.sdlc/setup-version` okunur; eklentideki `server/setup.sh`'nin `SDLC_SETUP_VERSION`'ından küçükse hata: "Sunucu kurulumu eski; 'sdlc server-setup' ile güncelleyin." (Task 7 bu sabiti ve dosyayı üretir; bu task'ta `server/setup.sh` yoksa kontrol `1` varsayar.)
    - SSH bağlantı hatası (exit 255) → "Sunucuya bağlanılamadı (<user>@<host>). SSH anahtarınızın sunucuya eklendiğinden emin olun." 
  - `lib/analysis.mjs`: `markLive(root, date) -> string[]` — `cr/` ve `brd/` dokümanlarından numarası `000` olmayan ve durumu `Onaylandı|Geliştirmede|Önizlemede` olanları `Canlıda (dev)` yapar, INDEX satırlarını günceller; değişen kimlikleri döner (`['BRD-001','CR-002']`).
  - CLI `deploy` → `{ url, release, sha, https, dns, cert, tests: 'passed', live: string[], rolledBack: false }`; başarısızlıkta exit 1 ve stderr: aşama, geri dönüş yapıldı mı, çalışan sürüm, son 40 satır.
  - Akış (spec 6.5): ön kontroller sunucuya bağlanmadan (branch `main`, temiz, fetch sonrası `main`=`origin/main`, origin yoksa "Deploy için ortak git deposu (origin) gerekli.", `deploy.host` yoksa "Bu projede sunucu tanımlı değil (.sdlc/config.json → deploy.host).", `acceptanceCommand`, `docker-check`, `testCommand`) → `ensureRemoteScript` → DNS: domain varsa `dns.lookup(domain)` ve `dns.lookup(host)` aynı adresse `--https`, değilse `dns:"yok"` bilgisiyle HTTP → `git archive --format=tar HEAD` stdin → `deploy` → `GET <url>/__sdlc/release` `sha` = HEAD (değilse başarısız) → `acceptanceCommand` (`BASE_URL=<url>`) → başarısızsa `rollback` (bayraksız: veritabanı dahil) ve exit 1 → başarılıysa `confirm`, `markLive`, commit `docs: <kimlikler> canlıda (dev)` + push (değişen yoksa commit yok).
- [ ] **Step 1: Testleri yaz** (sahte ssh: argümanları ve stdin'i log'a yazar, `FAKE_REMOTE_*` ortam değişkenlerine göre uzak komut adına sabit çıktı verir; `deploy` çıktısındaki `url`, testin açtığı yerel HTTP sunucusudur ve `/__sdlc/release` için `FAKE_SHA` döner)
  - `markLive`: `BRD-001` `Geliştirmede`, `CR-002` `Önizlemede`, `CR-003` `Taslak`, `CR-000` `Onaylandı` → dönüş `['BRD-001','CR-002']`; `CR-003` ve `CR-000` değişmez; INDEX iki satırı `Canlıda (dev)`.
  - İş branch'inde `deploy` → exit 1 "yalnız ana sürümden (main)"; ssh log'u boş.
  - Kirli ağaç / `main` origin'in gerisinde / `deploy.host` yok / `acceptanceCommand` yok → her biri exit 1, ssh log'u boş.
  - Başarılı yol: ssh log'unda sırayla `--version`, `deploy deneme <id> --service web --port 8080 --health /` (ardından `--by Test Kullanici`), `confirm deneme`; stdin tar (ilk 512 bayt içinde `README.md`); kabul komutu `BASE_URL` ile çalışır; JSON `live` doğru; main'de yeni commit `docs: BRD-001 canlıda (dev)` ve origin'e push edilmiş.
  - Uzak `deploy` `ok:false, stage:"build"` → exit 1, stderr "build", ssh log'unda `rollback` yok, doküman durumları değişmez.
  - `/__sdlc/release` yanlış sha → `rollback deneme` (bayraksız) çağrılır, exit 1, stderr "geri alındı".
  - Kabul komutu exit 1 → aynı şekilde rollback, durumlar değişmez.
  - Uzak `--version` `0` → önce betik yükleme komutu (stdin `server/sdlc-remote` içeriği) sonra deploy.
  - Sahte ssh exit 255 → stderr "Sunucuya bağlanılamadı".
- [ ] **Step 2: FAIL gör** — `node --test tests/deploy.test.mjs tests/analysis.test.mjs`
- [ ] **Step 3: Uygula**
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: sdlc deploy ile dev ortamına deploy, doğrulama ve otomatik geri dönüş`

### Task 6: Deploy işlemleri: durum, doğrulama, elle geri alma, gizli değerler, anahtar

**Files:**
- Modify: `bin/sdlc.mjs`, `lib/deploy.mjs`
- Test: `tests/deploy-ops.test.mjs`

**Interfaces:**
- Consumes: Task 5'in `runRemote`, `ensureRemoteScript`, deploy doğrulama adımları (release kontrolü + kabul testleri; aynı fonksiyon yeniden kullanılır, kopyalanmaz); Task 4'ün uzak komutları.
- Produces (CLI):
  - `deploy --status` → uzak `status` JSON'u olduğu gibi + `project`.
  - `deploy --verify` → yalnız `verified:false` iken; release kontrolü + kabul testleri → geçerse `confirm` + `markLive` commit/push → `{ verified: true, live }`; geçmezse exit 1 (geri almaz; kullanıcıya `--rollback` önerilir).
  - `deploy --rollback` → uzak `rollback --app-only` → `{ current, dbRestored: false }`; ardından sağlık kontrolü (`waitHealthy(<url><healthPath>)`) başarısızsa exit 1 ve mesaj: "Uygulama önceki sürüme döndü ama açılmadı; veritabanı yeni şemada kalmış olabilir. Veritabanını da geri almak için: sdlc deploy --rollback --with-db".
  - `deploy --rollback --with-db` → uzak `rollback` (bayraksız) → `{ current, dbRestored: true, backup, backupDate }`.
  - `deploy --backup-info` → uzak `backup-info`.
  - `env set` → `.sdlc/secrets.env` yoksa hata "Gizli değerler dosyası yok: .sdlc/secrets.env"; varsa içeriği uzak `env-set`'e stdin → `{ keys }` (değer yok).
  - `server add-key <dosya>` → dosya içeriği uzak `add-key`'e → `{ added }`.
  - Alt komut biçimi: `env` ve `server` COMMANDS'ta tek işleyici, ilk konumsal argümana göre (`set`; `add-key`, `setup` — `setup` Task 7'de) dallanır; bilinmeyen alt eylem exit 1 ve geçerli seçenekleri listeler.
- [ ] **Step 1: Testleri yaz** (Task 5'in sahte ssh'ı)
  - `--status` → ssh log'unda `status deneme`; çıktı `current` taşır.
  - `--verify`: uzak status `verified:false` + doğru sha + kabul geçer → log'da `confirm deneme`, commit `canlıda (dev)`; `verified:true` iken → exit 1 "doğrulanmayı bekleyen sürüm yok".
  - `--rollback` → log'da `rollback deneme --app-only`; yerel sağlık 500 → exit 1, stderr `--with-db` içerir.
  - `--rollback --with-db` → log'da `rollback deneme` ve `--app-only` yok.
  - `env set`: `.sdlc/secrets.env` = `API_KEY=gizli123` → ssh stdin'inde `API_KEY=gizli123`; CLI stdout'unda `gizli123` geçmez; dosya yok → exit 1.
  - `server add-key k.pub` → ssh stdin = dosya içeriği.
- [ ] **Step 2: FAIL gör** — `node --test tests/deploy-ops.test.mjs`
- [ ] **Step 3: Uygula**
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: deploy durum, doğrulama, elle geri alma ve gizli değer komutları`

### Task 7: Sunucu kurulumu (`server/setup.sh` + `sdlc server setup`)

**Files:**
- Create: `server/setup.sh`, `tests/setup.test.mjs`
- Modify: `bin/sdlc.mjs`, `lib/remote.mjs`

**Interfaces:**
- Consumes: Task 5'in `sshBin`, `runRemote` deseni; Task 3'ün `server/sdlc-remote`.
- Produces:
  - `server/setup.sh`: sabit `SDLC_SETUP_VERSION=1`; argümanlar `--email <e-posta> --pubkey-b64 <base64>`; stdin'de değil, betiğin sonuna eklenen `__SDLC_REMOTE__` işaretinden sonraki gömülü `sdlc-remote` içeriğiyle çalışır (CLI ikisini birleştirip `bash -s -- <args>` stdin'ine verir). Son satır JSON: `{"ok":true,"os":"ubuntu-24.04","installed":[…],"existing":{"ports":[…],"nginxSites":[…],"containers":[…]},"rootLoginAdvice":true}`; desteklenmeyen sistem → `{"ok":false,"message":"Desteklenmeyen sunucu: …"}`.
  - Adımlar spec 6.7: OS kontrolü (`/etc/os-release`; testte `SDLC_OS_RELEASE`), paket kurulumu yalnız eksikse (Docker resmi apt deposu, nginx, certbot), `deploy` kullanıcısı + docker grubu, `/etc/sudoers.d/sdlc` (`visudo -cf` ile doğrulanır, başarısızsa yazılmaz), dizinler ve sahiplikler, nginx'e `include /etc/nginx/sdlc-sites/*.conf;` (yalnız bir kez; `http` bloğu içine `conf.d/sdlc.conf` dosyası olarak), `sdlc-remote` kurulumu, `setup-version` dosyası, certbot hesabı (`certbot register --agree-tos -m <email> --non-interactive`, hesap varsa atla), public key ekleme, mevcut durum raporu. Hiçbir şey silinmez.
  - Test dikişleri: `SDLC_SETUP_DRYRUN=1` iken paket kurulumu, kullanıcı oluşturma ve systemctl komutları çalıştırılmaz, yalnız `> plan: …` satırı yazılır; dosya yolları `SDLC_ROOT`, `SDLC_NGINX_ETC`, `SDLC_SUDOERS_DIR` ile yönlendirilir.
  - CLI `server setup --host <ip> --email <e> [--key <pub dosyası>]` (varsayılan anahtar `~/.ssh/id_ed25519.pub`, yoksa `id_rsa.pub`; ikisi de yoksa hata "SSH anahtarı bulunamadı…"); `root@<host>` ile; sonuç JSON'u aynen + `host`. Proje dışında da çalışır (`requireProject` yok).
- [ ] **Step 1: Testleri yaz** (`SDLC_SETUP_DRYRUN=1`, geçici dizinler)
  - `SDLC_OS_RELEASE` Ubuntu 24.04 → `ok:true`, `os:"ubuntu-24.04"`; CentOS → `ok:false`, "Desteklenmeyen".
  - İki kez çalıştırma: `conf.d/sdlc.conf` tek `include` satırı; `sdlc-remote` gömülü içerikle aynı; `setup-version` = `1`.
  - `SDLC_NGINX_ETC/sites-enabled/eski.conf` varsa `existing.nginxSites` onu içerir ve dosya yerinde kalır.
  - Sudoers dosyası `nginx -t`, `systemctl reload nginx`, `certbot certonly --webroot`, `ufw allow` içerir; `ALL=(ALL) ALL` içermez.
  - CLI (sahte ssh): `server setup --host 1.2.3.4 --email a@b.c --key k.pub` → ssh argümanlarında `root@1.2.3.4` ve `bash -s --`; stdin `SDLC_SETUP_VERSION=1` ve `__SDLC_REMOTE__` içerir; `--email` eksik → exit 1.
- [ ] **Step 2: FAIL gör** — `node --test tests/setup.test.mjs`
- [ ] **Step 3: Uygula**; Task 5'teki `setup-version` varsayımını gerçek sabitle değiştir.
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: sdlc server setup ile bir kerelik sunucu kurulumu`

### Task 8: Skill'ler, şablonlar ve elle kabul senaryoları

**Files:**
- Create: `skills/deploy/SKILL.md`, `skills/server-setup/SKILL.md`
- Modify: `skills/sdlc/SKILL.md`, `skills/project-init/SKILL.md`, `templates/project/CLAUDE.md`, `docs/elle-kabul.md`, `tests/skills.test.mjs`, `tests/templates.test.mjs`, `.claude-plugin/plugin.json` (sürüm `0.3.0`)

**Interfaces:**
- Consumes: Task 1–7'nin CLI alt komutları ve bayrakları (skill testleri her alt komut/bayrağın COMMANDS'ta var olduğunu denetler).
- İçerik:
  - `deploy` skill'i (40–120 satır, sade Türkçe, emoji yok): ne zaman preview önerileceği (geliştirme bitince; zorunlu değil); `docker-check` ihlallerinde Docker dosyalarının sözleşmeye göre CR içinde yazılması; `acceptanceCommand` yoksa Playwright altyapısının CR içinde kurulması (Playwright config'i `BASE_URL`'i okur); deploy'u **arka planda** çalıştırıp bitince raporlama; rapor içeriği (adres, sürüm, testler, DNS/sertifika durumu, geri dönüş ve olası veri kaybı); `verified:false` durumunda kullanıcıya "doğrula / geri al" sorusu; elle geri almada varsayılan yalnız uygulama, `--with-db` öncesi `--backup-info` tarihini ve silinecek verileri söyleyip açık onay; gizli değerlerin kullanıcı tarafından `.sdlc/secrets.env`'e yazılması (değerleri sohbette isteme, gösterme); sunucuya `sdlc` dışında hiçbir yolla bağlanmama.
  - `server-setup` skill'i: root SSH anahtar erişimini kullanıcının nasıl açacağı (şifre Claude'a verilmez), e-posta ve sunucu adresini sorma, `sdlc server setup`'ı çalıştırma, `existing` raporunu sade dille aktarma (örn. 9100'deki eski elle kurulum: kaldırma kararı ve işlemi kullanıcıda), root girişini kapatma önerisi, yeni ekip üyesi için `sdlc server add-key`.
  - `sdlc` skill'i: "Deploy henüz kurulu değil" paragrafı ve 5./6. adımlardaki "henüz kurulu değil" cümleleri kaldırılır; 5. adım sonunda "Bilgisayarında açayım mı?" → `deploy` skill'i (preview); 6. adım "deploy et" → merge (gerekirse) + `deploy` skill'i; "Önizlemede" rotası preview sonrası onayı bekler; koruma kuralı: "Sunucuya elle bağlanma; deploy, durum, geri alma ve gizli değerler yalnız `sdlc` komutlarıyla."
  - `project-init`: `deploy.host` (ekipteki sunucu), domain ve DNS kaydı (A kaydı sunucu IP'sine), `.gitignore` satırları.
  - `templates/project/CLAUDE.md` deploy satırı: "Deploy yalnızca `sdlc deploy` ile yapılır (sdlc:deploy); sunucuya ssh, scp, rsync, uzak docker veya başka bir yolla elle bağlanma."
  - `docs/elle-kabul.md`: gerçek sunucuda senaryolar (Bekliyor): sunucu kurulumu, domainsiz ilk deploy (IP:port), domain + HTTPS, başarısız sağlık kontrolünde veritabanıyla geri dönüş, elle `--rollback` ve `--with-db`, iki projenin birbirini bozmaması, yarıda kesilen deploy ve `--verify`.
- [ ] **Step 1: Testleri yaz** — `skills.test.mjs`: `SKILLS` listesine `deploy`, `server-setup`; mevcut tüm denetimler onlar için de çalışır; `sdlc` metninde "henüz kurulu değil" geçmez, `deploy` skill'ine yönlendirme geçer; `deploy` skill'i `--with-db`, `--verify`, `--backup-info`, `preview`, `env set` geçirir. `templates.test.mjs`: CLAUDE.md şablonu `sdlc deploy` içerir, "henüz kurulu değil" içermez; `.gitignore` şablonu iki satırı içerir.
- [ ] **Step 2: FAIL gör** — `node --test tests/skills.test.mjs tests/templates.test.mjs`
- [ ] **Step 3: Yaz**
- [ ] **Step 4: `npm test` PASS**
- [ ] **Step 5: Commit** `feat: deploy ve server-setup skill'leri, yönlendirmeler, sürüm 0.3.0`
