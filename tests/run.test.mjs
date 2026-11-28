import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { runCommand } from '../lib/run.mjs';

test('runCommand: başarılı komut ok=true ve stdout+stderr döner', () => {
  const r = runCommand('node -e "console.log(\'a\'); console.error(\'b\')"', os.tmpdir());
  assert.equal(r.ok, true);
  assert.match(r.output, /a/);
  assert.match(r.output, /b/);
});

test('runCommand: başarısız komut ok=false', () => {
  const r = runCommand('node -e "console.error(\'hata\'); process.exit(3)"', os.tmpdir());
  assert.equal(r.ok, false);
  assert.match(r.output, /hata/);
});
