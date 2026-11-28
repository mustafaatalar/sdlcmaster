const OPS = new Set(['commit', 'push', 'merge']);

// Komutu &&, ||, ;, |, &, satır sonlarında böler; tırnak içinde bölmez.
function splitSegments(command) {
  const segments = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      cur += ch;
      if (quote === '"' && ch === '\\' && i + 1 < command.length) {
        cur += command[++i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ';' || ch === '|' || ch === '&' || ch === '\n' || ch === '\r') {
      segments.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  segments.push(cur);
  return segments;
}

// Boşluklara göre böler; tırnakları çözer.
function tokenize(segment) {
  const tokens = [];
  let cur = '';
  let has = false;
  let quote = null;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      if (quote === '"' && ch === '\\' && i + 1 < segment.length) {
        cur += segment[++i];
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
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

function isGit(tok) {
  return tok === 'git' || tok === 'git.exe' || tok.endsWith('/git') || tok.endsWith('\\git')
    || tok.endsWith('/git.exe') || tok.endsWith('\\git.exe');
}

function parseSegment(segment) {
  const t = tokenize(segment);
  let i = 0;
  while (i < t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[i])) i++;
  while (i < t.length && ['sudo', 'command', 'env'].includes(t[i])) {
    i++;
    while (i < t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[i])) i++;
  }
  if (i >= t.length || !isGit(t[i])) return null;
  i++;
  while (i < t.length) {
    const a = t[i];
    if (a === '-C' || a === '-c' || a === '--git-dir' || a === '--work-tree') i += 2;
    else if (a.startsWith('--git-dir=') || a.startsWith('--work-tree=')
      || a === '--no-pager' || a === '-p' || a === '--paginate' || a === '--bare') i += 1;
    else break;
  }
  if (i >= t.length || !OPS.has(t[i])) return null;
  const op = t[i];
  let all = false;
  if (op === 'commit') {
    all = t.slice(i + 1).some((a) => a === '-a' || a === '--all'
      || (a.startsWith('-') && !a.startsWith('--') && a.includes('a')));
  }
  return { op, all };
}

export function parseGitOps(command) {
  const ops = [];
  for (const seg of splitSegments(String(command || ''))) {
    const r = parseSegment(seg);
    if (r) ops.push(r);
  }
  return ops;
}
