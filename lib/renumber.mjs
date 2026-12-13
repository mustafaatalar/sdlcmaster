import fs from 'node:fs';
import path from 'node:path';
import { WORK_KINDS, findWorkDoc, workDocSlug, workItemFromBranch, readTextFile, walkTextFiles } from './analysis.mjs';
import { gitRun } from './git.mjs';

// AC kimliğiyle komşu olursa onu başka bir kimliğin parçası yapan karakterler (harf ya da rakam).
const ID_CHAR = '\\p{L}\\p{N}';

// Yalnızca tam `AC-<eski>-NN` kimliklerini değiştirir: `AC-0160-01`, `AC-016ma-01`, `AC-116-01` ve
// `XAC-016-01x` gibi komşu kimliklere dokunmaz.
export function replaceAcIds(text, from, to) {
  const re = new RegExp(`(?<![${ID_CHAR}])AC-${from}-(\\d{2})(?![${ID_CHAR}])`, 'gu');
  return text.replace(re, (_, nn) => `AC-${to}-${nn}`);
}

// Doküman başlığındaki (`# CR-016 — ...`) kimliği değiştirir; `CR-016ma` ve `CR-0160` eşleşmez.
export function replaceHeading(md, prefix, from, to) {
  return md.replace(new RegExp(`^# ${prefix}-${from}(?= —|$)`, 'm'), `# ${prefix}-${to}`);
}

// `CR-016-indirim.md` → `CR-016ma-indirim.md`; yalnızca dosya adının başındaki kimlik değişir.
export function replaceDocName(name, prefix, from, to) {
  return name.replace(new RegExp(`^${prefix}-${from}(?=-|\\.md$)`), `${prefix}-${to}`);
}

// `cr/016-indirim` → `cr/016ma-indirim`.
export function replaceBranchName(branch, branchPrefix, from, to) {
  return branch.replace(new RegExp(`^${branchPrefix}/${from}(?=-|$)`), `${branchPrefix}/${to}`);
}

// INDEX'teki eski kimlikli satırı aynı yerde, aynı hücrelerle yazar. Aynı kimlikli birden çok satır varsa
// (bağlantısız iki iş) işin başlığıyla eşleşen satır seçilir; bulunamazsa ilk satır.
export function replaceIndexRow(indexMd, prefix, from, to, title = null) {
  const lines = indexMd.split('\n');
  const rowStart = `| ${prefix}-${from} |`;
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(rowStart)) rows.push(i);
  }
  if (rows.length === 0) return indexMd;
  let at = rows[0];
  if (title !== null && rows.length > 1) {
    const safeTitle = String(title).replace(/(?<!\\)\|/g, '\\|');
    const wanted = `${rowStart} ${safeTitle} |`;
    const hit = rows.find((i) => lines[i].startsWith(wanted));
    if (hit !== undefined) at = hit;
  }
  lines[at] = `| ${prefix}-${to} |${lines[at].slice(rowStart.length)}`;
  return lines.join('\n');
}

// testPaths altındaki metin dosyalarında AC kimliklerini değiştirir; ikili dosyalar ve node_modules atlanır.
// Değişen dosyaların proje köküne göreli yollarını döner.
export function replaceAcIdsInFiles(root, testPaths, from, to, { exclude = [] } = {}) {
  const skip = new Set(exclude.map((p) => path.resolve(p)));
  const changed = [];
  for (const tp of testPaths) {
    for (const file of walkTextFiles(path.resolve(root, tp))) {
      if (skip.has(path.resolve(file))) continue;
      const text = readTextFile(file);
      if (text === null) continue;
      const next = replaceAcIds(text, from, to);
      if (next === text) continue;
      fs.writeFileSync(file, next);
      changed.push(path.relative(root, file).split(path.sep).join('/'));
    }
  }
  return changed;
}

// Hedef kimlik (aynı türde doküman ya da dal) bilinen bir yerde kullanılıyor mu.
export function workIdInUse(root, kind, id, branches) {
  if (findWorkDoc(root, kind, id) !== null) return true;
  return branches.some((b) => {
    const item = workItemFromBranch(b);
    return item !== null && item.kind === kind && item.number === id;
  });
}

// İşin dokümanı main'de aynı yolda duruyorsa iş ana sürüme birleşmiştir.
export function isMergedIntoMain(root, docPath) {
  const rel = path.relative(root, docPath).split(path.sep).join('/');
  return gitRun(root, ['cat-file', '-e', `main:${rel}`]).ok;
}

function docTitle(md, fallback) {
  const m = /^# .*? — (.+)$/m.exec(md);
  return m ? m[1].trim() : fallback;
}

// İşin kendi dokümanı dal adıyla aynı adı taşır (cr/016-b ↔ CR-016-b.md). Çalışma ağacında aynı kimlikli
// başka bir doküman da varsa (ör. main'den gelen) böylece doğru dosya seçilir; yoksa bulunan doküman kullanılır.
function ownDocName(root, kind, prefix, number, docPath, branch) {
  const fallback = path.basename(docPath);
  const stem = `${WORK_KINDS[kind].branch}/${number}-`;
  if (typeof branch !== 'string' || !branch.startsWith(stem)) return fallback;
  const candidate = `${prefix}-${number}-${branch.slice(stem.length)}.md`;
  const dir = path.join(root, ...WORK_KINDS[kind].dir.split('/'));
  return fs.existsSync(path.join(dir, candidate)) ? candidate : fallback;
}

// main'de aynı türde ve aynı tam kimlikte ama farklı dosya adlı bir doküman varsa başlığını döner.
// `CR-016` ile `CR-016ma` farklı kimliklerdir; eşleşme tam kimlikle yapılır.
export function findMainConflict(root, { kind, prefix, number, docPath, branch }) {
  const dir = WORK_KINDS[kind].dir;
  const tree = gitRun(root, ['ls-tree', '--name-only', `main:${dir}`]);
  if (!tree.ok) return null;
  const own = ownDocName(root, kind, prefix, number, docPath, branch);
  const idRe = new RegExp(`^${prefix}-${number}(?:-.*)?\\.md$`);
  const other = tree.out.split(/\r?\n/).filter(Boolean).find((f) => f !== own && idRe.test(f));
  if (other === undefined) return null;
  const shown = gitRun(root, ['show', `main:${dir}/${other}`]);
  const fallback = workDocSlug(other, prefix);
  return { title: shown.ok ? docTitle(shown.raw, fallback) : fallback };
}
