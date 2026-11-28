import os from 'node:os';

// Komut satırını git işlemlerine ayırır. Güvenlik için "emin değilsem işlem say" yönünde
// tutucudur: sarmalayıcılar (sudo, env, bash -c, eval, alt kabuk, $( ), ...) içine de bakar.

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const KEYWORDS = new Set(['!', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', 'coproc']);
// Sarmalayıcı -> değer alan kısa seçenekler.
const WRAPPERS = {
  time: '', nohup: '', exec: 'a', command: '', builtin: '',
  sudo: 'ugUhpCTrt', doas: 'uC', env: 'uCS', nice: 'n', watch: 'ndw', xargs: 'IniPLEdsa',
  timeout: 'sk', stdbuf: 'ioe',
};
// Seçeneklerden sonra atlanacak konumsal argüman sayısı (timeout <süre>).
// Ayrı değer alan uzun seçenekler.
const LONG_VALUE = {
  timeout: ['--kill-after', '--signal'],
  env: ['--split-string', '--unset', '--chdir'],
  sudo: ['--user', '--group', '--host', '--prompt'],
};
const WRAPPER_POSITIONAL = { timeout: 1 };
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env', '--super-prefix']);
const OP_MAP = { commit: 'commit', push: 'push', merge: 'merge', 'cherry-pick': 'commit', revert: 'commit', am: 'commit' };
const SEPARATORS = new Set([';', '|', '&', '\n', '\r']);

// ---- Tarayıcı: komutu parçalara (seg/open/close/sub) ayırır ----

function readHeredocWord(s, i) {
  // i: "<<" sonrası. { word, strip, next } veya null.
  let j = i;
  let strip = false;
  if (s[j] === '-') { strip = true; j++; }
  while (s[j] === ' ' || s[j] === '\t') j++;
  let word = '';
  let quote = null;
  const start = j;
  for (; j < s.length; j++) {
    const ch = s[j];
    if (quote) {
      if (ch === quote) quote = null; else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch) || ';|&()<>'.includes(ch)) {
      break;
    } else {
      word += ch;
    }
  }
  return j > start && word !== '' ? { word, strip, next: j } : null;
}

function skipHeredocs(s, i, pending) {
  // i: satır sonundan sonraki konum. Bekleyen heredoc gövdelerini atlar.
  for (const h of pending) {
    while (i < s.length) {
      let end = s.indexOf('\n', i);
      if (end === -1) end = s.length;
      let line = s.slice(i, end).replace(/\r$/, '');
      if (h.strip) line = line.replace(/^\t+/, '');
      i = Math.min(end + 1, s.length);
      if (line === h.word) break;
    }
  }
  return i;
}

function scan(s, start, inSub) {
  const items = [];
  let cur = '';
  let quote = null;
  let depth = 0;
  let pending = [];
  let lastKind = null;
  const flush = (after = null) => {
    if (cur.trim() !== '') items.push({ type: 'seg', text: cur, before: lastKind, after });
    cur = '';
  };
  const isBoundary = (k) => k < 0 || k >= s.length || /[\s;|&()]/.test(s[k]);
  let i = start;
  while (i < s.length) {
    const ch = s[i];
    if (quote === "'") {
      cur += ch;
      if (ch === "'") quote = null;
      i++;
      continue;
    }
    if (ch === '\\' && (s[i + 1] === '\n' || (s[i + 1] === '\r' && s[i + 2] === '\n'))) {
      i += s[i + 1] === '\n' ? 2 : 3; // satır devamı: tamamen silinir
      continue;
    }
    if (ch === '\\' && i + 1 < s.length) {
      cur += ch + s[i + 1];
      i += 2;
      continue;
    }
    if (ch === '$' && s[i + 1] === '(') {
      const r = scan(s, i + 2, true);
      items.push({ type: 'sub', items: r.items });
      cur += s.slice(i, r.i);
      i = r.i;
      continue;
    }
    if (ch === '`') {
      let j = i + 1;
      while (j < s.length && s[j] !== '`') j += s[j] === '\\' ? 2 : 1;
      items.push({ type: 'sub', items: scan(s.slice(i + 1, j), 0, false).items });
      cur += s.slice(i, j + 1);
      i = Math.min(j + 1, s.length);
      continue;
    }
    if (quote === '"') {
      cur += ch;
      if (ch === '"') quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      i++;
      continue;
    }
    if (ch === '<' && s[i + 1] === '<' && s[i + 2] !== '<') {
      const h = readHeredocWord(s, i + 2);
      if (h) {
        pending.push(h);
        cur += s.slice(i, h.next);
        i = h.next;
        continue;
      }
    }
    if (ch === '(') {
      flush();
      lastKind = null;
      items.push({ type: 'open', brace: false, before: null });
      depth++;
      i++;
      continue;
    }
    if (ch === ')') {
      if (depth === 0 && inSub) {
        flush();
        return { items, i: i + 1 };
      }
      flush();
      if (depth > 0) depth--;
      items.push({ type: 'close', brace: false });
      i++;
      continue;
    }
    if ((ch === '{' || ch === '}') && isBoundary(i - 1) && isBoundary(i + 1)) {
      flush();
      if (ch === '{') {
        items.push({ type: 'open', brace: true, before: lastKind });
        lastKind = null;
      } else {
        items.push({ type: 'close', brace: true });
      }
      i++;
      continue;
    }
    if (ch === '&' && s[i + 1] !== '&' && (s[i - 1] === '>' || s[i - 1] === '<' || s[i + 1] === '>')) {
      cur += ch; // >&, <&, &> yönlendirme işleçleridir, ayraç değil
      i++;
      continue;
    }
    if (SEPARATORS.has(ch)) {
      let kind = ch;
      let len = 1;
      if ((ch === '|' || ch === '&') && s[i + 1] === ch) { kind = ch + ch; len = 2; }
      else if (ch === '|' && s[i + 1] === '&') len = 2;
      const last = items[items.length - 1];
      if (cur.trim() === '' && last && last.type === 'close') last.after = kind;
      flush(kind);
      lastKind = kind;
      i += len;
      if (ch === '\n' && pending.length > 0) {
        i = skipHeredocs(s, i, pending);
        pending = [];
      }
      continue;
    }
    cur += ch;
    i++;
  }
  flush();
  return { items, i: s.length };
}

// ---- Belirteçleme ----

function tokenize(segment) {
  const tokens = [];
  let cur = '';
  let has = false;
  let quote = null;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote === "'") {
      if (ch === "'") quote = null; else cur += ch;
    } else if (ch === '\\' && i + 1 < segment.length && !/[A-Za-z0-9]/.test(segment[i + 1])
      && !(quote === '"' && !'"\\$`'.includes(segment[i + 1]))) {
      // Harfli kaçış (C:\Git\git gibi Windows yolları) olduğu gibi kalır.
      cur += segment[++i];
      has = true;
    } else if (quote === '"') {
      if (ch === '"') quote = null; else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (has) tokens.push(cur);
      cur = '';
      has = false;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has) tokens.push(cur);
  return tokens;
}

