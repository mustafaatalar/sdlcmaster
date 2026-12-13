# Kişi kodlu iş numaraları Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bağlantısız çalışırken iki kişinin aynı iş kimliğini üretememesi için kimliğe kişi kodu eklemek; mevcut çakışmayı `renumber` ile düzeltmek; birleştirmede çakışmayı yakalamak.

**Architecture:** Kimlik parçası deseni (`\d{3}(?:[a-z]{2,4})?`) `lib/analysis.mjs`'te tek yerde tanımlanır ve sayıyı 3 rakam varsayan her yer onu kullanır. Kişi kodu mantığı yeni `lib/person.mjs`'te: öneri, biçim, git ayarı, `Açan:` satırlarından sahip tespiti. `bin/sdlc.mjs` `kod` ve `renumber` komutlarını alır; `new-*` kod ister, `merge` çakışma denetler. Skill ve şablonlar son görevdedir.

**Tech Stack:** Node ≥ 20, bağımlılıksız ESM, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-13-kisi-kodlu-numaralar-design.md`

## Global Constraints

- Node ≥ 20, bağımlılıksız ESM. Tam takım argümansız `node --test` ile koşar. CLI başarıda tek JSON, hatada Türkçe mesaj
  ve çıkış 1.
- **Kimlik parçası deseni:** `\d{3}(?:[a-z]{2,4})?`. Eski `016` ve yeni `016ma` geçerlidir. Eşleşme tam kimlikle
  yapılır: `016` ≠ `016ma`.
- **Biçimler:**
  - iş kimliği `<ÖNEK>-<NNN><kod>`;
  - dal `<tür>/<NNN><kod>-<ad>`;
  - doküman `<ÖNEK>-<NNN><kod>-<ad>.md`;
  - kabul kriteri `AC-<NNN><kod>-<NN>`.
- **Kişi kodu:** `^[a-z]{2,4}$`, git ayarı `sdlc.kod` (depo düzeyi).
- **Başlık satırı:** `Açan: <git user.name> (<kod>)`, `Durum:` satırının hemen altında.
- **Mesajlar birebir:**
  - `Kişi kodu 2–4 küçük harften oluşmalı (ör. ma).`
  - `'<kod>' kodu başka bir kişi (<ad>) tarafından kullanılıyor; başka bir kod seçin.`
  - `Bu bilgisayarda kişi kodunuz ayarlı değil. Önerilen: <öneri>. Ayarlamak için: sdlc kod --set <öneri>`
  - `<ÖNEK>-<hedef> zaten kullanılıyor.`
  - `Ana sürüme birleşmiş bir işin numarası değiştirilemez.`
  - `Ana sürümde aynı numaralı başka bir iş var (<ÖNEK>-<kimlik>: <diğer başlık>). Önce bu işin numarasını değiştirin: sdlc renumber`
- Sürüm `0.7.0`.

## Review Focus

1. **Aynı numarayı alan iki bağlantısız klon** (`016ma` ve `016tu`): her ikisi de kendi dokümanını, kendi
   kriterlerini ve kendi INDEX satırını bulmalı. Testi Task 2'de.
2. **`CR-016` ile `CR-016ma` yan yana:** doküman bulma, `ac-check` ve `merge` birbirini karıştırmamalı. Testi Task 1
   ve Task 3'te.
3. **`renumber`'da benzer kimlikler:** `AC-016-01` değişirken `AC-0160-01`, `AC-016ma-01` ve `AC-116-01`
   değişmemeli. Testi Task 3'te.
4. **Türkçe adlardan kod önerisi** (Şükrü Özçelik → `so`, tek kelime `Tuğrul` → `tu`). Testi Task 2'de.
5. **Kod ayarlı değilken iş açma** birebir mesajla durmalı ve hiçbir dal veya dosya bırakmamalı; kullanıcı
   başladığı dalda kalmalı. Testi Task 2'de.

---

### Task 1: Kimlik parçası deseni

**Files:**
- Modify: `lib/analysis.mjs` (BRANCH_RE, REMOTE_BRANCH_RE, knownWorkItems, extractAcIds, nextCrNumber,
  pickWorkDoc, workDocSlug, markLive deseni, upsertIndexRow)
- Modify: sayıyı 3 rakam varsayan diğer her yer (`lib/`, `bin/`, `hooks/`; `grep -rn '\\d{3}'` ve `NNN`
  ayrıştırması ile bulunur)
- Test: `tests/analysis.test.mjs`, `tests/ac-check.test.mjs`, `tests/cr.test.mjs`

**Interfaces:**
- Produces (`lib/analysis.mjs`):
  - `ID_PART_SRC = '\\d{3}(?:[a-z]{2,4})?'` (export)
  - `numberOf(id: string): number` (`'016ma'` → 16)
  - `workItemFromBranch('cr/016ma-x')` → `{ kind: 'cr', number: '016ma', prefix: 'CR' }`
  - `pickWorkDoc(names, kind, id)`: yalnızca `<ÖNEK>-<id>.md` ya da `<ÖNEK>-<id>-*.md`. `id='016'` için
    `CR-016ma-x.md` seçilmez.
  - `nextCrNumber(root, branches)`: sayı kısımlarının en büyüğü + 1, üç haneli dizge (`'017'`).
  - `extractAcIds(md)`: `AC-<ID_PART>-\d{2}`.

- [ ] **Step 1: Başarısız testleri yaz**
  - Dal ayrıştırma: eski ve yeni biçim, `cr/016ma-x`, `bf/017tu-y`, `origin/cr/016ma-x`. Geçersiz olanlar `null`
    döner: `cr/016m-x` (kod 1 harf), `cr/016abcde-x`, `cr/016MA-x`.
  - `pickWorkDoc`:
    - `['CR-016-a.md','CR-016ma-b.md']` içinden `'016'` → `CR-016-a.md`;
    - `'016ma'` → `CR-016ma-b.md`.
  - `nextCrNumber`: `CR-016ma` ve `CR-016tu` dokümanları varken `'017'`.
  - `extractAcIds`: `'AC-016ma-01 AC-001-02 AC-016-03'` → üçü de.
  - INDEX'te `| CR-016ma |` satırı eklenir ve güncellenir; `| CR-016 |` satırına dokunulmaz.
  - **Review Focus 2:**
    - `checkAcCoverage`: `AC-016ma-01` kriteri yalnızca `AC-016ma-01` geçen testle karşılanır. `AC-016-01`
      geçen test sayılmaz.
    - `crState` `cr/016ma-x` dalında doğru dokümanı bulur.
- [ ] **Step 2: Başarısız olduğunu gör** — `node --test`.
- [ ] **Step 3: Uygula.** Desen bir kez tanımlanır ve her yerde ondan türetilir. `number` alanı tam kimlik parçasını
  taşır.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: iş kimliği kişi kodlu biçimi tanır (016ma)`

