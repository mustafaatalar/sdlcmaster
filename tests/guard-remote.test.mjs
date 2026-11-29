import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { makeTempRepo, runHook } from './helpers.mjs';

const HOOK = path.resolve('hooks/guard-remote.mjs');
const run = (cwd, command, tool_name = 'Bash') => runHook(HOOK, { cwd, tool_name, tool_input: { command } });
const MSG = "Bu projede sunucuya elle bağlanılmaz. Deploy, durum, geri alma ve gizli değerler yalnız sdlc komutlarıyla yapılır (sdlc:deploy skill'i).";

test('SDLC projesinde ssh/scp/sftp/mosh engellenir', () => {
  const d = makeTempRepo();
  for (const c of ['ssh root@1.2.3.4 ls', 'cd x && scp a h:/b', 'sftp h', 'mosh h', 'bash -c "ssh h"']) {
    const r = run(d, c);
    assert.equal(r.code, 2, c);
    assert.equal(r.stderr.trim(), MSG, c);
  }
  assert.doesNotMatch(run(d, 'ssh h').stderr, /henüz kurulu değil/);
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

test('sdlc komutları (deploy, server add-key, server setup) SDLC projesinde geçer', () => {
  const d = makeTempRepo();
  for (const c of [
    'node /x/bin/sdlc.mjs deploy',
    'node /x/bin/sdlc.mjs server add-key ~/.ssh/id_ed25519.pub',
    'node /x/bin/sdlc.mjs server setup --host 1.2.3.4 --email a@b.c --key ~/.ssh/id_ed25519.pub',
  ]) {
    assert.equal(run(d, c).code, 0, c);
  }
});

test('sshpass, autossh, sarmalayıcılar ve boru/heredoc ile kabuk engellenir', () => {
  const d = makeTempRepo();
  for (const c of ['sshpass -p X ssh u@h ls', 'sshpass -p X rsync a b', 'autossh h', 'rsync -avze ssh a b', 'command ssh h',
    'xargs ssh', 'timeout 5 ssh h', 'doas ssh h', 'echo "ssh h" | bash', 'bash <<EOF\nssh h\nEOF', 'x=$(ssh h)']) {
    assert.equal(run(d, c).code, 2, c);
  }
  for (const c of ['echo hi | bash', 'bash script.sh', 'bash -c "echo ssh"']) assert.equal(run(d, c).code, 0, c);
});

test('here-string ile kabuğa verilen uzak komut engellenir', () => {
  const d = makeTempRepo();
  for (const c of ['bash <<< "ssh h"', "sh <<< 'scp a h:/b'"]) assert.equal(run(d, c).code, 2, c);
  assert.equal(run(d, 'bash <<< "echo hi"').code, 0);
});

test('docker/podman uzak hosta (-H, DOCKER_HOST, context) bağlanamaz', () => {
  const d = makeTempRepo();
  for (const c of ['docker -H ssh://u@h ps', 'docker --host tcp://h:2375 ps', 'docker --host=ssh://h ps', 'docker -Hssh://h ps',
    'docker-compose -H ssh://h up -d', 'podman --url ssh://h ps', 'DOCKER_HOST=ssh://h docker ps', 'env DOCKER_HOST=tcp://h:2375 docker compose up',
    'export DOCKER_HOST=ssh://h; docker ps', 'docker context create prod --docker host=ssh://h', 'docker context use prod',
    'docker --context prod ps', 'DOCKER_CONTEXT=prod docker ps']) {
    const r = run(d, c);
    assert.equal(r.code, 2, c);
    assert.match(r.stderr, /Bu projede sunucuya elle bağlanılmaz/);
  }
  for (const c of ['docker ps', 'docker compose up -d', 'docker -H unix:///var/run/docker.sock ps', 'docker context ls',
    'DOCKER_BUILDKIT=1 docker build .', 'podman run --rm x', 'docker run -c 2 img', 'docker --context default ps']) {
    assert.equal(run(d, c).code, 0, c);
  }
});
