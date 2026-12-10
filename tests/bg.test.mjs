import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BgError,
  DEFAULT_FAIL_ON,
  formatDuration,
  parseBgArgs,
  parseDuration,
  resolveProgram,
  runBg,
  winCmdLine,
} from '../lib/bg.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(root, 'bin', 'sdlc.mjs');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-bg-test-'));
}

function write(dir, name, content) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

function cli(args, timeout = 20000) {
  const started = Date.now();
  const r = spawnSync(process.execPath, [CLI, 'bg', ...args], { encoding: 'utf8', timeout });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, error: r.error, elapsed: Date.now() - started };
}

function parse(r) {
  return JSON.parse(r.stdout);
}

async function waitDead(pid, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return false;
}

// PID gibi kısa bir içerik dosyaya yazılana kadar bekler (boş okuma yarışına karşı).
async function waitForText(file, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const text = fs.readFileSync(file, 'utf8');
      if (text.trim() !== '') return text;
    } catch {
      // Dosya henüz yazılmadı.
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`dosya zamanında oluşmadı: ${file}`);
}

function spawnCli(args) {
  return spawn(process.execPath, [CLI, 'bg', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
}

function waitExit(child, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`süreç ${timeoutMs} ms içinde bitmedi`)), timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

function killQuiet(pid) {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Süreç zaten ölmüş olabilir.
  }
}

test('parseDuration: 90s, 20m, 12h milisaniyeye çevrilir', () => {
  assert.equal(parseDuration('90s'), 90000);
  assert.equal(parseDuration('20m'), 1200000);
  assert.equal(parseDuration('12h'), 43200000);
});

test('parseDuration: geçersiz veya aralık dışı sürelerde null', () => {
  for (const text of ['13h', '0s', '5', 'x', '', '1.5h', 's']) {
    assert.equal(parseDuration(text), null, text);
  }
});

test('formatDuration: süreyi s/m/h biçiminde yazar', () => {
  assert.equal(formatDuration(90000), '90s');
  assert.equal(formatDuration(1200000), '20m');
  assert.equal(formatDuration(43200000), '12h');
  assert.equal(formatDuration(2000), '2s');
});

test('parseBgArgs: -- sonrası program, tekrarlanan seçenekler', () => {
  const o = parseBgArgs([
    '--timeout', '20m',
    '--input', '/a.md',
    '--input', '/b.md',
    '--fail-on', 'BOZUK',
    '--fail-on', 'HATA',
    '--no-default-fail-on',
    '--cwd', '/x',
    '--log', '/l.log',
    '--', 'node', '-e', 'x',
  ]);
  assert.equal(o.timeout, 1200000);
  assert.deepEqual(o.inputs, ['/a.md', '/b.md']);
  assert.equal(o.failOn.length, 2);
  assert.equal(o.failOn[0].test('BOZUK'), true);
  assert.equal(o.failOn[1].test('HATA'), true);
  assert.equal(o.defaultFailOn, false);
  assert.equal(o.cwd, '/x');
  assert.equal(o.log, '/l.log');
  assert.equal(o.program, 'node');
  assert.deepEqual(o.args, ['-e', 'x']);
});

test('parseBgArgs: -- sonrası -- ile başlayan argümanlar seçenek sayılmaz', () => {
  const o = parseBgArgs(['--timeout', '1m', '--', 'node', '--version']);
  assert.equal(o.program, 'node');
  assert.deepEqual(o.args, ['--version']);
});

test('parseBgArgs: kural dışı girdi BgError fırlatır', () => {
  assert.throws(() => parseBgArgs(['--timeout', '1m']), BgError);
  assert.throws(() => parseBgArgs(['--timeout', '1m', '--bilinmeyen', 'x', '--', 'node']), BgError);
  assert.throws(() => parseBgArgs(['--timeout', '1m', '--fail-on', '(', '--', 'node']), BgError);
});

test('DEFAULT_FAIL_ON: kabuk/araç hata satırlarını yakalar, normal satırı yakalamaz', () => {
  assert.equal(DEFAULT_FAIL_ON.test('cat: c3-task1.md: No such file or directory'), true);
  assert.equal(DEFAULT_FAIL_ON.test('sh: line 1: foo: command not found'), true);
  assert.equal(DEFAULT_FAIL_ON.test('bash: ./x: Permission denied'), true);
  assert.equal(DEFAULT_FAIL_ON.test('merhaba'), false);
  assert.equal(DEFAULT_FAIL_ON.test('test: No such file or directory bulundu'), false);
});

