import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS = ['sdlc', 'brd-analysis', 'cr-analysis', 'baseline-analysis', 'bugfix', 'project-feedback', 'project-init', 'deploy', 'server-setup', 'ui-design'];
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const skill = (name) => read(`skills/${name}/SKILL.md`);

function frontmatter(md) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(md);
  assert.ok(m, 'YAML frontmatter yok');
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (kv) fields[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return fields;
}

// bin/sdlc.mjs içe aktarıldığında main() çalışır; bu yüzden COMMANDS tablosu kaynaktan okunur.
// Dönüş: alt komut → o komutun işleyici fonksiyonunun gövdesi (bayraklar orada strOpt/flagOpt/opts ile okunur).
function functionBody(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start !== -1, `işleyici bulunamadı: ${name}`);
  const next = src.slice(start + 1).search(/\n(?:function |const |export )/);
  return next === -1 ? src.slice(start) : src.slice(start, start + 1 + next);
}

function commandTable() {
  const src = read('bin/sdlc.mjs');
  const block = /export const COMMANDS = \{([\s\S]*?)\};/.exec(src);
  assert.ok(block, 'COMMANDS tablosu bulunamadı');
  const table = new Map();
  for (const m of block[1].matchAll(/^\s*'?([a-z-]+)'?\s*:\s*(\w+)/gm)) {
    table.set(m[1], functionBody(src, m[2]));
  }
  // server alt eylemleri ve deploy işlemleri ayrı işleyicilerde; bayrakları orada okunur.
  table.set('server setup', functionBody(src, 'serverSetup'));
  table.set('server add-key', functionBody(src, 'serverAddKey'));
  // bg bayraklarını cmdBg değil lib/bg.mjs'teki parseBgArgs okur; iki gövde birlikte denetlenir.
  table.set('bg', `${table.get('bg')}\n${functionBody(read('lib/bg.mjs'), 'parseBgArgs')}`);
  const deployOps = /const DEPLOY_OPS = \[[^\]]*\];/.exec(src)?.[0] ?? '';
  table.set('deploy', [
    'cmdDeploy', 'deployOp', 'runDeployOp', 'opVerify', 'opRollback',
  ].map((name) => functionBody(src, name)).join('\n') + deployOps);
  return table;
}

for (const name of SKILLS) {
  test(`${name}: frontmatter name klasör adıyla aynı, description yeterli`, () => {
    const md = skill(name);
    const fm = frontmatter(md);
    assert.equal(fm.name, name);
    assert.ok((fm.description ?? '').length >= 40, 'description en az 40 karakter olmalı');
    const lines = md.split(/\r?\n/).length;
    assert.ok(lines >= 40 && lines <= 180, `${name} odaklı kalmalı (${lines} satır)`);
  });

  test(`${name}: sade Türkçe iletişim kuralı ve CLI sözleşmesi`, () => {
    const md = skill(name);
    assert.match(md, /sade Türkçe/);
    assert.match(md, /SDLC aracı:/);
    assert.doesNotMatch(md, /\p{Extended_Pictographic}/u, 'emoji kullanılmamalı');
  });
}

test('cr-analysis: approve, INDEX.md ve baseline geçer; onay açık olmalı', () => {
  const md = skill('cr-analysis');
  for (const s of ['approve', 'INDEX.md', 'baseline', 'new-cr', 'project-feedback', 'onaylıyorum', 'AC-<NNN>-<NN>', 'Given', 'When', 'Then']) {
    assert.ok(md.includes(s), `cr-analysis "${s}" içermeli`);
  }
});

test('sdlc: superpowers:writing-plans ve diğer skill yönlendirmeleri geçer', () => {
  const md = skill('sdlc');
  for (const s of ['superpowers:writing-plans', 'project-init', 'baseline-analysis', 'brd-analysis', 'new-brd', 'cr-analysis', 'status', 'merge', 'ac-check', 'Aktif iş']) {
    assert.ok(md.includes(s), `sdlc "${s}" içermeli`);
  }
  const desc = frontmatter(md).description;
  for (const s of ['CR', 'change request', 'şunu istiyorum', 'yeni özellik']) assert.ok(desc.includes(s), `description "${s}" içermeli`);
});

