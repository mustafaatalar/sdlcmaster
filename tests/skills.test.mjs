import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS = ['sdlc', 'cr-analysis', 'baseline-analysis', 'project-feedback', 'project-init'];
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const skill = (name) => read(`skills/${name}/SKILL.md`);

function frontmatter(md) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(md);
  assert.ok(m, 'YAML frontmatter yok');
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return fields;
}

// bin/sdlc.mjs içe aktarıldığında main() çalışır; bu yüzden COMMANDS tablosu kaynaktan okunur.
function commandTable() {
  const src = read('bin/sdlc.mjs');
  const block = /export const COMMANDS = \{([\s\S]*?)\};/.exec(src);
  assert.ok(block, 'COMMANDS tablosu bulunamadı');
  return new Set([...block[1].matchAll(/^\s*'?([a-z-]+)'?\s*:/gm)].map((m) => m[1]));
}

for (const name of SKILLS) {
  test(`${name}: frontmatter name klasör adıyla aynı, description yeterli`, () => {
    const md = skill(name);
    const fm = frontmatter(md);
    assert.equal(fm.name, name);
    assert.ok((fm.description ?? '').length >= 40, 'description en az 40 karakter olmalı');
    const lines = md.split(/\r?\n/).length;
    assert.ok(lines >= 30 && lines <= 140, `${name} odaklı kalmalı (${lines} satır)`);
  });

  test(`${name}: sade Türkçe iletişim kuralı ve CLI sözleşmesi`, () => {
    const md = skill(name);
    assert.match(md, /sade Türkçe/);
    assert.match(md, /SDLC aracı:/);
  });
}

test('cr-analysis: approve, INDEX.md ve baseline geçer; onay açık olmalı', () => {
  const md = skill('cr-analysis');
  for (const s of ['approve', 'INDEX.md', 'baseline', 'new-cr', 'project-feedback', 'onaylıyorum', 'AC-<NNN>-<NN>', 'Given', 'When', 'Then']) {
    assert.ok(md.includes(s), `cr-analysis "${s}" içermeli`);
  }
});

test('sdlc: superpowers:writing-plans ve diğer skill yönlendirmeleri geçer', () => {
  const md = skill('sdlc');
  for (const s of ['superpowers:writing-plans', 'project-init', 'baseline-analysis', 'cr-analysis', 'status', 'merge', 'ac-check']) {
    assert.ok(md.includes(s), `sdlc "${s}" içermeli`);
  }
  const desc = frontmatter(md).description;
  for (const s of ['CR', 'change request', 'şunu istiyorum', 'yeni özellik']) assert.ok(desc.includes(s), `description "${s}" içermeli`);
});

test('project-feedback ve project-init gerekli komutları anar', () => {
  assert.ok(skill('project-feedback').includes('lesson --context'));
  const init = skill('project-init');
  for (const s of ['git init -b main', 'init --name', '--test-command', 'merge']) assert.ok(init.includes(s), `project-init "${s}" içermeli`);
});

test('skill\'lerde anılan her sdlc.mjs alt komutu ve bayrağı CLI\'de var', () => {
  const commands = commandTable();
  const src = read('bin/sdlc.mjs');
  let seen = 0;
  for (const name of SKILLS) {
    for (const m of skill(name).matchAll(/sdlc\.mjs"?\s+([a-z][a-z-]*)([^`\n]*)/g)) {
      seen++;
      assert.ok(commands.has(m[1]), `${name}: bilinmeyen alt komut "${m[1]}"`);
      for (const f of m[2].matchAll(/--([a-z][a-z-]*)/g)) {
        assert.ok(src.includes(`'${f[1]}'`), `${name}: "${m[1]}" için bilinmeyen bayrak --${f[1]}`);
      }
    }
  }
  assert.ok(seen >= 8, 'skill\'ler CLI komutlarını tam yolla anmalı');
});

test('skill\'lerde alıntılanan hook mesajları hook kaynaklarında birebir var', () => {
  const hooks = ['hooks/guard-commit.mjs', 'hooks/guard-edit.mjs', 'hooks/session-start.mjs'].map(read).join('\n');
  for (const name of SKILLS) {
    for (const m of skill(name).matchAll(/^> "(.+)"$/gm)) {
      const fixed = m[1].split('<NNN>');
      for (const part of fixed) assert.ok(hooks.includes(part), `${name}: hook mesajı bulunamadı: ${part}`);
    }
  }
});
