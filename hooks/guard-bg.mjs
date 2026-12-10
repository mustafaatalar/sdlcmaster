import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCommandHeads } from '../lib/commands.mjs';
import { fromGitBashPath, toplevelOf, sdlcRootOf } from '../lib/project.mjs';

const SDLC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const MSG = `Bu projede arka plan işleri yalnız 'sdlc bg' ile çalıştırılır (süre sınırı ve hata takibi için). Örnek: node "${SDLC}" bg --timeout 20m [--input <mutlak görev dosyası>] -- bash <betik>`;
const SUBS = new Set(['bg', 'preview', 'deploy']);

// Senkron yazım: process.exit() öncesi stderr borusu boşaltılmış olur.
function block() {
  fs.writeSync(2, `${MSG}\n`);
  process.exit(2);
}

const baseName = (p) => String(p).replace(/\\/g, '/').split('/').pop();

// Arka planda serbest tek komut sdlc'nin kendisidir: node "<yol>/sdlc.mjs" bg|preview|deploy ...
// İlk argümanın dosya adı tam sdlc.mjs olmalı (evil-sdlc.mjs gibi taklitler geçmez).
const isSdlc = (h) => h.name === 'node' && h.args.length >= 2
  && baseName(h.args[0]) === 'sdlc.mjs' && SUBS.has(h.args[1]);
const isBg = (h) => h.name === 'node' && h.args.length >= 2
  && baseName(h.args[0]) === 'sdlc.mjs' && h.args[1] === 'bg';

// Komutu tırnak dışı ayraçlardan parçalara böler; "2>&1" gibi yönlendirmelerdeki & ayraç sayılmaz.
function splitSegments(command) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote === "'") {
      cur += ch;
      if (ch === "'") quote = null;
      continue;
    }
    if (ch === '\\' && i + 1 < command.length) {
      cur += ch + command[i + 1];
      i++;
      continue;
    }
    if (quote === '"') {
      cur += ch;
      if (ch === '"') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === ';' || ch === '|' || ch === '\n' || ch === '\r') {
      parts.push(cur);
      cur = '';
      if (ch === '|' && command[i + 1] === '|') i++;
      continue;
    }
    if (ch === '&' && !(command[i - 1] === '>' || command[i - 1] === '<' || command[i + 1] === '>')) {
      parts.push(cur);
      cur = '';
      if (command[i + 1] === '&') i++;
      continue;
    }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

// Parçadaki tırnak dışı çıktı yönlendirmesi bir dosyaya mı gidiyor? "2>&1" (dosya tanıtıcısı) serbesttir;
// dosya adına giden ">", ">>", "2>", "&>" vb. sdlc bg'nin sonuç satırını ve hatasını gizler.
function redirectsToFile(segment) {
  let quote = null;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      continue;
    }
    if (ch === '\\' && i + 1 < segment.length) {
      i++;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '&' && segment[i + 1] === '>') return true;
    if (ch !== '>') continue;
    let j = i;
    while (segment[j] === '>') j++;
    if (segment[j] === '&') {
      j++;
      if (/[0-9-]/.test(segment[j] ?? '')) {
        while (/[0-9]/.test(segment[j] ?? '')) j++;
        i = j - 1;
        continue;
      }
      return true; // >&dosya: stdout ve stderr dosyaya
    }
    return true;
  }
  return false;
}

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
if (!input || typeof input !== 'object' || input.tool_name !== 'Bash') process.exit(0);
const toolInput = input.tool_input;
if (!toolInput || toolInput.run_in_background !== true) process.exit(0);
const command = toolInput.command;
if (typeof command !== 'string') process.exit(0);

if (sdlcRootOf(toplevelOf(fromGitBashPath(input.cwd || process.cwd()))) === null) process.exit(0);

let heads;
try {
  heads = parseCommandHeads(command);
} catch {
  block();
}
// Zincirdeki her ana komut izinli olmalı (cd, sdlc alt komutu); ana komut çıkmadıysa çözümleme başarısızdır.
if (heads.length === 0 || !heads.every((h) => h.name === 'cd' || isSdlc(h))) block();

// sdlc bg'nin çıktısı dosyaya yönlendirilemez: sonuç satırı ve hata görünmez olur.
try {
  for (const part of splitSegments(command)) {
    const partHeads = parseCommandHeads(part);
    if (partHeads.some(isBg) && redirectsToFile(part)) block();
  }
} catch {
  block();
}
process.exit(0);
