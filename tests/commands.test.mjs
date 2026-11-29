import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGitOps } from '../lib/commands.mjs';

const ops = (c) => parseGitOps(c).map(({ op, all }) => ({ op, all }));

test('add && commit -> commit, all false', () => {
  assert.deepEqual(ops('git add -A && git commit -m "x"'), [{ op: 'commit', all: false }]);
});
test('-C ile -am all true', () => {
  assert.deepEqual(ops('git -C . commit -am x'), [{ op: 'commit', all: true }]);
});
test('cd a; git push', () => {
  assert.deepEqual(ops('cd a; git push origin cr/001-a'), [{ op: 'push', all: false }]);
});
test('tırnak içi git commit op üretmez', () => {
  assert.deepEqual(ops('echo "git commit"'), []);
  assert.deepEqual(ops("echo 'git push'"), []);
});
test('git log boş', () => {
  assert.deepEqual(ops('git log'), []);
});
test('tırnak içi ; bölmez', () => {
  assert.deepEqual(ops('git commit -m "a; git push"'), [{ op: 'commit', all: false }]);
  assert.deepEqual(ops('git commit -m "a \\" ; git push"'), [{ op: 'commit', all: false }]);
});
test('-c k=v seçeneği atlanır', () => {
  assert.deepEqual(ops('git -c user.name=x commit -m y'), [{ op: 'commit', all: false }]);
});
test('ortam atamaları, sudo, env, tam yol', () => {
  assert.deepEqual(ops('FOO=1 BAR=2 git push'), [{ op: 'push', all: false }]);
  assert.deepEqual(ops('sudo git merge x'), [{ op: 'merge', all: false }]);
  assert.deepEqual(ops('env git push'), [{ op: 'push', all: false }]);
  assert.deepEqual(ops('/usr/bin/git commit -m x'), [{ op: 'commit', all: false }]);
  assert.deepEqual(ops('git.exe commit -m x'), [{ op: 'commit', all: false }]);
  assert.deepEqual(ops('C:\\Git\\git commit -m x'), [{ op: 'commit', all: false }]);
});
test('genel seçenekler atlanır', () => {
  assert.deepEqual(ops('git --no-pager --git-dir=.g --work-tree . -p push'), [{ op: 'push', all: false }]);
  assert.deepEqual(ops('git --git-dir .g --work-tree=. merge x'), [{ op: 'merge', all: false }]);
});
test('all bayrakları', () => {
  assert.equal(ops('git commit -a -m x')[0].all, true);
  assert.equal(ops('git commit --all -m x')[0].all, true);
  assert.equal(ops('git commit -sam x')[0].all, true);
  assert.equal(ops('git commit --amend -m x')[0].all, false);
  assert.equal(ops('git commit -m "a"')[0].all, false);
});
test('birden çok işlem ve ayraçlar', () => {
  assert.deepEqual(ops('git commit -m x || git push | cat\ngit merge y & echo'), [
    { op: 'commit', all: false }, { op: 'push', all: false }, { op: 'merge', all: false },
  ]);
});
test('merge --abort/--quit işlem değil; diğer alt komutlar da değil', () => {
  assert.deepEqual(ops('git merge --abort'), []);
  assert.deepEqual(ops('git merge --quit'), []);
  assert.deepEqual(ops('git status && git diff'), []);
  assert.deepEqual(ops(''), []);
});

const C = { op: 'commit', all: false };
const P = { op: 'push', all: false };

test('alt kabuk, süslü parantez, !, if/for/while', () => {
  assert.deepEqual(ops('(git commit -m x)'), [C]);
  assert.deepEqual(ops('{ git commit -m x; }'), [C]);
  assert.deepEqual(ops('! git commit -m x'), [C]);
  assert.deepEqual(ops('if true; then git commit -m x; fi'), [C]);
  assert.deepEqual(ops('for i in 1 2; do git push; done'), [P]);
  assert.deepEqual(ops('while true; do git push; done'), [P]);
});

test('sarmalayıcılar', () => {
  for (const w of ['time', 'nohup', 'exec', 'nice', 'watch', 'xargs', 'sudo -u me', 'env -i', 'command -p', 'nice -n 5', 'env -u X A=1', 'sudo -g grp -E']) {
    assert.deepEqual(ops(`${w} git commit -m x`), [C], w);
  }
});

test('bash -c, sh -c, zsh -c, eval', () => {
  assert.deepEqual(ops('bash -c "git commit -m x"'), [C]);
  assert.deepEqual(ops("sh -c 'git push'"), [P]);
  assert.deepEqual(ops('zsh -lc "cd a && git push"'), [P]);
  assert.deepEqual(ops('/bin/bash -c "git commit -m x"'), [C]);
  assert.deepEqual(ops('eval "git commit -m x"'), [C]);
  assert.deepEqual(ops('eval git push'), [P]);
});

