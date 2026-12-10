import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

export class BgError extends Error {}

const MIN_MS = 1000;
const MAX_MS = 12 * 60 * 60 * 1000;
const TIMEOUT_MSG = '--timeout zorunlu: süre sınırı verin (ör. --timeout 20m; en çok 12h).';
const DURATION_RE = /^(\d+)([smh])$/;
const UNIT_MS = { s: 1000, m: 60000, h: 3600000 };

export const DEFAULT_FAIL_ON = /^[\w./-]+: (line \d+: )?.*(No such file or directory|command not found|Permission denied)\s*$/;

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
  return opts;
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

// Windows komut satırı argümanı (MSVCRT kuralları): tırnak ve sondaki ters bölüler kaçırılır.
// cmd.exe'nin özel karakterleri de tırnak içine alınır; aksi halde .cmd/.bat komut satırında bölünür.
function winQuoteArg(arg) {
  const s = String(arg);
  if (s === '') return '""';
  if (!/[ \t\n\v"&|<>^()]/.test(s)) return s;
  let out = '"';
  let backslashes = 0;
  for (const ch of s) {
    if (ch === '\\') {
      out += ch;
      backslashes++;
    } else if (ch === '"') {
      out += '\\'.repeat(backslashes) + '\\"';
      backslashes = 0;
    } else {
      out += ch;
      backslashes = 0;
    }
  }
  out += '\\'.repeat(backslashes) + '"';
  return out;
}

// cmd.exe /s /c için: dış tırnak cmd tarafından soyulur, içindeki komut tırnaklı kalır.
function winCmdLine(file, args) {
  return `"${[file, ...args].map(winQuoteArg).join(' ')}"`;
}

function pathDirs(env, platform) {
  const raw = platform === 'win32' ? (env.PATH ?? env.Path ?? env.path ?? '') : (env.PATH ?? '');
  const sep = platform === 'win32' ? ';' : ':';
  return raw.split(sep).filter((d) => d !== '');
}

// Windows'ta uzantısız adı PATHEXT ile dener; diğer platformlarda yalnız çalıştırılabilir dosyayı kabul eder.
function findExecutable(base, platform, env) {
  if (platform === 'win32') {
    const exts = pathextOf(env);
    const lower = base.toLowerCase();
    const known = exts.some((e) => lower.endsWith(e.toLowerCase()));
    const candidates = known ? [base] : [...exts.map((e) => base + e), base];
    for (const candidate of candidates) if (fileExists(candidate)) return candidate;
    return null;
  }
  return executableAt(base, platform) ? base : null;
}

function wrapProgram(file, platform, args = []) {
  if (platform === 'win32' && windowsBatch(file)) {
    return { file: 'cmd.exe', args: ['/d', '/s', '/c', winCmdLine(file, args)], target: file, viaCmd: true };
  }
  return { file, args: [], target: file, viaCmd: false };
}

function resolveProgramAt(name, cwd, env, platform) {
  if (typeof name !== 'string' || name === '') return null;
  const p = pathApi(platform);
  if (name.includes('/') || name.includes('\\')) {
    const abs = p.isAbsolute(name) ? name : p.resolve(cwd, name);
    const found = findExecutable(abs, platform, env);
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

export function precheck(opts) {
  const timeout = opts.timeout;
  if (!Number.isFinite(timeout) || timeout < MIN_MS || timeout > MAX_MS) throw new BgError(TIMEOUT_MSG);

  for (const input of opts.inputs ?? []) {
    if (!path.isAbsolute(input)) throw new BgError(`--input mutlak yol olmalı: ${input}`);
    const st = statOrNull(input);
    if (st === null || !st.isFile() || st.size === 0) throw new BgError(`Girdi dosyası bulunamadı veya boş: ${input}`);
  }

  if (opts.cwd !== null && opts.cwd !== undefined) {
    const st = path.isAbsolute(opts.cwd) ? statOrNull(opts.cwd) : null;
    if (st === null || !st.isDirectory()) throw new BgError(`Çalışma klasörü bulunamadı: ${opts.cwd}`);
  }

  const program = opts.program;
  if (typeof program !== 'string' || program === ''
    || resolveProgramAt(program, opts.cwd ?? process.cwd(), process.env, process.platform) === null) {
    throw new BgError(`Program bulunamadı: ${program || '(yok)'}`);
  }
}

function defaultLogPath(program) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const name = (path.basename(program) || 'program').replace(/[^\w.-]+/g, '_');
  return path.join(os.tmpdir(), 'sdlc-bg', `${stamp}-${name}.log`);
}

export async function runBg(opts) {
  precheck(opts);

  const platform = process.platform;
  const cwd = opts.cwd ?? process.cwd();
  const resolved = resolveProgramAt(opts.program, cwd, process.env, platform);
  if (resolved === null) throw new BgError(`Program bulunamadı: ${opts.program}`);

  const logFile = opts.log === null || opts.log === undefined
    ? defaultLogPath(opts.program)
    : path.resolve(cwd, opts.log);

  return new Promise((resolve, reject) => {
    const started = Date.now();
    let logFd;
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      logFd = fs.openSync(logFile, 'w');
    } catch (e) {
      reject(new BgError(`Günlük dosyası oluşturulamadı: ${e.message}`));
      return;
    }

    const decoders = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') };
    const buffers = { stdout: '', stderr: '' };
    const tailLines = [];
    let stopReason = null;
    let spawnError = null;
    let settled = false;
    let timer = null;
    let killTimer = null;
    let child = null;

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

    const handleLine = (line) => {
      record(line);
      if (stopReason !== null) return;
      const patterns = [...(opts.failOn ?? []), ...(opts.defaultFailOn === false ? [] : [DEFAULT_FAIL_ON])];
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
      else if (stopReason?.type === 'timeout') failedOn = null;
      else if (spawnError !== null) failedOn = `başlatılamadı: ${spawnError.message}`;
      else if (typeof signal === 'string' && signal !== '') failedOn = `sinyal: ${signal}`;
      const exitCode = typeof code === 'number' ? code : null;
      const timedOut = stopReason?.type === 'timeout';
      resolve({
        ok: exitCode === 0 && !timedOut && failedOn === null,
        exitCode,
        timedOut,
        failedOn,
        durationSec: Math.round((Date.now() - started) / 1000),
        log: logFile,
        tail: tailLines.slice(-20),
      });
    };

    let file;
    let spawnArgs;
    let verbatim = false;
    if (platform === 'win32' && resolved.viaCmd) {
      file = 'cmd.exe';
      spawnArgs = ['/d', '/s', '/c', winCmdLine(resolved.target, opts.args)];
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
      spawnError = e;
      finish(null, null);
    });
    child.on('close', (code, signal) => finish(code, signal));
  });
}
