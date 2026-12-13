#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyDesignTemplates, initProject, upgradeProject } from '../lib/init.mjs';
import {
  APPROVED_STATUSES,
  AmbiguousIndexRowError,
  ID_PART_SRC,
  LIVE_STATUS,
  WORK_KINDS,
  baselineIsTemplate,
  checkAcCoverage,
  docTitle,
  hasBrd,
  hasNonSetupCr,
  markLive,
  nextCrNumber,
  numberOf,
  readStatus,
  setStatus,
  slugify,
  updateWorkDoc,
  upsertIndexRow,
  workDocSlug,
  writeIndexRow,
} from '../lib/analysis.mjs';
import {
  fileInRef,
  findMainConflict,
  isMergedIntoMain,
  replaceAcIds,
  replaceAcIdsInFiles,
  replaceBranchName,
  replaceDocName,
  replaceHeading,
  replaceIndexRow,
  workIdInUse,
} from '../lib/renumber.mjs';
import { branchNames, currentBranch, gitRun, gitSpawn, unpushedFiles, userName } from '../lib/git.mjs';
import { loadConfig, projectSlug, validateFrontendPaths } from '../lib/config.mjs';
import { sdlcRootOf, toplevelOf } from '../lib/project.mjs';
import { runCommand } from '../lib/run.mjs';
import { BG_SIGNAL, BgError, SIGNAL_CODES, formatDuration, parseBgArgs, runBg } from '../lib/bg.mjs';
import { appendLesson } from '../lib/lessons.mjs';
import {
  BF_ONLY_MSG,
  addApprover,
  bfAlreadyStartedMsg,
  bfDocMissingMsg,
  bfInvalidApprovalLineMsg,
  bfMergeNeedsApprovalMsg,
  bfMergeNotStartedMsg,
  bfNeedsApprovalMsg,
  bfNoApprovalNeededMsg,
  bfUnfilledMsg,
  everRequired,
  hasApprover,
  hasStarter,
  markStarted,
  readUserApproval,
  unfilledSections,
} from '../lib/bugfix.mjs';
import {
  DESIGN_REL,
  RULES_REL,
  SAMPLES_REL,
  clearApproval,
  frontendCode,
  parseDesign,
  readDesign,
  readDesignApproval,
  setDesignApproval,
  setDesignStatus,
} from '../lib/design.mjs';
import { openFile } from '../lib/open.mjs';
import {
  INVALID_CODE_MSG,
  codeOwners,
  codeTakenMsg,
  isValidCode,
  noCodeMsg,
  readCode,
  suggestCode,
  writeCode,
} from '../lib/person.mjs';
import { approvalError, crState } from '../lib/cr.mjs';
import { DockerError, checkCompose, composeConfig, composeFile, composeRun, hasDb } from '../lib/docker.mjs';
import { waitHealthy } from '../lib/health.mjs';
import { freePort, writeOverride } from '../lib/preview.mjs';
import { RemoteError, ensureRemoteScript, runRemote, runSetup } from '../lib/remote.mjs';
import { UNVERIFIED_HINT, deployFailureMessage, dnsDecision, releaseId, rollbackReport, tail40, verifyLive } from '../lib/deploy.mjs';
import { fileURLToPath } from 'node:url';

class CliError extends Error {}

function fail(msg) {
  throw new CliError(msg);
}

const BG_OUTCOME = Symbol('bg-outcome');

// bg ham argv ister, kendi çıkış kodunu belirler ve JSON'u main yazar.
async function cmdBg({ raw }, cwd) {
  try {
    const opts = parseBgArgs(raw);
    if (opts.cwd === null) opts.cwd = cwd;
    const result = await runBg(opts);
    const stoppedBySignal = result[BG_SIGNAL];
    if (stoppedBySignal !== undefined) {
      process.stderr.write(`Arka plan işi durduruldu (sdlc bg sinyal aldı: ${stoppedBySignal}).\n`);
    } else if (result.timedOut) {
      process.stderr.write(`Arka plan işi süre sınırını (${formatDuration(opts.timeout)}) aştı ve durduruldu.\n`);
    } else if (result.failedOn !== null) {
      process.stderr.write(`Arka plan işi hata verdiği için durduruldu: ${result.failedOn}\n`);
    } else if (result.exitCode !== 0) {
      process.stderr.write(`Arka plan işi hata ile bitti (çıkış ${result.exitCode}).\n`);
    } else {
      process.stderr.write(`Arka plan işi bitti (${result.durationSec} sn, çıkış 0).\n`);
    }
    const exitCode = stoppedBySignal !== undefined
      ? 128 + SIGNAL_CODES[stoppedBySignal]
      : result.timedOut ? 124 : result.failedOn !== null ? 1 : (result.exitCode ?? 1);
    return { [BG_OUTCOME]: true, result, exitCode };
  } catch (e) {
    if (e instanceof BgError) fail(e.message);
    throw e;
  }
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
  const r = gitRun(cwd, args);
  if (!r.ok) fail(`git ${args.join(' ')} başarısız oldu: ${r.err}`);
  return r.out;
}

function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Taslak ve Onaylandı set-status ile verilemez: onay yalnız approve ile (onaylayan + tarih yazılır).
const SETTABLE_STATUSES = APPROVED_STATUSES.filter((s) => s !== 'Onaylandı');
const APPROVE_ONLY = "Onay yalnız 'approve' ile verilir.";
const USER_NAME_MSG = 'git user.name ayarlı değil. Önce: git config user.name "Adınız"';
const NOT_READY = 'Bu proje SDLC\'ye hazır değil. Önce \'sdlc init\' çalıştırın.';

// Hook'larla aynı kural: proje kökü, .sdlc/config.json içeren git toplevel'idir.
function requireProject(cwd) {
  const root = sdlcRootOf(toplevelOf(cwd));
  if (root === null) fail(NOT_READY);
  return path.resolve(root);
}

function requireCleanTree(root) {
  if (gitRun(root, ['status', '--porcelain']).out !== '') {
    fail('Çalışma dizininde kaydedilmemiş değişiklikler var. Önce bunları commit edin veya kaldırın.');
  }
}

function hasOrigin(root) {
  return gitRun(root, ['remote']).out.split(/\r?\n/).includes('origin');
}

