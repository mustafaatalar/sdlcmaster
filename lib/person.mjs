import fs from 'node:fs';
import path from 'node:path';
import { WORK_KINDS } from './analysis.mjs';
import { gitRun } from './git.mjs';

export const INVALID_CODE_MSG = 'Kişi kodu 2–4 küçük harften oluşmalı (ör. ma).';

export const codeTakenMsg = (code, name) =>
  `'${code}' kodu başka bir kişi (${name}) tarafından kullanılıyor; başka bir kod seçin.`;

export const noCodeMsg = (suggested) =>
  `Bu bilgisayarda kişi kodunuz ayarlı değil. Önerilen: ${suggested}. Ayarlamak için: sdlc kod --set ${suggested}`;

const CODE_RE = /^[a-z]{2,4}$/;
// Başlık bloğundaki sahiplik satırı: `Açan: Ali Veli (ma)`.
const ACAN_RE = /^Açan:[ \t]*(.+?)[ \t]*\(([a-z]{2,4})\)[ \t]*$/gm;

export function isValidCode(code) {
  return typeof code === 'string' && CODE_RE.test(code);
}

// Türkçe harfleri ASCII'ye indirger: NFD ayrıştırması birleşik işaretleri doğurur, işaretler silinir;
// noktasız ı ayrıca eşlenir.
function asciiFold(text) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').toLowerCase();
}

// Adın baş harflerinden kişi kodu önerisi: iki kelimede ilk ve son kelimenin baş harfleri, tek kelimede
// ilk iki harf. Sonuç geçerli bir kod değilse null.
export function suggestCode(name) {
  const words = asciiFold(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const letters = words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0];
  return isValidCode(letters) ? letters : null;
}

export function readCode(root) {
  const r = gitRun(root, ['config', '--get', 'sdlc.kod']);
  return r.ok && r.out !== '' ? r.out : null;
}

export function writeCode(root, code) {
  const r = gitRun(root, ['config', 'sdlc.kod', code]);
  if (!r.ok) throw new Error(`git config sdlc.kod başarısız oldu: ${r.err}`);
}

function addOwners(owners, text) {
  for (const m of text.matchAll(ACAN_RE)) {
    const name = m[1].trim();
    if (name === '') continue;
    if (!owners.has(m[2])) owners.set(m[2], new Set());
    owners.get(m[2]).add(name);
  }
}

// Taranacak başlık kaynakları: tüm yerel ve uzak dallar (yerel ve uzak main dahil).
function ownerRefs(root) {
  const r = gitRun(root, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes']);
  if (!r.ok) return [];
  return r.out.split(/\r?\n/).filter((ref) => ref !== '' && !ref.endsWith('/HEAD'));
}

// Bilinen her yerdeki `Açan:` satırlarından kod → ad(lar) eşlemesi. En iyi çaba: çalışma ağacı,
// main ve tüm yerel/uzak dallar taranır; henüz gönderilmemiş bir dal görülemez.
export function codeOwners(root) {
  const owners = new Map();
  const dirs = Object.values(WORK_KINDS).map((k) => k.dir);

  for (const dir of dirs) {
    const abs = path.join(root, ...dir.split('/'));
    let names;
    try {
      names = fs.readdirSync(abs);
    } catch {
      continue;
    }
    for (const file of names) {
      if (!file.endsWith('.md')) continue;
      try {
        addOwners(owners, fs.readFileSync(path.join(abs, file), 'utf8'));
      } catch {
        // Okunamayan dosya atlanır.
      }
    }
  }

  for (const ref of ownerRefs(root)) {
    for (const dir of dirs) {
      const ls = gitRun(root, ['ls-tree', '--name-only', `${ref}:${dir}`]);
      if (!ls.ok) continue;
      for (const file of ls.out.split(/\r?\n/).filter(Boolean)) {
        if (!file.endsWith('.md')) continue;
        const show = gitRun(root, ['show', `${ref}:${dir}/${file}`]);
        if (show.ok) addOwners(owners, show.raw);
      }
    }
  }
  return owners;
}