test('bugfix: hatayı tekrarlar, onay kararını verir, kapsamı korur ve birleştirme sorar', () => {
  const md = skill('bugfix');
  for (const s of [
    'superpowers:systematic-debugging', 'new-bf --title', 'bf-start',
    'Kullanıcı onayı: Gerekmiyor', 'Kullanıcı onayı: Gerekiyor', 'Emin değilsen Gerekiyor seç',
    'plan dosyası yazılmaz', 'Baseline güncellenmez', 'ac-check', 'Kod incelemesi (zorunlu',
    'Ana sürüme birleştireyim mi?', 'superpowers:test-driven-development', 'cr-analysis', 'lesson',
  ]) {
    assert.ok(md.includes(s), `bugfix "${s}" içermeli`);
  }
});

test('kişi kodu: sdlc renumber ve kod --set; iş açan skill\'ler kod --set anar', () => {
  const sdlcMd = skill('sdlc');
  for (const s of ['renumber', 'kod --set']) assert.ok(sdlcMd.includes(s), `sdlc "${s}" içermeli`);
  for (const name of ['cr-analysis', 'brd-analysis', 'bugfix']) {
    assert.ok(skill(name).includes('kod --set'), `${name} "kod --set" içermeli`);
  }
});

test('sdlc ve cr-analysis yazılım hatasını bugfix\'e yönlendirir', () => {
  const sdlcMd = skill('sdlc');
  for (const s of ['bugfix', 'bf/']) assert.ok(sdlcMd.includes(s), `sdlc "${s}" içermeli`);
  assert.ok(skill('cr-analysis').includes('bugfix'), 'cr-analysis "bugfix" içermeli');
});

test('akış boşlukları: durum yönlendirmesi, push, onay koruması', () => {
  const sdlcMd = skill('sdlc');
  for (const s of ['`Geliştirmede`', '`Önizlemede`', 'docs/superpowers/plans', 'git push -u origin <branch>', '`_SABLON.md` hariç']) {
    assert.ok(sdlcMd.includes(s), `sdlc "${s}" içermeli`);
  }
  // Baseline reddedilirse çıkmaz sokak olmamalı: bir sonraki istekte yeniden önerilir.
  assert.ok(!sdlcMd.includes('Aynı oturumda tekrar sorma'), 'sdlc baseline sorusunu bastırmamalı');
  const base = skill('baseline-analysis');
  assert.ok(!base.includes('Kullanıcı istemezse dur.'), 'baseline-analysis reddedilince yalnızca durmamalı');
  for (const s of ['bu doküman yazıldıktan sonra', 'bir sonraki istekte']) assert.ok(base.includes(s), `baseline-analysis "${s}" içermeli`);
  const cr = skill('cr-analysis');
  assert.ok(cr.indexOf('sdlc.mjs" status') !== -1 && cr.indexOf('sdlc.mjs" status') < cr.indexOf('sdlc.mjs" approve'), 'cr-analysis approve öncesi status kontrol etmeli');
  assert.ok(cr.includes('git stash'));
  const brd = skill('brd-analysis');
  assert.ok(brd.indexOf('sdlc.mjs" status') !== -1 && brd.indexOf('sdlc.mjs" status') < brd.indexOf('sdlc.mjs" approve'), 'brd-analysis approve öncesi status kontrol etmeli');
  // Üç skill'de aynı sıra: approve → set-status Geliştirmede → writing-plans
  for (const md of [sdlcMd, cr, brd]) {
    const i = md.indexOf('set-status --status Geliştirmede');
    assert.ok(i !== -1 && i < md.indexOf('superpowers:writing-plans', i), 'set-status writing-plans\'ten önce gelmeli');
  }
  const fb = skill('project-feedback');
  assert.ok(fb.indexOf('new-cr') < fb.indexOf('Önce hatayı düzelt'), 'project-feedback main kontrolü düzeltmeden önce gelmeli');
  assert.ok(fb.includes('sdlc.mjs" merge'));
  const init = skill('project-init');
  for (const s of ['.gitignore', 'Testler başarısızsa', 'git status --porcelain']) assert.ok(init.includes(s), `project-init "${s}" içermeli`);
});