function hasOriginMain(root) {
  return gitRun(root, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main']).ok;
}

// Ana sürüm karşılaştırmalarında kullanılacak ref: origin/main yerel main'den yeni commit içeriyorsa
// origin/main, aksi halde yerel main. Fetch çağıranın işidir (merge fetch eder, renumber etmez).
function mainRef(root) {
  if (hasOriginMain(root)) {
    const ahead = gitRun(root, ['rev-list', '--count', 'main..origin/main']);
    if (ahead.ok && Number(ahead.out) > 0) return 'origin/main';
  }
  return 'main';
}

// Mevcut branch'in iş kalemi (CR/BRD/BF) bilgisi:
// { branch, cr: { kind, prefix, number, docPath (mutlak), slug, status, userApproval } | null }.
function currentCr(root) {
  const { branch, kind, prefix, number, docPath, status, userApproval } = crState(root);
  if (number === null || docPath === null) return { branch, cr: null };
  const slug = workDocSlug(docPath, prefix);
  return { branch, cr: { kind, prefix, number, docPath, slug, status, userApproval } };
}

function requireCr(root, hint) {
  const { branch, cr } = currentCr(root);
  if (!cr) fail(`${hint} Şu anki branch: ${branch ?? '(yok)'}. Bir CR, BRD veya BF branch'ine (cr/NNN-ad, brd/NNN-ad ya da bf/NNN-ad; kişi kodlu: cr/016ma-ad) geçin.`);
  return { branch, ...cr };
}

// Etkin kullanıcı onayı: yalnız tam `Gerekmiyor` ve kilitsizken false; diğer her durum (eksik/geçersiz
// değer dahil) kapalı kapı gereği Gerekiyor sayılır.
function effectiveUserApproval(root, { branch, docPath }, md) {
  return readUserApproval(md) !== 'Gerekmiyor' || everRequired(root, branch, rel(root, docPath));
}

const itemId = (cr) => `${cr.prefix}-${cr.number}`;

const rel = (root, p) => path.relative(root, p).split(path.sep).join('/');

function updateCrDoc(root, cr, status, approval) {
  const date = today();
  updateWorkDoc(root, cr, status, { approval, date });
  return date;
}

function strOpt(opts, key) {
  return typeof opts[key] === 'string' && opts[key].trim() !== '' ? opts[key] : null;
}

// Değer almayan bayrak (ör. --baseline) verildiyse true.
function flagOpt(opts, key) {
  return opts[key] === true;
}

// Plan 1 projesini yeni şablonlara yükseltir: yalnız hazır projede ve bir CR/BRD/BF branch'inde çalışır, commit atmaz.
function cmdUpgrade(cwd) {
  const probe = gitRun(cwd, ['rev-parse', '--show-toplevel']);
  if (!probe.ok || probe.out === '') fail('Bu dizin bir git deposu değil.');
  const root = path.resolve(probe.out);
  if (!fs.existsSync(path.join(root, '.sdlc', 'config.json'))) fail(NOT_READY);
  const branch = currentBranch(root);
  if (!/^(cr|brd|bf)\//.test(branch ?? '')) {
    fail(`Yükseltme yalnız cr/, brd/ veya bf/ branch'inde yapılır (şu an: ${branch ?? '(yok)'}). Önce bir CR, BRD veya BF branch'ine geçin.`);
  }
  return upgradeProject(root);
}

function cmdInit({ opts }, cwd) {
  if (flagOpt(opts, 'upgrade')) return cmdUpgrade(cwd);
  const name = strOpt(opts, 'name');
  if (!name) fail('--name zorunlu. Örnek: sdlc init --name "Proje Adı" --test-command "npm test"');
  const testCommand = strOpt(opts, 'test-command');
  if (!testCommand) fail('--test-command zorunlu. Projenin testlerini çalıştıran komutu verin, örnek: --test-command "npm test"');
  const domain = strOpt(opts, 'domain');

  const probe = gitRun(cwd, ['rev-parse', '--show-toplevel']);
  if (!probe.ok || probe.out === '') fail('Bu dizin bir git deposu değil.');
  const root = path.resolve(probe.out);
  const head = gitRun(root, ['symbolic-ref', '--quiet', '--short', 'HEAD']).out;
  if (head !== 'main') {
    if (!gitRun(root, ['rev-parse', '--verify', '--quiet', 'refs/heads/main']).ok) {
      fail(`Bu araç ana branch olarak 'main' bekler. 'git branch -m ${head || 'master'} main' ile yeniden adlandırılabilir.`);
    }
    fail(`Kurulum main branch'inde başlatılmalı (şu an: ${head || 'ayrık HEAD'}). Önce 'git checkout main' çalıştırın.`);
  }
  if (!gitRun(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).ok) fail('Depoda henüz commit yok. Önce ilk commit\'i yapın.');

  if (fs.existsSync(path.join(root, '.sdlc', 'config.json'))) fail('Proje zaten SDLC\'ye hazır.');
  if (git(root, 'status', '--porcelain') !== '') {
    fail('Çalışma dizininde kaydedilmemiş değişiklikler var. Önce bunları commit edin veya kaldırın.');
  }

  const branch = 'cr/000-sdlc-kurulum';
  git(root, 'checkout', '-b', branch);
  const { created, skipped, updated } = initProject(root, { name, domain, testCommand });

  const date = today();
  const title = 'SDLC kurulumu';
  const crRel = 'docs/analysis/cr/CR-000-sdlc-kurulum.md';
  const crPath = path.join(root, ...crRel.split('/'));
  let md = fs.readFileSync(path.join(root, 'docs', 'analysis', 'cr', '_SABLON.md'), 'utf8');
  md = md.replaceAll('{{NNN}}', () => '000').replaceAll('{{BASLIK}}', () => title);
  md = md.replace(/^Bu değişiklik neden isteniyor\?.*$/m, () => 'Projeye SDLC süreç iskeletini (şablonlar, ayarlar, dersler dosyası) kurar.');
  // Kurulum CR'ı kişi kodu gerektirmez: Açan satırı ad ve kod varsa dolar, yoksa kaldırılır; yer tutucu kalmaz.
  const acanName = userName(root);
  const acanCode = readCode(root);
  if (md.includes('{{ACAN}}')) {
    md = acanName && acanCode && isValidCode(acanCode)
      ? md.replaceAll('{{ACAN}}', () => `${acanName} (${acanCode})`)
      : md.replace(/^Açan: \{\{ACAN\}\}[^\r\n]*(?:\r?\n|$)/m, '');
  }
  md = setStatus(md, 'Onaylandı', { approver: acanName, date });
  fs.writeFileSync(crPath, md);

  const indexPath = path.join(root, 'docs', 'analysis', 'INDEX.md');
  fs.writeFileSync(indexPath, upsertIndexRow(fs.readFileSync(indexPath, 'utf8'), { nnn: '000', title, status: 'Onaylandı', date }));

  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'chore: SDLC kurulumu');
  created.push(crRel);
  return { branch, created, skipped, updated };
}

const PLUGIN_TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'project');
const NO_ANALYSIS_MSG = 'Bu projede henüz iş analizi yok. Yeni proje ise önce BRD (sdlc new-brd), mevcut sistem ise önce mevcut durum analizi (baseline) yapılmalı.';
const HAS_ANALYSIS_MSG = "Bu projede zaten bir BRD veya CR var; yeni değişiklikler için 'sdlc new-cr' kullanın.";
const HAS_BASELINE_MSG = "Mevcut durum analizi zaten var; normal 'sdlc new-cr' kullanın.";

// Türün açılış koşulu sağlanmıyorsa hata mesajı, sağlanıyorsa null (main güncel, branch'ler fetch edilmiş).
// baseline: mevcut kodlu projede baseline'ı yazacak CR (new-cr --baseline); yalnız baseline şablonken açılır.
function openError(root, kind, branches, { baseline = false } = {}) {
  // BF açmak için projede analiz (BRD/CR/baseline) aranmaz; hata düzeltmesi mevcut koda dayanır.
  if (kind === 'bf') return null;
  if (baseline) return baselineIsTemplate(root) ? null : HAS_BASELINE_MSG;
  const brd = hasBrd(root, branches);
  const cr = hasNonSetupCr(root, branches);
  if (kind === 'brd') return brd || cr ? HAS_ANALYSIS_MSG : null;
  return !brd && !cr && baselineIsTemplate(root) ? NO_ANALYSIS_MSG : null;
}

// Projenin şablonu; yoksa (eski kurulum) eklentinin şablonu.
function workTemplate(root, kind) {
  const rel = [...WORK_KINDS[kind].dir.split('/'), '_SABLON.md'];
  const own = path.join(root, ...rel);
  return fs.readFileSync(fs.existsSync(own) ? own : path.join(PLUGIN_TEMPLATES, ...rel), 'utf8');
}

// new-cr, new-brd ve new-bf ortak akışı: temiz ağaç, fetch, main'e ff, koşul, numara, branch, doküman, INDEX.
const TITLE_EXAMPLES = Object.freeze({
  cr: 'Siparişe indirim alanı ekle',
  brd: 'Eğitim kayıt sistemi',
  bf: 'Sipariş toplamı yanlış hesaplanıyor',
});

function openWorkItem(cwd, kind, title, { baseline = false } = {}) {
  const { prefix, dir, branch: branchPrefix } = WORK_KINDS[kind];
  const root = requireProject(cwd);
  if (!title) fail(`--title zorunlu. Örnek: sdlc new-${kind} --title "${TITLE_EXAMPLES[kind]}"`);
  const slug = slugify(title);
  if (!slug) fail('Başlıktan geçerli bir ad üretilemedi. Harf veya rakam içeren bir başlık verin.');
  // Kişi kodu ve sahibi main'e geçmeden denetlenir: hata kullanıcıyı başladığı dalda bırakır.
  // Fetch sahiplik taramasından önce yapılır (uzak dallar görülsün), yine de hiçbir checkout'tan önce.
  const name = userName(root);
  if (!name) fail(USER_NAME_MSG);
  const code = readCode(root);
  if (!code) fail(noCodeMsg(suggestCode(name)));
  if (!isValidCode(code)) fail(INVALID_CODE_MSG);
  requireCleanTree(root);

  const origin = hasOrigin(root);
  if (origin) gitRun(root, ['fetch', '--quiet', 'origin']);
  const owners = codeOwners(root).get(code);
  const otherOwner = owners ? [...owners].find((owner) => owner !== name) : undefined;
  if (otherOwner !== undefined) fail(codeTakenMsg(code, otherOwner));

  const startBranch = currentBranch(root);
  git(root, 'checkout', 'main');
  if (origin && hasOriginMain(root)) {
    const m = gitRun(root, ['merge', '--ff-only', 'origin/main']);
    if (!m.ok) fail(`Yerel main, uzak main ile uyumlu değil (hızlı ileri sarma yapılamadı): ${m.err}`);
  }

  const branches = branchNames(root);
  const blocked = openError(root, kind, branches, { baseline });
  if (blocked !== null) {
    // Reddedilen istek kullanıcıyı main'de bırakmasın: başladığı branch'e dön.
    if (startBranch && startBranch !== 'main') {
      const back = gitRun(root, ['checkout', startBranch]);
      if (!back.ok) fail(`${blocked}\n(Not: '${startBranch}' branch'ine geri dönülemedi, şu an main'desiniz: ${back.err})`);
    }
    fail(blocked);
  }
  const identity = `${nextCrNumber(root, branches)}${code}`;
  const branch = `${branchPrefix}/${identity}-${slug}`;
  git(root, 'checkout', '-b', branch);

  const docRel = `${dir}/${prefix}-${identity}-${slug}.md`;
  let md = workTemplate(root, kind)
    .replaceAll('{{NNN}}', () => identity)
    .replaceAll('{{BASLIK}}', () => title);
  const acan = `${name} (${code})`;
  if (md.includes('{{ACAN}}')) md = md.replaceAll('{{ACAN}}', () => acan);
  else if (/^Açan:/m.test(md)) md = md.replace(/^Açan:.*$/m, () => `Açan: ${acan}`);
  else md = md.replace(/^Durum:.*$/m, (line) => `${line}\nAçan: ${acan}`);
  fs.mkdirSync(path.join(root, ...dir.split('/')), { recursive: true });
  fs.writeFileSync(path.join(root, ...docRel.split('/')), md);
  writeIndexRow(root, { nnn: identity, title, status: 'Taslak', date: today(), prefix });
  return { kind, number: identity, branch, docPath: docRel };
}

