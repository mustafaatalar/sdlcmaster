import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';
import { currentBranch } from '../lib/git.mjs';
import { toplevelOf, sdlcRootOf } from '../lib/project.mjs';
import { crNumberFromBranch, findCrDoc, readStatus } from '../lib/analysis.mjs';

// Oturum başlangıcında stdout, Claude'un bağlamına eklenir. Asla hata ile çıkmaz.
function buildContext() {
  let cwd = process.cwd();
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    if (input && typeof input.cwd === 'string' && input.cwd !== '') cwd = input.cwd;
  } catch {
    // geçersiz stdin: process.cwd() kullanılır
  }
  const root = sdlcRootOf(toplevelOf(cwd));
  if (root === null) return '';

  let projectNote;
  try {
    projectNote = loadConfig(root).name;
  } catch (e) {
    projectNote = `(ayar dosyası okunamadı: ${e.message})`;
  }
  const branch = currentBranch(root);
  const nnn = crNumberFromBranch(branch);
  let crLine = 'Aktif CR yok';
  if (nnn !== null) {
    const doc = findCrDoc(root, nnn);
    let status = null;
    if (doc !== null) {
      try {
        status = readStatus(fs.readFileSync(doc, 'utf8'));
      } catch {
        status = null;
      }
    }
    crLine = `Aktif CR: CR-${nnn} — durum: ${status ?? 'bilinmiyor'}`;
  }
  const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  return [
    '[sdlc] Bu proje SDLC sürecine tabi.',
    `Proje: ${projectNote}   Branch: ${branch ?? '(yok)'}`,
    crLine,
    "Kurallar: kod değişikliği yalnız onaylı bir CR branch'inde; testler geçmeden commit/push yok; main'e birleştirme yalnız `sdlc merge` ile.",
    `SDLC aracı: node "${path.join(pluginRoot, 'bin', 'sdlc.mjs')}"`,
  ].join('\n') + '\n';
}

try {
  const out = buildContext();
  if (out !== '') process.stdout.write(out);
} catch {
  // hata durumunda sessiz kal
}
process.exit(0);