test('runBg: ön denetim hatasını reddeder', async () => {
  await assert.rejects(
    runBg({ timeout: 0, inputs: [], failOn: [], defaultFailOn: true, cwd: null, log: null, program: 'node', args: [] }),
    BgError,
  );
});

test('resolveProgram: PATH\'te bulur, bulunamazsa null', () => {
  const found = resolveProgram('node');
  assert.notEqual(found, null);
  assert.equal(
    found.file.toLowerCase() === 'cmd.exe' || path.basename(found.file).toLowerCase().startsWith('node'),
    true,
  );
  assert.deepEqual(found.args, []);
  assert.equal(resolveProgram('yok-boyle-bir-program-xyz'), null);
});

test('resolveProgram: eğik çizgi içeren adı yol olarak denetler', () => {
  assert.deepEqual(resolveProgram(process.execPath), { file: process.execPath, args: [] });
  assert.equal(resolveProgram(path.join(os.tmpdir(), 'yok-boyle-bir-program-xyz')), null);
});

test('resolveProgram: Windows .cmd dosyasını cmd.exe ile çözer', { skip: process.platform !== 'win32' }, () => {
  const dir = tempDir();
  try {
    const prog = write(dir, 'deneme.cmd', '@echo off\r\n');
    const env = { PATH: dir, PATHEXT: '.COM;.EXE;.BAT;.CMD' };
    const found = resolveProgram(prog, env, 'win32');
    assert.equal(found.file.toLowerCase(), 'cmd.exe');
    assert.deepEqual(found.args.slice(0, 3), ['/d', '/s', '/c']);
    assert.match(found.args[3], /deneme\.cmd/i);
    const bare = resolveProgram('deneme', env, 'win32');
    assert.equal(bare.file.toLowerCase(), 'cmd.exe');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('winCmdLine: .cmd argümanlarını tırnaklar, cmd.exe tehlikeli karakterleri reddeder', () => {
  const msg = (arg) =>
    `Windows'ta .cmd/.bat programına bu argüman verilemez (" % veya satır sonu içeriyor): ${arg.slice(0, 40)}. `
    + 'Uzun metni bir dosyaya yazıp dosya yolunu verin.';
  const rejects = (arg) => assert.throws(
    () => winCmdLine('C:\\x\\deneme.cmd', [arg], 'win32'),
    (e) => e instanceof BgError && e.message === msg(arg),
    arg,
  );
  rejects('a"&echo PWNED');
  rejects('%PATH%');
  rejects('line1\nline2');
  // İlk 40 karakterden sonra gelen yasak karakter de reddedilir; mesaj argümanı kısaltır.
  rejects('x'.repeat(40) + '%' + 'y'.repeat(9));

  const line = winCmdLine('C:\\x\\deneme.cmd', ['a & b'], 'win32');
  assert.equal(line, '""C:\\x\\deneme.cmd" "a & b""');
});

// --- CLI ön denetimleri ---

test('bg: --timeout yoksa birebir mesajla çıkış 1', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'bos.mjs', '');
  const r = cli(['--', process.execPath, child]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '--timeout zorunlu: süre sınırı verin (ör. --timeout 20m; en çok 12h).\n');
});

test('bg: geçersiz --timeout birebir mesajla çıkış 1', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'bos.mjs', '');
  const r = cli(['--timeout', '13h', '--', process.execPath, child]);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '--timeout zorunlu: süre sınırı verin (ör. --timeout 20m; en çok 12h).\n');
});

test('bg: göreli --input birebir mesajla çıkış 1', () => {
  const r = cli(['--timeout', '1m', '--input', 'relative.md', '--', process.execPath, '-e', '']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '--input mutlak yol olmalı: relative.md\n');
});

test('bg: var olmayan mutlak --input birebir mesajla çıkış 1', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const missing = path.join(dir, 'yok.md');
  const r = cli(['--timeout', '1m', '--input', missing, '--', process.execPath, '-e', '']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `Girdi dosyası bulunamadı veya boş: ${missing}\n`);
});

