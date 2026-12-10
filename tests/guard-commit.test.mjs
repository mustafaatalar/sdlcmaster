import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeTempRepo, runHook, git } from './helpers.mjs';
import { bfEditNeedsApprovalMsg } from '../lib/bugfix.mjs';

const HOOK = path.resolve('hooks/guard-commit.mjs');

function bash(cwd, command) {
  return runHook(HOOK, { session_id: 's', cwd, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
}
function write(root, rel, content = 'x') {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}
function setTest(root, cmd) {
  const f = path.join(root, '.sdlc', 'config.json');
  const c = JSON.parse(fs.readFileSync(f, 'utf8'));
  c.testCommand = cmd;
  fs.writeFileSync(f, JSON.stringify(c));
  git(root, 'commit', '-q', '-m', 'cfg', '--', '.sdlc/config.json');
}
const FAIL = 'node -e "process.exit(1)"';

// cr/NNN-ad branch'i ve verilen durumda, commit edilmiş CR dokümanı olan SDLC deposu.
function crRepo(branch = 'cr/001-a', status = 'Onaylandı') {
  const root = makeTempRepo({ branch });
  const nnn = /^cr\/(\d{3})-/.exec(branch)[1];
  write(root, `docs/analysis/cr/CR-${nnn}-a.md`, `# CR-${nnn}\n\nDurum: ${status}\n`);
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'cr dokümanı');
  return root;
}

// bf/NNN-ad branch'i ve verilen kullanıcı onayı durumunda, commit edilmiş BF dokümanı olan SDLC deposu.
function bfRepo(branch = 'bf/012-a', { status = 'Geliştirmede', approval = 'Gerekmiyor', approver = null } = {}) {
  const root = makeTempRepo({ branch });
  const nnn = /^bf\/(\d{3})-/.exec(branch)[1];
  const lines = [`# BF-${nnn}`, '', `Durum: ${status}`, `Kullanıcı onayı: ${approval}`];
  if (approver !== null) lines.push(`Onaylayan: ${approver}`);
  write(root, `docs/analysis/bf/BF-${nnn}-a.md`, lines.join('\n') + '\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'bf dokümanı');
  return root;
}

test('SDLC olmayan repoda main commit -> 0', () => {
  const root = makeTempRepo({ sdlc: false });
  assert.equal(bash(root, 'git commit -m x').code, 0);
});

test('SDLC repoda main commit/merge -> 2, push -> 0', () => {
  const root = makeTempRepo();
  const r = bash(root, 'git commit -m x');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /main branch'ine doğrudan commit\/merge yapılamaz\. Değişiklikler cr\/, brd\/ veya bf\/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur\./);
  assert.equal(bash(root, 'git merge x').code, 2);
  assert.equal(bash(root, 'git push').code, 0);
});

test('sadece docs staged -> testler başarısız olsa da 0', () => {
  const root = crRepo('cr/001-a');
  setTest(root, 'exit 1');
  write(root, 'docs/a.md');
  git(root, 'add', '-A');
  assert.equal(bash(root, 'git commit -m x').code, 0);
});

test('kod staged + başarısız test -> 2; başarılı -> 0', () => {
  const root = crRepo('cr/001-a');
  write(root, 'src/a.js');
  git(root, 'add', '-A');
  setTest(root, FAIL);
  const r = bash(root, 'git commit -m x');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Testler başarısız, commit engellendi\./);
  setTest(root, 'node -e ""');
  assert.equal(bash(root, 'git commit -m x').code, 0);
});

test('-am ile değiştirilmiş kod + başarısız test -> 2', () => {
  const root = crRepo('cr/001-a');
  write(root, 'src/a.js');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'kod');
  setTest(root, FAIL);
  write(root, 'src/a.js', 'degisti');
  assert.equal(bash(root, 'git commit -am x').code, 2);
});

test('zincir: add -A && commit, izlenmeyen kod + başarısız test -> 2 (R6)', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'src/yeni.js');
  assert.equal(bash(root, 'git add -A && git commit -m x').code, 2);
});

test('sadece izlenmeyen docs + başarısız test -> 0', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'docs/yeni.md');
  assert.equal(bash(root, 'git add -A && git commit -m x').code, 0);
});

test('aday dosya yoksa -> 0', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  assert.equal(bash(root, 'git commit -m x').code, 0);
});

