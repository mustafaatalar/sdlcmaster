import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'project');

function listFiles(dir, base = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listFiles(dir, rel));
    else out.push(rel);
  }
  return out.sort();
}

function render(rel, text, { name, domain, testCommand }) {
  if (rel === '.sdlc/config.json') {
    const cfg = JSON.parse(text);
    cfg.name = name;
    cfg.domain = domain ?? null;
    cfg.testCommand = testCommand;
    return JSON.stringify(cfg, null, 2) + '\n';
  }
  if (rel === 'CLAUDE.md') {
    return text
      .replaceAll('{{name}}', () => name)
      .replaceAll('{{domain}}', () => domain || 'henüz belirlenmedi');
  }
  return text;
}

// Var olan .gitattributes/.gitignore'a şablondaki eksik kural satırlarını ekler; ekleme yapıldıysa true.
function appendMissingLines(dest, templateText) {
  const current = fs.readFileSync(dest, 'utf8');
  const have = new Set(current.split(/\r?\n/).map((l) => l.trim()));
  const missing = templateText.split('\n').filter((l) => l.trim() !== '' && !l.startsWith('#') && !have.has(l.trim()));
  if (missing.length === 0) return false;
  const base = current === '' || current.endsWith('\n') ? current : `${current}\n`;
  fs.writeFileSync(dest, `${base}${missing.join('\n')}\n`);
  return true;
}

export function initProject(root, { name, domain, testCommand }) {
  const created = [];
  const skipped = [];
  const updated = [];
  for (const rel of listFiles(TEMPLATE_DIR)) {
    const dest = path.join(root, ...rel.split('/'));
    const text = fs.readFileSync(path.join(TEMPLATE_DIR, ...rel.split('/')), 'utf8');
    if (fs.existsSync(dest)) {
      if ((rel === '.gitattributes' || rel === '.gitignore') && appendMissingLines(dest, text)) updated.push(rel);
      else skipped.push(rel);
      continue;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, render(rel, text, { name, domain, testCommand }));
    created.push(rel);
  }
  return { created, skipped, updated };
}
