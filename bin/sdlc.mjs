#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { initProject } from '../lib/init.mjs';
import { setStatus, upsertIndexRow } from '../lib/analysis.mjs';
import { userName } from '../lib/git.mjs';

class CliError extends Error {}

function fail(msg) {
  throw new CliError(msg);
}

export function parseArgs(argv) {
  const opts = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = true;
      else {
        opts[key] = next;
        i++;
      }
    } else positional.push(a);
  }
  return { opts, positional };
}

function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) fail(`git ${args.join(' ')} başarısız oldu: ${(r.stderr || '').trim()}`);
  return r.stdout.trim();
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function strOpt(opts, key) {
  return typeof opts[key] === 'string' && opts[key].trim() !== '' ? opts[key] : null;
}

function cmdInit({ opts }, cwd) {
  const name = strOpt(opts, 'name');
  if (!name) fail('--name zorunlu. Örnek: sdlc init --name "Proje Adı" --test-command "npm test"');
  const testCommand = strOpt(opts, 'test-command');
  if (!testCommand) fail('--test-command zorunlu. Projenin testlerini çalıştıran komutu verin, örnek: --test-command "npm test"');
  const domain = strOpt(opts, 'domain');

  const probe = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  if (probe.status !== 0) fail('Bu dizin bir git deposu değil.');
  const root = path.resolve(probe.stdout.trim());

  if (fs.existsSync(path.join(root, '.sdlc', 'config.json'))) fail('Proje zaten SDLC\'ye hazır.');
  if (git(root, 'status', '--porcelain') !== '') {
    fail('Çalışma dizininde kaydedilmemiş değişiklikler var. Önce bunları commit edin veya kaldırın.');
  }

  const branch = 'cr/000-sdlc-kurulum';
  git(root, 'checkout', '-b', branch);
  const { created, skipped } = initProject(root, { name, domain, testCommand });

  const date = today();
  const title = 'SDLC kurulumu';
  const crRel = 'docs/analysis/cr/CR-000-sdlc-kurulum.md';
  const crPath = path.join(root, ...crRel.split('/'));
  let md = fs.readFileSync(path.join(root, 'docs', 'analysis', 'cr', '_SABLON.md'), 'utf8');
  md = md.replaceAll('{{NNN}}', () => '000').replaceAll('{{BASLIK}}', () => title);
  md = md.replace(/^Bu değişiklik neden isteniyor\?.*$/m, () => 'Projeye SDLC süreç iskeletini (şablonlar, ayarlar, dersler dosyası) kurar.');
  md = setStatus(md, 'Onaylandı', { approver: userName(root), date });
  fs.writeFileSync(crPath, md);

  const indexPath = path.join(root, 'docs', 'analysis', 'INDEX.md');
  fs.writeFileSync(indexPath, upsertIndexRow(fs.readFileSync(indexPath, 'utf8'), { nnn: '000', title, status: 'Onaylandı', date }));

  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'chore: SDLC kurulumu');
  created.push(crRel);
  return { branch, created, skipped };
}

export const COMMANDS = {
  init: cmdInit,
};

export function main(argv, cwd = process.cwd()) {
  const [sub, ...rest] = argv;
  const handler = COMMANDS[sub];
  if (!handler) {
    process.stderr.write(`Bilinmeyen alt komut: ${sub ?? '(yok)'}\nKullanılabilir alt komutlar: ${Object.keys(COMMANDS).join(', ')}\n`);
    return 1;
  }
  try {
    const result = handler(parseArgs(rest), cwd);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return 0;
  } catch (e) {
    process.stderr.write(`${e instanceof CliError ? e.message : `Beklenmeyen hata: ${e.message}`}\n`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
