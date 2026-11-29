import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeTempRepo, git } from './helpers.mjs';
import {
  gitRun, gitSpawn, currentBranch, stagedFiles, trackedModifiedFiles, untrackedFiles, unpushedFiles, branchNames, userName, isDocsPath,
} from '../lib/git.mjs';

function write(root, rel, content = 'x') {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

test('currentBranch branch adını döner, detached ve repo dışında null', () => {
  const root = makeTempRepo();
  assert.equal(currentBranch(root), 'main');
  git(root, 'checkout', '-b', 'cr/001-a');
  assert.equal(currentBranch(root), 'cr/001-a');
  git(root, 'checkout', '--detach');
  assert.equal(currentBranch(root), null);
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-git-')));
  assert.equal(currentBranch(outside), null);
  assert.deepEqual(stagedFiles(outside), []);
  assert.deepEqual(unpushedFiles(outside), []);
  assert.deepEqual(branchNames(outside), []);
});

test('stagedFiles ve trackedModifiedFiles doğru listeler', () => {
  const root = makeTempRepo();
  write(root, 'a.txt', '1');
  write(root, 'src/b.txt', '1');
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'ekle');
  write(root, 'a.txt', '2');
  write(root, 'src/b.txt', '2');
  git(root, 'add', 'src/b.txt');
  assert.deepEqual(stagedFiles(root), ['src/b.txt']);
  assert.deepEqual(trackedModifiedFiles(root), ['a.txt']);
});

test('branchNames yerel ve uzak branchleri öneksiz verir', () => {
  const root = makeTempRepo();
  git(root, 'branch', 'cr/002-y');
  git(root, 'update-ref', 'refs/remotes/origin/cr/007-x', 'HEAD');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const names = branchNames(root);
  assert.ok(names.includes('cr/007-x'));
  assert.ok(names.includes('cr/002-y'));
  assert.equal(names.filter((n) => n === 'main').length, 1);
  assert.ok(!names.some((n) => n.startsWith('origin/') || n === 'HEAD'));
});

test('unpushedFiles main ile ayrışan dosyaları verir', () => {
  const root = makeTempRepo();
  git(root, 'checkout', '-b', 'cr/003-z');
  write(root, 'docs/new.md');
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'yeni');
  assert.deepEqual(unpushedFiles(root), ['docs/new.md']);
});

test('unpushedFiles upstream varsa @{u} sonrasını verir (main değil)', () => {
  const root = makeTempRepo();
  git(root, 'checkout', '-b', 'cr/004-u');
  write(root, 'pushed.txt');
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'itildi');
  git(root, 'update-ref', 'refs/remotes/origin/cr/004-u', 'HEAD');
  git(root, 'remote', 'add', 'origin', root);
  git(root, 'config', 'branch.cr/004-u.remote', 'origin');
  git(root, 'config', 'branch.cr/004-u.merge', 'refs/heads/cr/004-u');
  write(root, 'one.txt');
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'bir');
  assert.deepEqual(unpushedFiles(root), ['one.txt']);
});

test('Türkçe karakterli yollar düz UTF-8 döner', () => {
  const root = makeTempRepo();
  git(root, 'checkout', '-b', 'cr/005-t');
  write(root, 'docs/özet.md');
  git(root, 'add', '.');
  assert.deepEqual(stagedFiles(root), ['docs/özet.md']);
  assert.equal(isDocsPath(stagedFiles(root)[0]), true);
  git(root, 'commit', '-m', 'özet');
  assert.deepEqual(unpushedFiles(root), ['docs/özet.md']);
  write(root, 'docs/özet.md', 'y');
  assert.deepEqual(trackedModifiedFiles(root), ['docs/özet.md']);
});

test('unpushedFiles main ve upstream yoksa tüm HEAD dosyaları', () => {
  const root = makeTempRepo({ branch: 'trunk' });
  git(root, 'branch', '-D', 'main');
  const all = unpushedFiles(root);
  assert.ok(all.length > 0);
  assert.deepEqual(all, git(root, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter(Boolean));
});

test('userName ayarlı adı döner', () => {
  const root = makeTempRepo();
  assert.equal(userName(root), 'Test Kullanici');
});

test('isDocsPath', () => {
  assert.equal(isDocsPath('docs\\analysis\\a.md'), true);
  assert.equal(isDocsPath('./docs/a.md'), true);
  assert.equal(isDocsPath('docs/a.md'), true);
  assert.equal(isDocsPath('src/docs/a.md'), false);
  assert.equal(isDocsPath('docsx/a.md'), false);
});

test('gitRun: ok/out/err döner, Türkçe yollar düz UTF-8', () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, 'çğ.txt'), 'x');
  git(dir, 'add', '-A');
  const good = gitRun(dir, ['diff', '--cached', '--name-only']);
  assert.equal(good.ok, true);
  assert.equal(good.out, 'çğ.txt');
  const bad = gitRun(dir, ['checkout', 'yok-boyle-dal']);
  assert.equal(bad.ok, false);
  assert.ok(bad.err.length > 0);
});

test('untrackedFiles izlenmeyen ama ignore edilmeyen dosyaları listeler', () => {
  const root = makeTempRepo();
  write(root, 'yeni/kod.js', 'x');
  write(root, '.gitignore', 'ignored.txt\n');
  write(root, 'ignored.txt', 'x');
  const files = untrackedFiles(root);
  assert.ok(files.includes('yeni/kod.js'));
  assert.ok(!files.includes('ignored.txt'));
  assert.deepEqual(untrackedFiles(os.tmpdir()), []);
  // alt dizinden çağrıldığında da repo genelindeki dosyalar görünür
  write(root, 'docs/x.md', 'x');
  const sub = untrackedFiles(path.join(root, 'docs'));
  assert.ok(sub.includes('yeni/kod.js'));
  assert.ok(sub.includes('docs/x.md'));
});

test('gitSpawn: archive CRLF dönüşümünü kapatır (core.autocrlf=false, core.eol=lf)', { skip: process.platform === 'win32' }, async () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-gitfake-'));
  const log = path.join(bin, 'args.txt');
  const fake = path.join(bin, 'git');
  fs.writeFileSync(fake, `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(log)}, process.argv.slice(2).join('\\n'));\n`);
  fs.chmodSync(fake, 0o755);
  const oldPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${oldPath}`;
  try {
    const child = gitSpawn(os.tmpdir(), ['archive', '--format=tar', 'HEAD']);
    await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
  } finally {
    process.env.PATH = oldPath;
  }
  const args = fs.readFileSync(log, 'utf8').split('\n');
  assert.deepEqual(args.slice(0, 6), ['-c', 'core.quotepath=false', '-c', 'core.autocrlf=false', '-c', 'core.eol=lf']);
  assert.deepEqual(args.slice(6), ['archive', '--format=tar', 'HEAD']);
});
