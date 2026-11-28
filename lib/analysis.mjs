import fs from 'node:fs';
import path from 'node:path';

export const APPROVED_STATUSES = Object.freeze(['Onaylandı', 'Geliştirmede', 'Önizlemede', 'Canlıda (dev)']);

const HEADER = '| No | Başlık | Durum | Tarih | Etkilenen modüller |';
const SEPARATOR = '|---|---|---|---|---|';
const OLD_HEADER = '| No | Başlık | Durum | Tarih |';
const OLD_SEPARATOR = '|---|---|---|---|';

function crDir(root) {
  return path.join(root, 'docs', 'analysis', 'cr');
}

function crFiles(root) {
  try {
    return fs.readdirSync(crDir(root)).sort();
  } catch {
    return [];
  }
}

export function crNumberFromBranch(branch) {
  const m = /^cr\/(\d{3})-/.exec(branch || '');
  return m ? m[1] : null;
}

// Sıralı dosya adları arasından NNN numaralı CR dokümanının adını seçer (yoksa null).
export function pickCrDoc(names, nnn) {
  const prefix = `CR-${nnn}-`;
  const exact = `CR-${nnn}.md`;
  return [...names].sort().find((f) => f === exact || (f.startsWith(prefix) && f.endsWith('.md'))) ?? null;
}

export function findCrDoc(root, nnn) {
  const hit = pickCrDoc(crFiles(root), nnn);
  return hit ? path.join(crDir(root), hit) : null;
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
  return [...new Set(markdown.match(/AC-\d{3}-\d{2}/g) || [])].sort();
}

export function nextCrNumber(root, branches = []) {
  let max = 0;
  for (const f of crFiles(root)) {
    const m = /^CR-(\d{3})/.exec(f);
    if (m) max = Math.max(max, Number(m[1]));
  }
  for (const b of branches) {
    const m = /(?:^|\/)cr\/(\d{3})-/.exec(b);
    if (m) max = Math.max(max, Number(m[1]));
  }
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
function cells(line) {
  return line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
}

const formatRow = (c) => `| ${c.join(' | ')} |`.replace(/ {2}\|$/, ' |');

// Eski 4 sütunlu tabloyu (başlık, ayraç, CR satırları) 5 sütuna yükseltir.
function upgradeIndex(lines) {
  const h = lines.findIndex((l) => l.trim() === OLD_HEADER);
  if (h < 0) return;
  lines[h] = HEADER;
  if (lines[h + 1] !== undefined && lines[h + 1].trim() === OLD_SEPARATOR) lines[h + 1] = SEPARATOR;
  for (let i = h + 1; i < lines.length && lines[i].startsWith('|'); i++) {
    if (lines[i].startsWith('| CR-')) {
      const c = cells(lines[i]);
      if (c.length === 4) lines[i] = formatRow([...c, '']);
    }
  }
}

// Satırı ekler veya günceller; güncellemede 5. hücre (Etkilenen modüller) korunur, yeni satırda boştur.
export function upsertIndexRow(indexMd, { nnn, title, status, date }) {
  const lines = indexMd.split('\n');
  upgradeIndex(lines);
  const safeTitle = String(title).replace(/(?<!\\)\|/g, '\\|');
  const existing = lines.findIndex((l) => l.startsWith(`| CR-${nnn} |`));
  const modules = existing >= 0 ? (cells(lines[existing])[4] ?? '') : '';
  const row = formatRow([`CR-${nnn}`, safeTitle, status, date, modules]);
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

const AC_SKIP_DIRS = new Set(['node_modules', 'bin', 'obj', '.git']);
const AC_MAX_BYTES = 5 * 1024 * 1024;

function readTextFile(file) {
  try {
    if (fs.statSync(file).size > AC_MAX_BYTES) return null;
    const buf = fs.readFileSync(file);
    if (buf.subarray(0, 8000).includes(0)) return null;
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

function* walkTextFiles(p) {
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
