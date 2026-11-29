import { spawn, spawnSync } from 'node:child_process';

const GIT_OPTS = ['-c', 'core.quotepath=false'];
// Windows'ta core.autocrlf=true checkout'larda `git archive` CRLF üretir; sunucudaki Linux build'i ve
// shell entrypoint'leri LF bekler. Arşiv akışında dönüşüm kapatılır.
const ARCHIVE_OPTS = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf'];

export function gitRun(cwd, args) {
  const r = spawnSync('git', [...GIT_OPTS, ...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return {
    ok: !r.error && r.status === 0,
    out: `${r.stdout || ''}`.trim(),
    err: `${r.stderr || ''}`.trim() || (r.error ? r.error.message : ''),
    raw: `${r.stdout || ''}`,
  };
}

// Çıktısı bellekte toplanmadan akış olarak okunacak git komutu (ör. git archive → ssh stdin); ChildProcess döner.
// Arşivde satır sonu dönüşümü kapatılır (Windows checkout'larında CRLF sızmasın).
export function gitSpawn(cwd, args) {
  return spawn('git', [...GIT_OPTS, ...ARCHIVE_OPTS, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
}

function run(cwd, args) {
  const r = gitRun(cwd, args);
  return r.ok ? r.raw : null;
}

function lines(out) {
  return out === null ? [] : out.split(/\r?\n/).filter(Boolean);
}

export function currentBranch(cwd) {
  const out = run(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const name = out === null ? '' : out.trim();
  return name === '' || name === 'HEAD' ? null : name;
}

export function stagedFiles(cwd) {
  return lines(run(cwd, ['diff', '--cached', '--name-only']));
}

export function trackedModifiedFiles(cwd) {
  return lines(run(cwd, ['diff', '--name-only']));
}

export function untrackedFiles(cwd) {
  return lines(run(cwd, ['ls-files', '--others', '--exclude-standard', '--full-name', ':/']));
}

export function unpushedFiles(cwd) {
  let base = null;
  if (run(cwd, ['rev-parse', '--verify', '--quiet', '@{u}']) !== null) {
    base = '@{u}';
  } else if (run(cwd, ['rev-parse', '--verify', '--quiet', 'main']) !== null) {
    base = 'main';
  }
  if (base === null) return lines(run(cwd, ['ls-tree', '-r', '--name-only', 'HEAD']));
  const mb = run(cwd, ['merge-base', base, 'HEAD']);
  const from = mb === null ? base : mb.trim();
  return lines(run(cwd, ['diff', '--name-only', from, 'HEAD']));
}

export function branchNames(cwd) {
  const refs = lines(run(cwd, ['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes']));
  const names = new Set();
  for (const ref of refs) {
    let name;
    if (ref.startsWith('refs/heads/')) name = ref.slice('refs/heads/'.length);
    else if (ref.startsWith('refs/remotes/')) name = ref.slice('refs/remotes/'.length).split('/').slice(1).join('/');
    else continue;
    if (name && name !== 'HEAD') names.add(name);
  }
  return [...names];
}

export function userName(cwd) {
  const out = run(cwd, ['config', 'user.name']);
  return out === null ? '' : out.trim();
}

export function isDocsPath(p) {
  const norm = String(p).replace(/\\/g, '/').replace(/^\.\//, '');
  return norm.startsWith('docs/');
}
