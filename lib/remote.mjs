import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Kullanıcıya olduğu gibi gösterilecek uzak işlem hatası (bağlantı, kurulum, betik yükleme).
export class RemoteError extends Error {}

const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const REMOTE_BASE = '/srv/projects/.sdlc';
export const REMOTE_SCRIPT = `${REMOTE_BASE}/bin/sdlc-remote`;
const SETUP_VERSION_FILE = `${REMOTE_BASE}/setup-version`;
const SETUP_MSG = "Sunucu kurulumu eksik ya da eski; 'sdlc server setup' ile kurun/güncelleyin.";
const STDERR_MAX = 64 * 1024;

export function sshBin() {
  return process.env.SDLC_SSH || 'ssh';
}

export function sshArgs({ host, user }) {
  return ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', `${user}@${host}`];
}

// POSIX kabuğu için tek tırnaklı kaçış.
export function shellQuote(s) {
  return `'${String(s).replace(/'/g, "'\\''")}'`;
}

// Uzak kabuk komutunu ssh ile çalıştırır. input: Buffer | string | Readable (akış olarak borulanır).
// stdout satırları sırayla onLine'a verilir. → { code, lines, stderr }; bağlantı hatası (255) RemoteError.
export function sshExec(deployCfg, command, { input, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const target = `${deployCfg.user}@${deployCfg.host}`;
    const child = spawn(sshBin(), [...sshArgs(deployCfg), command], { stdio: ['pipe', 'pipe', 'pipe'] });
    const lines = [];
    let stderr = '';
    let settled = false;
    let pending = 2; // child 'close' + stdout satırlarının bitişi
    let code = null;
    const done = () => {
      if (--pending > 0 || settled) return;
      settled = true;
      if (code === 255) {
        reject(new RemoteError(`Sunucuya bağlanılamadı (${target}). SSH anahtarınızın sunucuya eklendiğinden emin olun.`));
      } else resolve({ code, lines, stderr });
    };
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      reject(new RemoteError(e.code === 'ENOENT' ? `ssh programı bulunamadı (${sshBin()}). OpenSSH istemcisini kurun.` : `ssh çalıştırılamadı: ${e.message}`));
    });
    readline.createInterface({ input: child.stdout, crlfDelay: Infinity })
      .on('line', (l) => {
        lines.push(l);
        if (onLine) onLine(l);
      })
      .on('close', done);
    child.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-STDERR_MAX);
    });
    child.on('close', (c) => {
      code = c;
      done();
    });
    // Uzak taraf girdiyi okumadan kapanırsa (EPIPE) süreç çökmesin; sonuç exit kodundan okunur.
    child.stdin.on('error', () => {});
    if (input && typeof input.pipe === 'function') input.pipe(child.stdin);
    else child.stdin.end(input ?? '');
  });
}

const lastLine = (lines) => [...lines].reverse().find((l) => l.trim() !== '') ?? '';

function parseResult(lines) {
  try {
    const v = JSON.parse(lastLine(lines));
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// sdlc-remote'u çalıştırır: uzak komut tek argümandır (betik yolu + kaçışlanmış argümanlar).
// → { code, lines, stderr, result } — result son satırın JSON nesnesi, değilse null.
export async function runRemote(deployCfg, remoteArgs, { input, onLine } = {}) {
  const command = [REMOTE_SCRIPT, ...remoteArgs].map(shellQuote).join(' ');
  const r = await sshExec(deployCfg, command, { input, onLine });
  return { ...r, result: parseResult(r.lines) };
}

function pluginVersion(file, name, fallback) {
  const p = path.join(SERVER_DIR, file);
  if (!fs.existsSync(p)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`Eklentide ${file} bulunamadı.`);
  }
  const m = new RegExp(`^${name}=(\\d+)`, 'm').exec(fs.readFileSync(p, 'utf8'));
  if (!m) throw new Error(`Eklentideki ${file} içinde ${name} yok.`);
  return Number(m[1]);
}

const toInt = (s) => {
  const n = Number.parseInt(String(s).trim(), 10);
  return Number.isNaN(n) ? 0 : n;
};

// Sunucu kurulumunun güncel olduğunu denetler; sunucu betiğinin sürümü eklentidekinden farklıysa (ya da betik
// yoksa) eklentideki betiği yükler. → { updated }
export async function ensureRemoteScript(deployCfg) {
  // server/setup.sh henüz yoksa (Task 7 öncesi) beklenen kurulum sürümü 1.
  const wantSetup = pluginVersion('setup.sh', 'SDLC_SETUP_VERSION', 1);
  const setup = await sshExec(deployCfg, `cat ${SETUP_VERSION_FILE} 2>/dev/null || echo 0`);
  if (toInt(lastLine(setup.lines)) < wantSetup) throw new RemoteError(SETUP_MSG);

  const want = pluginVersion('sdlc-remote', 'SDLC_REMOTE_VERSION');
  const v = await runRemote(deployCfg, ['--version']);
  if (v.code === 0 && toInt(lastLine(v.lines)) === want) return { updated: false };

  const tmp = `${REMOTE_SCRIPT}.new`;
  const upload = `mkdir -p ${REMOTE_BASE}/bin && cat > ${tmp} && chmod 755 ${tmp} && mv ${tmp} ${REMOTE_SCRIPT}`;
  // Windows checkout'unda CRLF'e dönmüş olabilir; bash betiği LF ile gider.
  const script = fs.readFileSync(path.join(SERVER_DIR, 'sdlc-remote'), 'utf8').replace(/\r\n/g, '\n');
  const up = await sshExec(deployCfg, upload, { input: script });
  if (up.code !== 0) throw new RemoteError(`Sunucu betiği yüklenemedi: ${(up.stderr || up.lines.join('\n')).trim()}`);
  return { updated: true };
}
