import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeTempRepo } from './helpers.mjs';
import { findProjectRoot, loadConfig } from '../lib/config.mjs';

function writeConfig(root, content) {
  fs.mkdirSync(path.join(root, '.sdlc'), { recursive: true });
  fs.writeFileSync(path.join(root, '.sdlc', 'config.json'), typeof content === 'string' ? content : JSON.stringify(content));
}

function tempDir() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-cfg-')));
}

test('findProjectRoot alt dizinden kökü bulur', () => {
  const root = makeTempRepo();
  const sub = path.join(root, 'a', 'b');
  fs.mkdirSync(sub, { recursive: true });
  assert.equal(fs.realpathSync(findProjectRoot(sub)), fs.realpathSync(root));
});

test('findProjectRoot SDLC olmayan dizinde null döner', () => {
  assert.equal(findProjectRoot(tempDir()), null);
});

test('loadConfig varsayılanları doldurur', () => {
  const root = tempDir();
  writeConfig(root, { name: 'x', testCommand: 'npm test' });
  assert.deepEqual(loadConfig(root), {
    name: 'x', domain: null, testCommand: 'npm test', acceptanceCommand: null,
    testPaths: ['tests'], healthPath: '/',
  });
});

test('loadConfig verilen değerleri korur, bilinmeyen anahtarları yok sayar', () => {
  const root = tempDir();
  writeConfig(root, { name: 'x', testCommand: 't', domain: 'a.com', acceptanceCommand: 'acc', testPaths: ['t1', 't2'], healthPath: '/h', extra: 1 });
  const c = loadConfig(root);
  assert.equal(c.domain, 'a.com');
  assert.equal(c.acceptanceCommand, 'acc');
  assert.deepEqual(c.testPaths, ['t1', 't2']);
  assert.equal(c.healthPath, '/h');
  assert.equal('extra' in c, false);
});

test('name eksikse hata alan adını içerir', () => {
  const root = tempDir();
  writeConfig(root, { testCommand: 't' });
  assert.throws(() => loadConfig(root), /name/);
});

test('testCommand eksikse hata alan adını içerir', () => {
  const root = tempDir();
  writeConfig(root, { name: 'x' });
  assert.throws(() => loadConfig(root), /testCommand/);
});

test('geçersiz testPaths hata verir', () => {
  const root = tempDir();
  writeConfig(root, { name: 'x', testCommand: 't', testPaths: [] });
  assert.throws(() => loadConfig(root), /testPaths/);
  writeConfig(root, { name: 'x', testCommand: 't', testPaths: [1] });
  assert.throws(() => loadConfig(root), /testPaths/);
});

test('geçersiz domain/acceptanceCommand/healthPath hata verir', () => {
  const root = tempDir();
  writeConfig(root, { name: 'x', testCommand: 't', domain: 5 });
  assert.throws(() => loadConfig(root), /domain/);
  writeConfig(root, { name: 'x', testCommand: 't', acceptanceCommand: 5 });
  assert.throws(() => loadConfig(root), /acceptanceCommand/);
  writeConfig(root, { name: 'x', testCommand: 't', healthPath: 5 });
  assert.throws(() => loadConfig(root), /healthPath/);
});

test('bozuk JSON hatası .sdlc/config.json içerir', () => {
  const root = tempDir();
  writeConfig(root, '{bozuk');
  assert.throws(() => loadConfig(root), /\.sdlc\/config\.json/);
});