test('tırnak içi ; ile tek commit işlemi', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'docs/a.md');
  // push parse edilseydi unpushed (kod içeren) dosyalar yüzünden 2 olurdu
  assert.equal(bash(root, 'git commit -m "a; git push"').code, 0);
});

test('push: kod unpushed + başarısız test -> 2 ve push mesajı; docs -> 0', () => {
  const root = crRepo('cr/001-a');
  write(root, 'src/a.js');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'kod');
  setTest(root, FAIL);
  const r = bash(root, 'git push origin cr/001-a');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Testler başarısız, push engellendi\./);
  const root2 = crRepo('cr/002-b');
  write(root2, 'docs/a.md');
  git(root2, 'add', '-A');
  git(root2, 'commit', '-qm', 'doc');
  const cf = path.join(root2, '.sdlc', 'config.json'); // commit edilmeden başarısız teste çevir
  fs.writeFileSync(cf, fs.readFileSync(cf, 'utf8').replace('node -e \\"\\"', 'exit 1'));
  assert.equal(bash(root2, 'git push').code, 0);
});

test('stderr çıktının son 40 satırını içerir', () => {
  const root = crRepo('cr/001-a');
  setTest(root, `node -e "for(let i=1;i<=100;i++)console.log('satir'+i);process.exit(1)"`);
  write(root, 'src/a.js');
  const r = bash(root, 'git add -A && git commit -m x');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /satir100/);
  assert.match(r.stderr, /satir61\b/);
  assert.doesNotMatch(r.stderr, /satir60\b/);
});

test('bozuk config + commit -> 2', () => {
  const root = crRepo('cr/001-a');
  fs.writeFileSync(path.join(root, '.sdlc', 'config.json'), '{bozuk');
  const r = bash(root, 'git commit -m x');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /SDLC ayar dosyası okunamadı: /);
  assert.equal(bash(root, 'git status').code, 0);
});

test('Bash dışı araç ve geçersiz stdin -> 0', () => {
  const root = makeTempRepo();
  const r = runHook(HOOK, { cwd: root, tool_name: 'Write', tool_input: { command: 'git commit' } });
  assert.equal(r.code, 0);
  for (const input of ['', 'bozuk{', '[]', 'null']) {
    const p = spawnSync('node', [HOOK], { input, encoding: 'utf8' });
    assert.equal(p.status, 0);
  }
});

test('farklı cwd ile çalıştırılabilir', () => {
  const root = makeTempRepo({ sdlc: false });
  const p = spawnSync('node', [HOOK], { cwd: root, input: JSON.stringify({ cwd: root, tool_name: 'Bash', tool_input: { command: 'git commit -m x' } }), encoding: 'utf8' });
  assert.equal(p.status, 0);
});

test('iç içe SDLC dışı repo -> 0', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  const nested = path.join(root, 'vendor', 'lib');
  fs.mkdirSync(nested, { recursive: true });
  git(nested, 'init', '-b', 'main');
  write(nested, 'a.js');
  assert.equal(bash(nested, 'git add -A && git commit -m x').code, 0);
});

test('SDLC dışı cwd: cd <kök> && commit ve git -C <kök> commit -> 2', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'src/a.js');
  const other = makeTempRepo({ sdlc: false });
  assert.equal(bash(other, `cd ${root} && git add -A && git commit -m x`).code, 2);
  assert.equal(bash(other, `git -C ${root} commit -m x`).code, 2);
  assert.equal(bash(other, `(cd ${root}; git commit -m x)`).code, 2);
});

test('SDLC cwd ama komut başka repoya gidiyor -> 0', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'src/a.js');
  const other = makeTempRepo({ sdlc: false });
  write(other, 'a.js');
  assert.equal(bash(root, `cd ${other} && git add -A && git commit -m x`).code, 0);
  assert.equal(bash(root, `git -C ${other} commit -m x`).code, 0);
});

test('alt dizin cwd: izlenmeyen kod yine yakalanır; izlenmeyen docs -> 0', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'docs/x.md');
  write(root, 'src/a.js');
  assert.equal(bash(path.join(root, 'docs'), 'git add -A && git commit -m x').code, 2);
  fs.rmSync(path.join(root, 'src'), { recursive: true });
  assert.equal(bash(path.join(root, 'docs'), 'git add -A && git commit -m x').code, 0);
});

