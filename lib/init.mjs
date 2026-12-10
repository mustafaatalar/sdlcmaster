import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESIGN_REL, RULES_REL, SAMPLES_REL, setDesignApproval } from './design.mjs';

const TEMPLATE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'project');
const DESIGN_TEMPLATE_FILES = Object.freeze([DESIGN_REL, RULES_REL, `${SAMPLES_REL}/.gitkeep`]);
const BF_TEMPLATE_REL = 'docs/analysis/bf/_SABLON.md';
const LESSONS_REF = '@docs/sdlc/lessons.md';
const DESIGN_RULES_HEADER = '## Tasarım kuralları';
const DESIGN_RULES_REF = '@docs/design/kurallar.md';
// Her kural: satır başı öneki ve (varsa) satırın dosyada geçtiğini gösteren işaret. İşaretli kurallarda
// kullanıcının düzenlediği cümle korunur; işaretsizler satır başına göre denetlenir.
const RULE_PREFIXES = Object.freeze([
  { prefix: '- Ön yüz değişiklikleri' },
  { prefix: '- Görünüm veya kullanım' },
  { prefix: '- Yazılım hataları için `sdlc:bugfix`', contains: 'sdlc:bugfix' },
  { prefix: '- Arka planda çalışan her iş', contains: 'sdlc bg' },
]);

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

// Yalnız sdlc'nin yönettiği kural satırı ("- Deploy yalnızca …") eşleşir; kullanıcının kendi
// "- Deploy notları: …" gibi satırlarına dokunulmaz.
const DEPLOY_LINE_RE = /^-\s*Deploy yalnızca\b/;

// Son eleman boş satırsa (dosya satır sonuyla bitiyorsa) ondan önce, yoksa en sona ekler.
function insertAtEnd(lines, block) {
  const at = lines.length > 0 && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
  lines.splice(at, 0, ...block);
}

// CLAUDE.md: yönetilen deploy satırını günceller, tasarım kuralları bloğunu ve çalışma kurallarını ekler.
function upgradeClaude(claude, tplClaude) {
  const tplLines = tplClaude.split(/\r?\n/);
  const deployLine = tplLines.find((l) => l.startsWith('- Deploy yalnızca'));
  if (!deployLine) throw new Error('Proje şablonunda "- Deploy yalnızca" satırı bulunamadı.');
  const ruleLines = RULE_PREFIXES.map(({ prefix }) => {
    const line = tplLines.find((l) => l.startsWith(prefix));
    if (!line) throw new Error(`Proje şablonunda "${prefix}" satırı bulunamadı.`);
    return line;
  });

  const current = fs.readFileSync(claude, 'utf8');
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const lines = current.split(/\r?\n/);

  let replaced = false;
  const withDeploy = [];
  for (const line of lines) {
    if (DEPLOY_LINE_RE.test(line)) {
      if (!replaced) withDeploy.push(deployLine);
      replaced = true;
      continue;
    }
    withDeploy.push(line);
  }
  if (!replaced) insertAtEnd(withDeploy, [deployLine]);

  if (!withDeploy.some((l) => l.trim() === DESIGN_RULES_REF)) {
    const block = ['', DESIGN_RULES_HEADER, '', DESIGN_RULES_REF];
    const lessons = withDeploy.findIndex((l) => l.trim() === LESSONS_REF);
    if (lessons >= 0) withDeploy.splice(lessons + 1, 0, ...block);
    else insertAtEnd(withDeploy, block);
  }

  const missing = ruleLines.filter((line, i) => {
    // İşaretli kural (bugfix, arka plan) dosyada işareti herhangi bir yerde geçiyorsa eklenmez; kullanıcının
    // düzenlediği cümle korunur. Tasarım kuralı önekleri eskisi gibi satır başına göre denetlenir.
    const { prefix, contains } = RULE_PREFIXES[i];
    return contains
      ? !withDeploy.some((l) => l.includes(contains))
      : !withDeploy.some((l) => l.startsWith(prefix));
  });
  if (missing.length > 0) {
    let lastBullet = -1;
    for (let i = 0; i < withDeploy.length; i++) if (withDeploy[i].startsWith('- ')) lastBullet = i;
    if (lastBullet >= 0) withDeploy.splice(lastBullet + 1, 0, ...missing);
    else insertAtEnd(withDeploy, missing);
  }

  const next = withDeploy.join(eol);
  if (next === current) return false;
  fs.writeFileSync(claude, next);
  return true;
}

