# Arka plan işleri (sdlc bg) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Arka planda çalışan her işi süre sınırı, girdi denetimi ve hata yakalamayla çalıştıran `sdlc bg` komutu ve SDLC projelerinde bunu zorunlu kılan hook.

**Architecture:** Çalıştırma mantığı yeni `lib/bg.mjs`'te: argüman ayrıştırma, ön denetimler, program çözümleme, süreç başlatma, satır satır hata kalıbı izleme, süre sınırı ve süreç ağacı kapatma. `bin/sdlc.mjs` `bg` alt komutunu buna bağlar. Yeni `hooks/guard-bg.mjs`, arka plan Bash çağrılarını `parseCommandHeads` ile denetler. Skill, proje kuralları ve yükseltme son görevdedir.

**Tech Stack:** Node ≥ 20, bağımlılıksız ESM, `node:test`, `node:child_process`.

**Spec:** `docs/superpowers/specs/2026-12-10-arka-plan-isleri-design.md`

## Global Constraints

- Node ≥ 20, bağımlılıksız ESM. Tam takım argümansız `node --test` ile çalıştırılır.
- Diğer CLI komutlarının sözleşmesi: başarıda stdout'a tek JSON, çıkış 0; hatada Türkçe mesaj, çıkış 1. Hook'lar
  engellemek için 2 ile çıkar.
- `bg` çıkış kodları: başarıda 0; çocuk hata ile biterse çocuğun kodu; süre aşımında 124; hata kalıbı, sinyal veya
  başlatma hatasında 1. Ön denetim hatasında JSON yazılmaz, yalnızca Türkçe mesaj yazılır ve çıkış 1'dir.
- `bg` sonuç JSON'u tek satırdır ve şu alanları içerir: `{ ok, exitCode, timedOut, failedOn, durationSec, log, tail }`.
  `tail` günlüğün son 20 satırıdır.
- Mesajlar birebir:
  - `--timeout zorunlu: süre sınırı verin (ör. --timeout 20m; en çok 12h).`
  - `--input mutlak yol olmalı: <yol>`
  - `Girdi dosyası bulunamadı veya boş: <yol>`
  - `Çalışma klasörü bulunamadı: <yol>`
  - `Program bulunamadı: <ad>`
  - `Arka plan işi bitti (<süre> sn, çıkış 0).`
  - `Arka plan işi süre sınırını (<süre>) aştı ve durduruldu.`
  - `Arka plan işi hata verdiği için durduruldu: <satır>`
  - `Arka plan işi hata ile bitti (çıkış <kod>).`
  - Hook: `Bu projede arka plan işleri yalnız 'sdlc bg' ile çalıştırılır (süre sınırı ve hata takibi için). Örnek: node "<yol>" bg --timeout 20m --input <mutlak görev dosyası> -- bash <betik>`
    (`<yol>` gerçek `bin/sdlc.mjs` mutlak yoludur.)
- Varsayılan hata kalıbı birebir:
  `^[\w./-]+: (line \d+: )?.*(No such file or directory|command not found|Permission denied)\s*$`
- Süre biçimi `<sayı>s|m|h`; en az 1 saniye, en çok 12 saat.
- Sürüm `0.6.0`.

## Review Focus

1. **Alt süreç başlatan iş (claude-ds'in test çalıştırması gibi).** Süre dolunca torun süreçler de ölmeli. Testi Task 1'de.
2. **Hiç çıktı vermeden stdin bekleyen çocuk.** stdin kapalı olduğu için hemen EOF görmeli, asılı kalmamalı. Testi Task 1'de.
3. **Hata satırı satır sonu olmadan, süreç bitmeden yazılmış (yarım satır).** Süreç bitince denetlenmeli; süreç
   asılı kalıyorsa yeni satır gelmeden yakalanamaz, bu durumda süre sınırı devreye girer. Testi Task 1'de (bitişte
   yarım satır).
