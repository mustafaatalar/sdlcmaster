import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGitOps } from '../lib/commands.mjs';

test('add && commit -> commit, all false', () => {
  assert.deepEqual(parseGitOps('git add -A && git commit -m "x"'), [{ op: 'commit', all: false }]);
});
test('-C ile -am all true', () => {
  assert.deepEqual(parseGitOps('git -C . commit -am x'), [{ op: 'commit', all: true }]);
});
test('cd a; git push', () => {
  assert.deepEqual(parseGitOps('cd a; git push origin cr/001-a'), [{ op: 'push', all: false }]);
});
test('tırnak içi git commit op üretmez', () => {
  assert.deepEqual(parseGitOps('echo "git commit"'), []);
  assert.deepEqual(parseGitOps("echo 'git push'"), []);
});
test('git log boş', () => {
  assert.deepEqual(parseGitOps('git log'), []);
});
test('tırnak içi ; bölmez', () => {
  assert.deepEqual(parseGitOps('git commit -m "a; git push"'), [{ op: 'commit', all: false }]);
  assert.deepEqual(parseGitOps('git commit -m "a \\" ; git push"'), [{ op: 'commit', all: false }]);
});
test('-c k=v seçeneği atlanır', () => {
  assert.deepEqual(parseGitOps('git -c user.name=x commit -m y'), [{ op: 'commit', all: false }]);
});
test('ortam atamaları, sudo, env, tam yol', () => {
  assert.deepEqual(parseGitOps('FOO=1 BAR=2 git push'), [{ op: 'push', all: false }]);
  assert.deepEqual(parseGitOps('sudo git merge x'), [{ op: 'merge', all: false }]);
  assert.deepEqual(parseGitOps('env git push'), [{ op: 'push', all: false }]);
  assert.deepEqual(parseGitOps('/usr/bin/git commit -m x'), [{ op: 'commit', all: false }]);
  assert.deepEqual(parseGitOps('git.exe commit -m x'), [{ op: 'commit', all: false }]);
  assert.deepEqual(parseGitOps('C:\\Git\\git commit -m x'), [{ op: 'commit', all: false }]);
});
test('genel seçenekler atlanır', () => {
  assert.deepEqual(parseGitOps('git --no-pager --git-dir=.g --work-tree . -p push'), [{ op: 'push', all: false }]);
  assert.deepEqual(parseGitOps('git --git-dir .g --work-tree=. merge x'), [{ op: 'merge', all: false }]);
});
test('all bayrakları', () => {
  assert.equal(parseGitOps('git commit -a -m x')[0].all, true);
  assert.equal(parseGitOps('git commit --all -m x')[0].all, true);
  assert.equal(parseGitOps('git commit -sam x')[0].all, true);
  assert.equal(parseGitOps('git commit --amend -m x')[0].all, false);
  assert.equal(parseGitOps('git commit -m "a"')[0].all, false);
});
test('birden çok işlem ve ayraçlar', () => {
  assert.deepEqual(parseGitOps('git commit -m x || git push | cat\ngit merge y & echo'), [
    { op: 'commit', all: false }, { op: 'push', all: false }, { op: 'merge', all: false },
  ]);
});
test('merge --abort merge sayılır; diğer alt komutlar değil', () => {
  assert.deepEqual(parseGitOps('git merge --abort'), [{ op: 'merge', all: false }]);
  assert.deepEqual(parseGitOps('git status && git diff'), []);
  assert.deepEqual(parseGitOps(''), []);
});
