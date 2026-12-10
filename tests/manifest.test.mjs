import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

test('plugin.json geçerli: ad sdlc, sürüm semver', () => {
  const p = readJson('.claude-plugin/plugin.json');
  assert.equal(p.name, 'sdlc');
  assert.match(p.version, /^\d+\.\d+\.\d+$/);
  assert.equal(p.version, '0.6.0');
});

test('marketplace.json tek eklentiyi kökten sunar', () => {
  const m = readJson('.claude-plugin/marketplace.json');
  assert.equal(m.plugins[0].name, 'sdlc');
  assert.equal(m.plugins[0].source, './');
});

test('package.json harici bağımlılık içermez', () => {
  const pkg = readJson('package.json');
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
  assert.deepEqual(Object.keys(pkg.devDependencies ?? {}), []);
});