const BASELINE_CR_TITLE = 'Mevcut sistem analizi';

function cmdNewCr({ opts }, cwd) {
  const baseline = flagOpt(opts, 'baseline');
  const title = strOpt(opts, 'title') ?? (baseline ? BASELINE_CR_TITLE : null);
  return openWorkItem(cwd, 'cr', title, { baseline });
}

function cmdNewBrd({ opts }, cwd) {
  return openWorkItem(cwd, 'brd', strOpt(opts, 'title'));
}

function cmdNewBf({ opts }, cwd) {
  return openWorkItem(cwd, 'bf', strOpt(opts, 'title'));
}

// Kişi kodu: değersiz çıktı mevcut ve önerilen kodu verir; --set kodu depo düzeyinde yazar.
function cmdKod({ opts }, cwd) {
  const root = requireProject(cwd);
  const name = userName(root);
  if (opts.set !== undefined) {
    const code = strOpt(opts, 'set');
    if (!code || !isValidCode(code)) fail(INVALID_CODE_MSG);
    if (!name) fail(USER_NAME_MSG);
    const owners = codeOwners(root).get(code);
    const otherOwner = owners ? [...owners].find((owner) => owner !== name) : undefined;
    if (otherOwner !== undefined) fail(codeTakenMsg(code, otherOwner));
    writeCode(root, code);
    return { code, name };
  }
  return { code: readCode(root), suggested: suggestCode(name), name };
}

// Numara değiştirme: dokümanı, başlığı, AC kimliklerini, INDEX satırını ve dal adını yeni kimliğe taşır.
const RENUMBER_HINT = "Numara değiştirme yalnızca bir CR, BRD veya BF branch'inde yapılabilir.";
const RENUMBER_TO_RE = new RegExp(`^${ID_PART_SRC}$`);
const RENUMBER_MERGED_MSG = 'Ana sürüme birleşmiş bir işin numarası değiştirilemez.';

function cmdRenumber({ opts }, cwd) {
  const root = requireProject(cwd);
  const cr = requireCr(root, RENUMBER_HINT);
  requireCleanTree(root);
  const branches = branchNames(root);

  let to;
  if (opts.to !== undefined) {
    const value = typeof opts.to === 'string' ? opts.to : '';
    if (!RENUMBER_TO_RE.test(value)) fail(`--to geçersiz: ${value} (ör. 016ma)`);
    to = value;
  } else {
    const code = readCode(root);
    if (!code) fail(noCodeMsg(suggestCode(userName(root))));
    if (!isValidCode(code)) fail(INVALID_CODE_MSG);
    const candidate = `${String(numberOf(cr.number)).padStart(3, '0')}${code}`;
    to = workIdInUse(root, cr.kind, candidate, branches) ? `${nextCrNumber(root, branches)}${code}` : candidate;
  }
  if (workIdInUse(root, cr.kind, to, branches)) fail(`${cr.prefix}-${to} zaten kullanılıyor.`);

  const md = fs.readFileSync(cr.docPath, 'utf8');
  const title = docTitle(md, null);
  // Aynı dosya adı başka bir işe ait olabilir (iki bağlantısız CR-016-indirim.md); yalnız başlık da
  // eşleşiyorsa iş ana sürüme birleşmiş sayılır. Karşılaştırma ref'i: origin/main yerel main'den yeniyse o.
  const ref = mainRef(root);
  if (isMergedIntoMain(root, cr.docPath, { prefix: cr.prefix, number: cr.number, title, ref })) fail(RENUMBER_MERGED_MSG);

  const { kind, prefix, branch } = cr;
  const { branch: branchPrefix } = WORK_KINDS[kind];
  const oldAbs = cr.docPath;
  const newAbs = path.join(path.dirname(oldAbs), replaceDocName(path.basename(oldAbs), prefix, cr.number, to));
  const oldRel = rel(root, oldAbs);
  const newRel = rel(root, newAbs);
  // Ana sürümde aynı yolda başka bir işin dokümanı varsa `git mv` onu bir yeniden adlandırma sayar ve
  // birleştirmede öteki işin dokümanını siler. Bu durumda yeni dosya ayrı yazılır, eski yol ana sürümün
  // sürümüne geri alınır.
  const samePathOtherWork = fileInRef(root, oldRel, ref);

  // INDEX satırı önce hesaplanır: satır başlıkla belirlenemiyorsa hiçbir dosya değiştirilmeden durulur.
  const indexRel = 'docs/analysis/INDEX.md';
  const indexPath = path.join(root, ...indexRel.split('/'));
  let indexAfter = null;
  if (fs.existsSync(indexPath)) {
    const before = fs.readFileSync(indexPath, 'utf8');
    try {
      const after = replaceIndexRow(before, prefix, cr.number, to, title);
      if (after !== before) indexAfter = after;
    } catch (e) {
      fail(e.message);
    }
  }

  // Önce test dosyaları (doküman hariç), sonra doküman: doküman testPaths altındaysa çift işlenmez.
  const { changed, skippedAcIds } = replaceAcIdsInFiles(root, loadConfig(root).testPaths, cr.number, to, { exclude: [oldAbs], ref });
  let newMd = replaceAcIds(replaceHeading(md, prefix, cr.number, to), cr.number, to);
  // Eski biçimdeki dokümanda Açan satırı yoksa ve yeni kimlik kişi kodu taşıyorsa başlık bloğuna eklenir.
  const newCode = to.slice(3);
  if (newCode !== '' && !/^Açan:/m.test(newMd)) {
    const name = userName(root);
    if (name) newMd = newMd.replace(/^Durum:.*$/m, (line) => `${line}\nAçan: ${name} (${newCode})`);
  }
  if (samePathOtherWork) {
    fs.writeFileSync(newAbs, newMd);
    git(root, 'checkout', ref, '--', oldRel);
  } else {
    git(root, 'mv', oldRel, newRel);
    fs.writeFileSync(newAbs, newMd);
  }
  if (indexAfter !== null) fs.writeFileSync(indexPath, indexAfter);

  git(root, 'add', '-A');
  git(root, 'commit', '-m', `chore: ${prefix}-${cr.number} → ${prefix}-${to} (renumber)`);

  const newBranch = replaceBranchName(branch, branchPrefix, cr.number, to);
  git(root, 'branch', '-m', newBranch);
  // Upstream eski dalı gösteriyor; hata (upstream yoksa) yok sayılır.
  gitRun(root, ['branch', '--unset-upstream']);

  // Atlanan kimlikler sessiz kalmasın: ana sürümde de bulunan kimlikleri kullanıcı elle kontrol etsin.
  for (const { file, ids } of skippedAcIds) {
    process.stderr.write(`Uyarı: şu dosyalarda ana sürümde de bulunan kimlikler değiştirilmedi; elle kontrol edin: ${file} (${ids.join(', ')})\n`);
  }

  return {
    from: cr.number,
    to,
    branch: newBranch,
    oldBranch: branch,
    docPath: newRel,
    changedFiles: [...new Set([
      newRel,
      ...(samePathOtherWork ? [oldRel] : []),
      ...changed,
      ...(indexAfter !== null ? [indexRel] : []),
    ])].sort(),
    skippedAcIds,
    pushed: false,
  };
}

