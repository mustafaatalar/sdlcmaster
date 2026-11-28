import fs from 'node:fs';
import path from 'node:path';

export const APPROVED_STATUSES = Object.freeze(['Onaylandı', 'Geliştirmede', 'Önizlemede', 'Canlıda (dev)']);

const HEADER = '| No | Başlık | Durum | Tarih |';
const SEPARATOR = '|---|---|---|---|';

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

export function findCrDoc(root, nnn) {
  const prefix = `CR-${nnn}-`;
  const exact = `CR-${nnn}.md`;
  const hit = crFiles(root).find((f) => f === exact || (f.startsWith(prefix) && f.endsWith('.md')));
  return hit ? path.join(crDir(root), hit) : null;
}

export function readStatus(markdown) {
  const m = /^Durum:\s*(.+)$/m.exec(markdown);
  return m ? m[1].trim() : null;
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

export function upsertIndexRow(indexMd, { nnn, title, status, date }) {
  const row = `| CR-${nnn} | ${title} | ${status} | ${date} |`;
  const lines = indexMd.split('\n');
  const existing = lines.findIndex((l) => l.startsWith(`| CR-${nnn} |`));
  if (existing >= 0) {
    lines[existing] = row;
    return lines.join('\n');
  }
  const header = lines.findIndex((l) => l.trim() === HEADER);
  if (header < 0) {
    const base = indexMd.endsWith('\n') || indexMd === '' ? indexMd : `${indexMd}\n`;
    return `${base}${HEADER}\n${SEPARATOR}\n${row}\n`;
  }
  let last = header;
  if (lines[header + 1] && /^\|\s*-/.test(lines[header + 1])) last = header + 1;
  for (let i = last + 1; i < lines.length && lines[i].startsWith('|'); i++) last = i;
  lines.splice(last + 1, 0, row);
  return lines.join('\n');
}
