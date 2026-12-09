import fs from 'node:fs';
import path from 'node:path';
import { readStatus, setStatus } from './analysis.mjs';
import { validateFrontendPaths } from './config.mjs';
import { gitRun } from './git.mjs';

export const DESIGN_REL = 'docs/design/tasarim.md';
export const RULES_REL = 'docs/design/kurallar.md';
export const SAMPLES_REL = 'docs/design/ornekler';
export const DESIGN_TEMPLATE_SENTENCE = 'Bu projede henüz tasarım yok; tasarım sdlc:ui-design ile yapılır ya da mevcut ön yüzden çıkarılır.';
export const DESIGN_APPROVAL_VALUES = Object.freeze(['Gerekmiyor', 'Bekliyor', 'Onaylandı']);

export const DESIGN_NOT_APPROVED_MSG = 'Bu projede ön yüz tasarımı henüz onaylanmadı. Ön yüz dosyalarına dokunmadan önce tasarım yapılmalı ve kullanıcı onaylamalı (sdlc:ui-design).';
export const SCREEN_NOT_APPROVED_MSG = "Bu CR'daki yeni ekranın örnek sayfası henüz onaylanmadı (sdlc:ui-design).";

// `Kaynak:` / `Tasarım onayı:` gibi tek satırlık alanların değeri; satır yoksa ya da boşsa null.
function lineValue(markdown, label) {
  const re = new RegExp(`^${label}:[ \\t]*(.+)$`, 'm');
  const m = re.exec(markdown);
  return m && m[1].trim() !== '' ? m[1].trim() : null;
}

// Tasarım dokümanının başlık bloğu: dosyanın ilk `## ` satırından önceki kısım. Durum/Kaynak/
// Onaylayan/Tarih yalnız burada okunur ve yazılır; gövde (ör. geri bildirim geçmişi) değişmez.
function splitHeader(markdown) {
  const m = /^## /m.exec(markdown);
  return m ? { header: markdown.slice(0, m.index), body: markdown.slice(m.index) } : { header: markdown, body: '' };
}

// Başlıkta işlem yapar. CRLF'li dosyada işlem sırasında eklenen satır sonları da CRLF olur.
function mapHeader(markdown, fn) {
  const { header, body } = splitHeader(markdown);
  if (!header.includes('\r\n')) return fn(header) + body;
  return `${fn(header.replace(/\r\n/g, '\n')).replace(/\n/g, '\r\n')}${body}`;
}

// Tasarım dokümanı yoksa (null) ya da hâlâ şablon cümlesini taşıyorsa exists false.
export function parseDesign(markdown) {
  if (markdown === null || markdown === undefined || markdown.includes(DESIGN_TEMPLATE_SENTENCE)) {
    return { exists: false, source: null, status: null };
  }
  const { header } = splitHeader(markdown);
  return { exists: true, source: lineValue(header, 'Kaynak'), status: readStatus(header) };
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
  return mapHeader(markdown, (header) => setStatus(header, status, options));
}

// Başlıktaki Onaylayan/Tarih satırlarını (satır sonuyla birlikte) siler; gövdeye dokunmaz.
export function clearApproval(markdown) {
  const { header, body } = splitHeader(markdown);
  return header.replace(/^(?:Onaylayan|Tarih):[^\r\n]*(?:\r?\n|$)/gm, '') + body;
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

// `.sdlc/config.json` içindeki frontendPaths; dosya okunamaz, JSON geçersiz ya da değer geçersizse [].
// Hook kullanır: hata fırlatmaz.
export function readFrontendPathsLenient(root) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, '.sdlc', 'config.json'), 'utf8'));
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw) || raw.frontendPaths === undefined) return [];
    return validateFrontendPaths(raw.frontendPaths);
  } catch {
    return [];
  }
}

// `rel` bir frontendPaths önekiyle başlıyor mu. `\` → `/`; win32'de iki taraf da küçük harfe çevrilir.
export function isFrontendPath(rel, paths, platform = process.platform) {
  if (!Array.isArray(paths) || paths.length === 0) return false;
  const norm = (p) => String(p).replace(/\\/g, '/');
  const fold = (p) => (platform === 'win32' ? p.toLowerCase() : p);
  const target = fold(norm(rel));
  return paths.some((p) => typeof p === 'string' && target.startsWith(fold(norm(p))));
}

// Ön yüz dosyası tasarım kapısına takılıyorsa engelleme mesajı, aksi halde null.
export function designGateError(root, rel, state) {
  if (!isFrontendPath(rel, readFrontendPathsLenient(root))) return null;
  if (readDesign(root).status !== 'Onaylandı') return DESIGN_NOT_APPROVED_MSG;
  if (state !== null && state !== undefined && (state.kind === 'cr' || state.kind === 'bf') && typeof state.docPath === 'string') {
    const md = readFileOrNull(state.docPath);
    if (md !== null && readDesignApproval(md) === 'Bekliyor') return SCREEN_NOT_APPROVED_MSG;
  }
  return null;
}
