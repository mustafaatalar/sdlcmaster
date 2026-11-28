# Plan 1 — sdlc Eklenti Temeli ve Zorunlu Kurallar

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Claude Code eklentisi `sdlc`: CR analiz akışı (branch, doküman, onay), kalıcı geri bildirim, AC izlenebilirlik kontrolü ve onaysız kod / testsiz commit'i engelleyen hook'lar.

**Architecture:** Repo kökü hem eklenti hem tek eklentili marketplace. Tüm mantık bağımlılıksız Node.js ES modüllerinde (`lib/`); tek CLI `bin/sdlc.mjs <alt-komut>` ve hook betikleri (`hooks/*.mjs`) bu modülleri kullanır. Skill'ler (`skills/*/SKILL.md`) Claude'a akışı anlatır ve CLI'yi çağırtır; kurallar hook'larda zorlanır. Deploy (Plan 2), yığın şablonları (Plan 3) ve dizüstü kurulumu (Plan 4) bu planın dışında.

**Tech Stack:** Node.js ≥ 20 (yalnız yerleşik modüller), `node --test`, git, Claude Code plugin formatı.

**Spec:** `docs/superpowers/specs/2026-11-28-sdlc-master-design.md`

## Global Constraints

- Harici npm bağımlılığı yok (`dependencies` ve `devDependencies` boş). Node ≥ 20.
- macOS ve Windows'ta (Git Bash) aynı çalışmalı: yol işlemleri `node:path`, komut çalıştırma `spawnSync(cmd, { shell: true })`, dosya yolları karşılaştırmadan önce `/`'ye normalize edilir.
- Proje ayarları `.sdlc/config.json` (tasarımdaki `config.yml` yerine — bağımlılıksız ayrıştırma için JSON; Claude kararı).
- `.sdlc/config.json` olmayan projelerde tüm hook'lar hiçbir şey yapmadan `exit 0` (eklenti her projede yüklü).
- Kullanıcıya/Claude'a giden tüm hook mesajları sade Türkçe.
- Branch adı: `cr/<NNN>-<slug>` (NNN üç hane, sıfır dolgulu). CR dokümanı: `docs/analysis/cr/CR-<NNN>-<slug>.md`.
- CR durum satırı biçimi (tam olarak): `Durum: <değer>`; değerler: `Taslak`, `Onaylandı`, `Geliştirmede`, `Önizlemede`, `Canlıda (dev)`.
- Kabul kriteri kimliği: `AC-<NNN>-<NN>` (ör. `AC-014-01`).
- Hook engelleme: PreToolUse'da `exit 2` + stderr mesajı.
- Testi atlatan bir bayrak/ortam değişkeni yok.

## Review Focus

1. Zincirli/yönlendirilmiş git komutları (`git add -A && git commit -m x`, `git -C . commit`, `cd x; git push`) yine de yakalanmalı.
2. Eklentinin SDLC olmayan projelerde hiçbir şeyi engellememesi.
3. Windows yolları (`C:\proje\docs\x.md`, ters eğik çizgi) `docs/` kontrolünde doğru sınıflanmalı.
4. `git commit -a` / `-am` ile commit edilen kod değişiklikleri "sadece doküman" sayılmamalı.
5. İki dizüstünde aynı anda açılan CR'lar aynı numarayı almamalı (uzak branch'ler de sayılır).

---

## Dosya Yapısı

```
.claude-plugin/plugin.json        # eklenti manifesti (name: "sdlc")
.claude-plugin/marketplace.json   # tek eklentili marketplace
package.json                      # "type": "module", "test": "node --test"
README.md                         # kurulum: /plugin marketplace add <git-url>; Superpowers gereksinimi
lib/config.mjs                    # .sdlc/config.json okuma/doğrulama
lib/git.mjs                       # git yardımcıları
lib/analysis.mjs                  # CR doküman/INDEX/AC işlemleri
lib/commands.mjs                  # git komut metni ayrıştırma (hook için)
lib/lessons.mjs                   # lessons.md ekleme
lib/init.mjs                      # şablonları projeye kopyalama
bin/sdlc.mjs                      # CLI: init | new-cr | approve | set-status | status | merge | lesson | ac-check
hooks/hooks.json                  # hook kayıtları
hooks/guard-commit.mjs            # PreToolUse(Bash)
hooks/guard-edit.mjs              # PreToolUse(Write|Edit|MultiEdit|NotebookEdit)
hooks/session-start.mjs           # SessionStart: bağlam enjeksiyonu
templates/project/...             # CLAUDE.md, .sdlc/config.json, docs/analysis/*, docs/sdlc/lessons.md
skills/{sdlc,cr-analysis,baseline-analysis,project-feedback,project-init}/SKILL.md
tests/*.test.mjs, tests/helpers.mjs
```

