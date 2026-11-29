import fs from 'node:fs';
import path from 'node:path';
import { readStatus, setStatus } from './analysis.mjs';
import { gitRun } from './git.mjs';

export const DESIGN_REL = 'docs/design/tasarim.md';
export const RULES_REL = 'docs/design/kurallar.md';
export const SAMPLES_REL = 'docs/design/ornekler';
export const DESIGN_TEMPLATE_SENTENCE = 'Bu projede henüz tasarım yok; tasarım sdlc:ui-design ile yapılır ya da mevcut ön yüzden çıkarılır.';
export const DESIGN_APPROVAL_VALUES = Object.freeze(['Gerekmiyor', 'Bekliyor', 'Onaylandı']);

// `Kaynak:` / `Tasarım onayı:` gibi tek satırlık alanların değeri; satır yoksa ya da boşsa null.
function lineValue(markdown, label) {
  const re = new RegExp(`^${label}:[ \\t]*(.+)$`, 'm');
  const m = re.exec(markdown);
  return m && m[1].trim() !== '' ? m[1].trim() : null;
}

// Tasarım dokümanı yoksa (null) ya da hâlâ şablon cümlesini taşıyorsa exists false.
export function parseDesign(markdown) {
  if (markdown === null || markdown === undefined || markdown.includes(DESIGN_TEMPLATE_SENTENCE)) {
    return { exists: false, source: null, status: null };
  }
  return { exists: true, source: lineValue(markdown, 'Kaynak'), status: readStatus(markdown) };
}

function readFileOrNull(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// Önce çalışma ağacı; orada onaylı değilse yerel main ref'i; ikisi de değilse çalışma ağacı sonucu.
export function readDesign(root) {
  const worktree = parseDesign(readFileOrNull(path.join(root, ...DESIGN_REL.split('/'))));
  if (worktree.exists && worktree.status === 'Onaylandı') return { ...worktree, from: 'worktree' };
  const shown = gitRun(root, ['show', `main:${DESIGN_REL}`]);
  if (shown.ok) {
    const onMain = parseDesign(shown.raw);
    if (onMain.exists && onMain.status === 'Onaylandı') return { ...onMain, from: 'main' };
  }
  return { ...worktree, from: worktree.exists ? 'worktree' : null };
}

export function setDesignStatus(markdown, status, options = {}) {
  return setStatus(markdown, status, options);
}

// Onaylayan/Tarih satırlarını (satır sonuyla birlikte) siler; diğer satırlara dokunmaz.
export function clearApproval(markdown) {
  return markdown.replace(/^(?:Onaylayan|Tarih):[^\r\n]*(?:\r?\n|$)/gm, '');
}

export function readDesignApproval(markdown) {
  const value = lineValue(markdown, 'Tasarım onayı');
  return value !== null && DESIGN_APPROVAL_VALUES.includes(value) ? value : 'Gerekmiyor';
}

// Satır varsa değerini değiştirir; yoksa Durum (ve hemen ardından gelen Onaylayan/Tarih) satırlarının
// altına ekler. Belgenin satır sonunu korur.
export function setDesignApproval(markdown, value) {
  if (/^Tasarım onayı:[^\r\n]*/m.test(markdown)) {
    return markdown.replace(/^Tasarım onayı:[^\r\n]*/m, () => `Tasarım onayı: ${value}`);
  }
  const block = /^Durum:[^\r\n]*(?:(?:\r?\n)(?:Onaylayan|Tarih):[^\r\n]*)*/m.exec(markdown);
  if (!block) throw new Error('Dokümanda "Durum:" satırı bulunamadı.');
  const nl = (/\r?\n/.exec(markdown) || ['\n'])[0];
  const at = block.index + block[0].length;
  return `${markdown.slice(0, at)}${nl}Tasarım onayı: ${value}${markdown.slice(at)}`;
}

// Önekler altında git'te izlenen en az bir dosya var mı.
export function frontendCode(root, paths) {
  if (!Array.isArray(paths) || paths.length === 0) return false;
  const r = gitRun(root, ['ls-files', '--', ...paths]);
  return r.ok && r.out !== '';
}
