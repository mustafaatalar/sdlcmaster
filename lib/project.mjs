import fs from 'node:fs';
import path from 'node:path';
import { findProjectRoot } from './config.mjs';
import { gitRun } from './git.mjs';

const norm = (p) => path.resolve(p).replace(/\\/g, '/');

// Windows'ta Git Bash yolunu (/c/Users/...) Windows yoluna (C:/Users/...) çevirir; diğer
// platformlarda ve diğer yollarda dokunmaz.
export function fromGitBashPath(p, platform = process.platform) {
  if (platform !== 'win32') return p;
  return p.replace(/^\/([a-zA-Z])(\/|$)/, (_m, drive) => `${drive.toUpperCase()}:/`);
}

// Var olmayan yol için en yakın var olan ata dizin (null: bulunamadı).
export function nearestExistingDir(p) {
  let d = path.resolve(p);
  while (!fs.existsSync(d)) {
    const parent = path.dirname(d);
    if (parent === d) return null;
    d = parent;
  }
  return d;
}

// Verilen dizinin (yoksa en yakın var olan atasının) git toplevel'i; yoksa null.
export function toplevelOf(dir) {
  const d = nearestExistingDir(dir);
  if (d === null) return null;
  const top = gitRun(d, ['rev-parse', '--show-toplevel']);
  return top.ok && top.out !== '' ? top.out : null;
}

// Toplevel bir SDLC projesinin kökü ise toplevel, değilse null.
export function sdlcRootOf(toplevel) {
  if (toplevel === null) return null;
  const root = findProjectRoot(toplevel);
  return root !== null && norm(root) === norm(toplevel) ? toplevel : null;
}