4. **Hook'ta `claude-ds ... && node sdlc.mjs bg ...` gibi atlatma zinciri.** Engellenmeli. Testi Task 2'de.
5. **Boşluk içeren mutlak yollar** (ör. `/Users/x/Soft Sensor/...`), `--input`, `--cwd` ve programda. Testi Task 1'de.

---

### Task 1: `lib/bg.mjs` ve `bg` komutu

**Files:**
- Create: `lib/bg.mjs`
- Modify: `bin/sdlc.mjs` (`COMMANDS`'a `bg`; ham argv erişimi; çıkış kodunu `bg` belirler)
- Test: `tests/bg.test.mjs` (yeni)

**Interfaces:**
- Produces (`lib/bg.mjs`):
  - `parseDuration(text: string): number | null` → milisaniye. Geçersizse veya aralık dışındaysa `null`.
  - `formatDuration(ms: number): string` → mesajlardaki `<süre>` (`20m`, `90s`, `2h` biçiminde; girdiyi korur).
  - `parseBgArgs(argv: string[]): { timeout, inputs, failOn, defaultFailOn, cwd, log, program, args }`
    - `--`'den sonrası programdır.
    - `--input` ve `--fail-on` tekrarlanabilir.
    - Kural dışı girdi bir Türkçe mesajla hata (`BgError`) fırlatır.
  - `DEFAULT_FAIL_ON: RegExp` (Global Constraints'teki kalıp).
  - `resolveProgram(name: string, env = process.env, platform = process.platform): { file, args } | null`
    - `/` veya `\` içeren ad yol olarak denetlenir.
    - Diğerleri PATH'te aranır; Windows'ta PATHEXT ile.
    - Windows'ta `.cmd`/`.bat` için `{ file: 'cmd.exe', args: ['/d','/s','/c', <tırnaklı komut>] }` döner.
  - `precheck(opts): void` → Global Constraints'teki ön denetim mesajlarıyla `BgError` fırlatır.
  - `runBg(opts): Promise<{ ok, exitCode, timedOut, failedOn, durationSec, log, tail }>`
  - `class BgError extends Error`
- `bin/sdlc.mjs`:
  - `bg` alt komutu ham argümanları `parseBgArgs`'a verir.
  - Ön denetim hatasını bugünkü `fail` yoluyla yazar.
  - Başarıda Türkçe özet satırını stderr'e, JSON'u stdout'a yazar ve çıkış kodunu Global Constraints'e göre
    ayarlar. `main`'in genel "JSON yaz, 0 ile çık" yolu bu kodu ezmemeli.

- [ ] **Step 1: Başarısız testleri yaz** (`tests/bg.test.mjs`)
  - Testler `node bin/sdlc.mjs bg ...` ile alt süreç olarak çalışır. Çocuk olarak geçici klasöre yazılmış küçük
    `node` betikleri kullanılır; kabuğa bağımlı olunmaz, böylece Windows'ta da çalışır.
  - `parseDuration`:
    - `'90s'` → 90000; `'20m'` → 1200000; `'12h'` → 43200000.
    - `'13h'`, `'0s'`, `'5'`, `'x'` → `null`.
  - Ön denetimler (stderr birebir, çıkış 1, stdout boş):
    - `--timeout` yok;
    - `--timeout 13h`;
    - `--input relative.md`;
    - var olmayan mutlak `--input`;
    - boş dosya `--input`;
    - var olmayan `--cwd`;
    - `-- yok-boyle-bir-program-xyz`.
  - Başarı: çocuk `console.log('merhaba')` yazar.
    - Çıkış 0.
    - JSON'da `ok: true`, `exitCode: 0`, `timedOut: false`, `failedOn: null`.
    - `tail` içinde `merhaba`; `log` dosyası var ve `merhaba` içeriyor.
    - stderr'de `Arka plan işi bitti (` var.
  - Çocuk hatası: `process.exit(3)` → çıkış 3, `ok: false`, `exitCode: 3`.
  - **Süre aşımı (Review Focus 1):**
    - Çocuk, sonsuza kadar bekleyen bir torun başlatır ve torunun PID'ini bir dosyaya yazar.
    - `--timeout 2s` → çıkış 124, `timedOut: true`.
    - Ardından torun PID'i yaşamıyor: `process.kill(pid, 0)` hata fırlatır.
  - `--fail-on 'BOZUK'`: çocuk `BOZUK` yazıp 30 sn bekler → 5 sn içinde biter, çıkış 1, `failedOn` o satır.
  - Varsayılan kalıp: çocuk stderr'e `cat: c3-task1.md: No such file or directory` yazıp bekler → durdurulur.
    `--no-default-fail-on` ile aynı çocuk süre sınırına kadar çalışır.
  - **Review Focus 2:** çocuk stdin'i sonuna kadar okur ve `stdin bitti` yazar → çıkış 0, 5 sn içinde.
  - **Review Focus 3:** çocuk satır sonu olmadan `BOZUK` yazar ve 0 ile çıkar → `--fail-on BOZUK` ile
    `failedOn: 'BOZUK'`, çıkış 1.
  - **Review Focus 5:** adı boşluk içeren bir klasörde (`deneme klasör`) `--cwd` ve `--input` ile başarı.
  - Windows'a özel `.cmd` çözümleme testi yalnızca `process.platform === 'win32'` iken çalışır (`skip` ile).
- [ ] **Step 2: Başarısız olduğunu gör** — Run: `node --test` → yeni testler FAIL.
- [ ] **Step 3: Uygula** — Interfaces bloğundaki imzalar.
  - **Başlatma:** `spawn(file, args, { cwd, stdio: ['ignore','pipe','pipe'], detached: platform !== 'win32', windowsHide: true })`.
  - **Çıktı:** satır satır işlenir. stdout ve stderr ayrı tamponlanır; her tam satır günlüğe ve kendi stderr'ine
    yazılır ve kalıplarla denetlenir. Bitişte kalan yarım satır da denetlenir.
  - **Kapatma:** POSIX'te `process.kill(-pid, 'SIGTERM')`, 5 sn sonra hâlâ yaşıyorsa `SIGKILL`. Windows'ta
    `taskkill /PID <pid> /T /F`.
  - **Yarış:** ilk tetiklenen sebep (süre ya da kalıp) kaydedilir.
  - **Başlatma hatası:** `failedOn: 'başlatılamadı: <hata>'`. **Sinyal:** `failedOn: 'sinyal: <ad>'`. İkisinde de
    `exitCode: null` ve çıkış 1.
  - **Günlük:** varsayılan yol `os.tmpdir()/sdlc-bg/<YYYYMMDD-HHMMSS>-<program adı>.log`; klasör yoksa oluşturulur.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: sdlc bg — süre sınırı, girdi denetimi ve hata yakalamayla arka plan işi`

---

### Task 2: Arka plan hook'u

**Files:**
- Create: `hooks/guard-bg.mjs`
- Modify: `hooks/hooks.json` (PreToolUse Bash dizisine üçüncü hook)
- Test: `tests/guard-bg.test.mjs` (yeni), `tests/hooks-json.test.mjs` (gerekirse)

**Interfaces:**
- Consumes: `parseCommandHeads(command)` (`lib/commands.mjs`); `toplevelOf`, `sdlcRootOf`, `fromGitBashPath`
  (`lib/project.mjs`). SDLC proje tespiti `hooks/guard-remote.mjs` ile aynı biçimde yapılır.
- Produces: `hooks/guard-bg.mjs`. Davranış:
  - stdin JSON'unda `tool_input.run_in_background !== true` ise 0 ile çıkar.
  - SDLC projesi değilse 0 ile çıkar.
  - Aksi halde her ana komut izinli değilse ya da komut çözümlenemezse (istisna fırlatırsa ya da hiç ana komut
    çıkmazsa) Global Constraints'teki hook mesajıyla 2 ile çıkar.
  - İzinli ana komutlar:
    - `cd`;
    - yalnızca ortam ataması olan bir parça;
    - `node` + ilk argümanı `sdlc.mjs` ile biten bir yol + ikinci argümanı `bg`, `preview` veya `deploy`.

- [ ] **Step 1: Başarısız testleri yaz** (`tests/guard-bg.test.mjs`, `guard-remote` testlerinin düzeninde,
  geçici bir SDLC projesinde)
  - Engellenen (çıkış 2, stderr birebir mesaj; `<yol>` gerçek `bin/sdlc.mjs` yolu):
    - arka plan `bash kodla5.sh c3.md out.json`;
    - arka plan `claude-ds -p x`;
    - arka plan `npm test`;
    - **Review Focus 4:** arka plan `claude-ds -p x && node "/p/bin/sdlc.mjs" bg --timeout 1m -- node a.js`;
    - arka plan `node "/p/bin/sdlc.mjs" bg --timeout 1m -- node a.js; rm -rf x`;
    - arka plan `bash -c "node /p/bin/sdlc.mjs bg --timeout 1m -- x"`.
  - Geçen (çıkış 0):
    - arka plan `cd "/x y" && node "/p/bin/sdlc.mjs" bg --timeout 1m -- bash /a/b.sh`;
    - arka plan `node /p/bin/sdlc.mjs preview`;
    - arka plan `node /p/bin/sdlc.mjs deploy`;
    - ön planda `bash kodla5.sh` (run_in_background yok veya false);
    - SDLC olmayan bir klasörde arka plan `bash x.sh`.
- [ ] **Step 2: Başarısız olduğunu gör** — `node --test`.
- [ ] **Step 3: Uygula** — `hooks.json`'da Bash eşleşmesine `node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-bg.mjs"`
  eklenir. Mesajdaki yol hook dosyasının konumundan (`import.meta.url`) hesaplanır.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: arka plan Bash işleri yalnız sdlc bg ile`

---

### Task 3: Skill, proje kuralı, yükseltme, sürüm

**Files:**
- Modify: `skills/sdlc/SKILL.md` ("Arka plan işleri" bölümü; dosya 160 satırı aşmamalı)
- Modify: `templates/project/CLAUDE.md`, `lib/init.mjs` (kural satırı ve yükseltme)
- Modify: `.claude-plugin/plugin.json` (`0.6.0`), `tests/manifest.test.mjs`
- Test: `tests/skills.test.mjs`, `tests/templates.test.mjs`, `tests/init.test.mjs`

- [ ] **Step 1: Skill bölümünü yaz** (spec 6.3'teki maddeler; kısa)
  - Birebir geçmesi gerekenler: `sdlc.mjs" bg`, `--timeout`, `--input`, `set -euo pipefail`, `< /dev/null`,
    `timedOut`, `failedOn`.
  - Satır sınırı aşılırsa başka bölümler anlam kaybı olmadan sıkıştırılır.
- [ ] **Step 2: Proje kuralı satırı** — CLAUDE.md şablonunda "Çalışma kuralları"nın son maddesinden sonra birebir:
  `` - Arka planda çalışan her iş `sdlc bg` ile, süre sınırı (`--timeout`) ve mutlak yollu girdilerle (`--input`) başlatılır; Claude'un yazdığı betikler hata olunca durur (`set -euo pipefail`) ve girdilerini başta denetler. ``
  - `upgradeClaude` satırı, dosyada `sdlc bg` geçmiyorsa mevcut kural satırı ekleme düzeniyle ekler.
- [ ] **Step 3: Testleri yaz**
  - `skills`: Step 1'deki dizeler `sdlc` metninde geçer.
  - `templates`: satır birebir bulunur.
  - `init`: eski projeye satır eklenir; ikinci çalıştırmada değişiklik olmaz; CRLF dosyada satır CRLF ile eklenir;
    dosyada `sdlc bg` zaten geçiyorsa satır eklenmez.
  - `manifest`: sürüm `0.6.0`.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: arka plan işi kuralları skill ve proje kurallarında; sürüm 0.6.0`