function cmdApprove(_args, cwd) {
  const root = requireProject(cwd);
  const cr = requireCr(root, 'Onay yalnızca bir CR, BRD veya BF branch\'inde verilebilir.');
  const md = fs.readFileSync(cr.docPath, 'utf8');
  const current = readStatus(md);
  // BF'te kapsam büyüyüp Gerekiyor'a geçen işte onay, durumu değiştirmeden Onaylayan yazar.
  if (cr.kind === 'bf' && current !== 'Taslak'
    && hasStarter(md) && !hasApprover(md) && effectiveUserApproval(root, cr, md)) {
    const approver = userName(root);
    if (!approver) fail(USER_NAME_MSG);
    const date = today();
    try {
      fs.writeFileSync(cr.docPath, addApprover(md, approver, date));
    } catch (e) {
      fail(e.message);
    }
    return { kind: 'bf', number: cr.number, status: current, approver, date };
  }
  if (current !== 'Taslak') fail(`${itemId(cr)} zaten onaylı (durum: ${current ?? 'bilinmiyor'}).`);
  // Onay gerekmeyen Taslak BF'te sahte bir onay kaydı oluşturulmaz.
  if (cr.kind === 'bf' && !effectiveUserApproval(root, cr, md)) fail(bfNoApprovalNeededMsg(cr.number));
  const approver = userName(root);
  if (!approver) fail(USER_NAME_MSG);
  const date = updateCrDoc(root, cr, 'Onaylandı', { approver });
  return { kind: cr.kind, number: cr.number, status: 'Onaylandı', approver, date };
}

// BF'yi onaysız başlatır: yalnız BF dalında, Taslak durumda, etkin onay Gerekmiyor ve 4-6. bölümler doluyken.
function cmdBfStart(_args, cwd) {
  const root = requireProject(cwd);
  const state = crState(root);
  if (state.kind !== 'bf') fail(BF_ONLY_MSG);
  if (state.docPath === null) fail(bfDocMissingMsg(state.number));
  if (state.status === null) fail('Dokümanda "Durum:" satırı bulunamadı.');
  if (state.status !== 'Taslak') fail(bfAlreadyStartedMsg(state.number, state.status ?? 'bilinmiyor'));
  const md = fs.readFileSync(state.docPath, 'utf8');
  if (readUserApproval(md) === null) fail(bfInvalidApprovalLineMsg(state.number));
  if (effectiveUserApproval(root, state, md)) fail(bfNeedsApprovalMsg(state.number));
  if (unfilledSections(md).length > 0) fail(bfUnfilledMsg(state.number));
  const startedBy = userName(root);
  if (!startedBy) fail(USER_NAME_MSG);
  const date = today();
  let next;
  try {
    next = markStarted(md, startedBy, date);
  } catch (e) {
    fail(e.message);
  }
  fs.writeFileSync(state.docPath, next);
  const title = docTitle(md, workDocSlug(state.docPath, state.prefix));
  writeIndexRow(root, { nnn: state.number, title, status: 'Geliştirmede', date, prefix: state.prefix });
  return { kind: 'bf', number: state.number, status: 'Geliştirmede', startedBy, date };
}

function cmdSetStatus({ opts }, cwd) {
  const root = requireProject(cwd);
  const status = strOpt(opts, 'status');
  if (status === 'Onaylandı') fail(APPROVE_ONLY);
  if (!status || !SETTABLE_STATUSES.includes(status)) fail(`--status şu değerlerden biri olmalı: ${SETTABLE_STATUSES.join(', ')}`);
  const cr = requireCr(root, 'Durum yalnızca bir CR, BRD veya BF branch\'inde değiştirilebilir.');
  if (readStatus(fs.readFileSync(cr.docPath, 'utf8')) === 'Taslak') fail(APPROVE_ONLY);
  updateCrDoc(root, cr, status);
  return { kind: cr.kind, number: cr.number, status };
}

function cmdStatus(_args, cwd) {
  const root = requireProject(cwd);
  const { branch, cr } = currentCr(root);
  let userApproval = null;
  if (cr && cr.kind === 'bf') {
    const md = fs.readFileSync(cr.docPath, 'utf8');
    // Tek yönlü kilidi de yansıt: etkin onay gerekiyor ama Onaylayan yoksa durum bekliyor'dur.
    userApproval = effectiveUserApproval(root, { branch, docPath: cr.docPath }, md) && !hasApprover(md)
      ? 'bekliyor'
      : cr.userApproval;
  }
  return {
    project: loadConfig(root).name,
    branch,
    cr: cr && {
      kind: cr.kind,
      prefix: cr.prefix,
      number: cr.number,
      docPath: rel(root, cr.docPath),
      status: cr.status,
      ...(cr.kind === 'bf' ? { userApproval } : {}),
    },
    design: readDesign(root),
  };
}

function cmdMerge(_args, cwd) {
  const root = requireProject(cwd);
  const { branch, ...cr } = requireCr(root, 'Birleştirme yalnızca bir CR, BRD veya BF branch\'inden yapılabilir.');
  const md = fs.readFileSync(cr.docPath, 'utf8');
  // Çakışma denetimi durum/onay denetimlerinden önce: kullanıcı önce renumber yönergesini görsün.
  // Denetimden önce fetch edilir ki yerel main eski olsa da uzak main'deki iş görülsün; checkout yapılmaz,
  // böylece ret kullanıcıyı dalında bırakır. Ana sürümde aynı türde, aynı tam kimlikte ama başka dosya adlı
  // iş varsa birleştirme durur; dal değişmez.
  const origin = hasOrigin(root);
  if (origin) gitRun(root, ['fetch', '--quiet', 'origin']);
  const title = docTitle(md, workDocSlug(cr.docPath, cr.prefix));
  const conflict = findMainConflict(root, { ...cr, branch, title, ref: mainRef(root) });
  if (conflict !== null) {
    fail(`Ana sürümde aynı numaralı başka bir iş var (${itemId(cr)}: ${conflict.title}). Önce bu işin numarasını değiştirin: sdlc renumber`);
  }
  const status = readStatus(md);
  if (cr.kind === 'bf' && status === 'Taslak') fail(bfMergeNotStartedMsg(cr.number));
  if (!APPROVED_STATUSES.includes(status)) {
    fail(`${itemId(cr)} onaylanmadan birleştirilemez (durum: ${status ?? 'bilinmiyor'}). Önce 'sdlc approve' çalıştırın.`);
  }
  // Onay bekleyen Gerekiyor BF dala geçmeden reddedilir; kullanıcı BF dalında kalır.
  if (cr.kind === 'bf' && effectiveUserApproval(root, { branch, docPath: cr.docPath }, md) && !hasApprover(md)) {
    fail(bfMergeNeedsApprovalMsg(cr.number));
  }
  requireCleanTree(root);
  const config = loadConfig(root);

  git(root, 'checkout', 'main');
  // İş kalemi branch'ine dönüş; başarısızsa mesaja eklenecek not döner.
  const back = () => (gitRun(root, ['checkout', branch]).ok ? '' : `\nUyarı: '${branch}' branch'ine dönülemedi, şu an main üzerindesiniz.`);
  if (origin && hasOriginMain(root)) {
    const p = gitRun(root, ['pull', '--ff-only', 'origin', 'main']);
    if (!p.ok) fail(`Uzak main güncellenemedi (git pull başarısız): ${p.err}${back()}`);
  }

  // Testler main'in test komutuyla çalışır: CR kendi test komutunu değiştirerek kapıyı zayıflatamaz.
  // main'de ayar dosyası yoksa (kurulum CR'ı) CR'ınki kullanılır.
  let testCommand = config.testCommand;
  let testCommandChanged = false;
  const shown = gitRun(root, ['show', 'main:.sdlc/config.json']);
  if (shown.ok) {
    let mainCmd = null;
    try {
      const c = JSON.parse(shown.raw);
      if (c && typeof c.testCommand === 'string' && c.testCommand.trim() !== '') mainCmd = c.testCommand;
    } catch {
      mainCmd = null;
    }
    if (mainCmd === null) fail(`main'deki .sdlc/config.json okunamadı veya testCommand içermiyor; birleştirme yapılmadı.${back()}`);
    testCommandChanged = mainCmd !== config.testCommand;
    testCommand = mainCmd;
  }

  const before = git(root, 'rev-parse', 'HEAD');
  const merged = gitRun(root, ['merge', '--no-ff', '--no-edit', '-m', `Merge branch '${branch}' (${itemId(cr)})`, branch]);
  if (!merged.ok) {
    const files = gitRun(root, ['diff', '--name-only', '--diff-filter=U']).out.split(/\r?\n/).filter(Boolean);
    const abort = gitRun(root, ['merge', '--abort']);
    if (!abort.ok) {
      fail(`Birleştirme başarısız ve geri alınamadı (git merge --abort: ${abort.err}). main dalı yarım birleştirme durumunda olabilir, elle kontrol edin.`);
    }
    const reason = files.length ? `Çakışma var: ${files.join(', ')}` : `Birleştirme başarısız: ${merged.err}`;
    fail(`${reason}${back()}`);
  }

  const tests = runCommand(testCommand, root);
  if (!tests.ok) {
    const reset = gitRun(root, ['reset', '--hard', before]);
    if (!reset.ok || gitRun(root, ['rev-parse', 'HEAD']).out !== before) {
      fail(`Testler başarısız, ancak geri alma başarısız; main birleştirme commit'ini içeriyor, elle kontrol edin (hedef: ${before}). ${reset.err}`);
    }
    const tail = tests.output.split(/\r?\n/).slice(-40).join('\n');
    fail(`Testler başarısız, birleştirme geri alındı.${back()}\n${tail}`);
  }

  let pushed = false;
  if (origin) {
    const push = gitRun(root, ['push', 'origin', 'main']);
    if (!push.ok) fail(`Birleştirme yerelde tamamlandı ancak uzak depoya gönderilemedi (git push başarısız): ${push.err}`);
    pushed = true;
  }
  return { kind: cr.kind, number: cr.number, merged: true, commit: git(root, 'rev-parse', '--short', 'HEAD'), pushed, testCommandChanged };
}