---

### Task 2: Kişi kodu ve yeni işler

**Files:**
- Create: `lib/person.mjs`
- Modify: `bin/sdlc.mjs` (`kod` komutu; `openWorkItem` kod ister, kimliği kurar, `Açan:` yazar)
- Test: `tests/person.test.mjs` (yeni), `tests/cli-cr.test.mjs`, `tests/brd.test.mjs`, `tests/cli-bf.test.mjs`
  (yeni biçime uyum)

**Interfaces:**
- Consumes: Task 1'deki `ID_PART_SRC`, `numberOf`, `nextCrNumber`.
- Produces (`lib/person.mjs`):
  - `suggestCode(name: string): string | null`: Türkçe harfler ASCII'ye çevrilir. İki kelime ya da daha fazlası
    varsa ilk ve son kelimenin baş harfleri, tek kelimede ilk iki harf alınır. Sonuç `^[a-z]{2,4}$` değilse `null`.
  - `isValidCode(code: string): boolean`
  - `readCode(root): string | null` (git ayarı `sdlc.kod`)
  - `writeCode(root, code): void` (`git config sdlc.kod <kod>`)
  - `codeOwners(root): Map<code, Set<name>>`: `Açan: <ad> (<kod>)` satırları taranır. Kaynaklar:
    - çalışma ağacındaki `docs/analysis/{cr,brd,bf}/`;
    - `main`, tüm yerel ve uzak dallardaki aynı klasörler (`git ls-tree` / `git show`).
  - Mesaj sabitleri: `INVALID_CODE_MSG`, `codeTakenMsg(code, name)`, `noCodeMsg(suggested)` (Global Constraints
    metinleri).
- Produces (`bin/sdlc.mjs`):
  - **`kod`:** değer verilmezse `{ code, suggested, name }`.
  - **`kod --set <kod>`:**
    - biçim hatası → `INVALID_CODE_MSG`;
    - başka bir adla kullanılıyorsa → `codeTakenMsg`;
    - başarıda `{ code, name }`.
  - **`new-cr`, `new-bf`, `new-brd`:**
    - kod yoksa `noCodeMsg(öneri)` verir. Bu kontrol main'e geçmeden önce yapılır; kullanıcı başladığı dalda
      kalır.
    - `git user.name` yoksa `approve`'daki mesajı verir.
    - kodun başka bir adla kullanılması → `codeTakenMsg`.
    - kimlik `<NNN><kod>` olur. Doküman şablonundan sonra `Açan:` satırı `Durum:`'un altına eklenir (şablonda
      `Açan:` varsa değeri doldurulur).
    - çıktı alanları aynıdır, `number` artık `'016ma'` biçimindedir.
  - `init` ve kurulum CR'ı (`CR-000`) değişmez.

