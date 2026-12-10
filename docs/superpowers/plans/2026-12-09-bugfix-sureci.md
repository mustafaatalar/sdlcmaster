# Hata düzeltme (BF) süreci Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CR'dan ayrı, kendi iş türü (BF), komutları, kapı kuralları ve `bugfix` skill'i olan hata düzeltme süreci.

**Architecture:** BF, `WORK_KINDS` tablosuna üçüncü tür olarak eklenir; dal, klasör, numara ve dizin altyapısı
oradan gelir. BF'e özel başlık bloğu işlemleri (Kullanıcı onayı, Başlatan, bölüm doluluğu, tek yönlü kilit) yeni
`lib/bugfix.mjs` içinde tutulur. `crState`/`approvalError` bu bilgiyi kapılara taşır. CLI `new-bf` ve `bf-start`
komutlarını alır, `approve`/`merge`/`status` BF kurallarını uygular. Akış `skills/bugfix/SKILL.md` ile yürür.

**Tech Stack:** Node ≥ 20, bağımlılıksız ESM, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-09-bugfix-sureci-design.md`

## Global Constraints

- Node ≥ 20, bağımlılıksız ESM, `node --test`. Tam takım argümansız `node --test` ile koşulur (`node --test tests/`
  bu makinede çalışmaz).
- CLI sözleşmesi: başarıda stdout'a tek JSON nesnesi ve çıkış kodu 0; hatada stderr'e Türkçe mesaj ve çıkış kodu 1.
- Hook'lar engellemek için 2, aksi halde 0 ile çıkar. `docs/` düzenleme ve commit kapılarından muaftır.
- Kullanıcıya dönük metinler sade Türkçe.
- Numara sırası CR, BRD ve BF arasında ortaktır.
- BF mesajları birebir (NNN = numara, ör. `BF-012`):
  - `bf-start yalnızca bir hata düzeltme (BF) branch'inde çalışır.`
  - `BF-NNN zaten başlatılmış (durum: <durum>).`
  - `BF-NNN ekranı veya kullanım sürecini değiştiriyor; kullanıcı onayı gerekiyor ('sdlc approve').`
  - `BF-NNN dokümanında kök neden, çözüm ve etki bölümleri doldurulmadan düzeltmeye başlanamaz.`
  - `BF-NNN ekranı veya kullanım sürecini değiştiriyor; birleştirmeden önce kullanıcının onayı gerekiyor ('sdlc approve').`
  - `BF-NNN ekranı veya kullanım sürecini değiştiriyor; koda devam etmeden önce kullanıcının onayı gerekiyor ('sdlc approve').`
  - `BF-NNN henüz başlatılmadı. Kök neden ve çözüm yazılıp 'sdlc bf-start' (onay gerekiyorsa 'sdlc approve') çalıştırılmadan kod yazılamaz.`
- Genel mesajlar birebir:
  - `NO_CR_MSG`: `Kod değişikliği için önce bir CR, hata düzeltmesi için BF (yeni projede BRD) açılmalı (sdlc new-cr / sdlc new-bf / sdlc new-brd).`
  - guard-commit `MAIN_MSG`: `main branch'ine doğrudan commit/merge yapılamaz. Değişiklikler cr/, brd/ veya bf/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur.`
  - `requireCr` eki: `Bir CR, BRD veya BF branch'ine (cr/NNN-ad, brd/NNN-ad ya da bf/NNN-ad) geçin.`
  - Komut ipuçlarındaki `yalnızca bir CR veya BRD branch'inde` / `yalnız bir CR veya BRD branch'inde` →
    `yalnızca bir CR, BRD veya BF branch'inde` / `yalnız bir CR, BRD veya BF branch'inde` (kalan metin aynı).
  - SessionStart kural satırı: `Kurallar: kod değişikliği yalnız onaylı bir CR veya BRD ya da başlatılmış bir BF branch'inde; testler geçmeden commit/push yok; main'e birleştirme yalnız \`sdlc merge\` ile.`
  - `upgrade` dal kuralı: `cr/`, `brd/` veya `bf/`; mesaj `Yükseltme yalnız cr/, brd/ veya bf/ branch'inde yapılır (şu an: <dal>). Önce bir CR, BRD veya BF branch'ine geçin.`
- Eklenti sürümü `0.5.0`.

## Review Focus

