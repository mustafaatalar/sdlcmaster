import fs from 'node:fs';
import path from 'node:path';

const CONFIG_REL = '.sdlc/config.json';

export function findProjectRoot(cwd) {
  let p = path.resolve(cwd);
  for (;;) {
    if (fs.existsSync(path.join(p, '.sdlc', 'config.json'))) return p;
    const parent = path.dirname(p);
    if (parent === p) return null;
    p = parent;
  }
}

function requireString(raw, key) {
  if (typeof raw[key] !== 'string' || raw[key].trim() === '') {
    throw new Error(`${CONFIG_REL}: "${key}" alanı zorunlu ve boş olmayan bir metin olmalı.`);
  }
  return raw[key];
}

function optionalString(raw, key, fallback) {
  const v = raw[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v !== 'string') {
    throw new Error(`${CONFIG_REL}: "${key}" alanı metin olmalı.`);
  }
  return v;
}

export function loadConfig(root) {
  const file = path.join(root, '.sdlc', 'config.json');
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${CONFIG_REL} okunamadı veya geçerli JSON değil: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${CONFIG_REL} bir JSON nesnesi olmalı.`);
  }
  const name = requireString(raw, 'name');
  const testCommand = requireString(raw, 'testCommand');
  const domain = optionalString(raw, 'domain', null);
  const acceptanceCommand = optionalString(raw, 'acceptanceCommand', null);
  const healthPath = optionalString(raw, 'healthPath', '/');
  let testPaths = ['tests'];
  if (raw.testPaths !== undefined) {
    const tp = raw.testPaths;
    if (!Array.isArray(tp) || tp.length === 0 || !tp.every((s) => typeof s === 'string' && s !== '')) {
      throw new Error(`${CONFIG_REL}: "testPaths" alanı boş olmayan bir metin listesi olmalı.`);
    }
    testPaths = tp;
  }
  return { name, domain, testCommand, acceptanceCommand, testPaths, healthPath };
}