function baseName(tok) {
  return tok.replace(/\\/g, '/').split('/').pop();
}

// Baş komutun adı: dizin ve sondaki .exe atılır; yalnız Windows'ta küçük harfe çevrilir.
function headName(tok) {
  const n = baseName(tok).replace(/\.exe$/i, '');
  return process.platform === 'win32' ? n.toLowerCase() : n;
}

function isGit(tok) {
  const b = baseName(tok);
  return b === 'git' || b === 'git.exe';
}

// ---- Ayrıştırma ----

function cdTarget(args) {
  const rest = args.filter((a) => a !== '--' && !/^-[LPe@]+$/.test(a));
  if (rest.length === 0) return os.homedir();
  const t = rest[0];
  if (t === '-' || /[$`*?]/.test(t)) return null;
  if (t === '~') return os.homedir();
  if (t.startsWith('~/')) return os.homedir() + t.slice(1);
  return t;
}

function skipWrapperOptions(t, i, w, onValue) {
  const valueOpts = WRAPPERS[w];
  const longValue = LONG_VALUE[w] || [];
  while (i < t.length && (t[i].startsWith('-') || ASSIGN.test(t[i]))) {
    const a = t[i];
    i++;
    if (/^-[A-Za-z]$/.test(a) && valueOpts.includes(a[1]) && i < t.length) {
      if (onValue) onValue(a, t[i]);
      i++;
    } else if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq === -1 ? a : a.slice(0, eq);
      if (eq !== -1) {
        if (onValue) onValue(name, a.slice(eq + 1));
      } else if (longValue.includes(name) && i < t.length) {
        if (onValue) onValue(name, t[i]);
        i++;
      }
    } else if (w === 'env' && /^-S./.test(a)) {
      if (onValue) onValue('-S', a.slice(2));
    }
  }
  return i;
}

function parseSegment(seg, state, out) {
  const { ops } = out;
  const text = seg.text;
  const persist = seg.before !== '|' && seg.after !== '|' && seg.after !== '&';
  const t = tokenize(text);
  let i = 0;
  for (;;) {
    if (i >= t.length) return;
    const w = t[i];
    if (ASSIGN.test(w) || KEYWORDS.has(w)) {
      i++;
    } else if (Object.hasOwn(WRAPPERS, w)) {
      const onValue = w === 'env' ? (o, v) => { if (o === '-S' || o === '--split-string') parseString(v, { dirs: [...state.dirs] }, out); } : null;
      i = skipWrapperOptions(t, i + 1, w, onValue);
      if (WRAPPER_POSITIONAL[w]) i += WRAPPER_POSITIONAL[w];
    } else {
      break;
    }
  }
  const head = t[i];
  if (!/\$\(|`|\)$/.test(head)) out.heads.push({ name: headName(head), args: t.slice(i + 1), assigns: t.slice(0, i).filter((a) => ASSIGN.test(a)) });
  if (head === 'cd' || head === 'pushd') {
    const target = cdTarget(t.slice(i + 1));
    if (target !== null && persist) state.dirs = [...state.dirs, target];
    return;
  }
  const b = baseName(head);
  if (SHELLS.has(b)) {
    const k = t.findIndex((a, idx) => idx > i && /^-[A-Za-z]*c[A-Za-z]*$/.test(a));
    if (k !== -1 && k + 1 < t.length) parseString(t[k + 1], { dirs: [...state.dirs] }, out);
    return;
  }
  if (b === 'eval') {
    parseString(t.slice(i + 1).join(' '), { dirs: [...state.dirs] }, out);
    return;
  }
  if (!isGit(head)) return;
  i++;
  const dirs = [...state.dirs];
  while (i < t.length && t[i].startsWith('-')) {
    const a = t[i];
    i++;
    if (VALUE_OPTS.has(a)) {
      if (i < t.length) {
        if (a === '-C') dirs.push(t[i]);
        i++;
      }
    } else if (a.startsWith('-C') && a.length > 2 && !a.startsWith('--')) {
      dirs.push(a.slice(2));
    }
  }
  if (i >= t.length) return;
  if (t[i] === 'checkout' || t[i] === 'switch') {
    const sw = switchTarget(t[i], t.slice(i + 1));
    if (sw !== null) ops.push({ op: 'switch', all: false, dirs, ...sw });
    return;
  }
  if (!Object.hasOwn(OP_MAP, t[i])) return;
  const sub = t[i];
  const args = t.slice(i + 1);
  if (sub === 'push') {
    ops.push({ op: 'push', all: false, dirs, toMain: pushTargetsMain(args) });
    return;
  }
  if (sub !== 'commit' && sub !== 'push' && args.some((a) => a === '--abort' || a === '--quit')) return;
  const all = sub === 'commit' && args.some((a) => a === '-a' || a === '--all'
    || (a.startsWith('-') && !a.startsWith('--') && a.includes('a')));
  ops.push({ op: OP_MAP[sub], all, dirs });
}