- [ ] **Step 1: Başarısız testleri yaz**
  - **`suggestCode` (Review Focus 4):**
    - `Mustafa Atalar` → `ma`;
    - `Şükrü Özçelik` → `so`;
    - `Tuğrul` → `tu`;
    - `Ali Veli Can` → `ac`;
    - `''` → `null`.
  - **`kod`:**
    - değersiz çıktı;
    - `--set M1` → `INVALID_CODE_MSG`;
    - başka bir adla `Açan: Tuğrul Bey (tb)` olan bir doküman main'deyken `--set tb` → `codeTakenMsg('tb','Tuğrul Bey')`;
    - aynı adla tekrar `--set` serbest.
  - **Review Focus 5:** kod ayarlı değilken `new-cr --title X`:
    - stderr birebir `noCodeMsg('ma')` (test deposunda `user.name` "Mustafa Atalar");
    - yeni dal ya da dosya yok;
    - geçerli dal değişmemiş.
  - **Kod ayarlıyken `new-cr`:**
    - `number: '001ma'` (ya da projeye göre bir sonraki);
    - dal `cr/001ma-x`, dosya `CR-001ma-x.md`;
    - dokümanda `Açan: Mustafa Atalar (ma)` `Durum:`'un hemen altında;
    - INDEX satırı `| CR-001ma |`.
    `new-bf` ve `new-brd` için de birer test.
  - **Review Focus 1:**
    - Bir çıplak depo ve iki klon kurulur. Klon A `ma` ile, klon B `tu` ile, ikisi de fetch etmeden yeni CR açar.
      Sonuç `016ma` ve `016tu` (ya da aynı sayı + farklı kod) olur.
    - A'nın işi ana sürüme birleştirildikten sonra B, B'nin `ac-check`'i yalnız kendi kriterlerini sayar ve B
      birleşir.
  - Mevcut `new-*` testleri yeni biçime göre güncellenir; test kurulumunda `git config sdlc.kod` ayarlanır.
