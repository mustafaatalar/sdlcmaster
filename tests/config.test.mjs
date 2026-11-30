import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeTempRepo } from './helpers.mjs';
import { findProjectRoot, loadConfig, projectSlug, validateFrontendPaths } from '../lib/config.mjs';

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
    testPaths: ['tests'], healthPath: '/', frontendPaths: [], deploy: { host: null, user: 'deploy', service: 'web', port: 8080 },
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

const baseCfg = { name: 'p', testCommand: 'x' };

test('loadConfig: deploy yokken varsayılanlar', () => {
  const root = tempDir();
  writeConfig(root, baseCfg);
  assert.deepEqual(loadConfig(root).deploy, { host: null, user: 'deploy', service: 'web', port: 8080 });
});

test('loadConfig: deploy kısmi verilirse kalanı varsayılan', () => {
  const root = tempDir();
  writeConfig(root, { ...baseCfg, deploy: { host: '1.2.3.4', port: 3000 } });
  assert.deepEqual(loadConfig(root).deploy, { host: '1.2.3.4', user: 'deploy', service: 'web', port: 3000 });
});

test('loadConfig: deploy.port geçersizse hata', () => {
  for (const port of ['80', 0, 70000, 1.5]) {
    const root = tempDir();
    writeConfig(root, { ...baseCfg, deploy: { port } });
    assert.throws(() => loadConfig(root), /port/);
  }
});

test('loadConfig: deploy nesne değilse hata', () => {
  for (const deploy of ['x', [], 5]) {
    const root = tempDir();
    writeConfig(root, { ...baseCfg, deploy });
    assert.throws(() => loadConfig(root), /deploy/);
  }
});

test('loadConfig: deploy.host geçerli biçimleri kabul eder', () => {
  for (const host of ['1.2.3.4', 'example.com', 'host-name', '2001:db8::1', '_x']) {
    const root = tempDir();
    writeConfig(root, { ...baseCfg, deploy: { host } });
    assert.equal(loadConfig(root).deploy.host, host);
  }
});

test('loadConfig: geçersiz deploy.host hata verir (tire ile başlayamaz, sınırlı karakterler)', () => {
  for (const host of ['-x', 'a b', 'a/b', 'a@b', 'örnek.com', 'host$']) {
    const root = tempDir();
    writeConfig(root, { ...baseCfg, deploy: { host } });
    assert.throws(() => loadConfig(root), /deploy\.host/);
  }
});

test('loadConfig: deploy.user biçimi denetlenir', () => {
  for (const user of ['deploy', '_x', 'a-1', 'a_b']) {
    const root = tempDir();
    writeConfig(root, { ...baseCfg, deploy: { user } });
    assert.equal(loadConfig(root).deploy.user, user);
  }
  for (const user of ['Deploy', '1x', 'a b', 'a@b', '']) {
    const root = tempDir();
    writeConfig(root, { ...baseCfg, deploy: { user } });
    assert.throws(() => loadConfig(root), /deploy\.user/);
  }
});

test('projectSlug: ad slug\'a çevrilir', () => {
  assert.equal(projectSlug({ name: 'Yelken Eğitim' }), 'yelken-egitim');
});

test('validateFrontendPaths geçerli listeleri kabul eder', () => {
  assert.deepEqual(validateFrontendPaths([]), []);
  assert.deepEqual(validateFrontendPaths(['src/web/', 'frontend/']), ['src/web/', 'frontend/']);
});

test('validateFrontendPaths geçersiz değerleri reddeder', () => {
  for (const value of [
    'src/',
    ['src'],
    ['/abs/'],
    ['a/../b/'],
    ['docs/'],
    ['docs/design/'],
    ['.sdlc/'],
    [''],
    [1],
    ['C:/x/'],
  ]) {
    assert.throws(
      () => validateFrontendPaths(value),
      (e) => e.message.startsWith('.sdlc/config.json: "frontendPaths"'),
      `reddedilmeliydi: ${JSON.stringify(value)}`,
    );
  }
});

test('loadConfig: frontendPaths yokken boş liste', () => {
  const root = tempDir();
  writeConfig(root, baseCfg);
  assert.deepEqual(loadConfig(root).frontendPaths, []);
});

test('loadConfig: geçerli frontendPaths korunur', () => {
  const root = tempDir();
  writeConfig(root, { ...baseCfg, frontendPaths: ['src/web/'] });
  assert.deepEqual(loadConfig(root).frontendPaths, ['src/web/']);
});

test('loadConfig: geçersiz frontendPaths hata fırlatır', () => {
  const root = tempDir();
  writeConfig(root, { ...baseCfg, frontendPaths: ['docs/'] });
  assert.throws(() => loadConfig(root), /frontendPaths/);
});
