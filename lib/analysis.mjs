import fs from 'node:fs';
import path from 'node:path';

export const APPROVED_STATUSES = Object.freeze(['Onaylandı', 'Geliştirmede', 'Önizlemede', 'Canlıda (dev)']);

// İş kimliğinin numara parçası: üç hane ve isteğe bağlı 2–4 küçük harf kişi kodu (016, 016ma).
// Desen tek yerde tanımlanır; dal, doküman, INDEX ve AC kimlikleri buradan türetilir.
export const ID_PART_SRC = '\\d{3}(?:[a-z]{2,4})?';

const HEADER = '| No | Başlık | Durum | Tarih | Etkilenen modüller |';
const SEPARATOR = '|---|---|---|---|---|';
const OLD_HEADER = '| No | Başlık | Durum | Tarih |';
const OLD_SEPARATOR = '|---|---|---|---|';

// İş kalemi türleri: tüm CR/BRD/BF ayrımı bu tablodan yürür. Numara sırası türler arasında ortaktır.
export const WORK_KINDS = Object.freeze({
  cr: Object.freeze({ kind: 'cr', prefix: 'CR', dir: 'docs/analysis/cr', branch: 'cr' }),
  brd: Object.freeze({ kind: 'brd', prefix: 'BRD', dir: 'docs/analysis/brd', branch: 'brd' }),
  bf: Object.freeze({ kind: 'bf', prefix: 'BF', dir: 'docs/analysis/bf', branch: 'bf' }),
});
const KINDS = Object.values(WORK_KINDS);
const BRANCH_RE = new RegExp(`^(${KINDS.map((k) => k.branch).join('|')})\\/(${ID_PART_SRC})-`);
const REMOTE_BRANCH_RE = new RegExp(`(?:^|\\/)(${KINDS.map((k) => k.branch).join('|')})\\/(${ID_PART_SRC})-`);
const kindOfBranch = (b) => KINDS.find((k) => k.branch === b);

export function workDir(root, kind) {
  return path.join(root, ...WORK_KINDS[kind].dir.split('/'));
}

function workFiles(root, kind) {
  try {
    return fs.readdirSync(workDir(root, kind)).sort();
  } catch {
    return [];
  }
}

// `cr/NNN-...`, `brd/NNN-...` veya `bf/NNN-...` → { kind, number, prefix }; değilse null.
export function workItemFromBranch(branch) {
  const m = BRANCH_RE.exec(branch || '');
  if (!m) return null;
  const k = kindOfBranch(m[1]);
  return { kind: k.kind, number: m[2], prefix: k.prefix };
}

export function crNumberFromBranch(branch) {
  const w = workItemFromBranch(branch);
  return w && w.kind === 'cr' ? w.number : null;
}

// Kimlik parçasının sayı kısmı: '016' → 16, '016ma' → 16.
export function numberOf(id) {
  return Number.parseInt(String(id), 10);
}

// Sıralı dosya adları arasından NNN numaralı iş kalemi dokümanının adını seçer (yoksa null).
export function pickWorkDoc(names, kind, nnn) {
  const { prefix: p } = WORK_KINDS[kind];
  const prefix = `${p}-${nnn}-`;
  const exact = `${p}-${nnn}.md`;
  return [...names].sort().find((f) => f === exact || (f.startsWith(prefix) && f.endsWith('.md'))) ?? null;
}

export function pickCrDoc(names, nnn) {
  return pickWorkDoc(names, 'cr', nnn);
}

export function findWorkDoc(root, kind, nnn) {
  const hit = pickWorkDoc(workFiles(root, kind), kind, nnn);
  return hit ? path.join(workDir(root, kind), hit) : null;
}

// İş dalından beklenen doküman adı: cr/016-b → CR-016-b.md. Dal bir iş dalı değilse null.
export function branchWorkDocName(branch, kind, number) {
  const { prefix, branch: branchPrefix } = WORK_KINDS[kind];
  const stem = `${branchPrefix}/${number}-`;
  if (typeof branch !== 'string' || !branch.startsWith(stem)) return null;
  return `${prefix}-${number}-${branch.slice(stem.length)}.md`;
}