// Şablondaki eksik dosyaları kopyalar; var olanlara dokunmaz.
function copyMissingTemplates(root, files) {
  const copied = [];
  for (const rel of files) {
    const dest = path.join(root, ...rel.split('/'));
    if (fs.existsSync(dest)) continue;
    const text = fs.readFileSync(path.join(TEMPLATE_DIR, ...rel.split('/')), 'utf8');
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, text);
    copied.push(rel);
  }
  return copied;
}

// Tasarım dosyalarını şablondan kopyalar; var olanlara dokunmaz.
export function copyDesignTemplates(root) {
  return copyMissingTemplates(root, DESIGN_TEMPLATE_FILES);
}

// Projenin CR şablonunda Tasarım onayı satırı yoksa Durum satırının altına ekler.
// Durum satırı olmayan özel şablonlara dokunmaz; bu adım sessizce atlanır.
function upgradeCrTemplate(root) {
  const file = path.join(root, 'docs', 'analysis', 'cr', '_SABLON.md');
  if (!fs.existsSync(file)) return false;
  const md = fs.readFileSync(file, 'utf8');
  if (/^Tasarım onayı:/m.test(md)) return false;
  if (!/^Durum:/m.test(md)) return false;
  fs.writeFileSync(file, setDesignApproval(md, 'Gerekmiyor'));
  return true;
}

// frontendPaths yoksa acceptanceCommand'dan sonra (o yoksa sona) [] ekler; diğer alanlar korunur.
function withFrontendPaths(raw) {
  const out = {};
  let placed = false;
  for (const [key, value] of Object.entries(raw)) {
    out[key] = value;
    if (key === 'acceptanceCommand') {
      out.frontendPaths = [];
      placed = true;
    }
  }
  if (!placed) out.frontendPaths = [];
  return out;
}

// Plan 1/2 ile kurulmuş projeyi yeni şablon kurallarına yükseltir (commit atmaz):
// .gitignore eksik satırları, CLAUDE.md deploy ve çalışma kuralları, .sdlc/config.json deploy bloğu
// ve frontendPaths, docs/design ve BF şablonu dosyaları, CR şablonunda tasarım onayı satırı.
export function upgradeProject(root) {
  const updated = [];

  const tplGitignore = fs.readFileSync(path.join(TEMPLATE_DIR, '.gitignore'), 'utf8');
  const gitignore = path.join(root, '.gitignore');
  if (!fs.existsSync(gitignore)) {
    fs.writeFileSync(gitignore, tplGitignore);
    updated.push('.gitignore');
  } else if (appendMissingLines(gitignore, tplGitignore)) {
    updated.push('.gitignore');
  }

  updated.push(...copyDesignTemplates(root));
  updated.push(...copyMissingTemplates(root, [BF_TEMPLATE_REL]));

  const claude = path.join(root, 'CLAUDE.md');
  if (fs.existsSync(claude)) {
    const tplClaude = fs.readFileSync(path.join(TEMPLATE_DIR, 'CLAUDE.md'), 'utf8');
    if (upgradeClaude(claude, tplClaude)) updated.push('CLAUDE.md');
  }

  const config = path.join(root, '.sdlc', 'config.json');
  const raw = JSON.parse(fs.readFileSync(config, 'utf8'));
  let nextRaw = raw;
  let configChanged = false;
  if (nextRaw.deploy === undefined || nextRaw.deploy === null) {
    nextRaw.deploy = { host: null, user: 'deploy', service: 'web', port: 8080 };
    configChanged = true;
  }
  if (nextRaw.frontendPaths === undefined) {
    nextRaw = withFrontendPaths(nextRaw);
    configChanged = true;
  }
  if (configChanged) {
    fs.writeFileSync(config, JSON.stringify(nextRaw, null, 2) + '\n');
    updated.push('.sdlc/config.json');
  }

  // Config adımından sonra: bozuk/özel CR şablonu bu adımı engellemez.
  if (upgradeCrTemplate(root)) updated.push('docs/analysis/cr/_SABLON.md');

  return { updated };
}
