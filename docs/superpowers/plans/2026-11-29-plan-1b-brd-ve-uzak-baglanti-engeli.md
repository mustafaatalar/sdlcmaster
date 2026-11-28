# Plan 1b — BRD Desteği ve Sunucuya Elle Bağlanma Engeli

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Yeni projelerde ilk analiz BRD olsun; SDLC projelerinde ssh/scp/sftp/rsync(uzak) Bash hook'uyla engellensin.

**Architecture:** Mevcut lib/bin/hooks/skills yapısına eklenir. Uzak bağlantı engeli ayrı hook `hooks/guard-remote.mjs`; komut taraması `lib/commands.mjs`'deki mevcut tarayıcıdan türetilen yeni dışa aktarımla yapılır. BRD, CR ile ortak bir "iş kalemi" soyutlamasıyla (tür: `cr` | `brd`) tüm CLI ve hook'larda tanınır.

**Tech Stack:** Node.js ≥ 20, `node --test`, git.

**Spec:** `docs/superpowers/specs/2026-11-29-brd-ve-uzak-baglanti-engeli-design.md` (ana: `2026-11-28-sdlc-master-design.md`)

## Global Constraints

- Plan 1'in tüm Global Constraints'i geçerli (bağımlılık yok, Node ≥ 20, macOS + Windows, SDLC olmayan projede hook'lar `exit 0`, Türkçe mesajlar, `exit 2` engelleme, testi atlatan bayrak yok, CLI JSON/exit sözleşmesi).
- BRD branch: `brd/<NNN>-<slug>`; doküman `docs/analysis/brd/BRD-<NNN>-<slug>.md`; numara sırası CR ile ortak.
- Durum değerleri ve `AC-<NNN>-<NN>` biçimi CR ile aynı.
- Mevcut 187 test yeşil kalmalı.

## Review Focus

1. SDLC olmayan projede `ssh`/`rsync` asla engellenmemeli.
2. Yerel `rsync -a src/ dst/` engellenmemeli; `rsync -a x host:/y` ve `rsync -e ssh` engellenmeli.
3. `brd/` branch'inde onaysız kod düzenleme ve commit, `cr/` ile aynı şekilde engellenmeli; mesajda `BRD-001`.
4. Numara çakışması: BRD-001 varken `new-cr` → CR-002 (uzak `brd/` branch'leri de sayılır).
5. Mevcut projelerde (baseline dolu ya da CR'lar var) `new-cr` engellenmemeli.

---

### Task 1: Sunucuya elle bağlanma engeli

**Files:** Create `hooks/guard-remote.mjs`, `tests/guard-remote.test.mjs`; Modify `lib/commands.mjs` (+test), `hooks/hooks.json` (+`tests/hooks-json.test.mjs`), `skills/sdlc/SKILL.md` (+`tests/skills.test.mjs` gerekiyorsa)

**Interfaces:**
- Produces: `lib/commands.mjs` → `parseCommandHeads(command: string) -> Array<{ name: string, args: string[] }>` — git ops ile aynı tarama (bölme, tırnak, heredoc, wrapper soyma, `bash -c`/`eval`/`env -S`/`$( )`/backtick özyinelemesi); `name` = baş komutun basename'i (`/usr/bin/ssh` → `ssh`, `ssh.exe` → `ssh`).
- Hook: stdin `{ cwd, tool_name, tool_input: { command } }`; Bash değil / geçersiz stdin → 0; cwd'nin `sdlcRootOf(toplevelOf(cwd))` değeri yoksa → 0; `ssh`, `scp`, `sftp`, `mosh` → 2; `rsync` yalnız bir argümanı `^[^/\s]*:` (host:yol, `C:\` sürücü yolu hariç) içeriyorsa ya da `-e`/`--rsh` varsa → 2. Mesaj tam: "Bu projede sunucuya elle bağlanılmaz. Deploy yalnız sdlc deploy akışıyla yapılır; bu akış henüz kurulu değilse kullanıcıya bunu söyle ve deploy etme."
- hooks.json: PreToolUse `Bash` için guard-remote ikinci kayıt olarak eklenir.
- sdlc skill: "deploy et" adımında deploy kurulana kadar yalnız merge, deploy'un olmadığını açıkça söyle, sunucuya hiçbir yolla (ssh, scp, rsync, panel, başka araç) bağlanma.

- [ ] Step 1: Testler: `parseCommandHeads` (`ssh a`, `bash -c "scp x h:/y"`, `echo "ssh"` → yok, `/usr/bin/ssh`); hook: SDLC repoda `ssh root@1.2.3.4 ls` → 2, `cd x && scp a h:/b` → 2, `rsync -a src/ dst/` → 0, `rsync -a x h:/y` → 2, `rsync -e ssh a b` → 2, SDLC olmayan repoda `ssh h` → 0, `git status` → 0.
- [ ] Step 2: FAIL doğrula. Step 3: Uygula. Step 4: `npm test` PASS. Step 5: Commit `feat: SDLC projelerinde sunucuya elle bağlanma engeli`.

### Task 2: BRD desteği (lib, CLI, hook'lar, şablon)

**Files:** Modify `lib/analysis.mjs`, `lib/cr.mjs`, `bin/sdlc.mjs`, `hooks/guard-edit.mjs`, `hooks/guard-commit.mjs`, `hooks/session-start.mjs`, `lib/init.mjs` gerekiyorsa; Create `templates/project/docs/analysis/brd/_SABLON.md`; Tests: ilgili test dosyaları + `tests/brd.test.mjs`.

**Interfaces:**
- `lib/analysis.mjs`: `workItemFromBranch(branch) -> { kind: 'cr'|'brd', number, prefix: 'CR'|'BRD' } | null` (`^(cr|brd)\/(\d{3})-`); `crNumberFromBranch` geriye uyumlu kalır (yalnız `cr/`); `findWorkDoc(root, kind, nnn) -> string|null`; `nextCrNumber(root, branches)` hem `cr/` hem `brd/` branch'lerini ve hem `cr/CR-*` hem `brd/BRD-*` dosyalarını sayar; `hasBrd(root, branches) -> boolean`; `baselineIsTemplate(root) -> boolean` (baseline dosyalarının tamamı hâlâ şablon cümlesini içeriyorsa true).
- `lib/cr.mjs` `crState(root)` → `{ branch, kind, prefix, number, docPath, status }`; `approvalError` mesajlarında `<prefix>-<NNN>`; "önce CR açılmalı" mesajı: "Kod değişikliği için önce bir CR (ya da yeni projede BRD) açılmalı (sdlc new-cr / sdlc new-brd)."
- CLI `new-brd --title`: `new-cr` ile aynı akış (temiz ağaç, fetch, main'e ff, numara, slug, branch `brd/NNN-slug`, şablon `docs/analysis/brd/_SABLON.md` → `docs/analysis/brd/BRD-NNN-slug.md`, INDEX satırı `BRD-NNN`). Koşul: `hasBrd` false ve 000 dışında CR yok; değilse exit 1 "Bu projede zaten bir BRD veya CR var; yeni değişiklikler için 'sdlc new-cr' kullanın." `new-cr` koşulu: `!hasBrd && 000 dışında CR yok && baselineIsTemplate` → exit 1 tasarımdaki mesajla. Ortak kod tek yerde (new-cr ve new-brd aynı yardımcıyı kullanır).
- `approve`, `set-status`, `status`, `merge`, `ac-check`, guard-edit, guard-commit, session-start: `brd/` branch'lerini tanır; çıktı JSON'unda `kind` alanı.
- `upsertIndexRow` satır önekini parametre olarak alır (varsayılan `CR`).
- Proje şablonuna `docs/analysis/brd/_SABLON.md` eklenir (tasarımdaki 12 bölüm; `{{NNN}}`/`{{BASLIK}}`; `Durum: Taslak`).

- [ ] Step 1: Testler: `new-brd` boş SDLC projede → `brd/001-x`, doküman ve INDEX `BRD-001`; ikinci `new-brd` → 1; BRD varken `new-cr` → `CR-002`; uzak `brd/003-z` varken `new-cr` → 004; baseline şablon + BRD yok + CR yok → `new-cr` 1 (mesaj); baseline dolu → `new-cr` 0; `brd/001` Taslak'ta guard-edit `src/a.js` → 2 ve mesaj `BRD-001`; approve → 0; guard-commit Taslak `brd/` kod commit → 2; `merge` `brd/` branch'inden çalışır; session-start `Aktif iş: BRD-001`.
- [ ] Step 2–5: FAIL → uygula → `npm test` PASS → commit `feat: yeni projeler için BRD`.

### Task 3: BRD skill'i ve yönlendirmeler

**Files:** Create `skills/brd-analysis/SKILL.md`; Modify `skills/sdlc/SKILL.md`, `skills/cr-analysis/SKILL.md`, `skills/baseline-analysis/SKILL.md`, `skills/project-init/SKILL.md`, `templates/project/CLAUDE.md`, `tests/skills.test.mjs`.

- `brd-analysis`: cr-analysis'in yapısında (sade Türkçe, açık onay olmadan `approve` yok, `status` önce, commit + push), ama BRD şablonunun 12 bölümü ve "yeni bir ürünün ilk iş analizi" diliyle; kullanıcıyla isterleri konuşarak çıkarma (tek tek soru); onaydan sonra `set-status Geliştirmede` → commit+push → `superpowers:writing-plans`; merge'den sonra baseline BRD'den türetilir (baseline-analysis'e "BRD'den türet" modu).
- `sdlc` yönlendirmesi: `status` + dosya durumuna göre: hiç analiz yok ve kod yok/iskelet → `brd-analysis`; kod var + baseline şablon → `baseline-analysis`; aksi → `cr-analysis`. `brd/` branch'i için `Taslak`/`Onaylandı`/`Geliştirmede` rotaları CR ile aynı.
- `cr-analysis` okuma sırası: INDEX → BRD (varsa) → baseline → ilgili CR'lar.
- `templates/project/CLAUDE.md`: "İlk iş analizi BRD'dir (sdlc:brd-analysis); sonraki değişiklikler CR'dır."
- Testler: skills.test'in tüm mevcut kontrolleri `brd-analysis` için de çalışır (frontmatter, 40–120 satır, emoji yok, alt komut/flag varlığı); `sdlc` metni `brd-analysis` ve `new-brd` geçirir.

- [ ] Step 1–5: test → FAIL → yaz → `npm test` PASS → commit `feat: brd-analysis skill'i ve yönlendirmeler`.