// İş dalının kendi dokümanını (tam dal adı eşleşmesi) tercih eder; yoksa pickWorkDoc'a düşer.
// Böylece dal adı cr/016-b iken ana sürümden gelen CR-016-a.md yanlışlıkla seçilmez.
export function findWorkDocForBranch(root, kind, number, branch) {
  const name = branchWorkDocName(branch, kind, number);
  if (name !== null) {
    const candidate = path.join(workDir(root, kind), name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return findWorkDoc(root, kind, number);
}

export function findCrDoc(root, nnn) {
  return findWorkDoc(root, 'cr', nnn);
}

// Dokümanlardan ve branch adlarından (uzak dahil) bilinen iş kalemleri: [{ kind, number }].
function knownWorkItems(root, branches) {
  const items = [];
  for (const k of KINDS) {
    const re = new RegExp(`^${k.prefix}-(${ID_PART_SRC})`);
    for (const f of workFiles(root, k.kind)) {
      const m = re.exec(f);
      if (m) items.push({ kind: k.kind, number: m[1] });
    }
  }
  for (const b of branches) {
    const m = REMOTE_BRANCH_RE.exec(b);
    if (m) items.push({ kind: kindOfBranch(m[1]).kind, number: m[2] });
  }
  return items;
}

export function hasBrd(root, branches = []) {
  return knownWorkItems(root, branches).some((w) => w.kind === 'brd');
}

// Kurulum CR'ı (000) dışında bir CR dokümanı veya branch'i var mı.
export function hasNonSetupCr(root, branches = []) {
  return knownWorkItems(root, branches).some((w) => w.kind === 'cr' && w.number !== '000');
}

// Baseline şablonlarının hepsinde bulunan, doldurulmamış dosyayı belirten cümle.
export const BASELINE_TEMPLATE_SENTENCE = 'Bu dosya henüz doldurulmadı; ilk iş analizinden (BRD) ya da mevcut koddan doldurulur.';
// BRD öncesi kurulmuş projelerin şablon cümlesi; bu projelerde de baseline şablon sayılır.
export const LEGACY_BASELINE_TEMPLATE_SENTENCE = 'İlk analiz (CR-001) sırasında doldurulur.';
const BASELINE_TEMPLATE_SENTENCES = [BASELINE_TEMPLATE_SENTENCE, LEGACY_BASELINE_TEMPLATE_SENTENCE];

// Baseline dosyalarının tamamı hâlâ şablon halindeyse (ya da baseline yoksa) true.
export function baselineIsTemplate(root) {
  const dir = path.join(root, 'docs', 'analysis', 'baseline');
  let names;
  try {
    names = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  } catch {
    return true;
  }
  return names.every((f) => {
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      return BASELINE_TEMPLATE_SENTENCES.some((t) => text.includes(t));
    } catch {
      return false;
    }
  });
}

export function readStatus(markdown) {
  const m = /^Durum:[ \t]*(.+)$/m.exec(markdown);
  return m && m[1].trim() !== '' ? m[1].trim() : null;
}

export function setStatus(markdown, status, { approver, date } = {}) {
  if (!/^Durum:.*$/m.test(markdown)) {
    throw new Error('Dokümanda "Durum:" satırı bulunamadı.');
  }
  let out = markdown.replace(/^Durum:.*$/m, () => `Durum: ${status}`);
  if (approver) {
    if (/^Onaylayan:.*$/m.test(out)) out = out.replace(/^Onaylayan:.*$/m, () => `Onaylayan: ${approver}`);
    else out = out.replace(/^Durum:.*$/m, (l) => `${l}\nOnaylayan: ${approver}`);
    if (date) {
      if (/^Tarih:.*$/m.test(out)) out = out.replace(/^Tarih:.*$/m, () => `Tarih: ${date}`);
      else out = out.replace(/^Onaylayan:.*$/m, (l) => `${l}\nTarih: ${date}`);
    }
  }
  return out;
}

export function extractAcIds(markdown) {
  return [...new Set(markdown.match(new RegExp(`AC-${ID_PART_SRC}-\\d{2}`, 'g')) || [])].sort();
}

// Ortak numara sırası: CR, BRD ve BF dokümanları ile cr/, brd/ ve bf/ branch'lerinin en büyüğü + 1.
export function nextCrNumber(root, branches = []) {
  const max = Math.max(0, ...knownWorkItems(root, branches).map((w) => numberOf(w.number)));
  return String(max + 1).padStart(3, '0');
}

export function slugify(title) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
  return title
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/[çğıöşü]/g, (c) => map[c])
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

