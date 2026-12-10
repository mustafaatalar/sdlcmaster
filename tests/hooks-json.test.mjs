import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hooks = JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;

function commandsOf(entry) {
  return entry.hooks.map((h) => h.command);
}

test('her komut ${CLAUDE_PLUGIN_ROOT} ile başlar ve var olan dosyayı gösterir', () => {
  for (const entries of Object.values(hooks)) {
    for (const entry of entries) {
      for (const h of entry.hooks) {
        const m = /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([\w-]+\.mjs)"$/.exec(h.command);
        assert.ok(m, `beklenmeyen komut: ${h.command}`);
        assert.ok(fs.existsSync(path.join(ROOT, 'hooks', m[1])), `${m[1]} yok`);
      }
    }
  }
});

test('üç kayıt doğru eşleştirici ve dosyalarla var', () => {
  assert.equal(hooks.SessionStart.length, 1);
  assert.deepEqual(commandsOf(hooks.SessionStart[0]), ['node "${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs"']);
  const pre = hooks.PreToolUse;
  const bash = pre.find((e) => e.matcher === 'Bash');
  const edit = pre.find((e) => e.matcher === 'Write|Edit|MultiEdit|NotebookEdit');
  assert.ok(bash && edit);
  assert.deepEqual(commandsOf(bash), [
    'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-commit.mjs"',
    'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-remote.mjs"',
    'node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-bg.mjs"',
  ]);
  assert.deepEqual(commandsOf(edit), ['node "${CLAUDE_PLUGIN_ROOT}/hooks/guard-edit.mjs"']);
});

test('Bash hook timeout en az 600', () => {
  const bash = hooks.PreToolUse.find((e) => e.matcher === 'Bash');
  assert.ok(bash.hooks[0].timeout >= 600);
});
