import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeTempRepo, runHook } from './helpers.mjs';

const HOOK = path.resolve('hooks/session-start.mjs');
const start = (cwd) => runHook(HOOK, { session_id: 's', cwd, hook_event_name: 'SessionStart', source: 'startup' });

test('onaylı CR branch\'inde CR, durum ve CLI yolu yazılır', () => {
  const root = makeTempRepo({ branch: 'cr/002-a' });
  const dir = path.join(root, 'docs', 'analysis', 'cr');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CR-002-a.md'), '# CR-002\n\nDurum: Onaylandı\n');
  const r = start(root);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Aktif iş: CR-002 — durum: Onaylandı/);
  assert.match(r.stdout, /Onaylandı/);
  assert.match(r.stdout, /Proje: deneme/);
  assert.match(r.stdout, /Branch: cr\/002-a/);
  assert.ok(r.stdout.includes(`node "${path.resolve('bin', 'sdlc.mjs')}"`));
});

test('main üzerinde aktif iş yok', () => {
  const r = start(makeTempRepo());
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Aktif iş yok/);
  assert.match(r.stdout, /bin[\\/]sdlc\.mjs/);
});

test('BF branch\'inde aktif iş BF ve yeni kural satırı yazılır', () => {
  const root = makeTempRepo({ branch: 'bf/012-x' });
  const dir = path.join(root, 'docs', 'analysis', 'bf');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'BF-012-x.md'), '# BF-012\n\nDurum: Taslak\n');
  const r = start(root);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Aktif iş: BF-012 — durum: Taslak/);
  assert.ok(r.stdout.includes("Kurallar: kod değişikliği yalnız onaylı bir CR veya BRD ya da başlatılmış bir BF branch'inde; testler geçmeden commit/push yok; main'e birleştirme yalnız `sdlc merge` ile."));
});

test('SDLC olmayan repoda çıktı yok', () => {
  const r = start(makeTempRepo({ sdlc: false }));
  assert.equal(r.code, 0);
  assert.equal(r.stdout, '');
});

test('git olmayan dizinde çıktı yok', () => {
  const r = start(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-nogit-')));
  assert.equal(r.code, 0);
  assert.equal(r.stdout, '');
});

test('bozuk ayar dosyasında blok hata notuyla yazılır', () => {
  const root = makeTempRepo();
  fs.writeFileSync(path.join(root, '.sdlc', 'config.json'), '{bozuk');
  const r = start(root);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Proje: \(ayar dosyası okunamadı: /);
  assert.match(r.stdout, /SDLC aracı:/);
});