1. **CRLF satır sonlu BF dokümanı.** Ekipte Windows kullanan biri dokümanı CRLF ile kaydederse başlık satırları
   (`Kullanıcı onayı:`, `Başlatan:`) ve bölüm doluluğu yine doğru okunmalı. Testi Task 1'de.
2. **`Gerekiyor` → `Gerekmiyor` geri çevrilmesi commit edildikten sonra.** `merge` ve `bf-start` BF'i yine
   `Gerekiyor` saymalı. Testi Task 2'de.
3. **6. bölümde yönlendirme cümlesi kalmışken `bf-start`.** Reddetmeli; aksi halde onay yolu kararı boş kalır.
   Testi Task 2'de.
4. **Zincirde dala geçip commit (`git checkout bf/... && git commit`).** guard-commit BF'in `Kullanıcı onayı`
   bilgisini o ref'ten okumalı. Testi Task 1'de.
5. **BF şablonu olmayan eski proje.** `new-bf` eklentinin şablonunu kullanmalı. Testi Task 2'de.

---

### Task 1: BF iş türü, şablon, bugfix kütüphanesi ve kapılar

**Files:**
- Modify: `lib/analysis.mjs` (`WORK_KINDS`)
- Create: `lib/bugfix.mjs`
- Modify: `lib/cr.mjs` (`NO_CR_MSG`, `crState`, `approvalError`)
- Modify: `lib/design.mjs:126` (ekran kapısı `cr` veya `bf`)
- Modify: `hooks/guard-commit.mjs:33` (`MAIN_MSG`), `hooks/session-start.mjs:33`
- Create: `templates/project/docs/analysis/bf/_SABLON.md`
- Modify: `templates/project/docs/analysis/INDEX.md` (açıklama cümlesi)
- Test: `tests/bugfix.test.mjs` (yeni), `tests/analysis.test.mjs`, `tests/cr.test.mjs`, `tests/brd.test.mjs`,
  `tests/guard-edit.test.mjs`, `tests/guard-commit.test.mjs`, `tests/session-start.test.mjs`, `tests/templates.test.mjs`

