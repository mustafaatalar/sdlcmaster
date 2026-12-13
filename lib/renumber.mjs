import fs from 'node:fs';
import path from 'node:path';
import { WORK_KINDS, ambiguousIndexRowMsg, branchWorkDocName, docTitle, findWorkDoc, indexCells, workDocSlug, workItemFromBranch, readTextFile, walkTextFiles } from './analysis.mjs';
import { gitRun } from './git.mjs';

// AC kimliğiyle komşu olursa onu başka bir kimliğin parçası yapan karakterler (harf ya da rakam).
const ID_CHAR = '\\p{L}\\p{N}';

// Yalnızca tam `AC-<eski>-NN` kimlikleriyle eşleşir; `AC-0160-01`, `AC-016ma-01` ve `XAC-016-01x` gibi
// komşu kimliklerin parçası olmaz.
const acIdRe = (from) => new RegExp(`(?<![${ID_CHAR}])AC-${from}-(\\d{2})(?![${ID_CHAR}])`, 'gu');

// Yalnızca tam `AC-<eski>-NN` kimliklerini değiştirir. `skipNumbers` verilirse o NN'li kimlikler korunur.
export function replaceAcIds(text, from, to, skipNumbers = null) {
  return text.replace(acIdRe(from), (match, nn) => (skipNumbers !== null && skipNumbers.has(nn) ? match : `AC-${to}-${nn}`));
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
// (bağlantısız iki iş) işin başlığıyla eşleşen satır seçilir; hiçbiri eşleşmezse satır belirsizdir ve hata verilir.
export function replaceIndexRow(indexMd, prefix, from, to, title = null) {
  const lines = indexMd.split('\n');
  const rowStart = `| ${prefix}-${from} |`;
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(rowStart)) rows.push(i);
  }
  if (rows.length === 0) return indexMd;
  let at = rows[0];
  if (rows.length > 1) {
    const safeTitle = title === null ? null : String(title).replace(/(?<!\\)\|/g, '\\|');
    const hit = safeTitle === null ? undefined : rows.find((i) => lines[i].startsWith(`${rowStart} ${safeTitle} |`));
    if (hit === undefined) throw new Error(ambiguousIndexRowMsg(prefix, from));
    at = hit;
  }
  lines[at] = `| ${prefix}-${to} |${lines[at].slice(rowStart.length)}`;
  return lines.join('\n');
}

// İş dalının main'e göre değiştirdiği dosyalar (ağaç temiz olduğundan commit'ler yeterlidir); hesaplanamazsa null.
function changedOnBranch(root, ref) {
  const base = gitRun(root, ['merge-base', ref, 'HEAD']);
  if (!base.ok) return null;
  const diff = gitRun(root, ['diff', '--name-only', `${base.out}...HEAD`]);
  return diff.ok ? new Set(diff.out.split(/\r?\n/).filter(Boolean)) : null;
}

// Dosyanın ana sürümdeki (verilen ref) sürümünde bulunan AC-<eski>-NN kimliklerinin NN'leri; dosya yoksa null.
function mainAcNumbers(root, relPath, from, ref) {
  const shown = gitRun(root, ['show', `${ref}:${relPath}`]);
  if (!shown.ok) return null;
  return new Set([...shown.raw.matchAll(acIdRe(from))].map((m) => m[1]));
}

// Metinde bulunan ve NN'i `numbers` kümesinde olan tam AC-<from>-NN kimlikleri (tekilleştirilmiş, sıralı).
function skippedAcIdsInText(text, from, numbers) {
  const found = new Set();
  for (const m of text.matchAll(acIdRe(from))) {
    if (numbers.has(m[1])) found.add(`AC-${from}-${m[1]}`);
  }
  return [...found].sort();
}

// testPaths altında, iş dalında değişmiş metin dosyalarındaki AC kimliklerini değiştirir. Ana sürümden gelen
// dosyalar taranmaz; iki tarafta da olan bir dosyada ana sürümde (verilen ref) zaten bulunan kimlikler korunur ve
// `skippedAcIds` ile bildirilir. İkili dosyalar ve node_modules atlanır. Değişen dosyaların kök-göreli yollarını
// ve atlanan kimlikleri döner.
export function replaceAcIdsInFiles(root, testPaths, from, to, { exclude = [], ref = 'main' } = {}) {
  const skip = new Set(exclude.map((p) => path.resolve(p)));
  const changedFiles = changedOnBranch(root, ref);
  const changed = [];
  const skippedAcIds = [];
  for (const tp of testPaths) {
    for (const file of walkTextFiles(path.resolve(root, tp))) {
      if (skip.has(path.resolve(file))) continue;
      const relPath = path.relative(root, file).split(path.sep).join('/');
      if (changedFiles !== null && !changedFiles.has(relPath)) continue;
      const text = readTextFile(file);
      if (text === null) continue;
      const skipNumbers = mainAcNumbers(root, relPath, from, ref);
      const ids = skipNumbers === null ? [] : skippedAcIdsInText(text, from, skipNumbers);
      if (ids.length > 0) skippedAcIds.push({ file: relPath, ids });
      const next = replaceAcIds(text, from, to, skipNumbers);
      if (next === text) continue;
      fs.writeFileSync(file, next);
      changed.push(relPath);
    }
  }
  skippedAcIds.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return { changed, skippedAcIds };
}