---

### Task 1: Eklenti iskeleti ve test altyapısı

**Files:**
- Create: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `package.json`, `README.md`, `.gitignore`, `tests/helpers.mjs`
- Test: `tests/manifest.test.mjs`

**Interfaces:**
- Produces: `tests/helpers.mjs` → `makeTempRepo({ sdlc = true, branch = 'main' } = {}) -> string` (geçici dizinde `git init -b main`, kullanıcı adı/e-postası ayarlı, ilk commit'li; `sdlc` true ise `.sdlc/config.json` geçerli örnekle yazılmış), `runHook(script: string, input: object) -> { code: number, stdout: string, stderr: string }` (stdin'e JSON verir), `git(cwd, ...args) -> string`.

- [ ] **Step 1: Test yaz** — `manifest.test.mjs`: `plugin.json` ayrıştırılır; `name === 'sdlc'`, `version` semver; `marketplace.json`'da `plugins[0].name === 'sdlc'` ve `source === './'`; `package.json`'da `dependencies`/`devDependencies` yok ya da boş.
- [ ] **Step 2:** `node --test` → FAIL (dosyalar yok).
- [ ] **Step 3:** Manifestleri, `package.json`'u (`"type":"module"`, `"engines":{"node":">=20"}`, `"scripts":{"test":"node --test tests/"}`), README'yi (kurulum komutları, Superpowers'ın önkoşul olduğu) ve `tests/helpers.mjs`'yi yaz.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `chore: eklenti iskeleti ve test altyapısı`.

### Task 2: Proje ayarları (`lib/config.mjs`)

**Files:** Create `lib/config.mjs`; Test `tests/config.test.mjs`

**Interfaces:**
- Produces: `findProjectRoot(cwd: string) -> string|null` (yukarı doğru `.sdlc/config.json` arar); `loadConfig(root: string) -> Config`; `Config = { name: string, domain: string|null, testCommand: string, acceptanceCommand: string|null, testPaths: string[], healthPath: string }`. Eksik/geçersiz alanda `Error` mesajı Türkçe ve alan adını içerir. Varsayılanlar: `testPaths: ['tests']`, `healthPath: '/'`, `domain: null`, `acceptanceCommand: null`.

- [ ] **Step 1: Test yaz** — `findProjectRoot` alt dizinden kökü bulur, SDLC olmayan dizinde `null`; `loadConfig` varsayılanları doldurur; `name` ya da `testCommand` eksikse hata mesajı `name`/`testCommand` içerir; bozuk JSON'da mesaj `.sdlc/config.json` içerir.
- [ ] **Step 2:** FAIL doğrula. **Step 3:** Uygula. **Step 4:** PASS. **Step 5:** Commit `feat: proje ayarları`.

### Task 3: Git yardımcıları (`lib/git.mjs`)

**Files:** Create `lib/git.mjs`; Test `tests/git.test.mjs`

**Interfaces:**
- Produces: `currentBranch(cwd) -> string|null`; `stagedFiles(cwd) -> string[]`; `trackedModifiedFiles(cwd) -> string[]` (`git diff --name-only`); `unpushedFiles(cwd) -> string[]` (upstream varsa `@{u}..HEAD`, yoksa `main` ile merge-base'den HEAD'e; `main` yoksa tüm HEAD dosyaları); `branchNames(cwd) -> string[]` (yerel + `refs/remotes/*`, `origin/` öneki çıkarılmış); `userName(cwd) -> string`; `isDocsPath(p: string) -> boolean` (yolu `/`'ye normalize eder, kök-göreli `docs/` ile başlıyorsa true).

- [ ] **Step 1: Test yaz** — geçici repoda: staged/modified listeleri doğru; `branchNames` uzak branch'i (`git update-ref refs/remotes/origin/cr/007-x HEAD` ile) `cr/007-x` olarak içerir; `isDocsPath('docs\\analysis\\a.md') === true`, `isDocsPath('src/docs/a.md') === false`, `isDocsPath('docsx/a.md') === false`.
- [ ] **Step 2–5:** FAIL → uygula (`spawnSync('git', args, { cwd })`) → PASS → commit `feat: git yardımcıları`.

### Task 4: CR analiz kütüphanesi (`lib/analysis.mjs`)

**Files:** Create `lib/analysis.mjs`; Test `tests/analysis.test.mjs`

**Interfaces:**
- Consumes: `branchNames` (Task 3).
- Produces:
  - `crNumberFromBranch(branch: string) -> string|null` (`cr/014-x` → `'014'`)
  - `findCrDoc(root, nnn) -> string|null`
  - `readStatus(markdown) -> string|null` (ilk `^Durum:\s*(.+)$` satırı, kırpılmış)
  - `setStatus(markdown, status, { approver?, date? }) -> string` (`Durum:` satırını değiştirir; `approver` verilirse `Onaylayan:` ve `Tarih:` satırlarını yazar/günceller)
  - `extractAcIds(markdown) -> string[]` (tekil, sıralı, `/AC-\d{3}-\d{2}/g`)
  - `nextCrNumber(root, branches: string[]) -> string` (doküman dosyaları + `cr/NNN-*` branch adlarından en büyük + 1)
  - `slugify(title) -> string` (Türkçe karakterleri ASCII'ye: ç→c ğ→g ı→i ö→o ş→s ü→u; küçük harf; harf-rakam dışı → `-`; en fazla 40 karakter)
  - `upsertIndexRow(indexMd, { nnn, title, status, date }) -> string` (tablo satırını ekler ya da günceller)
  - `APPROVED_STATUSES = ['Onaylandı','Geliştirmede','Önizlemede','Canlıda (dev)']`

- [ ] **Step 1: Test yaz** — `nextCrNumber`: dosyalar 001, 003 + uzak branch `cr/005-y` → `'006'`; hiçbiri yoksa `'001'`. `slugify('Fatura PDF İndirme Şimdi!') === 'fatura-pdf-indirme-simdi'`. `setStatus` iki kez çağrıldığında tek `Onaylayan:` satırı kalır. `extractAcIds` tekrarları atar. `upsertIndexRow` aynı NNN için satırı günceller, satır sayısı artmaz.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: CR analiz kütüphanesi`.

### Task 5: Proje şablonları ve `sdlc init`

**Files:**
- Create: `templates/project/CLAUDE.md`, `templates/project/.sdlc/config.json`, `templates/project/docs/analysis/INDEX.md`, `templates/project/docs/analysis/cr/_SABLON.md`, `templates/project/docs/analysis/baseline/{00-sistem-ozeti,01-is-surecleri,02-moduller-ve-veri,03-is-kurallari}.md`, `templates/project/docs/sdlc/lessons.md`, `lib/init.mjs`, `bin/sdlc.mjs` (yalnız `init` alt komutu ile başlar)
- Test: `tests/init.test.mjs`, `tests/templates.test.mjs`

**Interfaces:**
- Produces: `initProject(root, { name, domain }) -> { created: string[], skipped: string[] }` — mevcut dosyanın üzerine asla yazmaz; `config.json` ve `CLAUDE.md` içindeki `{{name}}`/`{{domain}}` yer tutucularını doldurur. CLI: `node bin/sdlc.mjs init --name <n> [--domain <d>]` — `main`'den `cr/000-sdlc-kurulum` branch'i açar, `initProject` çalıştırır, `docs/analysis/cr/CR-000-sdlc-kurulum.md` (`Durum: Onaylandı`, `Onaylayan: <git user>`) üretir, INDEX'e ekler ve kendisi commit eder (`chore: SDLC kurulumu`). Sonucu `{ branch, created, skipped }` JSON olarak stdout'a basar. Main'e aktarma Task 6'daki `merge` ile yapılır. CLI genel sözleşmesi (sonraki task'lar da uyar): başarı → `exit 0` + JSON stdout; hata → `exit 1` + Türkçe stderr.

Şablon içerikleri tasarımın 5.3 ve 5.5 bölümlerinden:
- `_SABLON.md`: tasarımdaki 11 bölüm başlığı, `Durum: Taslak` satırı, `AC-NNN-01` örnek satırı (Given/When/Then).
- `CLAUDE.md`: `@docs/sdlc/lessons.md` içe aktarma; "CR'lar için `superpowers:brainstorming` yerine `sdlc:cr-analysis` kullan, onaydan sonra `superpowers:writing-plans`"; "yeni CR analizi yazmadan önce `docs/analysis/INDEX.md`, `baseline/` ve ilgili önceki CR'ları oku"; "deploy yalnız `sdlc` deploy akışıyla, elle ssh/docker yok"; "dosyaları Bash ile (echo/sed yönlendirmesi) değiştirme, Write/Edit kullan".
- `config.json`: `{"name":"{{name}}","domain":"{{domain}}","testCommand":"npm test","acceptanceCommand":null,"testPaths":["tests"],"healthPath":"/"}`.

- [ ] **Step 1: Test yaz** — `initProject` boş repoda tüm şablon dosyalarını oluşturur, `config.json` `name` dolu; ikinci çağrıda `created` boş, önceden değiştirilmiş `CLAUDE.md` korunur. `templates.test`: `_SABLON.md` için `readStatus === 'Taslak'` ve `extractAcIds` `AC-NNN-01`'i desen dışı olduğu için dönmez (yer tutucu); 11 başlığın hepsi var.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: proje şablonları ve sdlc init`.

### Task 6: `sdlc new-cr`, `approve`, `set-status`, `status`

**Files:** Modify `bin/sdlc.mjs`; Test `tests/cli-cr.test.mjs`

**Interfaces:**
- Consumes: Task 2–5.
- Produces (CLI):
  - `new-cr --title "<başlık>"` → `git fetch --quiet` (remote varsa; hata yutulur), `nextCrNumber`, `main`'den `cr/NNN-slug` branch'i açar, `_SABLON.md`'den `CR-NNN-slug.md` üretir (NNN ve başlık doldurulmuş), INDEX satırı `Taslak` ekler. Çıktı: `{ number, branch, docPath }`. Çalışma dizini kirliyse hata.
  - `approve` → mevcut branch'in CR'ı; `setStatus(..., 'Onaylandı', { approver: userName, date: YYYY-MM-DD })`, INDEX güncellenir. Çıktı `{ number, status, approver, date }`. CR branch'inde değilse hata.
  - `set-status --status <değer>` → yalnız Global Constraints'teki değerler; INDEX de güncellenir.
  - `status` → `{ project, branch, cr: { number, docPath, status } | null }`.
  - `merge` → onay sonrası main'e birleştirmenin tek yolu (Claude'un doğrudan `git merge`'ü main'de hook'ça engelli). Koşullar: `cr/*` branch'i, durum `APPROVED_STATUSES` içinde, çalışma dizini temiz. Adımlar: remote varsa `git pull` main; `git merge --no-ff cr/...`; çakışmada `git merge --abort`, branch'e dön, `exit 1` ("Çakışma var: <dosyalar>"); `testCommand` çalıştır, başarısızsa `git reset --hard ORIG_HEAD`, branch'e dön, `exit 1`; başarılıysa remote varsa `git push origin main`. Çıktı `{ merged: true, commit }`.
  `new-cr`, `approve`, `set-status` commit yapmaz; commit'i skill akışı yapar.

- [ ] **Step 1: Test yaz** — `new-cr` iki kez (arada main'e dönüp) → 001 ve 002; uzak `cr/004-z` varken → 005; `approve` sonrası doküman `Durum: Onaylandı` ve `Onaylayan: <git user>`; geçersiz `set-status` değeri `exit 1`; main'de `approve` → `exit 1`; `merge`: Taslak CR'da `exit 1`; Onaylandı + başarılı test → main'de merge commit'i var; Onaylandı + başarısız testCommand → main HEAD değişmemiş ve branch geri `cr/...`.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: CR yaşam döngüsü komutları`.

### Task 7: `sdlc lesson`

**Files:** Create `lib/lessons.mjs`; Modify `bin/sdlc.mjs`; Test `tests/lessons.test.mjs`

**Interfaces:**
- Produces: `appendLesson(md, { date, who, context, rule }) -> string` — sona `### <date> — <context>` başlığı, altında `- Kim: <who>` ve `- Kural: <rule>`. CLI: `lesson --context "<..>" --rule "<..>"` (`who` = git user, `date` = bugün), `docs/sdlc/lessons.md` yoksa şablon başlığıyla oluşturur.

- [ ] **Step 1: Test yaz** — iki ders eklenince sırayla iki başlık; mevcut içerik korunur.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: kalıcı geri bildirim kaydı`.

### Task 8: `sdlc ac-check` (AC izlenebilirlik)

**Files:** Modify `lib/analysis.mjs` (ekleme), `bin/sdlc.mjs`; Test `tests/ac-check.test.mjs`

**Interfaces:**
- Produces: `checkAcCoverage(root, docPath, testPaths: string[]) -> { required: string[], missing: string[] }` — `testPaths` altındaki tüm dosyalarda (ikili dosyalar ve `node_modules`, `bin`, `obj` hariç) AC kimliklerini metin olarak arar. CLI `ac-check` (mevcut CR'a göre): eksik yoksa `exit 0`; eksikse `exit 1`, stderr: `Testi olmayan kabul kriterleri: AC-014-02, AC-014-03`. Plan 2'deki `sdlc-deploy` bunu çağırır.

- [ ] **Step 1: Test yaz** — doküman AC-014-01/02, test dosyası yalnız 01'i içerir → `missing = ['AC-014-02']`; `node_modules` içindeki eşleşme sayılmaz; AC'siz dokümanda `required` boş ve `exit 0`.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: AC izlenebilirlik kontrolü`.

### Task 9: Komut ayrıştırma ve commit/push kapısı hook'u

**Files:** Create `lib/commands.mjs`, `hooks/guard-commit.mjs`; Test `tests/commands.test.mjs`, `tests/guard-commit.test.mjs`

**Interfaces:**
- Produces: `parseGitOps(command: string) -> Array<{ op: 'commit'|'push'|'merge', all: boolean }>` — komutu `&&`, `||`, `;`, `|`, satır sonlarında böler; her parçada `git` (önündeki `cd`/ortam atamaları ve `git -C <yol>`/`-c k=v` seçenekleri atlanarak) alt komutunu bulur; `commit` için `-a`/`--all`/`-am` birleşik bayraklarını `all: true` sayar.
- Hook davranışı (`tool_name === 'Bash'`, `tool_input.command`):
  1. `findProjectRoot(cwd)` null → `exit 0`.
  2. `commit` veya `merge` ve branch `main`/`master` → `exit 2`: "main branch'ine doğrudan commit/merge yapılamaz. Değişiklikler cr/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur."
  3. `commit`: değişecek dosyalar = staged (+ `all` ise tracked modified). Hepsi `isDocsPath` ise `exit 0`; değilse `testCommand` çalışır (`spawnSync(cmd, { shell: true, cwd: root })`); başarısız → `exit 2`: "Testler başarısız, commit engellendi." + çıktının son 40 satırı.
  4. `push`: `unpushedFiles` hepsi doküman ise `exit 0`; değilse aynı test kapısı.
  5. Git işlemi yoksa `exit 0`.

- [ ] **Step 1: Test yaz** — `parseGitOps`: `'git add -A && git commit -m "x"'` → `[{op:'commit',all:false}]`; `'git -C . commit -am x'` → `all:true`; `'cd a; git push origin cr/001-a'` → push; `'echo "git commit"'` → `[]`; `'git log'` → `[]`. Hook: SDLC olmayan repoda main'e commit → 0; SDLC repoda main'de commit → 2; cr branch'inde sadece `docs/` staged → 0 (testCommand `exit 1` olsa bile); kod staged + testCommand `node -e "process.exit(1)"` → 2 ve stderr "Testler başarısız"; aynısı `node -e ""` → 0; `-am` ile değiştirilmiş kod dosyası + başarısız test → 2.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: testsiz commit/push engeli`.

### Task 10: Onaysız kod düzenleme hook'u

**Files:** Create `hooks/guard-edit.mjs`; Test `tests/guard-edit.test.mjs`

**Interfaces:**
- Consumes: `findProjectRoot`, `currentBranch`, `crNumberFromBranch`, `findCrDoc`, `readStatus`, `APPROVED_STATUSES`, `isDocsPath`.
- Hook davranışı (`tool_input.file_path` veya `notebook_path`; mutlak yol köke göre göreliye çevrilir):
  1. SDLC projesi değil, ya da dosya proje kökü dışında → `exit 0`.
  2. Dosya `docs/` altında → `exit 0`.
  3. Branch `cr/*` değil → `exit 2`: "Kod değişikliği için önce bir CR açılmalı (sdlc new-cr)."
  4. CR dokümanı yok ya da durumu `APPROVED_STATUSES` dışında → `exit 2`: "CR-NNN analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor."
  5. Aksi → `exit 0`.

- [ ] **Step 1: Test yaz** — main'de `src/a.ts` → 2; main'de `docs/sdlc/lessons.md` → 0; `cr/001-x` + `Durum: Taslak` + `src/a.ts` → 2 ve mesaj "CR-001"; `Durum: Onaylandı` → 0; Windows biçimli mutlak yol (`path.join(root,'src','a.ts')` ile ters eğik çizgiye çevrilmiş) Taslak'ta → 2; SDLC olmayan repo → 0; kök dışı dosya → 0.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: onaysız kod düzenleme engeli`.

### Task 11: Oturum başlangıcı bağlamı ve hook kayıtları

**Files:** Create `hooks/session-start.mjs`, `hooks/hooks.json`; Test `tests/session-start.test.mjs`, `tests/hooks-json.test.mjs`

**Interfaces:**
- `session-start.mjs`: SDLC projesi değilse çıktı yok, `exit 0`. Değilse stdout'a (Claude bağlamı) Türkçe kısa blok: proje adı, branch, aktif CR + durumu (yoksa "aktif CR yok"), ve `SDLC aracı: node "<eklenti-kökü>/bin/sdlc.mjs"` satırı (eklenti kökü `import.meta.url`'den). Skill'ler CLI'yi bu satırdaki yolla çağırır.
- `hooks.json`: `SessionStart` → session-start; `PreToolUse` matcher `Bash` → guard-commit (`"timeout": 600`); matcher `Write|Edit|MultiEdit|NotebookEdit` → guard-edit. Komutlar `node "${CLAUDE_PLUGIN_ROOT}/hooks/<dosya>.mjs"`.

- [ ] **Step 1: Test yaz** — SDLC repoda `cr/002-a` + Onaylandı → stdout `CR-002` ve `Onaylandı` ve `bin/sdlc.mjs` içerir; SDLC olmayan repoda stdout boş. `hooks-json.test`: üç kayıt var, her komut `${CLAUDE_PLUGIN_ROOT}` ile başlar ve gösterdiği dosya mevcut; Bash hook timeout ≥ 600.
- [ ] **Step 2–5:** FAIL → uygula → PASS → commit `feat: oturum bağlamı ve hook kayıtları`.

### Task 12: Skill'ler

**Files:** Create `skills/sdlc/SKILL.md`, `skills/cr-analysis/SKILL.md`, `skills/baseline-analysis/SKILL.md`, `skills/project-feedback/SKILL.md`, `skills/project-init/SKILL.md`; Test `tests/skills.test.mjs`

İçerik (her biri sade Türkçe kullanıcı iletişimi şart koşar; CLI'yi oturum bağlamındaki yolla çağırır):
- `sdlc` (açıklama: SDLC projesinde her yeni iş/CR/"şunu istiyorum" isteğinde ilk kullanılacak): `status` çalıştır → `.sdlc` yoksa `project-init` öner → baseline yoksa sor ve `baseline-analysis` → yeni iş ise `cr-analysis` → onaylı CR'da `superpowers:writing-plans` → geliştirme bitince "önizlemeye çıkaralım mı" (Plan 2'ye kadar: "deploy henüz kurulu değil" de).
- `cr-analysis`: `new-cr` → INDEX, baseline ve ilgili önceki CR'ları oku → şablonun 11 bölümünü doldur (etki analizinde önceki CR'larla ilişki zorunlu; her AC Given/When/Then ve otomatik test edilebilir) → commit + push (remote varsa) → kullanıcıya sade özet + onay iste → düzeltmede dokümanı güncelle ve genellenebilir hatayı `project-feedback` ile kaydet → kullanıcı açıkça onaylayınca (`onaylıyorum` vb.) `approve` → commit + push. Kullanıcı onay demeden `approve` çalıştırma.
- `baseline-analysis`: önce kullanıcıya sor; kodu tara; 4 baseline dosyasını "bugün sistem ne yapıyor" diliyle doldur; belirsizleri "Açık sorular" olarak işaretle; kullanıcıya gözden geçirt; commit + push (main'de doküman commit'i hook'ça serbest).
- `project-feedback`: kullanıcı analizde/testte hata söylediğinde: önce düzelt, sonra "bu projeye özel genel kural ne?" diye kuralı çıkar, `lesson` ile kaydet, commit + push; kullanıcıya kaydedilen kuralı tek cümleyle söyle.
- `project-init`: git repo yoksa sor ve `git init -b main` + ilk commit; remote yoksa adresini sor (yoksa uyar); proje adı ve domain'i sor; `init`; `.sdlc/config.json`'daki `testCommand`'ı projedeki gerçek test komutuna göre düzelt (yoksa kullanıcıya söyle — Plan 3 şablonları gelecek) ve commit et; oluşan dosyaları sade dille anlat; kullanıcı onaylayınca `merge`.
- `sdlc` skill'ine ek: CR onaylı ve geliştirme bitmişken kullanıcı "onaylıyorum / birleştir / deploy et" derse `merge` (Plan 2 gelene kadar deploy adımı yok, bunu söyle).

- [ ] **Step 1: Test yaz** — her `SKILL.md` frontmatter'ında `name` (klasör adıyla aynı) ve en az 40 karakter `description` var; `cr-analysis` metni `approve`, `INDEX.md`, `baseline` geçirir; `sdlc` metni `superpowers:writing-plans` geçirir.
- [ ] **Step 2–3:** FAIL → skill'leri yaz.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat: sdlc skill'leri`.

### Task 13: Uçtan uca duman testi ve elle kabul

**Files:** Create `tests/e2e.test.mjs`, `docs/elle-kabul.md`

- [ ] **Step 1: Test yaz** — geçici repoda sırayla: `init` → branch `cr/000-sdlc-kurulum` ve commit var → `merge` → main'de `.sdlc/config.json` var → `new-cr --title "Deneme"` → guard-edit `src/a.js` için 2 → `approve` → guard-edit 0 → `src/a.js` + `tests/a.test.js` (`AC-001-01` içerir) yaz, stage → guard-commit testCommand başarılıyken 0 → `ac-check` doküman `AC-001-01` içeriyorken 0.
- [ ] **Step 2:** `npm test` → tümü PASS.
- [ ] **Step 3:** `docs/elle-kabul.md`: eklentiyi yerel marketplace'ten kurup (`/plugin marketplace add <sdlcMaster yolu>`, `/plugin install sdlc@sdlc`) boş bir örnek projede gerçek Claude Code ile yapılacak 6 senaryo: init, yeni CR + analiz, onay öncesi kod engeli, onay, testsiz commit engeli, geri bildirim kaydı. Her senaryo için beklenen görünür sonuç.
- [ ] **Step 4:** Senaryoları macOS'ta çalıştır, sonuçları dosyaya işle. Windows senaryosu ekipteki bir Windows makinesinde ayrıca işaretlenir.
- [ ] **Step 5:** Commit `test: uçtan uca duman testi ve elle kabul listesi`.
