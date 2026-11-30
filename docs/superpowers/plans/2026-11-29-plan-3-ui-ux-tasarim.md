# Plan 3: UI/UX tasarım adımı — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SDLC akışına tasarım adımı eklemek. Bu adımın parçaları:
- tasarım ve kural dosyaları,
- ön yüz dosyaları için sert kapı,
- `design-*` komutları,
- tarayıcıda açılan örnek sayfa,
- `ui-design` skill'i.

**Architecture:**
- Tasarım durumu `docs/design/tasarim.md` içindeki `Durum:` satırında tutulur. Okuma ve yazma işi yeni `lib/design.mjs` dosyasındadır; analiz dokümanlarındaki `readStatus/setStatus` kalıbı yeniden kullanılır.
- `guard-edit`, analiz onayından sonra hedef dosya `frontendPaths` önekleri altındaysa tasarım kapısını uygular.
- CLI, `lib/design.mjs` üstüne ince komutlar ekler.
- Akışın kendisi skill metinlerindedir.

**Tech Stack:** Node ≥ 20, bağımlılıksız ES modülleri, `node --test`, Markdown skill'ler.

**Spec:** `docs/superpowers/specs/2026-11-29-plan-3-ui-ux-tasarim-design.md`

## Global Constraints

- Node ≥ 20; dış bağımlılık yok; testler `node --test`, `tests/` altında.
- CLI sözleşmesi: başarıda stdout'a tek JSON ve çıkış 0. Hatada Türkçe stderr ve çıkış 1 (`fail()` / `CliError`).
- Hook sözleşmesi: engel durumunda stderr'e mesaj ve çıkış 2; diğer her durumda çıkış 0. Hook asla 1 ile çıkmaz.
- Kullanıcıya dönük tüm metinler Türkçe.
- Tasarım dosyaları:
  - `docs/design/tasarim.md`
  - `docs/design/kurallar.md`
  - `docs/design/ornekler/<ad>.html`
- Durum satırları madde işaretsizdir:
  - `Kaynak: Yeni tasarım | Mevcut koddan çıkarıldı`
  - `Durum: Taslak | Onaylandı`
  - `Onaylayan:` ve `Tarih:` ayrı satırlarda yer alır.
- CR satırı: `Tasarım onayı: Gerekmiyor | Bekliyor | Onaylandı`.
  - `Durum:` satırının altında durur.
  - Satır yoksa değer `Gerekmiyor` sayılır.
  - BRD'de bu satır yoktur.
- `frontendPaths` kuralları:
  - Göreli, `..` içermez, `/` ile biter.
  - `docs/` ve `.sdlc/` (ve bunların alt yolları) olamaz.
  - Varsayılan `[]` (kapı kapalı).
- Kapı mesajları (birebir):
  - a: `Bu projede ön yüz tasarımı henüz onaylanmadı. Ön yüz dosyalarına dokunmadan önce tasarım yapılmalı ve kullanıcı onaylamalı (sdlc:ui-design).`
  - b: `Bu CR'daki yeni ekranın örnek sayfası henüz onaylanmadı (sdlc:ui-design).`
- Tasarım durumu önce çalışma ağacından okunur. Orada onaylı değilse yerel `main` ref'inden okunur.
- `design-open`:
  - Dosya yoksa veya `docs/design/ornekler/` dışındaysa çıkış 1.
  - Açıcı başarısızsa çıkış 0 ve `{ path, opened: false }`.
- Eklenti sürümü `0.4.0`.

## Review Focus

