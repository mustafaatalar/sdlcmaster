import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { fromGitBashPath } from './project.mjs';

export class BgError extends Error {}

// sdlc bg kendisi sinyalle durdurulduğunda sonucu işaretleyen iç anahtar; JSON'a yazılmaz.
export const BG_SIGNAL = Symbol('bg-signal');
export const SIGNAL_CODES = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };

const MIN_MS = 1000;
const MAX_MS = 12 * 60 * 60 * 1000;
const CLOSE_GRACE_MS = 2000;
const TIMEOUT_MSG = '--timeout zorunlu: süre sınırı verin (ör. --timeout 20m; en çok 12h).';
const DURATION_RE = /^(\d+)([smh])$/;
const UNIT_MS = { s: 1000, m: 60000, h: 3600000 };

export const DEFAULT_FAIL_ON = /^(?:[\w./-]+|.+?: line \d+): .*(No such file or directory|command not found|Permission denied|Böyle bir dosya ya da dizin yok|komut bulunamadı|İzin reddedildi)\s*$/u;

export function parseDuration(text) {
  if (typeof text !== 'string') return null;
  const m = DURATION_RE.exec(text.trim());
  if (!m) return null;
  const ms = Number(m[1]) * UNIT_MS[m[2]];
  return Number.isFinite(ms) && ms >= MIN_MS && ms <= MAX_MS ? ms : null;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms)) return String(ms);
  if (ms % UNIT_MS.h === 0) return `${ms / UNIT_MS.h}h`;
  if (ms % UNIT_MS.m === 0) return `${ms / UNIT_MS.m}m`;
  return `${Math.round(ms / UNIT_MS.s)}s`;
}

// Windows'ta Git Bash yolunu (/c/Users/...) Windows yoluna çevirir; --input, --cwd ve --log
// mutlaklık ve varlık denetiminden önce normalize edilir. Diğer platformlarda dokunmaz.
export function normalizeBgPaths(opts, platform = process.platform) {
  return {
    ...opts,
    inputs: (opts.inputs ?? []).map((p) => fromGitBashPath(p, platform)),
    cwd: opts.cwd === null || opts.cwd === undefined ? opts.cwd : fromGitBashPath(opts.cwd, platform),
    log: opts.log === null || opts.log === undefined ? opts.log : fromGitBashPath(opts.log, platform),
  };
}

export function parseBgArgs(argv) {
  const sep = argv.indexOf('--');
  if (sep === -1) {
    throw new BgError("Programdan önce '--' koyun. Örnek: sdlc bg --timeout 20m -- <program> [argümanlar...]");
  }
  const optionArgs = argv.slice(0, sep);
  const programArgs = argv.slice(sep + 1);
  if (programArgs.length === 0 || programArgs[0] === '') throw new BgError('Program bulunamadı: (yok)');

  const opts = {
    timeout: null,
    inputs: [],
    failOn: [],
    defaultFailOn: true,
    cwd: null,
    log: null,
    program: programArgs[0],
    args: programArgs.slice(1),
  };
  for (let i = 0; i < optionArgs.length; i++) {
    const arg = optionArgs[i];
    const value = () => {
      const v = optionArgs[i + 1];
      if (v === undefined) throw new BgError(`Eksik değer: ${arg}`);
      i++;
      return v;
    };
    if (arg === '--timeout') opts.timeout = parseDuration(value());
    else if (arg === '--input') opts.inputs.push(value());
    else if (arg === '--fail-on') {
      const text = value();
      try {
        opts.failOn.push(new RegExp(text));
      } catch {
        throw new BgError(`Geçersiz --fail-on kalıbı: ${text}`);
      }
    } else if (arg === '--no-default-fail-on') opts.defaultFailOn = false;
    else if (arg === '--cwd') opts.cwd = value();
    else if (arg === '--log') opts.log = value();
    else throw new BgError(`Bilinmeyen seçenek: ${arg}`);
  }
  return normalizeBgPaths(opts);
}