// Hedef kimlik (aynı türde doküman ya da dal) bilinen bir yerde kullanılıyor mu.
export function workIdInUse(root, kind, id, branches) {
  if (findWorkDoc(root, kind, id) !== null) return true;
  return branches.some((b) => {
    const item = workItemFromBranch(b);
    return item !== null && item.kind === kind && item.number === id;
  });
}

// Verilen ana sürüm ref'inde (main ya da origin/main) aynı yolda bir dosya var mı.
export function fileInRef(root, relPath, ref = 'main') {
  return gitRun(root, ['cat-file', '-e', `${ref}:${relPath}`]).ok;
}

// İşin dokümanı ana sürümde (verilen ref) aynı yolda ve aynı başlıkla duruyorsa iş ana sürüme birleşmiştir. Aynı
// dosya adı iki bağlantısız işe ait olabilir (ör. iki CR-016-indirim.md); başlık ana sürümdeki dokümandan ya da ana
// sürümün INDEX satırından doğrulanır. Başlık okunamıyorsa eski davranış korunur (yolda bulunması yeter).
export function isMergedIntoMain(root, docPath, { prefix = null, number = null, title = null, ref = 'main' } = {}) {
  const relPath = path.relative(root, docPath).split(path.sep).join('/');
  const shown = gitRun(root, ['show', `${ref}:${relPath}`]);
  if (!shown.ok) return false;
  const workTitle = title ?? docTitle(fs.readFileSync(docPath, 'utf8'), null);
  if (workTitle === null) return true;
  if (docTitle(shown.raw, null) === workTitle) return true;
  if (prefix === null || number === null) return false;
  const index = gitRun(root, ['show', `${ref}:docs/analysis/INDEX.md`]);
  if (!index.ok) return false;
  return index.raw.split(/\r?\n/).some((line) => {
    if (!line.startsWith(`| ${prefix}-${number} |`)) return false;
    const cells = indexCells(line);
    return cells[0] === `${prefix}-${number}` && (cells[1] ?? '').replace(/\\\|/g, '|') === workTitle;
  });
}

// İşin kendi dokümanı dal adıyla aynı adı taşır (cr/016-b ↔ CR-016-b.md). Çalışma ağacında aynı kimlikli
// başka bir doküman da varsa (ör. main'den gelen) böylece doğru dosya seçilir; yoksa bulunan doküman kullanılır.
function ownDocName(root, kind, number, docPath, branch) {
  const fallback = path.basename(docPath);
  const candidate = branchWorkDocName(branch, kind, number);
  if (candidate === null) return fallback;
  const dir = path.join(root, ...WORK_KINDS[kind].dir.split('/'));
  return fs.existsSync(path.join(dir, candidate)) ? candidate : fallback;
}

// main'de (verilen ref) aynı türde ve aynı tam kimlikte ama farklı dosya adlı bir doküman varsa başlığını döner.
// Ayrıca ana sürümün INDEX'inde aynı kimlikli satırın başlığı bu işin başlığından farklıysa (aynı dosya adı) onu
// döner. `CR-016` ile `CR-016ma` farklı kimliklerdir; eşleşme tam kimlikle yapılır.
export function findMainConflict(root, { kind, prefix, number, docPath, branch, title = null, ref = 'main' }) {
  const dir = WORK_KINDS[kind].dir;
  const tree = gitRun(root, ['ls-tree', '--name-only', `${ref}:${dir}`]);
  const own = ownDocName(root, kind, number, docPath, branch);
  if (tree.ok) {
    const idRe = new RegExp(`^${prefix}-${number}(?:-.*)?\\.md$`);
    const other = tree.out.split(/\r?\n/).filter(Boolean).find((f) => f !== own && idRe.test(f));
    if (other !== undefined) {
      const shown = gitRun(root, ['show', `${ref}:${dir}/${other}`]);
      const fallback = workDocSlug(other, prefix);
      return { title: shown.ok ? docTitle(shown.raw, fallback) : fallback };
    }
  }
  const shown = gitRun(root, ['show', `${ref}:docs/analysis/INDEX.md`]);
  if (!shown.ok) return null;
  const workTitle = title ?? docTitle(fs.readFileSync(docPath, 'utf8'), workDocSlug(docPath, prefix));
  for (const line of shown.raw.split(/\r?\n/)) {
    if (!line.startsWith(`| ${prefix}-${number} |`)) continue;
    const cells = indexCells(line);
    if (cells[0] !== `${prefix}-${number}`) continue;
    const mainTitle = (cells[1] ?? '').replace(/\\\|/g, '|');
    if (mainTitle !== workTitle) return { title: mainTitle };
  }
  return null;
}
