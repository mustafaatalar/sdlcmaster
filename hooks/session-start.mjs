import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../lib/config.mjs';
import { toplevelOf, sdlcRootOf } from '../lib/project.mjs';
import { crState } from '../lib/cr.mjs';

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
  const { branch, prefix, number, status } = crState(root);
  const crLine = number === null ? 'Aktif iş yok' : `Aktif iş: ${prefix}-${number} — durum: ${status ?? 'bilinmiyor'}`;
  const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  return [
    '[sdlc] Bu proje SDLC sürecine tabi.',
    `Proje: ${projectNote}   Branch: ${branch ?? '(yok)'}`,
    crLine,
    "Kurallar: kod değişikliği yalnız onaylı bir CR veya BRD ya da başlatılmış bir BF branch'inde; testler geçmeden commit/push yok; main'e birleştirme yalnız `sdlc merge` ile.",
    `SDLC aracı: node "${path.join(pluginRoot, 'bin', 'sdlc.mjs')}"`,
  ].join('\n') + '\n';
}

// Senkron yazım ve doğal çıkış: çıktı borusu kesilmeden tamamen yazılır.
try {
  const out = buildContext();
  if (out !== '') fs.writeSync(1, out);
} catch {
  // hata durumunda sessiz kal
}