const pathApi = (platform) => (platform === 'win32' ? path.win32 : path.posix);

function statOrNull(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function fileExists(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function executableAt(p, platform) {
  if (!fileExists(p)) return false;
  if (platform === 'win32') return true;
  try {
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function pathextOf(env) {
  const raw = env.PATHEXT ?? env.Pathext ?? '.COM;.EXE;.BAT;.CMD';
  return raw.split(';').map((e) => e.trim()).filter(Boolean).map((e) => (e.startsWith('.') ? e : `.${e}`));
}

function windowsBatch(file) {
  const ext = path.win32.extname(file).toLowerCase();
  return ext === '.cmd' || ext === '.bat';
}

// cmd.exe /d /s /c komut satırı: dış tırnak cmd tarafından soyulur, her argüman ayrıca tırnaklanır.
// cmd.exe tırnak içindeki % değişkenini genişletir; " ve satır sonu komut satırını bozar (BatBadBut).
// Bu yüzden bunları içeren argümanlar çalıştırılmaz, açık bir hatayla reddedilir.
const WIN_BATCH_FORBIDDEN = /["%\r\n]/;

export function winCmdLine(file, args, platform = process.platform) {
  if (platform === 'win32') {
    for (const arg of args) {
      const text = String(arg);
      if (WIN_BATCH_FORBIDDEN.test(text)) {
        throw new BgError(
          `Windows'ta .cmd/.bat programına bu argüman verilemez (" % veya satır sonu içeriyor): ${text.slice(0, 40)}. `
          + 'Uzun metni bir dosyaya yazıp dosya yolunu verin.',
        );
      }
    }
  }
  return `"${[file, ...args].map((arg) => `"${String(arg)}"`).join(' ')}"`;
}

function pathDirs(env, platform) {
  const raw = platform === 'win32' ? (env.PATH ?? env.Path ?? env.path ?? '') : (env.PATH ?? '');
  const sep = platform === 'win32' ? ';' : ':';
  return raw.split(sep).filter((d) => d !== '');
}

// Windows'ta uzantısız adı PATHEXT ile dener. POSIX'te PATH araması yalnız çalıştırılabilir dosyayı kabul eder;
// açık yolda var olan dosya döner, böylece izin hatası spawn'da EACCES olarak raporlanır (spec: başlatılamadı).
function findExecutable(base, platform, env, requireExecutable = true) {
  if (platform === 'win32') {
    const exts = pathextOf(env);
    const lower = base.toLowerCase();
    const known = exts.some((e) => lower.endsWith(e.toLowerCase()));
    const candidates = known ? [base] : [...exts.map((e) => base + e), base];
    for (const candidate of candidates) if (fileExists(candidate)) return candidate;
    return null;
  }
  if (executableAt(base, platform)) return base;
  return requireExecutable ? null : (fileExists(base) ? base : null);
}

function wrapProgram(file, platform, args = []) {
  if (platform === 'win32' && windowsBatch(file)) {
    return { file: 'cmd.exe', args: ['/d', '/s', '/c', winCmdLine(file, args, platform)], target: file, viaCmd: true };
  }
  return { file, args: [], target: file, viaCmd: false };
}

function resolveProgramAt(name, cwd, env, platform) {
  if (typeof name !== 'string' || name === '') return null;
  const p = pathApi(platform);
  if (name.includes('/') || name.includes('\\')) {
    const abs = p.isAbsolute(name) ? name : p.resolve(cwd, name);
    const found = findExecutable(abs, platform, env, false);
    return found === null ? null : wrapProgram(found, platform);
  }
  for (const dir of pathDirs(env, platform)) {
    const found = findExecutable(p.join(dir, name), platform, env);
    if (found !== null) return wrapProgram(found, platform);
  }
  return null;
}

export function resolveProgram(name, env = process.env, platform = process.platform) {
  const resolved = resolveProgramAt(name, process.cwd(), env, platform);
  return resolved === null ? null : { file: resolved.file, args: resolved.args };
}

// resolved: runBg'nin bir kez çözümlediği program (yeniden PATH taraması yapılmaz).
export function precheck(opts, resolved = null) {
  const timeout = opts.timeout;
  if (!Number.isFinite(timeout) || timeout < MIN_MS || timeout > MAX_MS) throw new BgError(TIMEOUT_MSG);

  for (const input of opts.inputs ?? []) {
    if (!path.isAbsolute(input)) throw new BgError(`--input mutlak yol olmalı: ${input}`);
    const st = statOrNull(input);
    if (st === null || !st.isFile() || st.size === 0) throw new BgError(`Girdi dosyası bulunamadı veya boş: ${input}`);
  }

  if (opts.log !== null && opts.log !== undefined && !path.isAbsolute(opts.log)) {
    throw new BgError(`--log mutlak yol olmalı: ${opts.log}`);
  }

  if (opts.cwd !== null && opts.cwd !== undefined) {
    const st = path.isAbsolute(opts.cwd) ? statOrNull(opts.cwd) : null;
    if (st === null || !st.isDirectory()) throw new BgError(`Çalışma klasörü bulunamadı: ${opts.cwd}`);
  }

  const program = opts.program;
  const found = resolved ?? resolveProgramAt(program, opts.cwd ?? process.cwd(), process.env, process.platform);
  if (typeof program !== 'string' || program === '' || found === null) {
    throw new BgError(`Program bulunamadı: ${program || '(yok)'}`);
  }
  if (process.platform === 'win32' && found.viaCmd) winCmdLine(found.target, opts.args ?? [], process.platform);
}

// Aynı saniyede başlayan işlerin günlükleri çakışmasın: süreç kimliği ve kısa rastgele ek.
function defaultLogPath(program) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const name = (path.basename(program) || 'program').replace(/[^\w.-]+/g, '_');
  const rand = crypto.randomBytes(2).toString('hex');
  return path.join(os.tmpdir(), 'sdlc-bg', `${stamp}-${process.pid}-${rand}-${name}.log`);
}

export async function runBg(opts) {
  const platform = process.platform;
  opts = normalizeBgPaths(opts, platform);
  const cwd = opts.cwd ?? process.cwd();
  const resolved = resolveProgramAt(opts.program, cwd, process.env, platform);
  precheck(opts, resolved);
  if (resolved === null) throw new BgError(`Program bulunamadı: ${opts.program}`);

  const logFile = opts.log === null || opts.log === undefined
    ? defaultLogPath(opts.program)
    : path.resolve(cwd, opts.log);

  return new Promise((resolve, reject) => {
    const started = Date.now();
    let logFd;
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      // Üretilen ad 'wx' ile açılır: aynı ada denk gelinirse var olan günlük sessizce ezilmez.
      // Açıkça verilen --log ise ezilir ('w'); aynı yol yeniden kullanılabilir.
      const explicitLog = opts.log !== null && opts.log !== undefined;
      logFd = fs.openSync(logFile, explicitLog ? 'w' : 'wx');
    } catch (e) {
      reject(new BgError(`Günlük dosyası oluşturulamadı: ${e.message}`));
      return;
    }

    const decoders = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') };
    const buffers = { stdout: '', stderr: '' };
    const tailLines = [];
    const patterns = [...(opts.failOn ?? []), ...(opts.defaultFailOn === false ? [] : [DEFAULT_FAIL_ON])];
    let stopReason = null;
    let spawnError = null;
    let settled = false;
    let timer = null;
    let killTimer = null;
    let closeTimer = null;
    let child = null;
    let childExit = null;
    let signalHandlers = [];
    let processExitHandler = null;

    const record = (line) => {
      try {
        fs.writeSync(logFd, `${line}\n`);
      } catch {
        // Günlük yazılamıyorsa canlı çıktı yine de sürsün.
      }
      process.stderr.write(`${line}\n`);
      tailLines.push(line);
      if (tailLines.length > 100) tailLines.shift();
    };

    const killTree = () => {
      if (killTimer !== null || child === null || !child.pid) return;
      if (platform === 'win32') {
        try {
          spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        } catch {
          // Süreç zaten kapanmış olabilir.
        }
        return;
      }
      const send = (signal) => {
        try {
          process.kill(-child.pid, signal);
        } catch {
          try {
            child.kill(signal);
          } catch {
            // Süreç zaten kapanmış olabilir.
          }
        }
      };
      send('SIGTERM');
      killTimer = setTimeout(() => send('SIGKILL'), 5000);
      killTimer.unref();
    };

    const removeProcessHandlers = () => {
      for (const [sig, handler] of signalHandlers) process.removeListener(sig, handler);
      signalHandlers = [];
      if (processExitHandler !== null) {
        process.removeListener('exit', processExitHandler);
        processExitHandler = null;
      }
    };

    // Kendi SIGTERM/SIGINT/SIGHUP'ımız gelirse (ör. Claude Code arka plan görevini durdurdu ya da Ctrl-C)
    // çocuk ağacını da kapat; yalnız çıkmak çocuğu sahipsiz bırakır. Ağaç kapandıktan sonra sonuç yine
    // JSON olarak yazılır; main çıkış kodunu 128+sinyal yapar.
    const installProcessHandlers = () => {
      for (const sig of Object.keys(SIGNAL_CODES)) {
        const handler = () => {
          stopReason = { type: 'signal', signal: sig };
          killTree();
          const settle = () => waitTreeGone(() => finish(childExit?.code ?? null, childExit?.signal ?? null));
          if (child === null || !child.pid || childExit !== null) settle();
          else child.once('exit', settle);
        };
        process.once(sig, handler);
        signalHandlers.push([sig, handler]);
      }
      if (platform === 'win32') {
        // Windows'ta sinyal işleyicisi garanti değildir; process kapanırken ağacı taskkill ile kapat.
        processExitHandler = () => {
          if (child !== null && child.pid && childExit === null) killTree();
        };
        process.on('exit', processExitHandler);
      }
    };

    // POSIX'te çocuk grubunun (torunlar dahil) bitmesini en çok 6 sn bekle; SIGKILL kademesi bu sırada çalışır.
    const waitTreeGone = (done) => {
      if (platform === 'win32' || child === null || !child.pid) {
        done();
        return;
      }
      const deadline = Date.now() + 6000;
      const poll = () => {
        let alive = false;
        try {
          process.kill(-child.pid, 0);
          alive = true;
        } catch {
          alive = false;
        }
        if (!alive || Date.now() >= deadline) {
          done();
          return;
        }
        setTimeout(poll, 100);
      };
      poll();
    };

    const handleLine = (line) => {
      record(line);
      if (stopReason !== null) return;
      for (const re of patterns) {
        re.lastIndex = 0;
        if (re.test(line)) {
          stopReason = { type: 'pattern', line };
          killTree();
          return;
        }
      }
    };

    const onData = (stream, chunk) => {
      buffers[stream] += decoders[stream].write(chunk);
      let idx;
      while ((idx = buffers[stream].indexOf('\n')) !== -1) {
        let line = buffers[stream].slice(0, idx);
        buffers[stream] = buffers[stream].slice(idx + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        handleLine(line);
      }
    };

    const flushStream = (stream) => {
      buffers[stream] += decoders[stream].end();
      if (buffers[stream] === '') return;
      let line = buffers[stream];
      buffers[stream] = '';
      if (line.endsWith('\r')) line = line.slice(0, -1);
      handleLine(line);
    };

    const finish = (code, signal) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      if (closeTimer !== null) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      removeProcessHandlers();
      flushStream('stdout');
      flushStream('stderr');
      // SIGTERM sonrası gruptan kalan olduysa SIGKILL kademesi çalışsın; grup bittiyse bekleme.
      if (killTimer !== null) {
        let groupAlive = false;
        try {
          process.kill(-child.pid, 0);
          groupAlive = true;
        } catch {
          groupAlive = false;
        }
        if (groupAlive) killTimer.ref();
        else {
          clearTimeout(killTimer);
          killTimer = null;
        }
      }
      try {
        fs.closeSync(logFd);
      } catch {
        // Kapanmış dosya yok sayılır.
      }
      let failedOn = null;
      if (stopReason?.type === 'pattern') failedOn = stopReason.line;
      else if (stopReason?.type === 'signal') failedOn = `sinyal: ${stopReason.signal} (sdlc bg durduruldu)`;
      else if (stopReason?.type === 'timeout') failedOn = null;
      else if (spawnError !== null) failedOn = `başlatılamadı: ${spawnError.message}`;
      else if (typeof signal === 'string' && signal !== '') failedOn = `sinyal: ${signal}`;
      const stoppedBySignal = stopReason?.type === 'signal';
      const exitCode = stoppedBySignal ? null : (typeof code === 'number' ? code : null);
      const timedOut = stopReason?.type === 'timeout';
      const result = {
        ok: exitCode === 0 && !timedOut && failedOn === null,
        exitCode,
        timedOut,
        failedOn,
        durationSec: Math.round((Date.now() - started) / 1000),
        log: logFile,
        tail: tailLines.slice(-20),
      };
      if (stoppedBySignal) result[BG_SIGNAL] = stopReason.signal;
      resolve(result);
    };

    // Çocuk bittiğinde 'close' tüm boru sahipleri (ör. işin başlattığı sunucu) bitene kadar gelmeyebilir.
    // Bu yüzden 'exit'te kalan ağacı kapat, 'close'u kısa bir süre bekle, sonra boruları bırakıp gerçek kodla bitir.
    const onChildExit = (code, signal) => {
      if (childExit !== null) return;
      childExit = { code, signal };
      if (settled) return;
      // POSIX'te grubun lideri çocuktu; boruları açık tutan torunlar hâlâ aynı gruptadır.
      if (platform !== 'win32') killTree();
      closeTimer = setTimeout(() => {
        closeTimer = null;
        try {
          child.stdout?.destroy();
          child.stderr?.destroy();
        } catch {
          // Borular zaten kapanmış olabilir.
        }
        finish(childExit.code, childExit.signal);
      }, CLOSE_GRACE_MS);
    };

    let file;
    let spawnArgs;
    let verbatim = false;
    if (platform === 'win32' && resolved.viaCmd) {
      file = 'cmd.exe';
      spawnArgs = ['/d', '/s', '/c', winCmdLine(resolved.target, opts.args, platform)];
      verbatim = true;
    } else {
      file = resolved.file;
      spawnArgs = opts.args;
    }
    const spawnOptions = {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: platform !== 'win32',
      windowsHide: true,
    };
    if (verbatim) spawnOptions.windowsVerbatimArguments = true;

    // Sinyal işleyicileri çocuk doğmadan kurulur. Aksi halde çocuk, süreç henüz işleyicileri
    // takmadan çalışmaya başlayabilir (bu arada sdlc bg öncelenebilir); o pencerede gelen
    // SIGTERM varsayılan eylemle süreci öldürür ve çocuk sahipsiz kalır.
    installProcessHandlers();

    try {
      child = spawn(file, spawnArgs, spawnOptions);
    } catch (e) {
      spawnError = e;
      finish(null, null);
      return;
    }

    timer = setTimeout(() => {
      if (stopReason !== null || settled) return;
      stopReason = { type: 'timeout' };
      killTree();
    }, opts.timeout);

    child.stdout.on('data', (chunk) => onData('stdout', chunk));
    child.stderr.on('data', (chunk) => onData('stderr', chunk));
    child.on('error', (e) => {
      // Başarılı spawn sonrası hatalar (ör. kill hatası) işi bitirmez; yalnız başlatma hatası sayılır.
      if (child.pid === undefined) {
        spawnError = e;
        finish(null, null);
      }
    });
    child.on('exit', (code, signal) => onChildExit(code, signal));
    child.on('close', (code, signal) => finish(code, signal));
  });
}