- [ ] **Step 2: Başarısız olduğunu gör** — `node --test`.
- [ ] **Step 3: Uygula** — Interfaces.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: kişi kodu (sdlc kod) ve kişi kodlu yeni iş kimlikleri`

---

### Task 3: `renumber` ve birleştirmede çakışma denetimi

**Files:**
- Modify: `bin/sdlc.mjs` (`renumber` komutu; `cmdMerge` çakışma denetimi)
- Create (isteğe bağlı): `lib/renumber.mjs` (dosya ve AC değiştirme mantığı)
- Test: `tests/renumber.test.mjs` (yeni), `tests/cli-cr.test.mjs`

**Interfaces:**
- Consumes: Task 1 deseni, Task 2 `readCode`.
- Produces:
  - **`renumber [--to <kimlik parçası>]`:**
    - Başarı çıktısı: `{ from, to, branch, oldBranch, docPath, changedFiles }`.
    - Hedef verilmezse: mevcut sayı + kod. O da kullanılıyorsa `nextCrNumber` + kod.
    - Kod yoksa `noCodeMsg`.
    - **Değişiklikler:**
      - doküman dosya adı (`git mv`) ve `# <ÖNEK>-<eski> —` başlığı;
      - dokümandaki ve `testPaths` altındaki tam `AC-<eski>-\d{2}` kimlikleri. Önce ve sonra kimlik karakteri
        (rakam ya da harf) olmamalı. İkili dosyalar ve `node_modules` atlanır.
      - INDEX satırı yerinde, aynı hücrelerle güncellenir.
    - Hepsi tek commit'tir: `chore: <ÖNEK>-<eski> → <ÖNEK>-<yeni> (renumber)`.
    - Ardından `git branch -m <yeni dal>` ve `git branch --unset-upstream` (hata verirse yok sayılır).
    - **Hatalar:**
      - iş dalı değil → bugünkü `requireCr` mesajı;
      - ağaç kirli → bugünkü `requireCleanTree` mesajı;
      - `--to` biçimi geçersiz → `INVALID_CODE_MSG` benzeri değil, şu birebir mesaj:
        `--to geçersiz: <değer> (ör. 016ma)`;
      - hedef kullanılıyor → `<ÖNEK>-<hedef> zaten kullanılıyor.`;
      - iş ana sürümde (`main`'de aynı doküman yolu var) → `Ana sürüme birleşmiş bir işin numarası değiştirilemez.`
  - **`merge`**, birleştirmeden ve `checkout main`'den önce, `main`'de aynı türde ve aynı tam kimlikli ama farklı
    dosya adlı bir doküman var mı diye bakar. Varsa çakışma mesajıyla durur; `<diğer başlık>` diğer dokümanın
    başlığıdır. Dal değişmez.

- [ ] **Step 1: Başarısız testleri yaz**
  - **`renumber` başarı:** `cr/016-indirim` dalında `CR-016-indirim.md` içinde `AC-016-01`,
    `tests/a.test.js` içinde `AC-016-01` ve `AC-016-02` var. Kod `ma`.
    - Sonrasında `CR-016ma-indirim.md` var ve başlıkta `CR-016ma` yazıyor.
    - Test dosyasında `AC-016ma-01` ve `AC-016ma-02` var.
    - INDEX'te `| CR-016ma |` aynı sırada.
    - Dal `cr/016ma-indirim`; tek bir yeni commit.
  - **Review Focus 3:** aynı test dosyasındaki `AC-0160-01`, `AC-016ma-01` (önceden var), `AC-116-01` ve
    `XAC-016-01x` değişmez.
  - **Hatalar:** beş hata durumu, birebir mesajlar.
  - **`merge` (Review Focus 2):**
    - main'de `CR-016-a.md` varken `cr/016-b` dalından `merge` → çakışma mesajı, dal `cr/016-b` olarak kalır.
    - `renumber` sonrası `merge` başarılı.
    - main'de `CR-016-a.md` varken `cr/016ma-b` dalının `merge`'ü çakışma sayılmaz.
- [ ] **Step 2: Başarısız olduğunu gör** — `node --test`.
- [ ] **Step 3: Uygula** — Interfaces.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: renumber ve birleştirmede aynı numara denetimi`

---

### Task 4: Skill'ler, şablonlar, sürüm

**Files:**
- Modify: `skills/sdlc/SKILL.md`, `skills/cr-analysis/SKILL.md`, `skills/brd-analysis/SKILL.md`,
  `skills/bugfix/SKILL.md`, `skills/ui-design/SKILL.md` (160 satır sınırı)
- Modify: `templates/project/docs/analysis/{cr,brd,bf}/_SABLON.md` (`Açan:` satırı, `Durum:` altında; değer
  `{{ACAN}}`; `new-*` doldurur)
- Modify: `.claude-plugin/plugin.json` (`0.7.0`), `tests/manifest.test.mjs`
- Test: `tests/skills.test.mjs`, `tests/templates.test.mjs`

- [ ] **Step 1: Skill metinleri** (spec 5.6)
  - `AC-<NNN>-<NN>` anlatımlarına "NNN işin kimliğidir (ör. `016ma`)" açıklaması eklenir.
  - İş açan adımlara (cr-analysis, brd-analysis, bugfix) şu adım eklenir: "kişi kodu ayarlı değil hatasında
    kullanıcıya öneriyi göster, onayla `kod --set`, tekrar dene".
  - `sdlc` birleştirme adımına çakışma mesajı geldiğinde izlenecek sıra eklenir:
    1. `renumber`;
    2. yeni dalı `git push -u origin <dal>` ile gönder;
    3. eski uzak dal için kullanıcıya sor;
    4. `merge`'ü tekrar çalıştır.
  - Birebir geçmesi gerekenler:
    - `sdlc` metninde `renumber` ve `kod --set`;
    - `cr-analysis`, `brd-analysis` ve `bugfix` metinlerinde `kod --set`.
- [ ] **Step 2: Şablonlar ve `{{ACAN}}`** — Task 2'deki `Açan:` ekleme yolu şablonda `{{ACAN}}` varsa onu doldurur.
  Eski proje şablonu için `Durum:` altına ekleme davranışı korunur.
- [ ] **Step 3: Testler**
  - `skills`: Step 1'deki dizeler.
  - `templates`: üç şablonda `Açan: {{ACAN}}` satırı `Durum:`'un hemen altında.
  - `manifest`: `0.7.0`.
  - Task 2'nin `new-*` testleri şablondan gelen satırla da geçer.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: kişi kodu skill ve şablonlarda; sürüm 0.7.0`