const LESSONS_REL = 'docs/sdlc/lessons.md';
const LESSONS_TEMPLATE = path.join(PLUGIN_TEMPLATES, LESSONS_REL);

function cmdLesson({ opts }, cwd) {
  const root = requireProject(cwd);
  const context = strOpt(opts, 'context');
  const rule = strOpt(opts, 'rule');
  if (!context) fail('--context zorunludur (dersin çıktığı durum).');
  if (!rule) fail('--rule zorunludur (gelecekte uygulanacak genel kural).');
  const file = path.join(root, LESSONS_REL);
  const md = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : fs.readFileSync(LESSONS_TEMPLATE, 'utf8');
  const date = today();
  const who = userName(root) || 'bilinmiyor';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, appendLesson(md, { date, who, context, rule }));
  return { path: LESSONS_REL, date, who };
}

const RULES_TEMPLATE = path.join(PLUGIN_TEMPLATES, ...RULES_REL.split('/'));

// --- UI/UX tasarım komutları ---

function designStatus(root) {
  const { frontendPaths } = loadConfig(root);
  const { cr } = currentCr(root);
  const designApproval = cr?.kind === 'cr' ? readDesignApproval(fs.readFileSync(cr.docPath, 'utf8')) : null;
  return {
    frontendPaths,
    frontendCode: frontendCode(root, frontendPaths),
    design: readDesign(root),
    cr: cr && { kind: cr.kind, number: cr.number, designApproval },
  };
}

function cmdDesignStatus(_args, cwd) {
  return designStatus(requireProject(cwd));
}

// Eksik tasarım dosyalarını eklenti şablonlarından kopyalar; var olanlara dokunmaz, commit atmaz.
function cmdDesignInit(_args, cwd) {
  const root = requireProject(cwd);
  requireCr(root, "Tasarım dosyaları yalnız bir CR, BRD veya BF branch'inde oluşturulabilir.");
  return { created: copyDesignTemplates(root) };
}

function cmdDesignPaths({ opts }, cwd) {
  const root = requireProject(cwd);
  requireCr(root, 'Ön yüz yolları yalnız bir CR, BRD veya BF branch\'inde değiştirilebilir.');
  if (typeof opts.set !== 'string') fail('--set zorunlu. Örnek: sdlc design-paths --set "web/,app/ui/"');
  const frontendPaths = opts.set.split(',').map((s) => s.trim()).filter((s) => s !== '');
  try {
    validateFrontendPaths(frontendPaths);
  } catch (e) {
    fail(e.message);
  }
  const file = path.join(root, '.sdlc', 'config.json');
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`.sdlc/config.json okunamadı veya geçerli JSON değil: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) fail('.sdlc/config.json bir JSON nesnesi olmalı.');
  raw.frontendPaths = frontendPaths;
  fs.writeFileSync(file, JSON.stringify(raw, null, 2) + '\n');
  return { frontendPaths };
}

function cmdDesignRequired(_args, cwd) {
  const root = requireProject(cwd);
  const { cr } = currentCr(root);
  if (!cr || cr.kind !== 'cr') fail("Örnek sayfa onayı yalnız bir CR'da istenebilir.");
  const md = fs.readFileSync(cr.docPath, 'utf8');
  if (readDesignApproval(md) === 'Onaylandı') fail("Bu CR'ın örnek sayfası zaten onaylı.");
  fs.writeFileSync(cr.docPath, setDesignApproval(md, 'Bekliyor'));
  return { number: cr.number, designApproval: 'Bekliyor' };
}

function cmdDesignApprove(_args, cwd) {
  const root = requireProject(cwd);
  const approver = userName(root);
  if (!approver) fail('git user.name ayarlı değil. Önce: git config user.name "Adınız"');
  const date = today();
  const approved = [];

  const designFile = path.join(root, ...DESIGN_REL.split('/'));
  const designMd = fs.existsSync(designFile) ? fs.readFileSync(designFile, 'utf8') : null;
  const design = parseDesign(designMd);
  if (design.exists && design.status === 'Taslak') {
    fs.writeFileSync(designFile, setDesignStatus(designMd, 'Onaylandı', { approver, date }));
    approved.push('design');
  }

  const { cr } = currentCr(root);
  if (cr && cr.kind === 'cr') {
    const md = fs.readFileSync(cr.docPath, 'utf8');
    if (readDesignApproval(md) === 'Bekliyor') {
      fs.writeFileSync(cr.docPath, setDesignApproval(md, 'Onaylandı'));
      approved.push('cr');
    }
  }

  if (approved.length === 0) fail('Onay bekleyen bir tasarım yok.');
  return { approved, approver, date };
}

function cmdDesignReopen(_args, cwd) {
  const root = requireProject(cwd);
  const file = path.join(root, ...DESIGN_REL.split('/'));
  const md = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (!parseDesign(md).exists) fail('Yeniden açılacak bir tasarım yok.');
  fs.writeFileSync(file, clearApproval(setDesignStatus(md, 'Taslak')));
  return { status: 'Taslak' };
}

function cmdDesignRule({ opts }, cwd) {
  const root = requireProject(cwd);
  const context = strOpt(opts, 'context');
  const rule = strOpt(opts, 'rule');
  if (!context) fail('--context zorunludur (kuralın çıktığı durum).');
  if (!rule) fail('--rule zorunludur (gelecekte uygulanacak genel kural).');
  const file = path.join(root, ...RULES_REL.split('/'));
  const md = fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8')
    : fs.existsSync(RULES_TEMPLATE) ? fs.readFileSync(RULES_TEMPLATE, 'utf8') : '';
  const date = today();
  const who = userName(root) || 'bilinmiyor';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, appendLesson(md, { date, who, context, rule }));
  return { path: RULES_REL, date, who };
}

const SAMPLE_OUTSIDE_MSG = 'Örnek sayfa docs/design/ornekler/ altında olmalı.';

// Örnek sayfayı tarayıcıda açar. Gerçek yol (sembolik linkler çözülmüş) ornekler/ altında, bir dosya
// ve .html olmalı; açıcı başarısız olsa bile çıkış 0'dır (opened: false).
function cmdDesignOpen({ positional }, cwd) {
  const root = requireProject(cwd);
  const given = positional[0];
  if (given === undefined || given === '') fail('Kullanım: sdlc design-open <dosya>.');
  const file = path.resolve(root, given);
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    fail(`Örnek sayfa bulunamadı: ${file}`);
  }
  let samples = null;
  try {
    samples = fs.realpathSync(path.join(root, ...SAMPLES_REL.split('/')));
  } catch {
    samples = null;
  }
  const rel = samples === null ? null : path.relative(samples, real);
  const inside = rel !== null && rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  if (!inside) fail(SAMPLE_OUTSIDE_MSG);
  if (!fs.statSync(real).isFile()) fail(`Örnek sayfa bir dosya olmalı: ${file}`);
  if (path.extname(real).toLowerCase() !== '.html') fail('Örnek sayfa .html uzantılı olmalı.');
  return { path: file, opened: openFile(file) };
}

function cmdAcCheck(_args, cwd) {
  const root = requireProject(cwd);
  const cr = requireCr(root, 'Kabul kriterleri yalnızca bir CR, BRD veya BF branch\'inde kontrol edilebilir.');
  const { required, missing } = checkAcCoverage(root, cr.docPath, loadConfig(root).testPaths);
  if (missing.length) fail(`Testi olmayan kabul kriterleri: ${missing.join(', ')}`);
  return { kind: cr.kind, required, missing };
}

// Docker sözleşmesi denetimi (docker-check, preview): { file, deploy, cfg, violations }; compose dosyası yoksa ya da
// okunamazsa CliError.
function dockerContract(root) {
  const file = composeFile(root);
  if (file === null) fail("Proje kökünde docker-compose.yml (ya da compose.yml) yok. Docker sözleşmesi için önce bu dosya yazılmalı.");
  const { deploy } = loadConfig(root);
  let cfg;
  try {
    cfg = composeConfig(root, [file]);
  } catch (e) {
    if (e instanceof DockerError) fail(e.message);
    throw e;
  }
  return { file, deploy, cfg, violations: checkCompose(cfg, { service: deploy.service, port: deploy.port }) };
}

function cmdDockerCheck(_args, cwd) {
  const root = requireProject(cwd);
  const { file, deploy, cfg, violations } = dockerContract(root);
  if (violations.length) fail(violations.join('\n'));
  return { file, service: deploy.service, db: hasDb(cfg), violations };
}

const SECRETS_REL = '.sdlc/secrets.env';
const NO_ACCEPTANCE_MSG = 'Bu projede kabul testi komutu tanımlı değil; deploy (ve önizleme) kabul testleri olmadan yapılamaz.';
const SECRETS_NOT_IGNORED_MSG = "`.sdlc/secrets.env` gitignore'da değil; gizli değerler sürüm takibine girebilir. Önce bir CR içinde 'sdlc init --upgrade' çalıştırın.";

// Gizli değer dosyası yalnız git tarafından yok sayılıyorsa kullanılabilir.
function secretsIgnored(root) {
  return gitRun(root, ['check-ignore', '-q', '--', SECRETS_REL]).ok;
}

// Önizleme override'ı proje ağacına değil işletim sisteminin geçici dizinine yazılır; ağacı asla kirletmez.
function previewOverridePath(config) {
  return path.join(os.tmpdir(), `sdlc-${projectSlug(config)}-preview.override.yml`);
}

async function cmdPreview({ opts }, cwd) {
  const root = requireProject(cwd);
  const config = loadConfig(root);
  const project = `${projectSlug(config)}-preview`;

  if (flagOpt(opts, 'stop')) {
    const file = composeFile(root);
    if (file === null) fail('Proje kökünde docker-compose.yml (ya da compose.yml) yok.');
    const down = composeRun(root, ['-p', project, '-f', file, 'down', ...(flagOpt(opts, 'clean') ? ['-v'] : [])]);
    if (!down.ok) fail(`Önizleme durdurulamadı:\n${tail40(down.output)}`);
    return { stopped: true };
  }

  const approval = approvalError(crState(root));
  if (approval !== null) fail(approval);
  const cr = requireCr(root, 'Önizleme yalnızca bir CR, BRD veya BF branch\'inde çalışır.');
  if (!config.acceptanceCommand) fail(NO_ACCEPTANCE_MSG);
  const { file, deploy, violations } = dockerContract(root);
  if (violations.length) fail(violations.join('\n'));

  const secretsFile = path.join(root, ...SECRETS_REL.split('/'));
  const hasSecrets = fs.existsSync(secretsFile);
  if (hasSecrets && !secretsIgnored(root)) fail(SECRETS_NOT_IGNORED_MSG);

  const port = await freePort();
  const override = previewOverridePath(config);
  writeOverride(override, {
    service: deploy.service,
    hostPort: port,
    containerPort: deploy.port,
    envFile: hasSecrets ? SECRETS_REL : null,
  });
  const base = ['-p', project, '-f', file, '-f', override];
  const build = composeRun(root, [...base, 'build']);
  if (!build.ok) fail(`Docker build başarısız:\n${tail40(build.output)}`);
  const up = composeRun(root, [...base, 'up', '-d']);
  if (!up.ok) fail(`Docker up başarısız:\n${tail40(up.output)}`);

  const health = await waitHealthy(`http://127.0.0.1:${port}${config.healthPath}`);
  if (!health.ok) {
    fail(`Uygulama sağlıklı açılmadı (son durum: ${health.status ?? 'bağlanılamadı'}). Container'lar açık bırakıldı; günlük için: docker compose -p ${project} logs`);
  }

  const url = `http://localhost:${port}`;
  const accept = runCommand(config.acceptanceCommand, root, { BASE_URL: url });
  if (!accept.ok) fail(`Kabul testleri başarısız (önizleme ${url} adresinde açık bırakıldı, durum değişmedi):\n${tail40(accept.output)}`);

  let status = null;
  const current = readStatus(fs.readFileSync(cr.docPath, 'utf8'));
  if (current === 'Önizlemede') status = 'Önizlemede';
  else if (current === 'Onaylandı' || current === 'Geliştirmede') {
    const clean = gitRun(root, ['status', '--porcelain']).out === '';
    if (clean && unpushedFiles(root).length === 0) {
      updateCrDoc(root, cr, 'Önizlemede');
      git(root, 'add', '-A');
      git(root, 'commit', '-m', `docs(${itemId(cr)}): önizlemede`);
      if (hasOrigin(root)) {
        const push = gitRun(root, ['push', 'origin', cr.branch]);
        if (!push.ok) fail(`Durum yerelde güncellendi ancak uzak depoya gönderilemedi (git push başarısız): ${push.err}`);
      }
      status = 'Önizlemede';
    }
  }
  return { url, project, tests: 'passed', status };
}