test('bg: boş --input birebir mesajla çıkış 1', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const empty = write(dir, 'bos.md', '');
  const r = cli(['--timeout', '1m', '--input', empty, '--', process.execPath, '-e', '']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `Girdi dosyası bulunamadı veya boş: ${empty}\n`);
});

test('bg: göreli --log birebir mesajla çıkış 1', () => {
  const r = cli(['--timeout', '1m', '--log', 'islem.log', '--', process.execPath, '-e', '']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, '--log mutlak yol olmalı: islem.log\n');
});

test('bg: var olmayan --cwd birebir mesajla çıkış 1', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const missing = path.join(dir, 'yok-klasor');
  const r = cli(['--timeout', '1m', '--cwd', missing, '--', process.execPath, '-e', '']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, `Çalışma klasörü bulunamadı: ${missing}\n`);
});

test('bg: bulunmayan program birebir mesajla çıkış 1', () => {
  const r = cli(['--timeout', '1m', '--', 'yok-boyle-bir-program-xyz']);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.equal(r.stderr, 'Program bulunamadı: yok-boyle-bir-program-xyz\n');
});

// --- CLI çalıştırma ---

test('bg: başarılı çocuk JSON alanları, günlük ve özet üretir', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'merhaba.mjs', "console.log('merhaba');\n");
  const log = path.join(dir, 'islem.log');
  const r = cli(['--timeout', '5s', '--log', log, '--', process.execPath, child]);
  assert.equal(r.status, 0, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, true);
  assert.equal(out.exitCode, 0);
  assert.equal(out.timedOut, false);
  assert.equal(out.failedOn, null);
  assert.equal(typeof out.durationSec, 'number');
  assert.ok(Array.isArray(out.tail));
  assert.ok(out.tail.some((line) => line.includes('merhaba')), JSON.stringify(out.tail));
  assert.equal(out.log, path.resolve(log));
  assert.equal(fs.existsSync(log), true);
  assert.match(fs.readFileSync(log, 'utf8'), /merhaba/);
  assert.match(r.stderr, /Arka plan işi bitti \(/);
  assert.equal(r.stdout.trim().split(/\r?\n/).length, 1);
});