// Tablo satırının hücreleri (kaçışlı `\|` hücre ayırıcı sayılmaz).
export function indexCells(line) {
  return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
}

const formatRow = (c) => `| ${c.join(' | ')} |`.replace(/ {2}\|$/, ' |');

// Aynı kimlikli birden çok INDEX satırı varken işin başlığıyla eşleşen satır yoksa fırlatılır; CLI bu
// hatayı "Beklenmeyen hata" öneki olmadan birebir mesajla gösterir.
export class AmbiguousIndexRowError extends Error {}

export function ambiguousIndexRowMsg(prefix, id) {
  return `INDEX'te ${prefix}-${id} satırı belirsiz; INDEX'i elle düzeltin.`;
}

// Eski 4 sütunlu tabloyu (başlık, ayraç, CR/BRD satırları) 5 sütuna yükseltir.
function upgradeIndex(lines) {
  const h = lines.findIndex((l) => l.trim() === OLD_HEADER);
  if (h < 0) return;
  lines[h] = HEADER;
  if (lines[h + 1] !== undefined && lines[h + 1].trim() === OLD_SEPARATOR) lines[h + 1] = SEPARATOR;
  for (let i = h + 1; i < lines.length && lines[i].startsWith('|'); i++) {
    if (KINDS.some((k) => lines[i].startsWith(`| ${k.prefix}-`))) {
      const c = indexCells(lines[i]);
      if (c.length === 4) lines[i] = formatRow([...c, '']);
    }
  }
}

// Satırı ekler veya günceller; güncellemede 5. hücre (Etkilenen modüller) korunur, yeni satırda boştur.
// Aynı kimlikli birden çok satır varsa (bağlantısız iki iş) işin başlığıyla eşleşen satır seçilir; hiçbiri
// eşleşmezse satır belirsizdir: hiçbir satıra dokunulmaz ve hata verilir.
export function upsertIndexRow(indexMd, { nnn, title, status, date, prefix = 'CR' }) {
  const lines = indexMd.split('\n');
  upgradeIndex(lines);
  const safeTitle = String(title).replace(/(?<!\\)\|/g, '\\|');
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(`| ${prefix}-${nnn} |`)) rows.push(i);
  }
  let existing = rows[0] ?? -1;
  if (rows.length > 1) {
    existing = rows.find((i) => (indexCells(lines[i])[1] ?? '').replace(/\\\|/g, '|') === String(title)) ?? -1;
    if (existing < 0) throw new AmbiguousIndexRowError(ambiguousIndexRowMsg(prefix, nnn));
  }
  const modules = existing >= 0 ? (indexCells(lines[existing])[4] ?? '') : '';
  const row = formatRow([`${prefix}-${nnn}`, safeTitle, status, date, modules]);
  if (existing >= 0) {
    lines[existing] = row;
    return lines.join('\n');
  }
  const header = lines.findIndex((l) => l.trim() === HEADER);
  if (header < 0) {
    const base = indexMd.endsWith('\n') || indexMd === '' ? lines.join('\n') : `${lines.join('\n')}\n`;
    return `${base}${HEADER}\n${SEPARATOR}\n${row}\n`;
  }
  let last = header;
  if (lines[header + 1] && /^\|\s*-/.test(lines[header + 1])) last = header + 1;
  for (let i = last + 1; i < lines.length && lines[i].startsWith('|'); i++) last = i;
  lines.splice(last + 1, 0, row);
  return lines.join('\n');
}

// Doküman dosya adından ad kısmı: `CR-002-indirim.md` → `indirim`.
export function workDocSlug(docPath, prefix) {
  return path.basename(docPath, '.md').replace(new RegExp(`^${prefix}-${ID_PART_SRC}-?`), '');
}

// Doküman başlığındaki ad: `# CR-016 — Sipariş İndirimi` → `Sipariş İndirimi`; yoksa fallback.
export function docTitle(markdown, fallback = null) {
  const m = /^# .*? — (.+)$/m.exec(markdown);
  return m ? m[1].trim() : fallback;
}