// ---- checkout / switch ve push ayrıntıları ----

const UNRESOLVABLE = /[$`*?]/;
const CREATE_OPTS = { checkout: ['-b', '-B', '--orphan'], switch: ['-c', '-C', '--create', '--force-create', '--orphan'] };

// Branch değişimi ise { target, create } (target null: çözülemeyen/ayrık HEAD), değilse (dosya geri
// yükleme) null.
function switchTarget(sub, args) {
  const createOpts = CREATE_OPTS[sub];
  const pos = [];
  let created;
  let detach = false;
  let track = false;
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--' || a === '-p' || a === '--patch' || a.startsWith('--pathspec-from-file')) return null;
    if (createOpts.includes(a)) {
      if (k + 1 < args.length) created = args[++k];
      continue;
    }
    const eq = a.indexOf('=');
    if (a.startsWith('--') && eq !== -1 && createOpts.includes(a.slice(0, eq))) {
      created = a.slice(eq + 1);
      continue;
    }
    if (/^-[A-Za-z]./.test(a) && createOpts.includes(a.slice(0, 2))) {
      created = a.slice(2);
      continue;
    }
    if (a === '--detach' || (sub === 'switch' && a === '-d')) detach = true;
    else if (a === '-t' || a === '--track' || a.startsWith('--track=')) track = true;
    else if (!a.startsWith('-') || a === '-') pos.push(a);
  }
  const resolve = (b) => (b === '-' || b.startsWith('@{') || UNRESOLVABLE.test(b) ? null : b);
  if (created !== undefined) return { target: resolve(created), create: true };
  if (detach) return { target: null, create: false };
  if (pos.length !== 1) return null; // hedefsiz checkout veya `checkout <ağaç> <dosya>`
  if (track) {
    const name = pos[0].split('/').slice(1).join('/');
    return { target: name === '' ? null : resolve(name), create: true };
  }
  return { target: resolve(pos[0]), create: false };
}

const PUSH_VALUE_OPTS = new Set(['--repo', '-o', '--push-option', '--receive-pack', '--exec']);

function refspecTargetsMain(spec) {
  if (UNRESOLVABLE.test(spec)) return true; // çözülemeyen refspec: güvenli tarafta kal
  const s = spec.replace(/^\+/, '');
  const c = s.lastIndexOf(':');
  const dst = (c === -1 ? s : s.slice(c + 1)).replace(/^refs\/heads\//, '');
  return dst === 'main' || dst === 'master';
}

// Push açıkça main/master'ı hedefliyor mu (refspec, --all/--mirror/--branches)?
function pushTargetsMain(args) {
  const pos = [];
  let repo = false; // --repo verildiyse tüm konumsal argümanlar refspec'tir
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (a === '--') {
      pos.push(...args.slice(k + 1));
      break;
    }
    if (a === '--repo' || a.startsWith('--repo=')) repo = true;
    if (PUSH_VALUE_OPTS.has(a)) k++;
    else if (a === '--all' || a === '--mirror' || a === '--branches') return true;
    else if (!a.startsWith('-')) pos.push(a);
  }
  return pos.slice(repo ? 0 : 1).some(refspecTargetsMain);
}

function parseItems(items, state, out) {
  const stack = [];
  for (const it of items) {
    if (it.type === 'seg') parseSegment(it, state, out);
    else if (it.type === 'sub') parseItems(it.items, { dirs: [...state.dirs] }, out);
    else if (it.type === 'open') stack.push({ dirs: state.dirs, scoped: !it.brace || it.before === '|' });
    else if (it.type === 'close' && stack.length > 0) {
      // ( ) her zaman alt kabuk; { } yalnızca boru hattındayken.
      const o = stack.pop();
      if (o.scoped || it.after === '|' || it.after === '&') state.dirs = o.dirs;
    }
  }
}

function parseString(command, state, out) {
  parseItems(scan(String(command || ''), 0, false).items, state, out);
}

// Dönen her işlem: { op, all, dirs } (+ push: toMain; switch: target, create). dirs: işlemin çalışacağı dizini bulmak için, başlangıç
// cwd'sine sırayla uygulanacak yollar (önceki `cd`'ler ve `git -C` değerleri).
export function parseGitOps(command) {
  const out = { ops: [], heads: [] };
  parseString(command, { dirs: [] }, out);
  return out.ops;
}

// Komuttaki her bölümün baş komutu (sarmalayıcılar soyulmuş, iç içe kabuklar dahil): { name, args, assigns }.
// assigns: baş komuttan önceki (doğrudan veya env ile verilen) ortam atamaları, ör. DOCKER_HOST=ssh://h.
// Tırnak içindeki metin baş komut sayılmaz.
export function parseCommandHeads(command) {
  const out = { ops: [], heads: [] };
  parseString(command, { dirs: [] }, out);
  return out.heads;
}