// Uzak ilerleme satırları ("> ...") geldikçe stderr'e yazılır (arka planda çalışırken ilerleme görünsün).
const streamProgress = (l) => {
  if (l.startsWith('> ')) process.stderr.write(`${l}\n`);
};

// git archive HEAD tar akışını (bellekte toplamadan) sdlc-remote deploy'un stdin'ine verir.
async function streamDeploy(root, deployCfg, args) {
  const archive = gitSpawn(root, ['archive', '--format=tar', 'HEAD']);
  let archiveErr = '';
  archive.stderr.on('data', (d) => (archiveErr += d));
  const archived = new Promise((resolve) => {
    archive.on('error', (e) => resolve(e.message));
    archive.on('close', () => resolve(archiveErr.trim()));
  });
  let remote;
  try {
    remote = await runRemote(deployCfg, args, { input: archive.stdout, onLine: streamProgress });
  } finally {
    // Uzak taraf girdiyi okumadan kapandıysa git archive boruda beklemesin.
    if (archive.exitCode === null && archive.signalCode === null) archive.kill();
  }
  const err = await archived;
  if (remote.result === null && !remote.dropped && err !== '') fail(`Kaynak arşivi hazırlanamadı (git archive başarısız): ${err}`);
  return remote;
}

// Uzak çıktının son JSON satırı hariç metni + ssh stderr.
const remoteOutput = (r) => [...(r.result ? r.lines.slice(0, -1) : r.lines), r.stderr.trimEnd()].filter(Boolean).join('\n');

// Doğrulanan sürümü onaylar (sunucuda confirm) ve CR/BRD durumlarını Canlıda (dev) yapıp commit + push eder.
// skipStatuses: durumlar güncellenemiyorsa nedeni (confirm yine de yapılır). → { live, statusesUpdated }
async function confirmAndMarkLive(root, deploy, project, { url, release, skipStatuses = null }) {
  // confirm: sunucuda sürüm doğrulandı olarak işaretlenir; olmazsa deploy ve testler başarılı ama sürüm doğrulanmadı.
  let confirmError = null;
  try {
    const confirmed = await runRemote(deploy, ['confirm', project]);
    if (!confirmed.result?.ok) {
      confirmError = confirmed.result?.message
        ?? (confirmed.dropped ? 'sunucu bağlantısı koptu' : tail40(remoteOutput(confirmed)) || 'sunucudan sonuç alınamadı');
    }
  } catch (e) {
    if (!(e instanceof RemoteError)) throw e;
    confirmError = e.message;
  }
  if (confirmError !== null) {
    fail(`Deploy ve kabul testleri başarılı (${url}), ancak sunucuda sürüm onaylanamadı: ${confirmError}\nSürüm doğrulanmadı olarak kaldı; iş kalemlerinin durumu değiştirilmedi. ${UNVERIFIED_HINT}`);
  }
  if (skipStatuses !== null) return { live: [], statusesUpdated: false, note: skipStatuses };

  // Buradan sonra deploy tamamlanmış ve canlıdadır; durum güncellemesindeki hata bunu söyleyerek raporlanır.
  let live = [];
  try {
    live = markLive(root, today());
    if (live.length) {
      git(root, 'add', '--', 'docs/analysis');
      git(root, 'commit', '-m', `docs: ${live.join(', ')} ${LIVE_STATUS.toLocaleLowerCase('tr')}`);
      const push = gitRun(root, ['push', 'origin', 'main']);
      if (!push.ok) fail(`${live.join(', ')} durumu main'de commit edildi ancak uzak depoya gönderilemedi (git push başarısız): ${push.err}`);
    }
  } catch (e) {
    fail(`Deploy başarılı ve canlıda (${url}, sürüm ${release}); ancak iş kalemlerinin durumu güncellenemedi: ${e.message}`);
  }
  return { live, statusesUpdated: true };
}

// --- Deploy işlemleri (durum, doğrulama, elle geri alma, yedek bilgisi) ve sunucu/gizli değer komutları ---

const DEPLOY_OPS = ['status', 'verify', 'rollback', 'backup-info'];

function deployOp(opts) {
  const ops = DEPLOY_OPS.filter((o) => opts[o] !== undefined);
  if (ops.length > 1) fail(`Aynı anda yalnız bir işlem verilebilir: ${ops.map((o) => `--${o}`).join(', ')}.`);
  if (opts['with-db'] !== undefined && ops[0] !== 'rollback') fail("--with-db yalnız '--rollback' ile kullanılır.");
  return ops[0] ?? null;
}