test('bash -c, cherry-pick ve main kuralı', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'src/a.js');
  assert.equal(bash(root, 'bash -c "git commit -am x"').code, 2);
  const m = makeTempRepo();
  assert.equal(bash(m, 'git cherry-pick abc').code, 2);
  assert.equal(bash(m, 'git merge --abort').code, 0);
});

test('var olmayan dizin: mkdir && cd ve başarısız cd -> 2', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'src/a.js');
  assert.equal(bash(root, 'mkdir -p newdir && cd newdir && git add -A && git commit -m x').code, 2);
  assert.equal(bash(root, 'cd nope; git commit -am x').code, 2);
  assert.equal(bash(root, 'git -C /yok/boyle/dizin commit -am x').code, 2);
});

test('cd boru hattında kalıcı değil -> 2', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'src/a.js');
  const other = makeTempRepo({ sdlc: false });
  assert.equal(bash(root, `cd ${other} | true; git commit -am x`).code, 2);
  assert.equal(bash(root, `git add -A && git \\\n commit -m x`).code, 2);
});

test('başarısız cd: var olmayan dizin SDLC dışı repo altında -> cwd projesi kapıda', () => {
  const root = crRepo('cr/001-a');
  setTest(root, FAIL);
  write(root, 'src/a.js');
  const other = makeTempRepo({ sdlc: false });
  assert.equal(bash(root, `cd ${other}/nope; git commit -am x`).code, 2);
  assert.equal(bash(root, `cd ${other}/nope || git commit -am x`).code, 2);
  assert.equal(bash(root, `cd ${other} && git commit -am x`).code, 0);
  assert.equal(bash(root, `{ cd ${other}; } | true; git commit -am x`).code, 2);
});

test('onay kapısı: Taslak CR\'de kod commit -> 2, docs -> 0; onaylıda -> 0', () => {
  const root = crRepo('cr/001-a', 'Taslak');
  write(root, 'src/a.js');
  const r = bash(root, 'git add -A && git commit -m x');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /CR-001 analizi henüz onaylanmadı\. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor\./);
  fs.rmSync(path.join(root, 'src'), { recursive: true });
  write(root, 'docs/not.md');
  assert.equal(bash(root, 'git add -A && git commit -m x').code, 0);
  const ok = crRepo('cr/002-b', 'Geliştirmede');
  write(ok, 'src/a.js');
  assert.equal(bash(ok, 'git add -A && git commit -m x').code, 0);
});

test('onay kapısı: CR dışı branch veya dokümansız CR branch\'inde kod commit -> 2', () => {
  const root = makeTempRepo({ branch: 'ozellik/x' });
  write(root, 'src/a.js');
  const r = bash(root, 'git add -A && git commit -m x');
  assert.equal(r.code, 2);
  assert.match(r.stderr, /Kod değişikliği için önce bir CR, hata düzeltmesi için BF \(yeni projede BRD\) açılmalı \(sdlc new-cr \/ sdlc new-bf \/ sdlc new-brd\)\./);
  write(root, 'docs/a.md');
  fs.rmSync(path.join(root, 'src'), { recursive: true });
  assert.equal(bash(root, 'git add -A && git commit -m x').code, 0);
  const nodoc = makeTempRepo({ branch: 'cr/003-c' });
  write(nodoc, 'src/a.js');
  assert.match(bash(nodoc, 'git commit -am x').stderr, /CR-003 analizi henüz onaylanmadı/);
});

const PUSH_MAIN = /main'e doğrudan push yapılamaz; birleştirme 'sdlc merge' ile yapılır\./;
const MAIN = /main branch'ine doğrudan commit\/merge yapılamaz/;

test('zincirde main\'e geçip commit/merge -> 2', () => {
  const root = crRepo('cr/001-a');
  write(root, 'src/a.js');
  assert.match(bash(root, 'git checkout main && git add -A && git commit -m x').stderr, MAIN);
  assert.match(bash(root, 'git switch main; git merge --no-ff cr/001-a').stderr, MAIN);
  assert.match(bash(root, 'git checkout - && git commit -am x').stderr, MAIN);
  assert.match(bash(root, 'git checkout HEAD~1 && git merge x').stderr, MAIN);
  assert.equal(bash(root, 'git checkout main && git checkout cr/001-a && git add -A && git commit -m x').code, 0);
  assert.equal(bash(root, 'git checkout -- src/a.js && git add -A && git commit -m x').code, 0);
  assert.equal(bash(root, 'git checkout main').code, 0);
});