test('project-feedback ve project-init gerekli komutları anar', () => {
  assert.ok(skill('project-feedback').includes('lesson --context'));
  const init = skill('project-init');
  for (const s of ['git init -b main', 'init --name', '--test-command', 'merge']) assert.ok(init.includes(s), `project-init "${s}" içermeli`);
});

test('skill\'lerde anılan her sdlc.mjs alt komutu ve bayrağı CLI\'de var', () => {
  const commands = commandTable();
  let seen = 0;
  for (const name of SKILLS) {
    for (const m of skill(name).matchAll(/sdlc\.mjs"?\s+([a-z][a-z-]*)(?:\s+([a-z][a-z-]*))?([^`\n]*)/g)) {
      seen++;
      const sub = m[1] === 'server' && m[2] ? `server ${m[2]}` : m[1];
      assert.ok(commands.has(sub), `${name}: bilinmeyen alt komut "${sub}"`);
      for (const f of m[3].matchAll(/--([a-z][a-z-]*)/g)) {
        const body = commands.get(sub);
        assert.ok(
          body.includes(`strOpt(opts, '${f[1]}')`) || body.includes(`flagOpt(opts, '${f[1]}')`)
            || body.includes(`'${f[1]}'`) || body.includes(`opts.${f[1]}`),
          `${name}: "${sub}" için bilinmeyen bayrak --${f[1]}`,
        );
      }
    }
  }
  assert.ok(seen >= 8, 'skill\'ler CLI komutlarını tam yolla anmalı');
});

test('sdlc: arka plan işleri bölümü sdlc bg, süre sınırı, girdi ve betik kurallarını anar', () => {
  const md = skill('sdlc');
  assert.ok(md.includes('## Arka plan işleri'), 'arka plan bölümü yok');
  const section = md.slice(md.indexOf('## Arka plan işleri'));
  for (const s of ['sdlc.mjs" bg', '--timeout', '--input', 'set -euo pipefail', '< /dev/null', 'timedOut', 'failedOn']) {
    assert.ok(section.includes(s), `sdlc arka plan bölümü "${s}" içermeli`);
  }
});

test('skill\'lerde alıntılanan hook mesajları hook kaynaklarında birebir var', () => {
  const hooks = ['hooks/guard-commit.mjs', 'hooks/guard-edit.mjs', 'hooks/guard-remote.mjs', 'hooks/session-start.mjs', 'lib/cr.mjs', 'lib/design.mjs'].map(read).join('\n');
  for (const name of SKILLS) {
    for (const m of skill(name).matchAll(/^> "(.+)"$/gm)) {
      const fixed = m[1].split(/<NNN>|<PREFIX>/);
      for (const part of fixed) assert.ok(hooks.includes(part), `${name}: hook mesajı bulunamadı: ${part}`);
    }
  }
});

test('cr-analysis: Onaylandı durumunda onay geliştirmeye geçirir; INDEX modül hücresi doldurulur', () => {
  const md = skill('cr-analysis');
  const onay = md.slice(md.indexOf('## Onay'), md.indexOf('## Geliştirmeye geçiş'));
  assert.match(onay, /`Onaylandı` ise[^`]*"Geliştirmeye geçiş"/);
  assert.match(onay, /`Geliştirmede` veya `Önizlemede` ise[\s\S]*birleştirme adımına/);
  assert.ok(md.includes('Etkilenen modüller'));
  const sdlcMd = skill('sdlc');
  assert.ok(sdlcMd.includes('Çakışma var') && sdlcMd.includes('git merge main'));
});

test('brd-analysis: yeni ürünün ilk analizi; açık onay, kabul kriterleri, sonrası baseline', () => {
  const md = skill('brd-analysis');
  for (const s of ['new-brd', 'approve', 'INDEX.md', 'Etkilenen modüller', 'superpowers:writing-plans', 'onaylıyorum', '"Tamam"', 'AC-<NNN>-<NN>', 'Given', 'When', 'Then', 'project-feedback', 'baseline-analysis', "BRD'den türet", 'tek soru', 'git push -u origin <branch>']) {
    assert.ok(md.includes(s), `brd-analysis "${s}" içermeli`);
  }
  for (let i = 1; i <= 12; i++) assert.match(md, new RegExp(`\\b${i}\\. [A-ZÇĞİÖŞÜ]`), `brd-analysis ${i}. bölümü anmalı`);
  const onay = md.slice(md.indexOf('## Onay'), md.indexOf('## Geliştirmeye geçiş'));
  assert.match(onay, /`Onaylandı` ise[^`]*"Geliştirmeye geçiş"/);
  assert.match(onay, /`Geliştirmede` veya `Önizlemede` ise[\s\S]*birleştirme adımına/);
});

test('sdlc: iş yokken proje durumuna göre BRD, baseline veya CR; brd/ rotaları CR ile aynı', () => {
  const md = skill('sdlc');
  for (const s of ['`cr.kind`', 'brd/', 'brd-analysis', 'baseline-analysis', 'cr-analysis']) assert.ok(md.includes(s), `sdlc "${s}" içermeli`);
  assert.doesNotMatch(md, /İlk analiz \(CR-001\)/, 'eski şablon cümlesine bağlı kalmamalı');
  assert.doesNotMatch(md, /Aktif CR/);
});

test('cr-analysis okuma sırası INDEX → BRD → baseline → CR\'lar; iş analizi yoksa sdlc\'ye döner', () => {
  const md = skill('cr-analysis');
  const order = ['docs/analysis/INDEX.md', 'docs/analysis/brd/', 'docs/analysis/baseline/', 'docs/analysis/cr/', 'docs/sdlc/lessons.md'].map((s) => md.indexOf(s));
  assert.ok(order.every((i, k) => i !== -1 && (k === 0 || order[k - 1] < i)), `okuma sırası yanlış: ${order}`);
  assert.ok(md.includes('henüz iş analizi yok'));
});

test('baseline-analysis BRD\'den türet modu; project-init sonraki adımı söyler', () => {
  const bl = skill('baseline-analysis');
  assert.ok(bl.includes("BRD'den türet") && bl.includes('docs/analysis/brd/'));
  assert.ok(bl.includes('sdlc.mjs" new-cr --baseline'), 'mevcut koddan modu new-cr --baseline kullanmalı');
  const init = skill('project-init');
  assert.ok(init.includes('brd-analysis') && init.includes('baseline-analysis'));
  assert.doesNotMatch(init, /ilk analiz CR-001/i);
});

test('sdlc: deploy ve önizleme akışına yönlendirir, eski "henüz kurulu değil" kalmaz', () => {
  const md = skill('sdlc');
  assert.doesNotMatch(md, /henüz kurulu değil/, 'eski "henüz kurulu değil" cümlesi kalmamalı');
  for (const s of ['deploy` skill', 'Önizlemede', 'Bilgisayarında açayım mı?', 'onay', 'preview --stop']) {
    assert.ok(md.includes(s), `sdlc "${s}" içermeli`);
  }
  // "Önizlemede" rotası preview sonrası kullanıcı onayını bekler; onay gelince birleştirmeye geçilir.
  const route = md.slice(md.indexOf('`Önizlemede`'), md.indexOf('`Önizlemede`') + 220);
  assert.match(route, /onay/, 'Önizlemede rotası onayı beklemeli');
});

test('deploy: önizleme, dağıtım, doğrulama, geri alma ve gizli değer akışını anar', () => {
  const md = skill('deploy');
  for (const s of [
    'preview', '--stop', '--clean', 'docker-check', '--status', '--verify', '--rollback', '--with-db',
    '--backup-info', 'env set', '.sdlc/secrets.env', 'run_in_background', 'BASE_URL', 'CR',
    'container_name', 'ports', 'env_file', 'deploy.service', 'deploy.port', 'required: false',
    'Docker ile yayın', 'init --upgrade',
  ]) {
    assert.ok(md.includes(s), `deploy "${s}" içermeli`);
  }
  for (const s of ['arka planda', 'doğrula mı, geri al mı?', 'sunucuya']) {
    assert.ok(md.includes(s), `deploy "${s}" içermeli`);
  }
  // Gizli değer dosyası okunmaz: Claude yalnız biçimini söyler.
  assert.match(md, /`\.sdlc\/secrets\.env` dosyasını açma, okuma ve içeriğini yazdırma/);
});

test('server-setup: root SSH, sunucu adresi/e-posta, existing raporu ve add-key', () => {
  const md = skill('server-setup');
  for (const s of [
    'root', '--host', '--email', 'server setup', 'server add-key', 'existing', '9100', 'şifre',
    "Let's Encrypt", 'kullanım koşullar', 'root girişini kapat', 'kullanıcı', 'deploy.host', 'deploy.user',
    'DNS A kaydı', 'Docker ile yayın', 'init --upgrade',
  ]) {
    assert.ok(md.includes(s), `server-setup "${s}" içermeli`);
  }
  assert.doesNotMatch(md, /ya da `project-init` ile/, 'mevcut projede project-init önerilmemeli');
});

test('koruma kuralı: sunucuya elle bağlanma; deploy, durum, geri alma ve gizli değerler yalnız sdlc komutlarıyla', () => {
  const md = skill('sdlc');
  const guard = md.slice(md.indexOf('## Koruma kuralları'));
  assert.ok(
    guard.includes('Sunucuya elle bağlanma; deploy, durum, geri alma ve gizli değerler yalnız `sdlc` komutlarıyla.'),
    'yeni koruma kuralı birebir geçmeli',
  );
  for (const s of ['ssh', 'scp', 'rsync', 'DOCKER_HOST', 'docker context', 'git push', 'ftp', 'curl', 'bulut']) {
    assert.ok(guard.includes(s), `Koruma kuralları "${s}" içermeli`);
  }
  assert.ok(guard.includes('> "Bu projede sunucuya elle bağlanılmaz.'), 'guard-remote mesajı alıntılanmalı');
  assert.doesNotMatch(guard, /henüz kurulu değil/);
});

test('ui-design: dört kip, tasarım komutları, opened, Tutarsızlıklar ve kabul kriteri cümlesi', () => {
  const md = skill('ui-design');
  for (const s of [
    'design-status', 'design-paths', 'design-open', 'design-approve', 'design-required', 'design-reopen',
    'design-rule', 'opened', 'Tutarsızlıklar', 'Bu CR kod değiştirmez; otomatik kabul kriteri yoktur.',
    'frontendCode', 'designApproval', 'Tasarım: mevcut ön yüz', 'Geri bildirim: <konu>', 'cr-analysis',
    'Bu dosyayı tarayıcınızda açın', 'Bundan sonra bu projede şunu uygulayacağım: <kural>.',
  ]) {
    assert.ok(md.includes(s), `ui-design "${s}" içermeli`);
  }
  for (let k = 1; k <= 4; k++) assert.ok(md.includes(`Kip ${k}`), `ui-design Kip ${k}'i anlatmalı`);
  // Kip 2: tek açık onayla önce approve, sonra design-approve; ardından Geliştirmede ve merge.
  const kip2 = md.slice(md.indexOf('## Kip 2'), md.indexOf('## Kip 3'));
  const ia = kip2.indexOf('sdlc.mjs" approve');
  const ida = kip2.indexOf('sdlc.mjs" design-approve');
  const iset = kip2.indexOf('set-status --status Geliştirmede');
  const im = kip2.indexOf('sdlc.mjs" merge');
  assert.ok(md.includes('## Kip 2') && ia !== -1 && ia < ida && ida < iset && iset < im, `Kip 2 sırası approve → design-approve → set-status → merge olmalı: ${[ia, ida, iset, im]}`);
});

test('sdlc: tasarım yönlendirmesi ve iki ön yüz kapısı mesajı birebir', async () => {
  const md = skill('sdlc');
  const { DESIGN_NOT_APPROVED_MSG, SCREEN_NOT_APPROVED_MSG } = await import('../lib/design.mjs');
  for (const s of ['ui-design', `> "${DESIGN_NOT_APPROVED_MSG}"`, `> "${SCREEN_NOT_APPROVED_MSG}"`, 'design-paths', 'örnek sayfadaki ekranla karşılaştır']) {
    assert.ok(md.includes(s), `sdlc "${s}" içermeli`);
  }
});

test('cr-analysis: tasarım dosyalarını okur, özel ekranda design-required', () => {
  const md = skill('cr-analysis');
  for (const s of ['docs/design/tasarim.md', 'docs/design/kurallar.md', 'design-required', 'dashboard', 'Ekranlar ve tasarım']) {
    assert.ok(md.includes(s), `cr-analysis "${s}" içermeli`);
  }
});

test('project-feedback, project-init ve brd-analysis ui-design\'a yönlendirir', () => {
  for (const name of ['project-feedback', 'project-init', 'brd-analysis']) {
    assert.ok(skill(name).includes('ui-design'), `${name} "ui-design" içermeli`);
  }
  assert.ok(skill('brd-analysis').includes('Ürünün bir kullanıcı arayüzü vardır.'));
  assert.ok(skill('project-init').includes('design-paths --set'));
});

test('tasarım her zaman plandan önce: cr-analysis, brd-analysis ve sdlc devam rotası ui-design\'a bakar', () => {
  for (const [name, kip] of [['cr-analysis', 'Kip 3'], ['brd-analysis', 'Kip 1']]) {
    const md = skill(name);
    const gecis = md.slice(md.indexOf('## Geliştirmeye geçiş'));
    const iu = gecis.indexOf('ui-design');
    assert.ok(iu !== -1 && gecis.includes(kip) && iu < gecis.indexOf('superpowers:writing-plans'), `${name}: geçişte plandan önce ui-design (${kip})`);
  }
  const cr = skill('cr-analysis');
  assert.ok(cr.indexOf('design-status') < cr.indexOf('sdlc.mjs" new-cr'), 'cr-analysis new-cr öncesi design-status bakmalı');
  const sdlcMd = skill('sdlc');
  const dev = sdlcMd.slice(sdlcMd.indexOf('   - `Geliştirmede` (ör.'));
  assert.ok(dev.indexOf('ui-design') !== -1 && dev.indexOf('ui-design') < dev.indexOf('docs/superpowers/plans/'), 'Geliştirmede rotası önce tasarıma bakmalı');
  assert.ok(sdlcMd.indexOf('`frontendPaths` boş') < sdlcMd.indexOf('   - Aksi halde → `cr-analysis`'), 'yükseltme önerisi yönlendirmeden önce gelmeli');
});

test('ui-design: Kip 2 mevcut işe git merge main ile döner; şablon cümlesi kaldırılır; döngü Kip 4\'ten önce', () => {
  const md = skill('ui-design');
  const kip2 = md.slice(md.indexOf('## Kip 2'), md.indexOf('## Kip 3'));
  for (const s of ['git merge main', 'git checkout <o branch>', 'Tasarımı\n   onaylıyor musunuz?', 'Bu projede henüz tasarım yok']) {
    assert.ok(kip2.includes(s), `Kip 2 "${s}" içermeli`);
  }
  assert.ok(md.slice(md.indexOf('## Kip 1'), md.indexOf('## Kip 2')).includes('Bu projede henüz tasarım yok'));
  const secim = md.slice(md.indexOf('## Adımlar'), md.indexOf('2. Örnek sayfa'));
  assert.ok(secim.indexOf('`Taslak`') < secim.indexOf('Kip 4') && secim.indexOf('`Bekliyor`') < secim.indexOf('Kip 4'), 'süren döngü Kip 4\'ten önce');
  assert.ok(secim.includes('yapılacak bir şey yok') && secim.includes('Kip 2\'nin 7. adımında'));
  const kip4 = md.slice(md.indexOf('## Kip 4'));
  assert.ok(kip4.includes('bu CR\'da') && kip4.includes('testleri çalıştır'), 'Kip 4 onaylı CR\'da kodu orada değiştirir');
});

test('ui-design: yükseltilmiş projede design-paths Kip 2\'de onaydan sonra yazılır', () => {
  const md = skill('ui-design');
  const kip2 = md.slice(md.indexOf('## Kip 2'), md.indexOf('## Kip 3'));
  const ia = kip2.indexOf('sdlc.mjs" approve');
  const ip = kip2.indexOf('design-paths');
  assert.ok(ia !== -1 && ip > ia && ip < kip2.indexOf('set-status --status Geliştirmede'), 'Kip 2: approve → design-paths → set-status');
  const secim = md.slice(md.indexOf('## Adımlar'), md.indexOf('2. Örnek sayfa'));
  assert.ok(!secim.includes('sdlc.mjs" design-paths'), 'kip seçiminde ayar yazılmamalı');
  assert.ok(kip2.includes('INDEX.md'), 'Kip 2 dönüşü INDEX çakışmasını anmalı');
});

test('eski projeler: ui-design design-init ve onaydan sonra init --upgrade; cr-analysis ilk ekranlar; project-init tasarım kuralları', () => {
  const md = skill('ui-design');
  assert.ok(md.includes('sdlc.mjs" design-init'), 'ui-design design-init çalıştırmalı');
  const kip2 = md.slice(md.indexOf('## Kip 2'), md.indexOf('## Kip 3'));
  const ia = kip2.indexOf('sdlc.mjs" approve');
  const iu = kip2.indexOf('init --upgrade');
  assert.ok(kip2.indexOf('design-init') < ia, 'Kip 2: design-init onaydan önce');
  assert.ok(ia !== -1 && iu > ia && iu < kip2.indexOf('sdlc.mjs" merge'), 'Kip 2: init --upgrade approve sonrası, merge öncesi');
  assert.ok(kip2.includes('madde işaretsiz'), 'Kip 2 durum satırlarının düz kalacağını söylemeli');
  assert.ok(skill('sdlc').includes('init --upgrade'));
  const cr = skill('cr-analysis');
  assert.match(cr, /`design\.exists` `false` ve `frontendCode` `false`[\s\S]{0,200}design-required/, 'cr-analysis ilk ekranlarda design-required');
  const init = skill('project-init');
  assert.ok(init.includes('## Tasarım kuralları') && init.includes('@docs/design/kurallar.md'));
  assert.ok(init.includes('*.vue') && init.includes('daha dar önek'));
});

test('sdlc: birleştirmeden önce zorunlu kod incelemesi; sıra satırları kod incelemesiyle biter', () => {
  const md = skill('sdlc');
  for (const s of [
    'Kod incelemesi (zorunlu, birleştirmeden önce)',
    'superpowers:requesting-code-review',
    'git diff main...HEAD',
    'en fazla 3 tur',
    'Yalnızca `docs/` değiştiyse (kod yoksa) bu adım atlanır.',
    '5. adımdaki kod incelemesi yapılmadıysa önce onu yap',
  ]) {
    assert.ok(md.includes(s), `sdlc "${s}" içermeli`);
  }
  for (const name of ['sdlc', 'brd-analysis', 'cr-analysis']) {
    assert.ok(skill(name).includes('plan → TDD → kod incelemesi'), `${name} sıra satırı kod incelemesiyle bitmeli`);
  }
  assert.ok(md.indexOf('Kod incelemesi (zorunlu') < md.indexOf('6. Analiz onaylı'), 'kod incelemesi birleştirme adımından önce gelmeli');
});
