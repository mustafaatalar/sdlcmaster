import fs from 'node:fs';
import path from 'node:path';
import { slugify } from './analysis.mjs';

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

function loadDeploy(raw) {
  const d = raw.deploy;
  if (d === undefined || d === null) return { host: null, user: 'deploy', service: 'web', port: 8080 };
  if (typeof d !== 'object' || Array.isArray(d)) {
    throw new Error(`${CONFIG_REL}: "deploy" alanı bir nesne olmalı.`);
  }
  const port = d.port === undefined || d.port === null ? 8080 : d.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${CONFIG_REL}: "deploy.port" alanı 1-65535 arası bir tamsayı olmalı.`);
  }
  const str = (key, fallback) => {
    const v = d[key];
    if (v === undefined || v === null) return fallback;
    if (typeof v !== 'string' || v.trim() === '') {
      throw new Error(`${CONFIG_REL}: "deploy.${key}" alanı boş olmayan bir metin olmalı.`);
    }
    return v;
  };
  const host = str('host', null);
  if (host !== null && (host.startsWith('-') || !/^[A-Za-z0-9._:-]+$/.test(host))) {
    throw new Error(`${CONFIG_REL}: "deploy.host" geçersiz; yalnız harf, rakam, nokta, alt çizgi, iki nokta ve tire içermeli ve tire ile başlamamalı.`);
  }
  const user = str('user', 'deploy');
  if (!/^[a-z_][a-z0-9_-]*$/.test(user)) {
    throw new Error(`${CONFIG_REL}: "deploy.user" geçersiz; küçük harf ya da alt çizgi ile başlamalı, yalnız küçük harf, rakam, alt çizgi ve tire içermeli.`);
  }
  return { host, user, service: str('service', 'web'), port };
}

export function projectSlug(config) {
  return slugify(config.name);
}

// Ön yüz yol önekleri: göreli, `/` ile biten; `..`, `docs/` ve `.sdlc/` içeremez.
export function validateFrontendPaths(value) {
  const invalid = (why) => new Error(`${CONFIG_REL}: "frontendPaths" ${why}`);
  if (!Array.isArray(value)) throw invalid('alanı bir metin listesi olmalı.');
  for (const p of value) {
    if (typeof p !== 'string' || p === '') {
      throw invalid('alanındaki her öğe boş olmayan bir metin olmalı.');
    }
    if (p.startsWith('/') || p.startsWith('\\') || /^[A-Za-z]:/.test(p)) {
      throw invalid(`öğesi proje köküne göreli bir yol olmalı: "${p}"`);
    }
    if (!p.endsWith('/')) throw invalid(`öğesi "/" ile bitmeli: "${p}"`);
    if (p.replace(/\\/g, '/').split('/').includes('..')) {
      throw invalid(`öğesi ".." içermemeli: "${p}"`);
    }
    if (p.startsWith('docs/')) throw invalid(`öğesi "docs/" ile başlayamaz: "${p}"`);
    if (p.startsWith('.sdlc/')) throw invalid(`öğesi ".sdlc/" ile başlayamaz: "${p}"`);
  }
  return value;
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
  const frontendPaths = raw.frontendPaths === undefined ? [] : validateFrontendPaths(raw.frontendPaths);
  return { name, domain, testCommand, acceptanceCommand, testPaths, healthPath, frontendPaths, deploy: loadDeploy(raw) };
}