test('git genel seçenekleri: bitişik ve bilinmeyen', () => {
  assert.deepEqual(ops('git -C. commit -m x'), [C]);
  assert.deepEqual(ops('git -cfoo=bar commit -m x'), [C]);
  assert.deepEqual(ops('git -P commit -m x'), [C]);
  for (const o of ['--no-optional-locks', '--literal-pathspecs', '--exec-path=/x', '--namespace=n', '--config-env=a=B', '--namespace n', '--exec-path /x']) {
    assert.deepEqual(ops(`git ${o} commit -m x`), [C], o);
  }
});

test('$( ), ters tırnak ve çift tırnak içi komut ikamesi', () => {
  assert.deepEqual(ops('echo $(git commit -m x)'), [C]);
  assert.deepEqual(ops('echo "$(git push)"'), [P]);
  assert.deepEqual(ops('echo `git push`'), [P]);
  assert.deepEqual(ops("echo '$(git push)'"), []);
});

test('heredoc: standart commit biçimi ve gövde atlama', () => {
  assert.deepEqual(ops('git commit -m "$(cat <<\'EOF\'\nfix "x\nEOF\n)" && git push'), [C, P]);
  assert.deepEqual(ops('cat <<EOF\ngit push\nEOF'), []);
  assert.deepEqual(ops('cat <<-EOF\n\tgit push\n\tEOF\ngit commit -m x'), [C]);
});

test('cherry-pick, revert, am commit sayılır; pull değil', () => {
  assert.deepEqual(ops('git cherry-pick abc'), [C]);
  assert.deepEqual(ops('git revert HEAD'), [C]);
  assert.deepEqual(ops('git am x.patch'), [C]);
  assert.deepEqual(ops('git pull'), []);
  assert.deepEqual(ops('git cherry-pick --abort'), []);
});

test('dirs: cd ve -C sırayla birikir', () => {
  assert.deepEqual(parseGitOps('cd a && git commit -m x')[0].dirs, ['a']);
  assert.deepEqual(parseGitOps('cd a; cd b; git -C c commit -m x')[0].dirs, ['a', 'b', 'c']);
  assert.deepEqual(parseGitOps('git -C /x -C y commit')[0].dirs, ['/x', 'y']);
  assert.deepEqual(parseGitOps('cd a && cd - && git push')[0].dirs, ['a']);
  assert.deepEqual(parseGitOps('cd $X && git push')[0].dirs, []);
  assert.deepEqual(parseGitOps('(cd a && ls); git push')[0].dirs, []);
  assert.deepEqual(parseGitOps('git push')[0].dirs, []);
});

test('boru hattı / arka plan içindeki cd sonrakilere taşınmaz', () => {
  assert.deepEqual(parseGitOps('cd x | true; git commit')[0].dirs, []);
  assert.deepEqual(parseGitOps('true | cd x; git commit')[0].dirs, []);
  assert.deepEqual(parseGitOps('cd x & git commit')[0].dirs, []);
  assert.deepEqual(parseGitOps('cd x && git commit')[0].dirs, ['x']);
  assert.deepEqual(parseGitOps('cd x || git commit')[0].dirs, ['x']);
});

test('timeout, stdbuf, builtin, exec -a, env -S', () => {
  assert.deepEqual(ops('timeout 5 git commit -m x'), [C]);
  assert.deepEqual(ops('timeout -s KILL 5 git push'), [P]);
  assert.deepEqual(ops('stdbuf -oL git push'), [P]);
  assert.deepEqual(ops('builtin exec git push'), [P]);
  assert.deepEqual(ops('exec -a foo git push'), [P]);
  assert.deepEqual(ops('env -S "git commit -m x"'), [C]);
});

test('satır devamı belirteçleri birleştirir', () => {
  assert.deepEqual(ops('git \\\n commit -m x'), [C]);
  assert.deepEqual(ops('git comm\\\nit -m x'), [C]);
  assert.deepEqual(ops("echo 'a\\\ngit push'"), []);
});

test('yönlendirme sonrası & arka plandır; >& yönlendirmedir', () => {
  assert.deepEqual(parseGitOps('cd x 2>&1 & git push')[0].dirs, []);
  assert.deepEqual(parseGitOps('cd x >/dev/null 2>&1& git push')[0].dirs, []);
  assert.deepEqual(parseGitOps('cd x &>/dev/null & git push')[0].dirs, []);
  assert.deepEqual(parseGitOps('cd x 2>&1; git push')[0].dirs, ['x']);
  assert.deepEqual(parseGitOps('cd x >&2 && git push')[0].dirs, ['x']);
});

test('env -S bitişik / uzun biçim, timeout uzun seçenekleri', () => {
  assert.deepEqual(ops("env -S'git commit -am x'"), [{ op: 'commit', all: true }]);
  assert.deepEqual(ops("env --split-string='git push'"), [P]);
  assert.deepEqual(ops('env --split-string "git push"'), [P]);
  assert.deepEqual(ops('timeout --kill-after 1 5 git push'), [P]);
  assert.deepEqual(ops('timeout --kill-after=1 --signal TERM 5 git push'), [P]);
});

