import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { makeTempRepo, runHook, git } from './helpers.mjs';

test('makeTempRepo sdlc yapılandırmalı depo üretir', () => {
  const dir = makeTempRepo();
  assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main');
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, '.sdlc', 'config.json'), 'utf8'));
  assert.equal(cfg.name, 'deneme');
  assert.equal(git(dir, 'status', '--porcelain').trim(), '');
});

test('makeTempRepo sdlc=false ve dal desteği', () => {
  const dir = makeTempRepo({ sdlc: false, branch: 'cr/001-x' });
  assert.equal(fs.existsSync(path.join(dir, '.sdlc')), false);
  assert.equal(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim(), 'cr/001-x');
});

test('runHook stdin JSON verir ve çıktıyı döndürür', () => {
  const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hk-')), 'h.mjs');
  fs.writeFileSync(script, `let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{console.log(JSON.parse(d).x);console.error('uyari');process.exit(2)})`);
  const r = runHook(script, { x: 42 });
  assert.equal(r.code, 2);
  assert.equal(r.stdout.trim(), '42');
  assert.equal(r.stderr.trim(), 'uyari');
});
