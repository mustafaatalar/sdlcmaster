import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeTempRepo, runHook } from './helpers.mjs';

const HOOK = path.resolve('hooks/guard-bg.mjs');
const SDLC = path.resolve('bin', 'sdlc.mjs');
const MSG = `Bu projede arka plan işleri yalnız 'sdlc bg' ile çalıştırılır (süre sınırı ve hata takibi için). Örnek: node "${SDLC}" bg --timeout 20m [--input <mutlak görev dosyası>] -- bash <betik>`;
const run = (cwd, command, toolInput = { command, run_in_background: true }, tool_name = 'Bash') =>
  runHook(HOOK, { cwd, tool_name, tool_input: toolInput });

test('SDLC projesinde arka plan komutları engellenir', () => {
  const d = makeTempRepo();
  for (const c of [
    'bash kodla5.sh c3.md out.json',
    'claude-ds -p x',
    'npm test',
    'claude-ds -p x && node "/p/bin/sdlc.mjs" bg --timeout 1m -- node a.js',
    'node "/p/bin/sdlc.mjs" bg --timeout 1m -- node a.js; rm -rf x',
    'bash -c "node /p/bin/sdlc.mjs bg --timeout 1m -- x"',
  ]) {
    const r = run(d, c);
    assert.equal(r.code, 2, c);
    assert.equal(r.stderr.trim(), MSG, c);
  }
});

test('arka planda sdlc bg/preview/deploy ile cd ve ortam ataması zinciri geçer', () => {
  const d = makeTempRepo();
  for (const c of [
    'cd "/x y" && node "/p/bin/sdlc.mjs" bg --timeout 1m -- bash /a/b.sh',
    'node /p/bin/sdlc.mjs preview',
    'node /p/bin/sdlc.mjs deploy',
    'FOO=bar && node /p/bin/sdlc.mjs bg --timeout 1m -- x',
  ]) {
    assert.equal(run(d, c).code, 0, c);
  }
});

test('ön plandaki komutlar, SDLC dışı proje ve başka araç geçer', () => {
  const d = makeTempRepo();
  assert.equal(run(d, 'bash kodla5.sh', { command: 'bash kodla5.sh' }).code, 0);
  assert.equal(run(d, 'bash kodla5.sh', { command: 'bash kodla5.sh', run_in_background: false }).code, 0);
  assert.equal(run(makeTempRepo({ sdlc: false }), 'bash x.sh').code, 0);
  assert.equal(run(d, 'bash x.sh', { command: 'bash x.sh', run_in_background: true }, 'Read').code, 0);
});

test('geçersiz stdin ve ana komutu çözülemeyen arka plan çağrısı', () => {
  assert.equal(runHook(HOOK, 'x').code, 0);
  const d = makeTempRepo();
  const r = run(d, 'FOO=bar');
  assert.equal(r.code, 2);
  assert.equal(r.stderr.trim(), MSG);
});

test('sdlc bg çıktısı dosyaya yönlendirilirse engellenir, tanıtıcı yönlendirmesi geçer', () => {
  const d = makeTempRepo();
  for (const c of [
    'node /p/bin/sdlc.mjs bg --timeout 1m -- bash x.sh > /tmp/o.log 2>&1',
    'node /p/bin/sdlc.mjs bg --timeout 1m -- bash x.sh 2>&1 > /tmp/o.log',
    'node /p/bin/sdlc.mjs bg --timeout 1m -- bash x.sh 2> /tmp/e.log',
    'node /p/bin/sdlc.mjs bg --timeout 1m -- bash x.sh &> /tmp/o.log',
  ]) {
    const r = run(d, c);
    assert.equal(r.code, 2, c);
    assert.equal(r.stderr.trim(), MSG, c);
  }
  for (const c of [
    'node /p/bin/sdlc.mjs bg --timeout 1m -- bash x.sh 2>&1',
    "node /p/bin/sdlc.mjs bg --timeout 1m -- bash x.sh '> /tmp/o.log'",
  ]) {
    assert.equal(run(d, c).code, 0, c);
  }
});

test('yalnız dosya adı tam sdlc.mjs olan çağrı arka planda geçer', () => {
  const d = makeTempRepo();
  for (const c of [
    'node /p/bin/evil-sdlc.mjs bg --timeout 1m -- x',
    'node /p/bin/sdlc.mjs.bak bg --timeout 1m -- x',
  ]) {
    const r = run(d, c);
    assert.equal(r.code, 2, c);
    assert.equal(r.stderr.trim(), MSG, c);
  }
  assert.equal(run(d, 'node C:\\p\\bin\\sdlc.mjs bg --timeout 1m -- x').code, 0);
});

test('nohup sarmalı sdlc bg geçer; $( ) içindeki serbest komut engellenir', () => {
  const d = makeTempRepo();
  assert.equal(run(d, 'nohup node /p/bin/sdlc.mjs bg --timeout 1m -- x').code, 0);
  const r = run(d, 'echo $(bash x.sh)');
  assert.equal(r.code, 2);
  assert.equal(r.stderr.trim(), MSG);
});