// Projeyi, sunucu ayarını ve (betik sürümü denetlenmiş) uzak bağlantıyı hazırlar.
async function remoteContext(cwd) {
  const root = requireProject(cwd);
  const config = loadConfig(root);
  if (!config.deploy.host) fail('Bu projede sunucu tanımlı değil (.sdlc/config.json → deploy.host).');
  await ensureRemoteScript(config.deploy);
  return { root, config, deploy: config.deploy, project: projectSlug(config) };
}

// Uzak komutu çalıştırır; başarılıysa sonucu, değilse sunucunun mesajını (ya da çıktının sonunu) hata verir.
async function callRemote(deploy, args, opts = {}) {
  const r = await runRemote(deploy, args, { onLine: streamProgress, ...opts });
  if (r.result?.ok) return r.result;
  if (r.result) fail(r.result.message ?? 'Sunucu işlemi başarısız oldu.');
  fail(r.dropped
    ? "Sunucu bağlantısı koptu; sonuç alınamadı. Durumu 'sdlc deploy --status' ile kontrol edin."
    : `Sunucudan sonuç alınamadı.\n${tail40(remoteOutput(r))}`.trimEnd());
}

// Test/ortam için saniye cinsinden sağlık bekleme ayarı (SDLC_HEALTH_TIMEOUT / SDLC_HEALTH_INTERVAL).
function healthOptions() {
  const opts = {};
  const t = Number(process.env.SDLC_HEALTH_TIMEOUT);
  const i = Number(process.env.SDLC_HEALTH_INTERVAL);
  if (process.env.SDLC_HEALTH_TIMEOUT && t >= 0) opts.timeoutMs = t * 1000;
  if (process.env.SDLC_HEALTH_INTERVAL && i >= 0) opts.intervalMs = i * 1000;
  return opts;
}

const ROLLBACK_DB_HINT = 'Uygulama önceki sürüme döndü ama açılmadı; veritabanı yeni şemada kalmış olabilir. Veritabanını da geri almak için: sdlc deploy --rollback --with-db';

// durum satırındaki sürüm kimliği (YYYYMMDD-HHMMSS-<kısa-sha>) → yerel commit'in tam sha'sı.
function shaOfRelease(root, release) {
  const short = /-([0-9a-f]{7,40})$/.exec(release ?? '')?.[1];
  if (!short) fail(`Sunucudaki sürüm kimliğinden commit okunamadı: ${release ?? '(yok)'}.`);
  const resolve = () => gitRun(root, ['rev-parse', '--verify', '--quiet', `${short}^{commit}`]);
  let r = resolve();
  if (!r.ok) {
    gitRun(root, ['fetch', '--quiet', 'origin']);
    r = resolve();
  }
  if (!r.ok) fail(`Sunucudaki sürümün commit'i (${short}) yerel depoda yok. Önce 'git pull' ile güncelleyin.`);
  return r.out;
}

async function opVerify(root, config, deploy, project) {
  if (!config.acceptanceCommand) fail(NO_ACCEPTANCE_MSG);
  const st = await callRemote(deploy, ['status', project]);
  if (st.verified !== false) fail('Sunucuda doğrulanmayı bekleyen sürüm yok (mevcut sürüm zaten doğrulanmış).');
  if (!st.url) fail('Sunucu durumunda adres (url) yok; doğrulama yapılamadı.');
  const sha = shaOfRelease(root, st.current);
  const verify = await verifyLive(root, { url: st.url, sha, acceptanceCommand: config.acceptanceCommand });
  if (!verify.ok) {
    const out = verify.output?.trim() ? `\nSon çıktı:\n${tail40(verify.output.trimEnd())}` : '';
    fail(`${verify.message} Sürüm doğrulanmadı; geri alınmadı. ${UNVERIFIED_HINT}${out}`);
  }
  // Durumlar yalnız main'de, temiz ağaçta, origin varken commit + push edilebilir.
  let skip = null;
  const branch = currentBranch(root);
  if (branch !== 'main') skip = `Sürüm doğrulandı ve onaylandı; ancak iş kalemlerinin durumu güncellenemedi: şu anki branch ${branch ?? '(yok)'}, durum güncellemesi yalnız main'de yapılır. main'e geçip (temiz ağaçta) yeniden deploy edildiğinde durumlar Canlıda (dev) olur.`;
  else if (gitRun(root, ['status', '--porcelain']).out !== '') skip = 'Sürüm doğrulandı ve onaylandı; ancak çalışma dizininde kaydedilmemiş değişiklikler var, iş kalemlerinin durumu güncellenmedi. Değişiklikleri commit edip main\'den yeniden deploy edildiğinde durumlar Canlıda (dev) olur.';
  else if (!hasOrigin(root)) skip = 'Sürüm doğrulandı ve onaylandı; ancak ortak git deposu (origin) yok, iş kalemlerinin durumu güncellenmedi.';
  else if (git(root, 'rev-parse', 'HEAD') !== sha) {
    skip = `Sürüm doğrulandı ve onaylandı; ancak sunucudaki sürüm (${sha.slice(0, 7)}) yerel main'in ucu (${git(root, 'rev-parse', '--short', 'HEAD')}) değil, iş kalemlerinin durumu güncellenmedi (deploy edilmemiş işler canlı işaretlenmesin). Durumlar sonraki başarılı deploy'da Canlıda (dev) olur.`;
  } else {
    const fetched = gitRun(root, ['fetch', '--quiet', 'origin']);
    const om = gitRun(root, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main']);
    if (!fetched.ok || !om.ok || om.out !== sha) {
      skip = "Sürüm doğrulandı ve onaylandı; ancak yerel main, origin/main ile aynı değil, iş kalemlerinin durumu güncellenmedi. 'git pull' / 'git push' ile eşitleyip yeniden deploy edildiğinde durumlar Canlıda (dev) olur.";
    }
  }
  const done = await confirmAndMarkLive(root, deploy, project, { url: st.url, release: st.current, skipStatuses: skip });
  return { verified: true, live: done.live, ...(done.statusesUpdated ? {} : { statusesUpdated: false, note: done.note }) };
}

// İlk deploy'da geri dönülecek sürüm yoksa sunucu ortamı kapatır: { firstDeploy:true, current:null, message }.
const isClosedFirstDeploy = (r) => r.firstDeploy === true || (r.current === null && r.previousHealthy === null);
const closedResult = (r) => ({
  current: null,
  dbRestored: false,
  firstDeploy: true,
  message: r.message ?? 'İlk deploy başarısız, ortam kapatıldı.',
});

async function opRollback(config, deploy, project, withDb) {
  if (withDb) {
    const r = await callRemote(deploy, ['rollback', project]);
    if (isClosedFirstDeploy(r)) return closedResult(r);
    if (r.previousHealthy === false) fail(`Geri alma tamamlandı (veritabanı dahil, sürüm ${r.current}), ancak önceki sürüm açılmadı; sunucu kontrol edilmeli.`);
    return { current: r.current, dbRestored: r.dbRestored === true, backup: r.backup ?? null, backupDate: r.backupDate ?? null };
  }
  const r = await callRemote(deploy, ['rollback', project, '--app-only']);
  if (isClosedFirstDeploy(r)) return closedResult(r);
  const st = await callRemote(deploy, ['status', project]);
  const health = r.previousHealthy === false || !st.url ? { ok: false } : await waitHealthy(`${st.url}${config.healthPath}`, healthOptions());
  if (!health.ok) fail(ROLLBACK_DB_HINT);
  return { current: r.current, dbRestored: false };
}

async function runDeployOp(op, opts, cwd) {
  const { root, config, deploy, project } = await remoteContext(cwd);
  if (op === 'status') return { ...(await callRemote(deploy, ['status', project])), project };
  if (op === 'backup-info') return callRemote(deploy, ['backup-info', project]);
  if (op === 'verify') return opVerify(root, config, deploy, project);
  return opRollback(config, deploy, project, opts['with-db'] === true);
}

const subActionError = (cmd, actions) => fail(`Geçerli ${cmd} eylemleri: ${actions.join(', ')}.`);

async function cmdEnv({ positional }, cwd) {
  const [action] = positional;
  if (action !== 'set') subActionError('env', ['set']);
  const root = requireProject(cwd);
  if (!secretsIgnored(root)) fail(SECRETS_NOT_IGNORED_MSG);
  const file = path.join(root, ...SECRETS_REL.split('/'));
  if (!fs.existsSync(file)) fail(`Gizli değerler dosyası yok: ${SECRETS_REL}`);
  const content = fs.readFileSync(file);
  const { deploy, project } = await remoteContext(cwd);
  const r = await callRemote(deploy, ['env-set', project], { input: content });
  return { keys: r.keys };
}

const SERVER_ACTIONS = { 'add-key': serverAddKey, setup: serverSetup };

const SETUP_USAGE = 'Kullanım: sdlc server setup --host <ip> --email <e-posta> [--key <açık anahtar dosyası>].';
const RE_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const RE_PUBKEY = /^(ssh|ecdsa)-[A-Za-z0-9@.-]+ [A-Za-z0-9+/]+=*( [^\x00-\x1f]*)?$/;

// --key verilmişse onu, yoksa ~/.ssh/id_ed25519.pub → ~/.ssh/id_rsa.pub sırasıyla okur.
function readSetupKey(cwd, keyOpt) {
  let file = null;
  if (keyOpt === true) fail(SETUP_USAGE);
  if (typeof keyOpt === 'string') {
    file = path.resolve(cwd, keyOpt);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) fail(`Anahtar dosyası bulunamadı: ${keyOpt}`);
  } else {
    for (const name of ['id_ed25519.pub', 'id_rsa.pub']) {
      const candidate = path.join(os.homedir(), '.ssh', name);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        file = candidate;
        break;
      }
    }
    if (file === null) fail('SSH anahtarı bulunamadı (~/.ssh/id_ed25519.pub ya da ~/.ssh/id_rsa.pub); --key ile açık anahtar dosyasını verin.');
  }
  const key = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/^\uFEFF/, '').replace(/\s+$/, '');
  if (/[\r\n]/.test(key) || !RE_PUBKEY.test(key)) fail('Geçersiz public key: ssh- ya da ecdsa- ile başlayan tek satır olmalı.');
  return key;
}

