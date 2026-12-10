import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCommandHeads } from '../lib/commands.mjs';
import { fromGitBashPath, toplevelOf, sdlcRootOf } from '../lib/project.mjs';

const SDLC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const MSG = `Bu projede arka plan işleri yalnız 'sdlc bg' ile çalıştırılır (süre sınırı ve hata takibi için). Örnek: node "${SDLC}" bg --timeout 20m --input <mutlak görev dosyası> -- bash <betik>`;
const SUBS = new Set(['bg', 'preview', 'deploy']);

// Senkron yazım: process.exit() öncesi stderr borusu boşaltılmış olur.
function block() {
  fs.writeSync(2, `${MSG}\n`);
  process.exit(2);
}

// Arka planda serbest tek komut sdlc'nin kendisidir: node "<yol>/sdlc.mjs" bg|preview|deploy ...
const isSdlc = (h) => h.name === 'node' && h.args.length >= 2
  && /sdlc\.mjs$/.test(h.args[0]) && SUBS.has(h.args[1]);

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
process.exit(0);