test('bg: varsayılan günlük yolu ve son 20 satır', (t) => {
  const dir = tempDir();
  let log = null;
  t.after(() => {
    if (log !== null) {
      try {
        fs.rmSync(log, { force: true });
      } catch {
        // Günlük zaten silinmiş olabilir.
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const child = write(dir, 'satirlar.mjs', "for (let i = 1; i <= 25; i++) console.log('satir ' + i);\n");
  const r = cli(['--timeout', '5s', '--', process.execPath, child]);
  assert.equal(r.status, 0, r.stderr);
  const out = parse(r);
  log = out.log;
  assert.equal(out.log.startsWith(path.join(os.tmpdir(), 'sdlc-bg') + path.sep), true);
  assert.equal(fs.existsSync(out.log), true);
  assert.equal(out.tail.length, 20);
  assert.equal(out.tail[0], 'satir 6');
  assert.equal(out.tail[19], 'satir 25');
});

test('bg: çocuğun hata kodu çıkış kodu olarak aktarılır', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'hata.mjs', 'process.exit(3);\n');
  const r = cli(['--timeout', '5s', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child]);
  assert.equal(r.status, 3, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, false);
  assert.equal(out.exitCode, 3);
  assert.equal(out.timedOut, false);
  assert.equal(out.failedOn, null);
  assert.match(r.stderr, /Arka plan işi hata ile bitti \(çıkış 3\)\./);
});

test('bg: sinyalle ölen çocuk sinyal olarak raporlanır', { skip: process.platform === 'win32' }, (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'sinyal.mjs', "process.kill(process.pid, 'SIGTERM');\n");
  const r = cli(['--timeout', '5s', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child]);
  assert.equal(r.status, 1, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, false);
  assert.equal(out.exitCode, null);
  assert.equal(out.timedOut, false);
  assert.equal(out.failedOn, 'sinyal: SIGTERM');
});

test('bg: çalıştırılamayan program başlatılamadı olarak raporlanır', { skip: process.platform === 'win32' }, (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Var olan ama çalıştırma izni olmayan dosya: spawn EACCES verir.
  const program = write(dir, 'calistirilamaz-izin', 'echo merhaba\n');
  fs.chmodSync(program, 0o644);
  const r = cli(['--timeout', '5s', '--log', path.join(dir, 'islem.log'), '--', program]);
  assert.equal(r.status, 1, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, false);
  assert.equal(out.exitCode, null);
  assert.equal(out.failedOn.startsWith('başlatılamadı:'), true, out.failedOn);
});

test('bg: geçersiz biçimdeki program başlatılamadı olarak raporlanır', { skip: process.platform === 'win32' }, (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  // Çalıştırılabilir izni var ama geçerli bir program biçimi yok: spawn ENOEXEC verir.
  const program = write(dir, 'calistirilamaz', 'bu bir program değil\n');
  fs.chmodSync(program, 0o755);
  const r = cli(['--timeout', '5s', '--log', path.join(dir, 'islem.log'), '--', program]);
  assert.equal(r.status, 1, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, false);
  assert.equal(out.exitCode, null);
  assert.equal(out.failedOn.startsWith('başlatılamadı:'), true, out.failedOn);
});

test('bg: süre dolunca süreç ağacı da kapatılır, çıkış 124', async (t) => {
  const dir = tempDir();
  const pidFile = path.join(dir, 'torun.pid');
  t.after(() => {
    try {
      const pid = Number(fs.readFileSync(pidFile, 'utf8'));
      if (Number.isInteger(pid) && pid > 0) process.kill(pid, 'SIGKILL');
    } catch {
      // Süreç zaten ölmüş olabilir.
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const child = write(dir, 'torunlu.mjs', `
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const torun = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
fs.writeFileSync(${JSON.stringify(pidFile)}, String(torun.pid));
setInterval(() => {}, 1000);
`);
  const r = cli(['--timeout', '2s', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child]);
  assert.equal(r.status, 124, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, false);
  assert.equal(out.timedOut, true);
  assert.equal(out.failedOn, null);
  assert.match(r.stderr, /Arka plan işi süre sınırını \(2s\) aştı ve durduruldu\./);
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(pid > 0, 'torun PID dosyası yazılmadı');
  assert.equal(await waitDead(pid), true, `torun süreç ${pid} hâlâ yaşıyor`);
});

test('bg: kendisine SIGTERM gelince çocuğu kapatır ve 143 ile çıkar', { skip: process.platform === 'win32' }, async (t) => {
  const dir = tempDir();
  const pidFile = path.join(dir, 'cocuk.pid');
  let bg = null;
  t.after(() => {
    if (bg !== null && bg.exitCode === null && bg.signalCode === null) bg.kill('SIGKILL');
    try {
      const pid = Number(fs.readFileSync(pidFile, 'utf8'));
      if (Number.isInteger(pid) && pid > 0) killQuiet(pid);
    } catch {
      // PID dosyası yoksa çocuk hiç başlamamıştır.
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const child = write(dir, 'bekle.mjs', `
import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
setInterval(() => {}, 1000);
`);
  bg = spawnCli(['--timeout', '30s', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child]);
  const childPid = Number(await waitForText(pidFile));
  assert.ok(childPid > 0, 'çocuk PID okunamadı');
  bg.kill('SIGTERM');
  const exited = await waitExit(bg, 10000);
  assert.equal(exited.signal, null, `süreç sinyalle öldü: ${exited.signal}`);
  assert.equal(exited.code, 143, `çıkış kodu ${exited.code}`);
  assert.equal(await waitDead(childPid, 7000), true, `çocuk süreç ${childPid} hâlâ yaşıyor`);
});

test('bg: çocuk bitince boruları açık tutan torun kapatılır, süre aşımı sayılmaz', { skip: process.platform === 'win32' }, async (t) => {
  const dir = tempDir();
  const pidFile = path.join(dir, 'torun.pid');
  t.after(() => {
    try {
      const pid = Number(fs.readFileSync(pidFile, 'utf8'));
      if (Number.isInteger(pid) && pid > 0) killQuiet(pid);
    } catch {
      // PID dosyası yoksa torun hiç başlamamıştır.
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const child = write(dir, 'torun-birak.mjs', `
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const torun = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' });
torun.unref();
fs.writeFileSync(${JSON.stringify(pidFile)}, String(torun.pid));
`);
  const started = Date.now();
  const r = cli(['--timeout', '20s', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child], 30000);
  const elapsed = Date.now() - started;
  assert.equal(r.status, 0, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, true);
  assert.equal(out.exitCode, 0);
  assert.equal(out.timedOut, false);
  assert.equal(out.failedOn, null);
  assert.ok(elapsed < 5000, `iş ${elapsed} ms sürdü`);
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(pid > 0, 'torun PID dosyası yazılmadı');
  assert.equal(await waitDead(pid, 7000), true, `torun süreç ${pid} hâlâ yaşıyor`);
});

test('bg: --fail-on eşleşince iş hemen durur', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'bozuk.mjs', "console.log('BOZUK');\nsetTimeout(() => {}, 30000);\n");
  const r = cli(['--timeout', '20s', '--fail-on', 'BOZUK', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child], 8000);
  assert.equal(r.status, 1, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, false);
  assert.equal(out.timedOut, false);
  assert.equal(out.failedOn, 'BOZUK');
  assert.match(r.stderr, /Arka plan işi hata verdiği için durduruldu: BOZUK/);
  assert.ok(r.elapsed < 5000, `iş ${r.elapsed} ms sürdü`);
});

test('bg: varsayılan hata kalıbı eşleşince iş durur', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'kabuk-hatasi.mjs',
    "console.error('cat: c3-task1.md: No such file or directory');\nsetTimeout(() => {}, 30000);\n");
  const r = cli(['--timeout', '20s', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child], 8000);
  assert.equal(r.status, 1, r.stderr);
  const out = parse(r);
  assert.equal(out.failedOn, 'cat: c3-task1.md: No such file or directory');
  assert.ok(r.elapsed < 5000, `iş ${r.elapsed} ms sürdü`);
});

test('bg: --no-default-fail-on ile aynı çocuk süre sınırına kadar çalışır', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'kabuk-hatasi.mjs',
    "console.error('cat: c3-task1.md: No such file or directory');\nsetTimeout(() => {}, 30000);\n");
  const r = cli(['--timeout', '2s', '--no-default-fail-on', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child]);
  assert.equal(r.status, 124, r.stderr);
  const out = parse(r);
  assert.equal(out.timedOut, true);
  assert.equal(out.failedOn, null);
});

test('bg: stdin kapalı olduğu için stdin bekleyen çocuk asılı kalmaz', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'stdin.mjs', `
process.stdin.on('data', () => {});
process.stdin.on('end', () => console.log('stdin bitti'));
`);
  const r = cli(['--timeout', '5s', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child], 8000);
  assert.equal(r.status, 0, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, true);
  assert.ok(out.tail.some((line) => line.includes('stdin bitti')), JSON.stringify(out.tail));
  assert.ok(r.elapsed < 5000, `iş ${r.elapsed} ms sürdü`);
});

test('bg: satır sonu olmayan hata satırı süreç bitince yakalanır', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const child = write(dir, 'yarim.mjs', "process.stdout.write('BOZUK');\n");
  const r = cli(['--timeout', '10s', '--fail-on', 'BOZUK', '--log', path.join(dir, 'islem.log'), '--', process.execPath, child]);
  assert.equal(r.status, 1, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, false);
  assert.equal(out.failedOn, 'BOZUK');
  assert.equal(out.timedOut, false);
});

test('bg: boşluklu klasör ve dosya yollarıyla çalışır', (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const work = path.join(dir, 'deneme klasör');
  fs.mkdirSync(work);
  const input = write(work, 'girdi dosyası.md', '# görev\n');
  const child = write(work, 'çocuk betiği.mjs', "console.log('boşluklu');\n");
  const log = path.join(work, 'günlük dosyası.log');
  const r = cli([
    '--timeout', '5s', '--input', input, '--cwd', work, '--log', log,
    '--', process.execPath, child,
  ]);
  assert.equal(r.status, 0, r.stderr);
  const out = parse(r);
  assert.equal(out.ok, true);
  assert.ok(out.tail.some((line) => line.includes('boşluklu')), JSON.stringify(out.tail));
  assert.equal(fs.existsSync(log), true);
});
