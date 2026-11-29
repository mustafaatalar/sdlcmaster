// sdlc-remote testleri için ortak düzenek: geçici sunucu dizinleri, sahte ikililer (PATH), tar girdisi.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTempRepo, git } from '../helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT = path.join(HERE, '..', '..', 'server', 'sdlc-remote');
export const FAKES = path.join(HERE, 'fakes');
export const SERVER_IP = '93.93.105.91';

export function makeServer() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-remote-'));
  const s = {
    base,
    root: path.join(base, 'srv', 'projects'),
    nginxEtc: path.join(base, 'etc', 'nginx'),
    nginxDir: path.join(base, 'etc', 'nginx', 'sdlc-sites'),
    acme: path.join(base, 'acme'),
    dockerLog: path.join(base, 'docker.log'),
    sudoLog: path.join(base, 'sudo.log'),
    healthCount: path.join(base, 'health.count'),
  };
  for (const d of [s.root, s.nginxDir, s.acme]) fs.mkdirSync(d, { recursive: true });
  s.envDir = (proj) => path.join(s.root, proj, 'dev');
  s.env = (extra = {}) => ({
    ...process.env,
    PATH: `${FAKES}${path.delimiter}${process.env.PATH}`,
    SDLC_ROOT: s.root,
    SDLC_NGINX_DIR: s.nginxDir,
    SDLC_NGINX_ETC: s.nginxEtc,
    SDLC_ACME_DIR: s.acme,
    SDLC_HEALTH_TIMEOUT: '1',
    SDLC_HEALTH_INTERVAL: '0',
    SSH_CONNECTION: `10.0.0.5 50000 ${SERVER_IP} 22`,
    FAKE_DOCKER_LOG: s.dockerLog,
    FAKE_SUDO_LOG: s.sudoLog,
    FAKE_HEALTH_COUNT: s.healthCount,
    ...extra,
  });
  s.dockerLogText = () => (fs.existsSync(s.dockerLog) ? fs.readFileSync(s.dockerLog, 'utf8') : '');
  s.sudoLogText = () => (fs.existsSync(s.sudoLog) ? fs.readFileSync(s.sudoLog, 'utf8') : '');
  s.clearLogs = () => {
    fs.rmSync(s.dockerLog, { force: true });
    fs.rmSync(s.sudoLog, { force: true });
    fs.rmSync(s.healthCount, { force: true });
  };
  s.state = (proj) => JSON.parse(fs.readFileSync(path.join(s.envDir(proj), 'state.json'), 'utf8'));
  s.setVerified = (proj, verified = true) => {
    const f = path.join(s.envDir(proj), 'state.json');
    fs.writeFileSync(f, JSON.stringify({ ...s.state(proj), verified }));
  };
  s.current = (proj) => {
    const l = path.join(s.envDir(proj), 'current');
    return fs.existsSync(l) ? path.basename(fs.readlinkSync(l)) : null;
  };
  return s;
}

// docker-compose.yml içeren bir depodan `git archive` tar'ı.
export function makeTar() {
  const repo = makeTempRepo();
  fs.writeFileSync(path.join(repo, 'docker-compose.yml'), 'services:\n  web:\n    build: .\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-m', 'compose');
  const sha = git(repo, 'rev-parse', 'HEAD').trim();
  const r = spawnSync('git', ['archive', '--format=tar', 'HEAD'], { cwd: repo });
  if (r.status !== 0) throw new Error('git archive başarısız');
  return { tar: r.stdout, sha, repo };
}

export function releaseId(n, sha) {
  return `20261129-1200${String(n).padStart(2, '0')}-${sha.slice(0, 7)}`;
}

export function runRemote(srv, args, { input = '', env = {} } = {}) {
  const r = spawnSync('bash', [SCRIPT, ...args], { input, env: srv.env(env), encoding: 'utf8' });
  const lines = (r.stdout || '').split('\n').filter((l) => l.length > 0);
  let json = null;
  try {
    json = JSON.parse(lines[lines.length - 1]);
  } catch {
    json = null;
  }
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, lines, json };
}

export function deploy(srv, proj, id, tar, { extraArgs = [], env = {} } = {}) {
  return runRemote(
    srv,
    ['deploy', proj, id, '--service', 'web', '--port', '8080', '--health', '/', ...extraArgs, '--by', 'Test Kullanici'],
    { input: tar, env },
  );
}