test('boru hattındaki süslü grupta cd taşınmaz', () => {
  assert.deepEqual(parseGitOps('{ cd x; } | true; git push')[0].dirs, []);
  assert.deepEqual(parseGitOps('true | { cd x; }; git push')[0].dirs, []);
  assert.deepEqual(parseGitOps('{ cd x; }; git push')[0].dirs, ['x']);
  assert.deepEqual(parseGitOps('{ cd x; } && git push')[0].dirs, ['x']);
});

const sw = (c) => parseGitOps(c).filter((o) => o.op === 'switch').map(({ target, create }) => ({ target, create }));

test('checkout/switch: hedef branch kaydedilir', () => {
  assert.deepEqual(sw('git checkout main'), [{ target: 'main', create: false }]);
  assert.deepEqual(sw('git switch main'), [{ target: 'main', create: false }]);
  assert.deepEqual(sw('git checkout -q -f cr/001-a'), [{ target: 'cr/001-a', create: false }]);
  assert.deepEqual(sw('git checkout -b cr/002-x main'), [{ target: 'cr/002-x', create: true }]);
  assert.deepEqual(sw('git checkout -B yeni'), [{ target: 'yeni', create: true }]);
  assert.deepEqual(sw('git switch -c yeni'), [{ target: 'yeni', create: true }]);
  assert.deepEqual(sw('git switch -C yeni origin/main'), [{ target: 'yeni', create: true }]);
  assert.deepEqual(sw('git checkout --track origin/cr/003-y'), [{ target: 'cr/003-y', create: true }]);
  assert.deepEqual(sw('git checkout -'), [{ target: null, create: false }]);
  assert.deepEqual(sw('git switch --detach HEAD~1'), [{ target: null, create: false }]);
  assert.deepEqual(sw('git checkout $B'), [{ target: null, create: false }]);
  assert.deepEqual(parseGitOps('git -C x checkout main')[0].dirs, ['x']);
});

test('checkout: dosya geri yükleme branch değişimi değildir', () => {
  assert.deepEqual(sw('git checkout -- a.js'), []);
  assert.deepEqual(sw('git checkout main -- a.js'), []);
  assert.deepEqual(sw('git checkout main a.js'), []);
  assert.deepEqual(sw('git checkout -p'), []);
  assert.deepEqual(sw('git checkout'), []);
});

test('switch işlemi commit/merge sırasını korur', () => {
  assert.deepEqual(parseGitOps('git checkout main && git commit -m x').map((o) => o.op), ['switch', 'commit']);
  assert.deepEqual(parseGitOps('git switch main; git merge --no-ff cr/001-x').map((o) => o.op), ['switch', 'merge']);
});

test('push: main/master hedefli refspec işaretlenir', () => {
  const toMain = (c) => parseGitOps(c).find((o) => o.op === 'push').toMain;
  for (const c of ['git push origin HEAD:main', 'git push origin x:refs/heads/main', 'git push origin :main',
    'git push origin main', 'git push -u origin master', 'git push origin +cr/001-a:main', 'git push --delete origin main',
    'git push --all origin', 'git push --mirror', 'git push origin "$B"', 'git push --repo origin -f HEAD:main']) {
    assert.equal(toMain(c), true, c);
  }
  for (const c of ['git push', 'git push origin', 'git push -u origin cr/001-a', 'git push origin main:cr/001-a',
    'git push origin HEAD', 'git push -o ci.skip origin cr/001-a', 'git push origin mainline']) {
    assert.equal(toMain(c), false, c);
  }
});

import { parseCommandHeads } from '../lib/commands.mjs';
const heads = (c) => parseCommandHeads(c).map((h) => h.name);

test('parseCommandHeads: ssh, bash -c, tırnak, yol', () => {
  assert.deepEqual(parseCommandHeads('ssh a'), [{ name: 'ssh', args: ['a'], assigns: [] }]);
  assert.ok(heads('bash -c "scp x h:/y"').includes('scp'));
  assert.deepEqual(heads('echo "ssh"'), ['echo']);
  assert.deepEqual(heads('/usr/bin/ssh h'), ['ssh']);
  assert.deepEqual(heads('C:\\Windows\\ssh.exe h'), ['ssh']);
  assert.ok(heads('sudo env X=1 ssh h').includes('ssh'));
  assert.ok(heads('echo $(ssh h)').includes('ssh'));
  assert.ok(heads('x && (ssh h)').includes('ssh'));
});

test('parseCommandHeads: sahte baş komut üretmez, doas/coproc', () => {
  assert.deepEqual(heads('x=$(ssh h)'), ['ssh']);
  assert.ok(heads('doas ssh h').includes('ssh'));
  assert.ok(heads('coproc ssh h').includes('ssh'));
});

test('parseCommandHeads: baş komuttan önceki ortam atamaları assigns olarak döner', () => {
  assert.deepEqual(parseCommandHeads('DOCKER_HOST=ssh://h docker ps')[0].assigns, ['DOCKER_HOST=ssh://h']);
  assert.deepEqual(parseCommandHeads('sudo env A=1 "B=x y" docker ps').find((h) => h.name === 'docker').assigns, ['A=1', 'B=x y']);
});
