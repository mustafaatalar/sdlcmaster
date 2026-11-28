import fs from 'node:fs';
import { parseCommandHeads } from '../lib/commands.mjs';
import { fromGitBashPath, toplevelOf, sdlcRootOf } from '../lib/project.mjs';

const MSG = 'Bu projede sunucuya elle bağlanılmaz. Deploy yalnız sdlc deploy akışıyla yapılır; bu akış henüz kurulu değilse kullanıcıya bunu söyle ve deploy etme.';
const ALWAYS = new Set(['ssh', 'scp', 'sftp', 'mosh', 'sshpass', 'autossh']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const REMOTE_WORD = /\b(ssh|scp|sftp|rsync|mosh|sshpass|autossh)\b/;
const CONTAINER_CLIS = new Set(['docker', 'docker-compose', 'podman']);
const REMOTE_URL = /^(ssh|tcp):\/\//;
const HOST_FLAGS = ['-H', '--host', '--url'];
const HOST_ENV = /^(DOCKER_HOST|CONTAINER_HOST)=(ssh|tcp):\/\//;
const CONTEXT_ENV = /^DOCKER_CONTEXT=(?!default$)./;

// -c olmayan kabuk, komutları stdin'den okur: here-string (<<<) her zaman, betik dosyası yoksa boru/heredoc.
const readsStdin = (h) => SHELLS.has(h.name) && !h.args.some((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a))
  && (h.args.some((a) => a.startsWith('<<<')) || !h.args.some((a) => !/^[-<>]/.test(a)));

// Senkron yazım: process.exit() öncesi stderr borusu boşaltılmış olur.
function block() {
  fs.writeSync(2, `${MSG}\n`);
  process.exit(2);
}

// Sürücü yolu yalnızca ters eğik çizgiyle (C:\) ayırt edilir; `h:/y` tek harfli bir uzak sunucu olabilir.
function rsyncRemote(args) {
  return args.some((a) => a === '-e' || a === '--rsh' || a.startsWith('--rsh=') || /^-[A-Za-z]*e$/.test(a)
    || /^rsync:\/\//.test(a)
    || (!a.startsWith('-') && /^[^\s/]+:/.test(a) && !/^[A-Za-z]:\\/.test(a)));
}

// docker'ın genel seçenekleri (alt komuttan önce) içinde --context/-c default dışında bir context seçiyor mu?
// Alt komuttan sonraki -c başka anlama gelir (docker run -c: CPU payı).
const DOCKER_GLOBAL_VALUE = new Set(['-H', '--host', '-c', '--context', '--config', '-l', '--log-level', '--tlscacert', '--tlscert', '--tlskey']);
function dockerGlobalContext(args) {
  for (let k = 0; k < args.length && args[k].startsWith('-'); k++) {
    const x = args[k];
    if ((x === '-c' || x === '--context') && args[k + 1] !== 'default') return true;
    if (x.startsWith('--context=') && x !== '--context=default') return true;
    if (DOCKER_GLOBAL_VALUE.has(x)) k++;
  }
  return false;
}

// docker/podman: uzak daemon'a -H/--host/--url, DOCKER_HOST, --context/DOCKER_CONTEXT veya `context create/use` ile gidilir.
function containerRemote(h) {
  if (h.assigns.some((a) => HOST_ENV.test(a) || CONTEXT_ENV.test(a))) return true;
  const a = h.args;
  if (h.name === 'docker' && dockerGlobalContext(a)) return true;
  for (let k = 0; k < a.length; k++) {
    const x = a[k];
    if (HOST_FLAGS.includes(x) && REMOTE_URL.test(a[k + 1] || '')) return true;
    const eq = x.indexOf('=');
    if (eq !== -1 && HOST_FLAGS.includes(x.slice(0, eq)) && REMOTE_URL.test(x.slice(eq + 1))) return true;
    if (/^-H./.test(x) && REMOTE_URL.test(x.slice(2))) return true;
    if (x === 'context' && (a[k + 1] === 'create' || a[k + 1] === 'use')) return true;
  }
  return false;
}

const exportsRemoteHost = (h) => h.name === 'export' && h.args.some((a) => HOST_ENV.test(a) || CONTEXT_ENV.test(a));

let input;
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8'));
} catch {
  process.exit(0);
}
if (!input || typeof input !== 'object' || input.tool_name !== 'Bash') process.exit(0);
const command = input.tool_input && input.tool_input.command;
if (typeof command !== 'string') process.exit(0);

if (sdlcRootOf(toplevelOf(fromGitBashPath(input.cwd || process.cwd()))) === null) process.exit(0);

let heads;
try {
  heads = parseCommandHeads(command);
} catch {
  if (/\b(ssh|scp|sftp|rsync|mosh|sshpass|autossh)\b/.test(command)) block();
  process.exit(0);
}
if (heads.some(readsStdin) && REMOTE_WORD.test(command)) block();
if (heads.some((h) => ALWAYS.has(h.name) || (h.name === 'rsync' && rsyncRemote(h.args))
  || (CONTAINER_CLIS.has(h.name) && containerRemote(h)) || exportsRemoteHost(h))) block();
process.exit(0);