1. **Önek sınırı:** `frontendPaths: ["src/web/"]` iken `src/webapp/x.ts` kapıya takılmamalı. Sondaki `/` zorunluluğu bunu sağlar. Testi Task 2'de.
2. **Windows'ta büyük/küçük harf ve ters eğik çizgi:** hook `rel` yolunu win32'de küçük harfe çevirir. Önekler de aynı şekilde katlanmalı ve `\` → `/` normalleştirilmeli. Testi Task 2'de (`isFrontendPath` birim testi, platform parametresiyle).
3. **`main` ref'i yok:** yeni repo ya da ilk commit öncesi. `readDesign` hata fırlatmadan çalışma ağacı sonucunu dönmeli; hook çökmemeli. Testi Task 1'de.
4. **Bozuk `.sdlc/config.json`:** hook sessizce kapıyı kapalı saymalı ve çıkış 1 ya da yığın izi üretmemeli. Mevcut analiz kapısı aynen çalışmalı. Testi Task 2'de.
5. **CRLF satır sonlu `tasarim.md` veya CR dokümanı** (Windows ekip üyesi): `Durum: Onaylandı\r` ve `Tasarım onayı: Bekliyor\r` doğru okunmalı. Ekleme ve değiştirme mevcut satır sonunu bozmamalı. Testi Task 1'de.

---

## File Structure

- **Create** `lib/design.mjs`: tasarım dosyası ve CR tasarım satırı okuma/yazma, `main`'den okuma, ön yüz yolu eşleme, kapı kararı.
- **Create** `lib/open.mjs`: işletim sistemine göre tarayıcı açıcı komutu.
- **Modify** `lib/config.mjs`: `frontendPaths` doğrulaması.
- **Modify** `hooks/guard-edit.mjs`: tasarım kapısı.
- **Modify** `bin/sdlc.mjs`:
  - yeni komutlar: `design-status`, `design-required`, `design-approve`, `design-reopen`, `design-rule`, `design-paths`, `design-open`;
  - `status` çıktısına `design` alanı.
- **Modify** `lib/init.mjs`: `upgradeProject` tasarım eklemeleri.
- **Create:**
  - `templates/project/docs/design/tasarim.md`
  - `templates/project/docs/design/kurallar.md`
  - `templates/project/docs/design/ornekler/.gitkeep`
- **Modify:**
  - `templates/project/CLAUDE.md`
  - `templates/project/.sdlc/config.json`
  - `templates/project/docs/analysis/cr/_SABLON.md`
- **Create** `skills/ui-design/SKILL.md`.
- **Modify** skill'ler: `sdlc`, `brd-analysis`, `cr-analysis`, `project-feedback`, `project-init`.
- **Modify** diğer: `docs/elle-kabul.md`, `.claude-plugin/plugin.json`.
- **Tests:**
  - yeni: `tests/design.test.mjs`, `tests/open.test.mjs`, `tests/cli-design.test.mjs`;
  - güncellenen: `tests/config.test.mjs`, `tests/guard-edit.test.mjs`, `tests/init.test.mjs`, `tests/templates.test.mjs`, `tests/skills.test.mjs`, `tests/manifest.test.mjs`.

---

### Task 1: Tasarım durumu modülü ve `frontendPaths` ayarı

**Files:**
- Create: `lib/design.mjs`
- Modify: `lib/config.mjs` (`loadConfig` dönüşüne `frontendPaths`)
- Test: `tests/design.test.mjs`, `tests/config.test.mjs`

**Interfaces:**
- Consumes: `readStatus`, `setStatus` (`lib/analysis.mjs`); `gitRun` (`lib/git.mjs`).
- Produces (`lib/design.mjs`):
  - `DESIGN_REL = 'docs/design/tasarim.md'`, `RULES_REL = 'docs/design/kurallar.md'`, `SAMPLES_REL = 'docs/design/ornekler'`
  - `DESIGN_TEMPLATE_SENTENCE = 'Bu projede henüz tasarım yok; tasarım sdlc:ui-design ile yapılır ya da mevcut ön yüzden çıkarılır.'`
  - `DESIGN_APPROVAL_VALUES = ['Gerekmiyor', 'Bekliyor', 'Onaylandı']`
  - `parseDesign(markdown: string|null) → { exists: boolean, source: string|null, status: string|null }`. Değeri `null` olan veya şablon cümlesini içeren metin `exists: false` sayılır; o durumda `source` ve `status` `null` olur.
  - `readDesign(root) → { exists, source, status, from: 'worktree'|'main'|null }`:
    - Çalışma ağacı sonucu `status === 'Onaylandı'` ise `from: 'worktree'` ile döner.
    - Değilse `git show main:docs/design/tasarim.md` denenir. Oradaki `status === 'Onaylandı'` ise `from: 'main'` ile döner.
    - Hiçbiri değilse çalışma ağacı sonucu döner: dosya varsa `from: 'worktree'`, yoksa `null`.
  - `setDesignStatus(markdown, status, { approver, date } = {}) → string`: `setStatus` ile aynı davranır.
  - `clearApproval(markdown) → string`: `^Onaylayan:` ve `^Tarih:` satırlarını siler.
  - `readDesignApproval(markdown) → 'Gerekmiyor'|'Bekliyor'|'Onaylandı'`: satır yoksa veya değer tanınmıyorsa `'Gerekmiyor'`.
  - `setDesignApproval(markdown, value) → string`:
    - Satır varsa değiştirir.
    - Yoksa `Durum:` satırının (ve varsa hemen ardından gelen `Onaylayan:`/`Tarih:` satırlarının) altına ekler.
    - Dokümanın satır sonunu (`\r\n` / `\n`) korur.
    - `Durum:` satırı yoksa hata fırlatır.
  - `frontendCode(root, paths: string[]) → boolean`: `git ls-files -- <paths>` boş değilse `true`. `paths` boşsa `false`.
- Produces (`lib/config.mjs`):
  - `validateFrontendPaths(value) → string[]`: geçersizse `Error` fırlatır; mesaj `.sdlc/config.json: "frontendPaths" ...` ile başlar.
  - `loadConfig(root).frontendPaths`: varsayılan `[]`.

- [ ] **Step 1: Failing tests yaz** (`tests/design.test.mjs`)
  - `parseDesign(null)` → `{exists:false, source:null, status:null}`.
  - Şablon cümleli metin → `exists:false`.
  - `'# Tasarım\n\nKaynak: Yeni tasarım\nDurum: Taslak\n'` → `{exists:true, source:'Yeni tasarım', status:'Taslak'}`.
  - CRLF: `'Durum: Onaylandı\r\nTasarım onayı: Bekliyor\r\n'` için:
    - `parseDesign().status === 'Onaylandı'`
    - `readDesignApproval() === 'Bekliyor'`
  - `setDesignApproval` için:
    - `'# CR\r\n\r\nDurum: Taslak\r\n\r\n## 1'` içine `'Bekliyor'` eklenince sonuç `'Durum: Taslak\r\nTasarım onayı: Bekliyor\r\n'` içerir ve hiç tek başına `\n` (öncesinde `\r` olmayan) bulunmaz.
    - Var olan satırı değiştirir.
    - `Onaylayan:`/`Tarih:` satırlarından sonra ekler.
    - `Durum:` yoksa hata fırlatır.
  - `readDesignApproval('Durum: Taslak\n')` → `'Gerekmiyor'`.
  - `clearApproval` `Onaylayan`/`Tarih` satırlarını siler; diğer satırlara dokunmaz.
  - `readDesign` (geçici git repo, `makeTempRepo`):
    - Dosya yok ve `main` yok → `{exists:false, from:null}`, hata yok.
    - `main`'de onaylı, çalışma ağacında şablon (`cr/001-x` branch'inde dosya şablona çevrilmiş) → `from:'main'`, `status:'Onaylandı'`.
    - Çalışma ağacında onaylı → `from:'worktree'`.
    - İkisi de taslak → `status:'Taslak'`, `from:'worktree'`.
  - `frontendCode`:
    - `['web/']` altında izlenen dosya varken `true`.
    - Yalnız izlenmeyen dosya varken `false`.
    - `[]` → `false`.
- [ ] **Step 2: Failing tests yaz** (`tests/config.test.mjs`)
  - `validateFrontendPaths` şunları kabul eder:
    - `[]`
    - `['src/web/', 'frontend/']`
  - Şunları reddeder:
    - `'src/'` (liste değil)
    - `['src']` (`/` ile bitmiyor)
    - `['/abs/']`
    - `['a/../b/']`
    - `['docs/']`
    - `['docs/design/']`
    - `['.sdlc/']`
    - `['']`
    - `[1]`
    - `['C:/x/']` (mutlak Windows)
  - `loadConfig`: alan yokken `frontendPaths` `[]` döner; geçersiz değerde `frontendPaths` geçen bir hata fırlatır.
- [ ] **Step 3:** `node --test tests/design.test.mjs tests/config.test.mjs` çalıştır → FAIL (modül/fonksiyon yok).
- [ ] **Step 4:** `lib/design.mjs` ve `validateFrontendPaths`'i yaz.
  - `readStatus` ve `setStatus`'u `analysis.mjs`'ten içe aktar.
  - `git show` için `gitRun(root, ['show', 'main:docs/design/tasarim.md'])` kullan; `ok:false` ise yok say.
- [ ] **Step 5:** Step 3'teki komutu tekrar çalıştır → PASS. Ardından `npm test` → tümü PASS.
- [ ] **Step 6: Commit** — `feat: tasarım durumu modülü ve frontendPaths ayarı`

### Task 2: Ön yüz için sert kapı (`guard-edit`)

**Files:**
- Modify: `lib/design.mjs` (kapı fonksiyonları eklenir)
- Modify: `hooks/guard-edit.mjs` (`approvalError` kontrolünden sonra)
- Test: `tests/guard-edit.test.mjs`, `tests/design.test.mjs`

**Interfaces:**
- Consumes: Task 1'deki `readDesign`, `readDesignApproval`; `crState` (`lib/cr.mjs`).
- Produces (`lib/design.mjs`):
  - `DESIGN_NOT_APPROVED_MSG`, `SCREEN_NOT_APPROVED_MSG`: Global Constraints'teki birebir metinler.
  - `readFrontendPathsLenient(root) → string[]`: `.sdlc/config.json` okunamaz, JSON geçersiz veya `frontendPaths` geçersizse `[]` döner. Hiç hata fırlatmaz.
  - `isFrontendPath(rel: string, paths: string[], platform = process.platform) → boolean`:
    - `\` karakterini `/` yapar.
    - win32'de hem `rel`'i hem önekleri küçük harfe çevirir.
    - Sonra `startsWith` uygular.
  - `designGateError(root, rel, state) → string|null`:
    - Önek eşleşmesi yoksa `null`.
    - `readDesign(root).status !== 'Onaylandı'` ise `DESIGN_NOT_APPROVED_MSG`.
    - `state.kind === 'cr'` ise ve `state.docPath` okunduğunda `readDesignApproval === 'Bekliyor'` ise `SCREEN_NOT_APPROVED_MSG`.
    - Aksi halde `null`.

- [ ] **Step 1: Failing tests yaz** (`tests/design.test.mjs`)
  - `isFrontendPath('src/webapp/x.ts', ['src/web/'])` → `false`.
  - `isFrontendPath('src/web/x.ts', ['src/web/'])` → `true`.
  - `isFrontendPath('Src/Web/x.ts', ['src/web/'], 'win32')` → `true`; aynı çağrı `'linux'` ile → `false`.
  - `isFrontendPath('src/web/x.ts', ['src\\web\\'], 'win32')` → `true`.
  - `readFrontendPathsLenient`: geçersiz JSON ile ve `frontendPaths: 'x'` ile `[]` döner.
- [ ] **Step 2: Failing tests yaz** (`tests/guard-edit.test.mjs`)
  - Yardımcı: onaylı CR repo'su (`Durum: Geliştirmede`), `.sdlc/config.json` içinde `frontendPaths: ['web/']`, isteğe bağlı `docs/design/tasarim.md`.
  - Tasarım yokken `web/a.html` düzenlenirse → çıkış 2 ve stderr kapı mesajı a ile birebir eşleşir.
  - `tasarim.md` `Durum: Taslak` → 2 (mesaj a).
  - `Durum: Onaylandı` → 0.
  - Çalışma ağacında şablon ama `main`'de onaylı → 0.
  - Onaylı tasarım ve CR'da `Tasarım onayı: Bekliyor` → 2 (mesaj b).
  - Aynı durumda `Onaylandı` → 0.
  - Tasarım yokken `src/api.ts` (önek dışı) → 0.
  - Tasarım yokken `docs/design/ornekler/x.html` → 0.
  - `frontendPaths: []` ve tasarım yok, `web/a.html` → 0.
  - Bozuk config (`{`) ile onaylı CR'da `web/a.html` → 0; aynı repoda `main` üzerinde `web/a.html` → 2 ve mesajı mevcut `NO_CR_MSG`.
  - Taslak CR'da `web/a.html` → mesaj analiz onayı mesajıdır, tasarım mesajı değildir (sıra korunur).
  - Sembolik link: `link -> web` iken `link/a.html` → 2 (mesaj a). Yalnız win32 dışında çalışır, mevcut testlerdeki gibi.
- [ ] **Step 3:** `node --test tests/guard-edit.test.mjs tests/design.test.mjs` çalıştır → FAIL.
- [ ] **Step 4:** Fonksiyonları yaz.
  - `guard-edit.mjs` içinde `approvalError` null döndükten sonra şunu çağır: `designGateError(toplevel, rel, state)`.
  - Mevcut `crState(toplevel)` çağrısını değişkene al.
  - `rel` zaten fold edilmiş POSIX yoldur.
- [ ] **Step 5:** Step 3'teki komutu tekrar çalıştır → PASS. Ardından `npm test` → tümü PASS.
- [ ] **Step 6: Commit** — `feat: ön yüz dosyaları için tasarım onayı kapısı`

### Task 3: Tasarım CLI komutları

**Files:**
- Modify: `bin/sdlc.mjs` (`COMMANDS` tablosuna 6 komut; `cmdStatus` çıktısına `design`)
- Test: `tests/cli-design.test.mjs` (`tests/cli-cr.test.mjs`'teki `sdlc()` / `json()` / `project()` kalıbını kopyala)

**Interfaces:**
- Consumes: Task 1/2 fonksiyonları; `appendLesson` (`lib/lessons.mjs`; aynı kayıt biçimi `kurallar.md` için kullanılır); `userName`, `today`, `requireProject`, `requireCr`, `fail`, `strOpt`.
- Produces (CLI):
  - **`design-status`** → `{ frontendPaths, frontendCode, design: { exists, source, status, from }, cr: { kind, number, designApproval } | null }`.
    - `cr` aktif iş yoksa `null`.
    - BRD'de `designApproval: null`.
  - **`status`**: mevcut alanlara ek olarak aynı `design` nesnesi.
  - **`design-paths --set "<a/>,<b/>"`**:
    - Yalnız CR/BRD branch'inde çalışır.
    - Virgülle ayrılmış listeyi kırpar ve `validateFrontendPaths` ile doğrular.
    - `.sdlc/config.json` içinde yalnız `frontendPaths` alanını yazar, diğer alanları korur. JSON 2 boşlukla girintilenir ve sonunda `\n` olur.
    - `--set ""` → `[]`.
    - Çıktı: `{ frontendPaths }`.
  - **`design-required`**:
    - Aktif iş CR değilse hata: `Örnek sayfa onayı yalnız bir CR'da istenebilir.`
    - Satır `Onaylandı` ise hata: `Bu CR'ın örnek sayfası zaten onaylı.`
    - Aksi halde satırı `Bekliyor` yapar.
    - Çıktı: `{ number, designApproval: 'Bekliyor' }`.
  - **`design-approve`**:
    - `userName` yoksa mevcut `approve` mesajıyla hata.
    - `tasarim.md` çalışma ağacında var ve `Durum: Taslak` ise: `Onaylandı` yapar, `Onaylayan` ve `Tarih` yazılır.
    - Aktif CR satırı `Bekliyor` ise: `Onaylandı` yapar.
    - Hiçbiri değilse hata: `Onay bekleyen bir tasarım yok.`
    - Çıktı: `{ approved: Array<'design'|'cr'>, approver, date }`.
  - **`design-reopen`**:
    - `tasarim.md` çalışma ağacında yoksa veya şablonsa hata: `Yeniden açılacak bir tasarım yok.`
    - Durumu `Taslak` yapar ve `clearApproval` uygular. CR dosyalarına dokunmaz.
    - Çıktı: `{ status: 'Taslak' }`.
  - **`design-rule --context --rule`**:
    - `cmdLesson` ile aynı davranır. Hedef `RULES_REL`, şablon `templates/project/docs/design/kurallar.md` (Task 5 oluşturur; o task'a kadar şablon yoksa boş metinle başla).
    - Çıktı: `{ path: 'docs/design/kurallar.md', date, who }`.

- [ ] **Step 1: Failing tests yaz** (`tests/cli-design.test.mjs`)
  - `design-status`:
    - Yeni projede → `frontendPaths: []`, `frontendCode: false`, `design.exists: false`, `cr: null`.
  - `design-paths`:
    - `cr/` branch'inde `--set "web/, app/ui/"` → config'te `["web/","app/ui/"]`; `name` ve `deploy` korunur.
    - `--set "web"` → çıkış 1, stderr `frontendPaths` içerir.
    - `main` üzerinde → çıkış 1.
  - `design-required`:
    - CR'da çağrılınca dokümanda `Tasarım onayı: Bekliyor` olur.
    - İkinci çağrı çıkış 0 verir (Bekliyor → Bekliyor).
    - Onaylandıktan sonra çağrılınca çıkış 1.
    - BRD branch'inde (`new-brd` ile açılmış) çıkış 1.
  - `design-approve`:
    - Önce taslak `tasarim.md` yazılır (`Kaynak: Yeni tasarım\nDurum: Taslak`).
    - Sonuç `approved: ['design']`; dosyada `Durum: Onaylandı`, `Onaylayan: ` ve `Tarih: ` var.
    - Ardından `design-required` ve `design-approve` → `approved: ['cr']`.
    - Bekleyen yokken → çıkış 1, `Onay bekleyen bir tasarım yok.`
  - `design-reopen`:
    - Sonrası `Durum: Taslak`; `Onaylayan`/`Tarih` satırları yok; CR satırı `Onaylandı` olarak kalır.
    - Şablon dosyada çıkış 1.
  - `design-rule`:
    - `kurallar.md`'ye `- Kural: <rule>` ekler; `context` veya `rule` eksikse çıkış 1.
  - `status`:
    - Çıktıda `design.exists` alanı var.
- [ ] **Step 2:** `node --test tests/cli-design.test.mjs` çalıştır → FAIL.
- [ ] **Step 3:** Komutları `bin/sdlc.mjs` içinde yaz.
  - CR dokümanı yazımı `fs.writeFileSync(cr.docPath, setDesignApproval(...))` ile yapılır. INDEX değişmez.
- [ ] **Step 4:** `node --test tests/cli-design.test.mjs tests/skills.test.mjs` çalıştır → PASS. (`skills.test` CLI bayraklarının skill'lerde geçtiğini denetliyor olabilir; yeni komutlar Task 6'ya kadar skill'lerde geçmiyorsa ve bu yüzden kırılırsa denetimi Task 6'ya kadar bekletme, Task 6'da tamamla. Bunu rapora yaz.) Ardından `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat: tasarım durum, onay, kural ve ön yüz yolu komutları`

### Task 4: `design-open` — örnek sayfayı tarayıcıda açma

**Files:**
- Create: `lib/open.mjs`
- Modify: `bin/sdlc.mjs` (`'design-open': cmdDesignOpen`)
- Test: `tests/open.test.mjs`, `tests/cli-design.test.mjs`

**Interfaces:**
- Produces:
  - `openerCommand(file: string, platform = process.platform) → { cmd: string, args: string[] }`:
    - `darwin` → `{ cmd: 'open', args: [file] }`
    - `win32` → `{ cmd: 'cmd', args: ['/c', 'start', '""', file] }`
    - diğerleri → `{ cmd: 'xdg-open', args: [file] }`
  - `openFile(file, env = process.env) → boolean`:
    - `env.SDLC_OPEN` doluysa `{ cmd: env.SDLC_OPEN, args: [file] }` kullanılır.
    - `spawnSync(..., { stdio: 'ignore', timeout: 10000, windowsVerbatimArguments: platform === 'win32' })` ile çalıştırılır.
    - `status === 0` ise `true`; hata veya zaman aşımında `false`.
  - CLI `design-open <dosya>` → `{ path: <mutlak yol>, opened: boolean }`.
    - Dosya proje köküne göre veya mutlak olabilir.
    - Gerçek yolu (`fs.realpathSync`) `<root>/docs/design/ornekler/` altında değilse çıkış 1: `Örnek sayfa docs/design/ornekler/ altında olmalı.`
    - Dosya yoksa çıkış 1: `Örnek sayfa bulunamadı: <yol>`.
    - Uzantı `.html` değilse çıkış 1.

- [ ] **Step 1: Failing tests yaz** (`tests/open.test.mjs`): `openerCommand` üç platform için (boşluklu yol `'/a b/x.html'` dahil) beklenen dizileri birebir verir.
- [ ] **Step 2: Failing tests yaz** (`tests/cli-design.test.mjs`)
  - `SDLC_OPEN`, argümanını bir dosyaya yazan küçük bir sahte betiğe ayarlanır (`tests/remote/fakes` stilinde, testte oluşturulan `#!/bin/sh` betiği; win32'de bu test `skip`).
  - `design-open docs/design/ornekler/a.html` → `opened: true`; sahte betik mutlak yolu almış olur.
  - `SDLC_OPEN=false` (her zaman 1 dönen komut) → çıkış 0, `opened: false`.
  - `../../etc/x.html` ve `docs/design/x.html` → çıkış 1.
  - `docs/design/ornekler/` altında dışarıyı gösteren sembolik link → çıkış 1.
  - Yok olan dosya → çıkış 1.
- [ ] **Step 3:** `node --test tests/open.test.mjs tests/cli-design.test.mjs` çalıştır → FAIL.
- [ ] **Step 4:** `lib/open.mjs` dosyasını ve `cmdDesignOpen`'ı yaz.
- [ ] **Step 5:** Step 3'teki komutu tekrar çalıştır → PASS. Ardından `npm test` → PASS.
- [ ] **Step 6: Commit** — `feat: design-open ile örnek sayfayı tarayıcıda açma`

### Task 5: Şablonlar ve `init --upgrade`

**Files:**
- Create: `templates/project/docs/design/tasarim.md`, `templates/project/docs/design/kurallar.md`, `templates/project/docs/design/ornekler/.gitkeep`
- Modify: `templates/project/CLAUDE.md`, `templates/project/.sdlc/config.json`, `templates/project/docs/analysis/cr/_SABLON.md`, `lib/init.mjs` (`upgradeProject`)
- Test: `tests/templates.test.mjs`, `tests/init.test.mjs`

**Interfaces:**
- Consumes: `DESIGN_TEMPLATE_SENTENCE`, `DESIGN_REL`, `RULES_REL` (Task 1).
- Produces: `upgradeProject(root).updated`. Liste gerektiğinde şu girdileri de içerir:
  - `docs/design/tasarim.md`
  - `docs/design/kurallar.md`
  - `docs/design/ornekler/.gitkeep`
  - `docs/analysis/cr/_SABLON.md`
  - `CLAUDE.md`
  - `.sdlc/config.json`

Şablon içerikleri (sabit metinler):
- **`tasarim.md`**:
  - `# Tasarım` başlığı; ardından `Kaynak: Yeni tasarım` ve `Durum: Taslak` satırları.
  - Ayrı bir paragrafta `DESIGN_TEMPLATE_SENTENCE` birebir.
  - Spec 6.1'deki 9 bölüm başlığı, `## 1. Genel izlenim ve hedef kullanıcı` … `## 9. Geri bildirim geçmişi`; her birinin altında bir satır yönlendirme.
- **`kurallar.md`**:
  - `# Tasarım Kuralları` başlığı.
  - Bir paragraf: kuralların her oturumda yüklendiği; yeni geliştirmede ve CR'larda uyulduğu; kayıtları Claude'un `sdlc design-rule` ile eklediği.
- **`CLAUDE.md`**: `## Projeye özel dersler` bloğundan sonra şu blok:
  - `## Tasarım kuralları`
  - boş satır
  - `@docs/design/kurallar.md`
  - Çalışma kurallarına iki satır:
    - `- Ön yüz değişiklikleri docs/design/tasarim.md, docs/design/kurallar.md ve docs/design/ornekler/ altındaki onaylı örneklere birebir uyar; kullanıcı açıkça istemedikçe mevcut görünüm değiştirilmez.`
    - `- Görünüm veya kullanım hakkındaki her geri bildirim sdlc:ui-design ile tasarım dosyalarına işlenir.`
- **`config.json`**: `"frontendPaths": []` eklenir (`acceptanceCommand`'dan sonra).
- **`cr/_SABLON.md`**: `Durum: Taslak` satırının hemen altına `Tasarım onayı: Gerekmiyor` eklenir.
- **BRD şablonu** değişmez.

`upgradeProject` eklemeleri (mevcut davranış korunur; hepsi idempotent):
- **Tasarım dosyaları:** eksik `docs/design/` dosyaları şablondan kopyalanır; var olanlara dokunulmaz.
- **`CLAUDE.md`:**
  - `@docs/design/kurallar.md` satırı yoksa `## Tasarım kuralları` bloğu eklenir: `@docs/sdlc/lessons.md` satırından sonra, o yoksa dosya sonuna.
  - Yukarıdaki iki çalışma kuralı satırı, her biri kendi başlangıcıyla (`- Ön yüz değişiklikleri`, `- Görünüm veya kullanım`) yoksa, son `- ` satırından sonra eklenir.
  - Satır sonu korunur.
- **CR şablonu:** projenin `docs/analysis/cr/_SABLON.md`'sinde `Tasarım onayı:` yoksa `setDesignApproval(text, 'Gerekmiyor')` uygulanır.
- **Ayar:** `frontendPaths` yoksa `[]` eklenir; mevcut değere dokunulmaz.

- [ ] **Step 1: Failing tests yaz** (`tests/templates.test.mjs`)
  - `tasarim.md` için `parseDesign(...).exists === false` ve 9 bölüm başlığı var.
  - `CLAUDE.md` `@docs/design/kurallar.md` ve `sdlc:ui-design` içerir.
  - `config.json`'da `frontendPaths` `[]`.
  - CR şablonunda `readDesignApproval === 'Gerekmiyor'` ve satır `Durum:`'un hemen altında.
  - BRD şablonunda `Tasarım onayı` yok.
- [ ] **Step 2: Failing tests yaz** (`tests/init.test.mjs`)
  - Plan 2 düzeyinde bir proje (tasarım dosyaları yok, CLAUDE.md'de tasarım satırları yok, config'te `frontendPaths` yok, CR şablonunda satır yok) yükseltilince hepsi eklenir.
  - İkinci `upgrade` → `updated: []`.
  - Mevcut `frontendPaths: ['web/']` ve kullanıcının kendi `tasarim.md`'si korunur.
  - CRLF `CLAUDE.md`'de eklenen satırlar `\r\n` ile biter.
- [ ] **Step 3:** `node --test tests/templates.test.mjs tests/init.test.mjs` çalıştır → FAIL.
- [ ] **Step 4:** Şablonları ve `upgradeProject` eklemelerini yaz.
- [ ] **Step 5:** Step 3'teki komutu tekrar çalıştır → PASS. Ardından `npm test` → PASS (yeni `initProject` dosyaları e2e ve cli testlerini bozmamalı).
- [ ] **Step 6: Commit** — `feat: tasarım şablonları ve init --upgrade tasarım eklemeleri`

### Task 6: `ui-design` skill'i, akış yönlendirmeleri, elle kabul, sürüm

**Files:**
- Create: `skills/ui-design/SKILL.md`
- Modify: `skills/sdlc/SKILL.md`, `skills/brd-analysis/SKILL.md`, `skills/cr-analysis/SKILL.md`, `skills/project-feedback/SKILL.md`, `skills/project-init/SKILL.md`, `docs/elle-kabul.md`, `.claude-plugin/plugin.json` (`"version": "0.4.0"`)
- Test: `tests/skills.test.mjs` (`SKILLS` listesine `ui-design`), `tests/manifest.test.mjs` (sürüm beklentisi varsa)

**Interfaces:**
- Consumes: Task 3/4'teki tüm CLI komut adları ve bayrakları.
- Produces: skill metinleri. Mevcut skill'lerin yapısı izlenir: frontmatter `name`/`description` (Türkçe tetikleyiciler), "İletişim kuralı", "SDLC aracı" bölümü (diğer skill'lerden birebir), "Adımlar".

**`ui-design` içeriği:** spec 6.6 ile birebir.
- Kip seçimi `design-status` alanlarına göre:
  - `design.exists:false` + `frontendCode:false` → Kip 1
  - `design.exists:false` + `frontendCode:true` → Kip 2
  - `cr.designApproval === 'Bekliyor'` → Kip 3
  - görünüm geri bildirimi → Kip 4
- Kip 1 adımları:
  - `frontendPaths` boşsa `design-paths --set`.
  - Tek tek sorular.
  - Örnek ekran seçimi.
- Örnek HTML kuralları (spec 6.1):
  - tek dosya,
  - dış kaynak yok,
  - gerçekçi Türkçe veri,
  - `tasarim.md` adlarıyla CSS değişkenleri,
  - basit etkileşim için satır içi betik.
- Her yorumdan sonra:
  - HTML ve `tasarim.md` güncellenir,
  - geri bildirim geçmişi satırı,
  - `design-rule`,
  - yalnız `docs/` commit/push,
  - `design-open`.
- `opened:false` ise kullanıcıya dosya yolunu söyle: "Bu dosyayı tarayıcınızda açın".
- Onay kuralı `cr-analysis`'teki gibi: yalnız açık onay → `design-approve`. "Tamam" gibi belirsiz cevapta açıkça sor.
- Kip 2:
  - Ayrı tasarım CR'ı: `new-cr --title "Tasarım: mevcut ön yüz"`.
  - Koddan yalnız okuma; "Tutarsızlıklar" alt başlığı.
  - Kabul kriteri cümlesi: `Bu CR kod değiştirmez; otomatik kabul kriteri yoktur.`
  - Tek açık onayla `approve` sonra `design-approve`.
  - Ardından `set-status --status Geliştirmede`, commit, push, `merge`.
  - Sonra asıl isteğe `cr-analysis` ile dönülür.
- Kip 3:
  - Örnek dosyası `ornekler/<NNN>-<ad>.html`.
  - Genel görünüm değişiyorsa önce `design-reopen`.
- Kip 4:
  - Önce `status`; main'deyse `new-cr --title "Geri bildirim: <konu>"`.
  - Kod değişikliği CR akışıyla yapılır.
  - Kapanış cümlesi: "Bundan sonra bu projede şunu uygulayacağım: <kural>."
- Ön yüz kodu yazılırken: `tasarim.md`, `kurallar.md` ve ilgili örnek referans alınır; CSS değişkenleri ve bileşen davranışları birebir taşınır.

**Diğer skill değişiklikleri:** spec 6.7.
- `sdlc`:
  - `status.design` kullanımı.
  - BRD `Geliştirmede` sonrası, plandan önce Kip 1.
  - CR `Bekliyor` → plandan önce Kip 3.
  - Yeni CR ön yüze dokunuyorsa, `frontendCode:true` ise ve tasarım yoksa önce Kip 2.
  - Görünüm geri bildirimi → `ui-design`.
  - Engel listesine iki kapı mesajı birebir eklenir.
  - Plan yazılırken plana "örnek sayfadaki ekranla karşılaştır" adımı konur; önizlemede "örnekle aynı mı?" sorulur.
  - Yükseltilmiş projede `frontendPaths` boş ama ön yüz dosyası görünüyorsa `design-paths` önerilir.
- `brd-analysis`:
  - Ön yüz varsa Kısıtlar bölümüne `Ürünün bir kullanıcı arayüzü vardır.` yazılır.
  - Kullanıcıya onaydan sonra tasarımın gösterileceği söylenir.
- `cr-analysis`:
  - Okunacaklara `docs/design/tasarim.md` ve `docs/design/kurallar.md` eklenir.
  - Etki analizinde ön yüz ekranları listelenir.
  - Kip 3 tetikleme kuralı uygulanır: örneği olmayan ekran türü (rapor, dashboard, sihirbaz, takvim) veya görünüme özel istek → dokümana "Ekranlar ve tasarım" notu + `design-required`. Standart form/liste/ayrıntı ekranlarında gerekmez.
- `project-feedback`: görünüm/kullanım geri bildirimi `ui-design`'a devredilir; analiz/test hataları burada kalır.
- `project-init`:
  - Ön yüz klasörlerini tespit et, kullanıcıya sade dille onaylat, `design-paths --set` çalıştır. Kurulum CR'ında; komut CR/BRD branch'i ister.
  - Ön yüz varsa tasarımın ilk ön yüz işinden önce koddan çıkarılacağını söyle.

**`docs/elle-kabul.md`:** spec 7'deki dört senaryo, mevcut senaryo numaralandırmasının devamı olarak eklenir. Biçim mevcut senaryolarla aynıdır: adımlar ve beklenen sonuç.

- [ ] **Step 1: Failing tests yaz** (`tests/skills.test.mjs`)
  - `SKILLS` listesine `ui-design` eklenir; frontmatter ve "SDLC aracı" denetimleri otomatik kapsar.
  - `skills/ui-design/SKILL.md` şunları içerir:
    - `design-status`, `design-paths`, `design-open`, `design-approve`, `design-required`, `design-reopen`, `design-rule`, `opened`
    - `Tutarsızlıklar`
    - `Bu CR kod değiştirmez; otomatik kabul kriteri yoktur.`
  - `skills/sdlc/SKILL.md` şunları içerir:
    - `ui-design`
    - iki kapı mesajı birebir
  - `skills/cr-analysis/SKILL.md` şunları içerir: `docs/design/kurallar.md`, `design-required`, `dashboard`.
  - `skills/project-feedback/SKILL.md`, `skills/project-init/SKILL.md` ve `skills/brd-analysis/SKILL.md` `ui-design` içerir.
  - Mevcut "skill'lerde geçen her CLI komutu/bayrağı `COMMANDS`'ta var" denetimi yeni komutlarla da geçmeli.
  - Manifest testi sürümü `0.4.0` bekler (varsa güncelle).
- [ ] **Step 2:** `node --test tests/skills.test.mjs tests/manifest.test.mjs` çalıştır → FAIL.
- [ ] **Step 3:** Skill'leri, elle kabul senaryolarını ve sürümü yaz.
- [ ] **Step 4:** Step 2'deki komutu tekrar çalıştır → PASS. Ardından `npm test` → PASS.
- [ ] **Step 5: Commit** — `feat: ui-design skill'i, akış yönlendirmeleri, sürüm 0.4.0`
