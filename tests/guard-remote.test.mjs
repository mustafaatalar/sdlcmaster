import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeTempRepo, runHook } from './helpers.mjs';

const HOOK = path.resolve('hooks/guard-remote.mjs');
const run = (cwd, command, tool_name = 'Bash') => runHook(HOOK, { cwd, tool_name, tool_input: { command } });

test('SDLC projesinde ssh/scp/sftp/mosh engellenir', () => {
  const d = makeTempRepo();
  for (const c of ['ssh root@1.2.3.4 ls', 'cd x && scp a h:/b', 'sftp h', 'mosh h', 'bash -c "ssh h"']) {
    const r = run(d, c);
    assert.equal(r.code, 2, c);
    assert.match(r.stderr, /Bu projede sunucuya elle bağlanılmaz/);
  }
});
test('rsync yalnız uzak hedefte engellenir', () => {
  const d = makeTempRepo();
  assert.equal(run(d, 'rsync -a src/ dst/').code, 0);
  assert.equal(run(d, 'rsync -a C:\\a D:\\b').code, 0);
  assert.equal(run(d, 'rsync -a x h:/y').code, 2);
  assert.equal(run(d, 'rsync -a x user@h:y').code, 2);
  assert.equal(run(d, 'rsync -e ssh a b').code, 2);
  assert.equal(run(d, 'rsync --rsh=ssh a b').code, 2);
  assert.equal(run(d, 'rsync a rsync://h/m').code, 2);
});
test('SDLC dışı, başka araç, zararsız komutlar geçer', () => {
  assert.equal(run(makeTempRepo({ sdlc: false }), 'ssh h').code, 0);
  const d = makeTempRepo();
  assert.equal(run(d, 'git status').code, 0);
  assert.equal(run(d, 'echo "ssh h"').code, 0);
  assert.equal(run(d, 'git push origin cr/x').code, 0);
  assert.equal(run(d, 'ssh h', 'Read').code, 0);
});
test('geçersiz stdin geçer', () => {
  assert.equal(runHook(HOOK, 'x').code, 0);
});

test('sshpass, autossh, sarmalayıcılar ve boru/heredoc ile kabuk engellenir', () => {
  const d = makeTempRepo();
  for (const c of ['sshpass -p X ssh u@h ls', 'sshpass -p X rsync a b', 'autossh h', 'rsync -avze ssh a b', 'command ssh h',
    'xargs ssh', 'timeout 5 ssh h', 'doas ssh h', 'echo "ssh h" | bash', 'bash <<EOF\nssh h\nEOF', 'x=$(ssh h)']) {
    assert.equal(run(d, c).code, 2, c);
  }
  for (const c of ['echo hi | bash', 'bash script.sh', 'bash -c "echo ssh"']) assert.equal(run(d, c).code, 0, c);
});