// INDEX dosyasına yazılacak metni hesaplar; belirsiz satır hatası hiçbir dosya yazılmadan önce çıkar.
function indexWithRow(root, row) {
  const indexPath = path.join(root, 'docs', 'analysis', 'INDEX.md');
  const current = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : '';
  return { indexPath, next: upsertIndexRow(current, row) };
}

export function writeIndexRow(root, row) {
  const { indexPath, next } = indexWithRow(root, row);
  fs.writeFileSync(indexPath, next);
}

// İş kalemi dokümanının durumunu (onayda onaylayan + tarih ile) yazar ve INDEX satırını günceller.
// INDEX satırı önce hesaplanır: belirsiz satırda ne doküman ne INDEX yarım değişmiş kalır.
export function updateWorkDoc(root, { docPath, prefix, number }, status, { approval, date }) {
  const md = fs.readFileSync(docPath, 'utf8');
  const next = setStatus(md, status, approval ? { ...approval, date } : undefined);
  const { indexPath, next: indexNext } = indexWithRow(root, {
    nnn: number, title: docTitle(md, workDocSlug(docPath, prefix)), status, date, prefix,
  });
  fs.writeFileSync(docPath, next);
  fs.writeFileSync(indexPath, indexNext);
}

const LIVE_FROM = new Set(['Onaylandı', 'Geliştirmede', 'Önizlemede']);
export const LIVE_STATUS = 'Canlıda (dev)';

// Deploy sonrası: kurulum (000) dışındaki, durumu Onaylandı/Geliştirmede/Önizlemede olan CR, BRD ve BF'leri
// Canlıda (dev) yapar; değişen kimlikleri sıralı döner (ör. ['BRD-001', 'CR-002']).
export function markLive(root, date) {
  const changed = [];
  for (const k of KINDS) {
    const re = new RegExp(`^${k.prefix}-(${ID_PART_SRC})(?:-.*)?\\.md$`);
    for (const f of workFiles(root, k.kind)) {
      const m = re.exec(f);
      if (!m || m[1] === '000') continue;
      const docPath = path.join(workDir(root, k.kind), f);
      if (!LIVE_FROM.has(readStatus(fs.readFileSync(docPath, 'utf8')))) continue;
      updateWorkDoc(root, { docPath, prefix: k.prefix, number: m[1] }, LIVE_STATUS, { date });
      changed.push(`${k.prefix}-${m[1]}`);
    }
  }
  return changed.sort();
}

const AC_SKIP_DIRS = new Set(['node_modules', 'bin', 'obj', '.git']);
const AC_MAX_BYTES = 5 * 1024 * 1024;

export function readTextFile(file) {
  try {
    if (fs.statSync(file).size > AC_MAX_BYTES) return null;
    const buf = fs.readFileSync(file);
    if (buf.subarray(0, 8000).includes(0)) return null;
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

export function* walkTextFiles(p) {
  let st;
  try {
    st = fs.lstatSync(p);
  } catch {
    return;
  }
  if (st.isSymbolicLink()) {
    // Dizin symlink'i izlenmez; dosya symlink'i taranır.
    try {
      if (!fs.statSync(p).isFile()) return;
    } catch {
      return;
    }
    yield p;
  } else if (st.isFile()) {
    yield p;
  } else if (st.isDirectory()) {
    let entries;
    try {
      entries = fs.readdirSync(p, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory() && AC_SKIP_DIRS.has(e.name)) continue;
      yield* walkTextFiles(path.join(p, e.name));
    }
  }
}

export function checkAcCoverage(root, docPath, testPaths) {
  const required = extractAcIds(fs.readFileSync(path.resolve(root, docPath), 'utf8'));
  const remaining = new Set(required);
  for (const tp of testPaths) {
    if (remaining.size === 0) break;
    for (const file of walkTextFiles(path.resolve(root, tp))) {
      const text = readTextFile(file);
      if (text === null) continue;
      for (const id of remaining) if (text.includes(id)) remaining.delete(id);
    }
  }
  return { required, missing: required.filter((id) => remaining.has(id)) };
}