test('zincirde başka CR branch\'ine geçiş: o branch\'in dokümanı okunur', () => {
  const root = crRepo('cr/001-a');
  git(root, 'checkout', '-q', '-b', 'cr/002-b', 'main');
  write(root, 'docs/analysis/cr/CR-002-b.md', '# CR-002\n\nDurum: Taslak\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'taslak');
  git(root, 'checkout', '-q', 'cr/001-a');
  write(root, 'src/a.js');
  assert.match(bash(root, 'git checkout cr/002-b && git add -A && git commit -m x').stderr, /CR-002 analizi henüz onaylanmadı/);
  assert.match(bash(root, 'git checkout -b ozellik/y && git add -A && git commit -m x').stderr, /önce bir CR, hata düzeltmesi için BF \(yeni projede BRD\) açılmalı/);
});

test('main hedefli push -> 2; düz push ve CR push -> 0', () => {
  const root = crRepo('cr/001-a');
  for (const c of ['git push origin HEAD:main', 'git push origin x:refs/heads/main', 'git push origin :main', 'git push origin main']) {
    const r = bash(root, c);
    assert.equal(r.code, 2, c);
    assert.match(r.stderr, PUSH_MAIN);
  }
  assert.equal(bash(root, 'git push -u origin cr/001-a').code, 0);
  assert.equal(bash(root, 'git push').code, 0);
  const plain = makeTempRepo({ sdlc: false });
  assert.equal(bash(plain, 'git push origin HEAD:main').code, 0);
});

test('onay kapısı: bekliyor BF\'te kod commit -> 2, docs -> 0; gerekmedi -> 0', () => {
  const root = bfRepo('bf/012-a', { approval: 'Gerekiyor' });
  write(root, 'src/a.js');
  const r = bash(root, 'git add -A && git commit -m x');
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${bfEditNeedsApprovalMsg('012')}\n`);
  fs.rmSync(path.join(root, 'src'), { recursive: true });
  write(root, 'docs/not.md');
  assert.equal(bash(root, 'git add -A && git commit -m x').code, 0);

  const ok = bfRepo('bf/012-b', { approval: 'Gerekmiyor' });
  write(ok, 'src/a.js');
  assert.equal(bash(ok, 'git add -A && git commit -m x').code, 0);
});

test('onay kapısı: tanınmayan Kullanıcı onayı değeri commit -> 2', () => {
  const root = bfRepo('bf/012-a', { approval: 'Gerekiyor (ekran değişiyor)' });
  write(root, 'src/a.js');
  const r = bash(root, 'git add -A && git commit -m x');
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${bfEditNeedsApprovalMsg('012')}\n`);
});

test('zincirde BF dalına geçip commit: ref\'teki doküman okunur', () => {
  const blocked = makeTempRepo();
  git(blocked, 'checkout', '-q', '-b', 'bf/012-a');
  write(blocked, 'docs/analysis/bf/BF-012-a.md', '# BF-012\n\nDurum: Geliştirmede\nKullanıcı onayı: Gerekiyor\n');
  git(blocked, 'add', '-A');
  git(blocked, 'commit', '-qm', 'bekliyor');
  git(blocked, 'checkout', '-q', 'main');
  write(blocked, 'src/a.js');
  const r = bash(blocked, 'git checkout bf/012-a && git add -A && git commit -m x');
  assert.equal(r.code, 2);
  assert.equal(r.stderr, `${bfEditNeedsApprovalMsg('012')}\n`);

  const free = makeTempRepo();
  git(free, 'checkout', '-q', '-b', 'bf/012-a');
  write(free, 'docs/analysis/bf/BF-012-a.md', '# BF-012\n\nDurum: Geliştirmede\nKullanıcı onayı: Gerekmiyor\n');
  git(free, 'add', '-A');
  git(free, 'commit', '-qm', 'gerekmedi');
  git(free, 'checkout', '-q', 'main');
  write(free, 'src/a.js');
  assert.equal(bash(free, 'git checkout bf/012-a && git add -A && git commit -m x').code, 0);
});