// Sunucu kurulumu proje dışında da çalışır (requireProject yok); bağlantı root@host iledir.
async function serverSetup({ opts }, cwd) {
  const { host, email } = opts;
  if (typeof host !== 'string' || host.trim() === '') fail(SETUP_USAGE);
  if (typeof email !== 'string' || email.trim() === '') fail(SETUP_USAGE);
  if (!RE_EMAIL.test(email)) fail(`Geçersiz e-posta adresi: ${email}`);
  const key = readSetupKey(cwd, opts.key);
  const r = await runSetup(host, { email, pubkeyB64: Buffer.from(key, 'utf8').toString('base64') });
  const tail = tail40(remoteOutput(r));
  if (r.dropped) {
    fail(`Sunucu bağlantısı koptu; kurulum sonucu alınamadı.${tail ? `\nSon çıktı:\n${tail}` : ''}`);
  }
  if (!r.result) fail(`Sunucu kurulumu yanıtı okunamadı.${tail ? `\nSon çıktı:\n${tail}` : ''}`);
  if (!r.result.ok) {
    const where = r.result.step ? `${r.result.step} adımı: ` : '';
    fail(`Sunucu kurulumu başarısız (${where}${r.result.message || 'neden bildirilmedi'}).${tail ? `\nSon çıktı:\n${tail}` : ''}`);
  }
  return { ...r.result, host };
}

async function serverAddKey({ positional }, cwd) {
  const [, keyFile] = positional;
  if (!keyFile) fail('Kullanım: sdlc server add-key <dosya> (açık anahtar dosyası, ör. ~/.ssh/id_ed25519.pub).');
  const abs = path.resolve(cwd, keyFile);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) fail(`Anahtar dosyası bulunamadı: ${keyFile}`);
  const key = fs.readFileSync(abs);
  const { deploy } = await remoteContext(cwd);
  const r = await callRemote(deploy, ['add-key'], { input: key });
  return { added: r.added };
}

function cmdServer(args, cwd) {
  const action = SERVER_ACTIONS[args.positional[0]];
  if (!action) subActionError('server', Object.keys(SERVER_ACTIONS));
  return action(args, cwd);
}

async function cmdDeploy({ opts }, cwd) {
  const op = deployOp(opts);
  if (op) return runDeployOp(op, opts, cwd);
  const root = requireProject(cwd);
  const config = loadConfig(root);
  const branch = currentBranch(root);
  if (branch !== 'main') {
    fail(`Deploy yalnız ana sürümden (main) yapılır. Şu anki branch: ${branch ?? '(yok)'}. Önce işi birleştirin ('sdlc merge').`);
  }
  requireCleanTree(root);
  if (!hasOrigin(root)) fail('Deploy için ortak git deposu (origin) gerekli.');
  const fetched = gitRun(root, ['fetch', '--quiet', 'origin']);
  if (!fetched.ok) fail(`Uzak depo okunamadı (git fetch başarısız): ${fetched.err}`);
  const sha = git(root, 'rev-parse', 'HEAD');
  const originMain = gitRun(root, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main']);
  if (!originMain.ok || originMain.out !== sha) {
    fail("Yerel main, origin/main ile aynı değil. Önce 'git pull' / 'git push' ile eşitleyin; deploy yapılmadı.");
  }
  const { deploy } = config;
  if (!deploy.host) fail('Bu projede sunucu tanımlı değil (.sdlc/config.json → deploy.host).');
  if (!config.acceptanceCommand) fail(NO_ACCEPTANCE_MSG);
  const { violations } = dockerContract(root);
  if (violations.length) fail(violations.join('\n'));
  const tests = runCommand(config.testCommand, root);
  if (!tests.ok) fail(`Testler başarısız; deploy yapılmadı (sunucuya bağlanılmadı).\n${tail40(tests.output)}`);

  await ensureRemoteScript(deploy);
  const { domain, https } = await dnsDecision(config.domain, deploy.host);
  const project = projectSlug(config);
  const release = releaseId(new Date(), git(root, 'rev-parse', '--short', 'HEAD'));
  const args = [
    'deploy', project, release,
    '--service', deploy.service, '--port', String(deploy.port), '--health', config.healthPath,
    ...(domain ? ['--domain', domain] : []), ...(https ? ['--https'] : []),
    '--by', userName(root) || 'bilinmiyor',
  ];
  const remote = await streamDeploy(root, deploy, args);
  if (!remote.result?.ok) fail(deployFailureMessage(remote.result, remoteOutput(remote)));
  const { url } = remote.result;

  const verify = await verifyLive(root, { url, sha, acceptanceCommand: config.acceptanceCommand });
  if (!verify.ok) {
    process.stderr.write(`> ${verify.message} Geri alınıyor (veritabanı dahil)\n`);
    let rb;
    try {
      rb = await runRemote(deploy, ['rollback', project], { onLine: streamProgress });
    } catch (e) {
      if (!(e instanceof RemoteError)) throw e;
      rb = e.message;
    }
    fail(rollbackReport(verify, rb));
  }

  const { live } = await confirmAndMarkLive(root, deploy, project, { url, release: remote.result.release ?? release });
  const r = remote.result;
  return { url, release: r.release ?? release, sha, https: r.https === true, dns: r.dns ?? null, cert: r.cert ?? null, tests: 'passed', live, rolledBack: false };
}

export const COMMANDS = {
  bg: cmdBg,
  init: cmdInit,
  'new-cr': cmdNewCr,
  'new-brd': cmdNewBrd,
  'new-bf': cmdNewBf,
  kod: cmdKod,
  renumber: cmdRenumber,
  'bf-start': cmdBfStart,
  approve: cmdApprove,
  'set-status': cmdSetStatus,
  status: cmdStatus,
  merge: cmdMerge,
  lesson: cmdLesson,
  'design-status': cmdDesignStatus,
  'design-init': cmdDesignInit,
  'design-paths': cmdDesignPaths,
  'design-required': cmdDesignRequired,
  'design-approve': cmdDesignApprove,
  'design-reopen': cmdDesignReopen,
  'design-rule': cmdDesignRule,
  'design-open': cmdDesignOpen,
  'ac-check': cmdAcCheck,
  'docker-check': cmdDockerCheck,
  preview: cmdPreview,
  deploy: cmdDeploy,
  env: cmdEnv,
  server: cmdServer,
};

// Senkron işleyici için sayı, async işleyici için Promise<sayı> döner.
export function main(argv, cwd = process.cwd()) {
  const [sub, ...rest] = argv;
  const handler = COMMANDS[sub];
  if (!handler) {
    process.stderr.write(`Bilinmeyen alt komut: ${sub ?? '(yok)'}\nKullanılabilir alt komutlar: ${Object.keys(COMMANDS).join(', ')}\n`);
    return 1;
  }
  const ok = (result) => {
    if (result?.[BG_OUTCOME]) {
      process.stdout.write(JSON.stringify(result.result) + '\n');
      return result.exitCode;
    }
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    return 0;
  };
  const bad = (e) => {
    const known = e instanceof CliError || e instanceof RemoteError || e instanceof AmbiguousIndexRowError;
    process.stderr.write(`${known ? e.message : `Beklenmeyen hata: ${e.message}`}\n`);
    return 1;
  };
  try {
    const result = sub === 'bg' ? handler({ raw: rest }, cwd) : handler(parseArgs(rest), cwd);
    return result instanceof Promise ? result.then(ok, bad) : ok(result);
  } catch (e) {
    return bad(e);
  }
}

process.exitCode = await main(process.argv.slice(2));