**Interfaces:**
- Produces:
  - `WORK_KINDS.bf = { kind: 'bf', prefix: 'BF', dir: 'docs/analysis/bf', branch: 'bf' }`
  - `lib/bugfix.mjs`:
    - `BF_GUIDANCE`: bölüm başlığı → yönlendirme cümlesi nesnesi (aşağıdaki şablondan).
    - `readUserApproval(md: string): 'Gerekmiyor' | 'Gerekiyor' | null`
    - `userApprovalState(md: string): 'gerekmedi' | 'onaylandı' | 'bekliyor' | null`
      - `Gerekmiyor` → `gerekmedi`
      - `Gerekiyor` ve `Onaylayan:` satırı var → `onaylandı`
      - `Gerekiyor` ve `Onaylayan:` yok → `bekliyor`
      - satır yok → `null`
    - `unfilledSections(md: string): string[]`: `## 4. Kök neden`, `## 5. Çözüm` ve
      `## 6. Ekrana ve kullanım sürecine etkisi` bölümlerinden, gövdesi yönlendirme cümlesini içeren ya da
      boşluk dışında boş olanların başlıkları (`[]` = hepsi dolu).
    - `markStarted(md: string, startedBy: string, date: string): string`: `Durum: Geliştirmede`;
      `Başlatan: <ad>` `Durum:`'un hemen altına, `Tarih: <date>` `Başlatan:`'ın altına (varsa günceller);
      `Onaylayan:` yazmaz.
    - `addApprover(md: string, approver: string, date: string): string`: `Onaylayan:` satırını `Başlatan:`'ın
      hemen altına ekler (yoksa `Durum:`'un altına), `Tarih:` satırını onay tarihiyle günceller (yoksa
      `Onaylayan:`'ın altına ekler); `Durum:` değişmez.
    - `everRequired(root: string, branch: string, docRel: string): boolean`: `git log main..<branch> -p -- <docRel>`
      çıktısında `+Kullanıcı onayı: Gerekiyor` satırı (CRLF'e dayanıklı) varsa `true`.
    - Mesaj sabitleri/fonksiyonları (Global Constraints'teki metinlerle birebir):
      - `BF_ONLY_MSG`
      - `bfAlreadyStartedMsg(nnn, status)`
      - `bfNeedsApprovalMsg(nnn)`
      - `bfUnfilledMsg(nnn)`
      - `bfMergeNeedsApprovalMsg(nnn)`
      - `bfEditNeedsApprovalMsg(nnn)`
      - `bfNotStartedMsg(nnn)`
  - `crState(...)` dönüşüne `userApproval` alanı eklenir: BF'te `userApprovalState(doküman)` (ref verilmişse o
    ref'teki doküman), diğer türlerde `null`.
  - `approvalError(state)` BF'te:
    - `Taslak` → `bfNotStartedMsg`;
    - onaylı durum + `userApproval === 'bekliyor'` → `bfEditNeedsApprovalMsg`;
    - CR ve BRD davranışı değişmez.

- [ ] **Step 1: Şablonu yaz** — `templates/project/docs/analysis/bf/_SABLON.md` birebir:

```
# BF-{{NNN}} — {{BASLIK}}

Durum: Taslak
Tasarım onayı: Gerekmiyor
Kullanıcı onayı: Gerekmiyor

## 1. Belirti

Kullanıcı ne gördü? Hata mesajı, yanlış sonuç veya beklenmeyen davranışı sade bir dille yazın.

## 2. Nasıl tekrarlanır

Hatayı tekrar oluşturmak için adım adım ne yapılmalı?

## 3. Beklenen davranış ve kaynağı

Sistem ne yapmalıydı? Dayanağı nedir (BRD/CR/baseline numarası veya kullanıcının ifadesi)?

## 4. Kök neden

Hatanın asıl nedeni nedir? Hangi kodda, hangi koşulda ortaya çıkıyor?

## 5. Çözüm

Hata nasıl giderilecek? Değişecek kodu ve yaklaşımı kısaca yazın.

## 6. Ekrana ve kullanım sürecine etkisi

Düzeltme ekranda veya kullanım sürecinde bir şey değiştiriyor mu? Değiştiriyorsa ne değişiyor? (Kullanıcı onayı satırı bu bölüme göre seçilir: değişiklik varsa Gerekiyor, yoksa Gerekmiyor.)

## 7. Etki analizi

Etkilenen modüller, veri ve riskler. İlişkili önceki CR veya BF varsa belirtin.

## 8. Kabul kriterleri

Her kriterin kimliği olmalı ve otomatik test edilebilir olmalı. En az bir kriter, hatanın tekrarlanma adımlarının artık beklenen sonucu verdiğini söyler. Örnek biçim:

- AC-NNN-01: Given (başlangıç durumu), When (kullanıcının yaptığı), Then (beklenen sonuç).

## 9. Durum bloğu

Taslak / Geliştirmede / Önizlemede / Canlıda (dev). Onay gerekmeyen düzeltme 'bf-start' ile, onay gereken 'approve' ile başlar.
Güncel durum yukarıdaki "Durum:" satırında tutulur.
```

  INDEX açıklama cümlesi: `Bu projedeki tüm iş analizlerinin listesi: ilk iş gereksinimleri dokümanı (BRD),
  sonraki değişiklik talepleri (CR) ve hata düzeltmeleri (BF); her biri için numara, başlık, durum, tarih ve
  etkilenen modüller burada tutulur.`

- [ ] **Step 2: Başarısız testleri yaz**
  - **`tests/bugfix.test.mjs`:**
    - `readUserApproval` ve `userApprovalState`: dört durum ve CRLF metin.
    - `unfilledSections`: şablonda üç başlık; 4 ve 5 doldurulup 6'da cümle kalınca yalnız 6; hepsi doluyken `[]`;
      CRLF metin.
    - `markStarted`: `Durum: Geliştirmede`, `Başlatan:` ve `Tarih:` sırası; `Onaylayan:` yok.
    - `addApprover`: sıra `Durum`/`Başlatan`/`Onaylayan`/`Tarih`; `Durum` aynı.
    - `everRequired`: geçici depoda dokümanı önce `Gerekiyor`, sonra `Gerekmiyor` ile commit et → `true`; hiç
      `Gerekiyor` olmamışsa `false`.
    - Yedi mesajın birebir metni.
  - **`analysis` ve `brd`:**
    - `workItemFromBranch('bf/012-toplam')` → `{ kind: 'bf', number: '012', prefix: 'BF' }`.
    - `BF-012` dokümanı varken `nextCrNumber` → `013`.
    - `upsertIndexRow(..., { prefix: 'BF' })` `| BF-012 |` satırı yazar.
    - `hasBrd` ve `hasNonSetupCr` yalnız BF olan projede `false`.
    - `NO_CR_MSG` yeni metin.
  - **`cr.test`:** `crState` BF dalında `userApproval`; `approvalError`:
    - Taslak BF → `bfNotStartedMsg('012')`;
    - Geliştirmede + bekliyor → `bfEditNeedsApprovalMsg('012')`;
    - Geliştirmede + gerekmedi → `null`.
  - **`guard-edit`:** Taslak BF'te kod düzenleme 2 ile engellenir; `markStarted` sonrası serbesttir; bekliyor
    durumunda engellenir; `docs/` serbesttir.
  - **`guard-commit`:**
    - `MAIN_MSG` yeni metin.
    - Bekliyor BF'te kod commit'i engellenir.
    - Review Focus 4: başka daldayken `git checkout bf/012-x && git commit ...` zincirinde, ref'teki doküman
      bekliyor ise engellenir, gerekmedi ise geçer.
  - **`session-start`:** yeni kural satırı.
  - **`templates`:** BF şablonu 9 bölüm başlığı birebir; üç başlık satırı; INDEX cümlesi.

- [ ] **Step 3: Testlerin başarısız olduğunu gör** — Run: `node --test` → yeni testler FAIL.

- [ ] **Step 4: Uygula** — Interfaces bloğundaki imzalar. `crState`'te BF dokümanı metni zaten okunuyor (çalışma
  ağacı ya da `git show ref:...`); `userApproval` aynı metinden hesaplanır. `designGateError`'daki
  `state.kind === 'cr'` koşulu `cr` veya `bf` olur.

- [ ] **Step 5: Tam takımı koş** — Run: `node --test` → `fail 0`. Eski mesajı birebir bekleyen testler yeni
  metne güncellenir.

- [ ] **Step 6: Commit** — `feat: BF iş türü, şablonu ve kapı kuralları`

---

### Task 2: CLI — new-bf, bf-start, approve, merge, status

**Files:**
- Modify: `bin/sdlc.mjs` (`openError`, `cmdNewBf`, `cmdBfStart`, `cmdApprove`, `cmdMerge`, `cmdStatus`,
  `requireCr` eki, komut ipuçları, `cmdUpgrade` dal kuralı, `COMMANDS`)
- Test: `tests/cli-bf.test.mjs` (yeni), `tests/cli-cr.test.mjs` ve `tests/cli-design.test.mjs` (mesaj güncellemeleri)

**Interfaces:**
- Consumes: Task 1'deki `lib/bugfix.mjs` fonksiyonları, `crState().userApproval`.
- Produces:
  - **`new-bf --title`:** başarıda `{ kind: 'bf', number, branch: 'bf/NNN-slug', docPath: 'docs/analysis/bf/BF-NNN-slug.md' }`.
    `openError` BF için her zaman `null` döner. `--title` yoksa örnek başlık
    `Sipariş toplamı yanlış hesaplanıyor` olur.
  - **`bf-start`:** başarıda `{ kind: 'bf', number, status: 'Geliştirmede', startedBy, date }`. Doküman
    `markStarted` ile yazılır, INDEX satırı `Geliştirmede` olur.

    Denetim sırası:
    1. BF dalı değil → `BF_ONLY_MSG`.
    2. Durum `Taslak` değil → `bfAlreadyStartedMsg`.
    3. Etkin onay `Gerekiyor` (başlık satırı `Gerekiyor` ya da `everRequired`) → `bfNeedsApprovalMsg`.
    4. `unfilledSections` boş değil → `bfUnfilledMsg`.

    `git user.name` yoksa `approve`'daki mesajın aynısı verilir.
  - **`approve`:** BF'te `Taslak` → bugünkü davranış. Ek durum: BF + durum `Taslak` değil + `Başlatan:` var +
    `Onaylayan:` yok + etkin onay `Gerekiyor` → `addApprover` uygulanır. Dönüş
    `{ kind: 'bf', number, status: <değişmeyen durum>, approver, date }`. Diğer durumlarda bugünkü
    "zaten onaylı" hatası.
  - **`merge`:** bugünkü onaylı-durum denetiminden sonra, BF'te etkin onay `Gerekiyor` ve `Onaylayan:` yoksa
    `bfMergeNeedsApprovalMsg`. Bu denetim dala geçmeden önce yapılır; reddedilince kullanıcı BF dalında kalır.
  - **`status`:** BF'te `cr` nesnesine `userApproval` eklenir. CR ve BRD çıktısı değişmez.

- [ ] **Step 1: Başarısız testleri yaz** (`tests/cli-bf.test.mjs`; yardımcılar `cli-design.test.mjs` düzeninde)
  - **`new-bf`:**
    - Baseline'ı şablon olan (analizi olmayan) projede açılır; `CR-001` varken açılan BF `002` numarasını alır.
    - INDEX'te `| BF-002 |` satırı `Taslak` durumuyla bulunur.
    - Review Focus 5: projeden `docs/analysis/bf/_SABLON.md` silinip commit edildikten sonra `new-bf` yine
      çalışır ve doküman `Kullanıcı onayı: Gerekmiyor` içerir.
  - **`bf-start`:**
    - CR dalında `BF_ONLY_MSG`.
    - Şablon halindeyken `bfUnfilledMsg`.
    - Review Focus 3: 4 ve 5 dolu, 6'da cümle kalmışken yine `bfUnfilledMsg`.
    - `Gerekiyor` iken `bfNeedsApprovalMsg`.
    - Dolu ve `Gerekmiyor` iken başarı: çıktı alanları, dokümanda `Başlatan:` var ve `Onaylayan:` yok, INDEX
      `Geliştirmede`.
    - İkinci çalıştırmada `bfAlreadyStartedMsg`.
  - **Review Focus 2:**
    - Doküman `Gerekiyor` olarak commit edilir, sonra `Gerekmiyor` yapılıp commit edilir → `bf-start`
      `bfNeedsApprovalMsg` verir.
    - Ayrı senaryo: `bf-start` sonrası doküman `Gerekiyor`, sonra `Gerekmiyor` olarak commit edilir → `merge`
      `bfMergeNeedsApprovalMsg` verir, dal değişmez.
  - **`approve`:**
    - `Gerekiyor` Taslak BF → `Onaylandı`; ardından `set-status --status Geliştirmede` çalışır.
    - `bf-start` sonrası `Gerekiyor`'a geçen BF → `approve` durumu değiştirmez ve `Onaylayan:` yazar; ardından
      kod düzenlemesi serbesttir (`status.cr.userApproval === 'onaylandı'`).
  - **`merge`:**
    - Onaylanmamış `Gerekiyor` BF reddedilir.
    - `Gerekmiyor` BF, testler geçince birleşir (`merged: true`). Bu `cli-cr`'daki merge testinin düzeniyle
      yapılır.
  - **`status`:** BF'te `userApproval` (`gerekmedi`/`bekliyor`/`onaylandı`).
  - **`ac-check`:** BF dalında çalışır ve `kind: 'bf'` döner.
  - **Mesajlar:** `requireCr` eki ve ipuçları yeni metinde; `upgrade` `bf/` dalında çalışır.

- [ ] **Step 2: Başarısız olduğunu gör** — Run: `node --test` → yeni testler FAIL.

- [ ] **Step 3: Uygula** — Interfaces bloğundaki davranışlar. `COMMANDS`'a `'new-bf': cmdNewBf` ve
  `'bf-start': cmdBfStart` eklenir. Etkin onay
  `readUserApproval(md) === 'Gerekiyor' || everRequired(root, branch, docRel)` olarak hesaplanır.

- [ ] **Step 4: Tam takımı koş** — Run: `node --test` → `fail 0`.

- [ ] **Step 5: Commit** — `feat: new-bf ve bf-start komutları; approve, merge ve status BF kuralları`

---

### Task 3: Yükseltme, proje CLAUDE.md satırı, sürüm

**Files:**
- Modify: `templates/project/CLAUDE.md` ("Çalışma kuralları" bölümü)
- Modify: `lib/init.mjs` (`upgradeProject`, kural satırı önekleri)
- Modify: `.claude-plugin/plugin.json` (`0.5.0`), `tests/manifest.test.mjs`
- Test: `tests/init.test.mjs`, `tests/templates.test.mjs`

**Interfaces:**
- Produces:
  - `upgradeProject(root).updated` gerektiğinde `docs/analysis/bf/_SABLON.md` ve `CLAUDE.md` içerir.

- [ ] **Step 1: Başarısız testleri yaz**
  - **`templates`:** CLAUDE.md şablonunda şu satır birebir var (son çalışma kuralı satırından sonra):
    `` - Yazılım hataları için `sdlc:bugfix` kullanılır; çözüm ekranı veya kullanım sürecini değiştirmiyorsa analiz onayı beklenmez, birleştirme için kullanıcıya sorulur. ``
  - **`init`:**
    - BF şablonu ve bu satır olmayan eski proje: `upgradeProject` ikisini ekler.
    - İkinci çalıştırmada `updated` bu ikisini içermez ve dosyalar aynı kalır.
    - CRLF CLAUDE.md'de satır CRLF ile eklenir.
    - Var olan, değiştirilmiş BF şablonuna dokunulmaz.
  - **`manifest`:** sürüm `0.5.0`.
- [ ] **Step 2: Başarısız olduğunu gör** — Run: `node --test`.
- [ ] **Step 3: Uygula**
  - Satır, mevcut `DESIGN_RULE_PREFIXES` mekanizmasıyla eklenir; önek `` - Yazılım hataları için `sdlc:bugfix` ``,
    gerekirse liste adı genelleştirilir.
  - BF şablonu, `copyDesignTemplates` ile aynı biçimde yalnız eksikse kopyalanır.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: yükseltme BF şablonunu ve bugfix kuralını ekler; sürüm 0.5.0`

---

### Task 4: bugfix skill'i ve yönlendirmeler

**Files:**
- Create: `skills/bugfix/SKILL.md`
- Modify: `skills/sdlc/SKILL.md`, `skills/cr-analysis/SKILL.md`, `docs/elle-kabul.md`
- Test: `tests/skills.test.mjs`

- [ ] **Step 1: Skill metnini yaz** — spec 6.1 ve 6.6'daki adımlar birebir.
  - **Frontmatter:** `name: bugfix`; `description` içinde şu tetikleyiciler geçer: hata, bug, çalışmıyor,
    bozuk, yanlış hesaplıyor, hata veriyor, çöktü, açılmıyor, bugfix, it's broken, doesn't work.
  - **İletişim ve araç bölümü:** "İletişim kuralı" ve "SDLC aracı" bölümleri `project-feedback`'teki gibi.
  - **Metinde birebir geçmesi gerekenler:**
    - `superpowers:systematic-debugging`
    - `new-bf --title`
    - `bf-start`
    - `Kullanıcı onayı: Gerekmiyor`
    - `Kullanıcı onayı: Gerekiyor`
    - `Emin değilsen Gerekiyor seç`
    - `plan dosyası yazılmaz`
    - `Baseline güncellenmez`
    - `ac-check`
    - `Kod incelemesi (zorunlu`
    - `Ana sürüme birleştireyim mi?`
    - `superpowers:test-driven-development`
    - `cr-analysis`
    - `lesson`
  - **Uzunluk:** 40–160 satır arası.
- [ ] **Step 2: Yönlendirmeleri yaz**
  - **`sdlc`:**
    - "Kullanıcı bir hatayı söylerse" bölümü yazılım hatalarını `bugfix`'e gönderir. Analiz ve test hataları
      `project-feedback`'te, görünüm `ui-design`'da kalır.
    - Yeni iş yönlendirmesi 6.1 sınıflandırmasını yapar.
    - 4. adımdaki aktif iş durumları `bf/` dallarını da anar; BF'te plan yerine `bugfix` adımları uygulanır.
    - 6. adım BF birleştirmesinde de kullanıcıya açıkça sorar.
  - **`cr-analysis`:** anlatılan şey bir hataysa tek satırla `bugfix`'e yönlendirir.
  - **`docs/elle-kabul.md`:** 19–23 numaralı beş senaryo:
    - 19: onaysız BF;
    - 20: onay gerektiren BF;
    - 21: kapsamın büyümesi;
    - 22: "değişiklik" olarak sınıflandırılan istek;
    - 23: birleştirme sorusu.
- [ ] **Step 3: Testleri yaz** — `tests/skills.test.mjs`:
  - `SKILLS` listesine `bugfix` eklenir; mevcut frontmatter ve uzunluk testleri onu da kapsar.
  - Yeni test, Step 1'deki birebir dizelerin `bugfix` metninde geçtiğini doğrular.
  - `sdlc` metninde `bugfix` ve `bf/` geçer; `cr-analysis` metninde `bugfix` geçer.
- [ ] **Step 4: Tam takımı koş** — `node --test` → `fail 0`.
- [ ] **Step 5: Commit** — `feat: bugfix skill'i ve sdlc/cr-analysis yönlendirmeleri`
