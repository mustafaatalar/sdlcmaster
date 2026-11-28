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

export function initProject(root, { name, domain, testCommand }) {
  const created = [];
  const skipped = [];
  for (const rel of listFiles(TEMPLATE_DIR)) {
    const dest = path.join(root, ...rel.split('/'));
    if (fs.existsSync(dest)) {
      skipped.push(rel);
      continue;
    }
    const text = fs.readFileSync(path.join(TEMPLATE_DIR, ...rel.split('/')), 'utf8');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, render(rel, text, { name, domain, testCommand }));
    created.push(rel);
  }
  return { created, skipped };
}
