import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkCompose, hasDb, composeFile, composeConfig, DockerError } from '../lib/docker.mjs';
import { makeTempRepo } from './helpers.mjs';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'sdlc.mjs');
const OPTS = { service: 'web', port: 8080 };

const valid = () => ({
  services: {
    web: { image: 'x', expose: ['8080'] },
    db: {
      image: 'postgres:16',
      environment: { POSTGRES_DB: 'a', POSTGRES_USER: 'b' },
      volumes: [{ type: 'volume', source: 'pg', target: '/var/lib/postgresql/data' }],
    },
  },
});

test('checkCompose: geçerli sözleşme ihlalsiz', () => {
  assert.deepEqual(checkCompose(valid(), OPTS), []);
});

test('checkCompose: web servisi yoksa ihlal', () => {
  const cfg = valid();
  delete cfg.services.web;
  assert.match(checkCompose(cfg, OPTS).join('\n'), /"web"/);
});

test('checkCompose: ports, container_name, bind volume ihlal', () => {
  let cfg = valid();
  cfg.services.web.ports = [{ target: 8080, published: '8080' }];
  assert.match(checkCompose(cfg, OPTS).join('\n'), /web/);
  cfg = valid();
  cfg.services.db.ports = [{ target: 5432 }];
  assert.match(checkCompose(cfg, OPTS).join('\n'), /db.*ports|ports.*db/s);
  cfg = valid();
  cfg.services.web.container_name = 'x';
  assert.match(checkCompose(cfg, OPTS).join('\n'), /container_name/);
  cfg = valid();
  cfg.services.web.volumes = [{ type: 'bind', source: '/a', target: '/b' }];
  assert.match(checkCompose(cfg, OPTS).join('\n'), /bind/i);
});

test('checkCompose: db için POSTGRES_USER/POSTGRES_DB zorunlu', () => {
  const cfg = valid();
  delete cfg.services.db.environment.POSTGRES_USER;
  assert.match(checkCompose(cfg, OPTS).join('\n'), /POSTGRES_USER/);
});

test('checkCompose: db volume adlandırılmış olmalı', () => {
  const cfg = valid();
  cfg.services.db.volumes = [];
  assert.match(checkCompose(cfg, OPTS).join('\n'), /volume/i);
});

test('checkCompose: environment içinde gizli görünümlü anahtar ihlal; db POSTGRES_PASSWORD muaf', () => {
  let cfg = valid();
  cfg.services.web.environment = { API_KEY: 'x' };
  assert.match(checkCompose(cfg, OPTS).join('\n'), /gizli değer compose'a yazılmamalı/);
  cfg = valid();
  cfg.services.db.environment.POSTGRES_PASSWORD = 'dev';
  assert.deepEqual(checkCompose(cfg, OPTS), []);
  cfg = valid();
  cfg.services.web.environment = { POSTGRES_PASSWORD: 'dev' };
  assert.match(checkCompose(cfg, OPTS).join('\n'), /gizli/);
  cfg = valid();
  cfg.services.web.env_file = [{ path: '.env', required: false }];
  assert.deepEqual(checkCompose(cfg, OPTS), []);
});

test('hasDb', () => {
  assert.equal(hasDb(valid()), true);
  assert.equal(hasDb({ services: { db: { image: 'mysql:8' } } }), false);
  assert.equal(hasDb({ services: { web: { image: 'x' } } }), false);
});

test('composeFile: docker-compose.yml öncelikli, yoksa compose.yml, yoksa null', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-dk-'));
  assert.equal(composeFile(d), null);
  fs.writeFileSync(path.join(d, 'compose.yml'), '');
  assert.equal(composeFile(d), 'compose.yml');
  fs.writeFileSync(path.join(d, 'docker-compose.yml'), '');
  assert.equal(composeFile(d), 'docker-compose.yml');
});

function fakeDocker(body) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-fakedocker-'));
  const f = path.join(d, 'docker.mjs');
  fs.writeFileSync(f, `#!/usr/bin/env node\n${body}\n`);
  fs.chmodSync(f, 0o755);
  return f;
}

function runCli(cwd, docker) {
  return spawnSync('node', [BIN, 'docker-check'], { cwd, encoding: 'utf8', env: { ...process.env, SDLC_DOCKER: docker } });
}

test('CLI docker-check: geçerli JSON → exit 0, violations boş', { skip: process.platform === 'win32' }, () => {
  const root = makeTempRepo();
  fs.writeFileSync(path.join(root, 'docker-compose.yml'), 'services: {}\n');
  const docker = fakeDocker(`console.log(${JSON.stringify(JSON.stringify(valid()))});`);
  const r = runCli(root, docker);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { file: 'docker-compose.yml', service: 'web', db: true, violations: [] });
});

test('CLI docker-check: ihlal varsa exit 1, her ihlal bir satır', { skip: process.platform === 'win32' }, () => {
  const root = makeTempRepo();
  fs.writeFileSync(path.join(root, 'docker-compose.yml'), 'services: {}\n');
  const cfg = valid();
  cfg.services.web.container_name = 'x';
  const docker = fakeDocker(`console.log(${JSON.stringify(JSON.stringify(cfg))});`);
  const r = runCli(root, docker);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /container_name/);
});

test('CLI docker-check: docker kurulu değilse Docker kurulu değil', { skip: process.platform === 'win32' }, () => {
  const root = makeTempRepo();
  fs.writeFileSync(path.join(root, 'docker-compose.yml'), 'services: {}\n');
  const r = runCli(root, path.join(root, 'yok-boyle-bir-docker'));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Docker kurulu değil/);
});

function withDocker(bin, fn) {
  const old = process.env.SDLC_DOCKER;
  process.env.SDLC_DOCKER = bin;
  try {
    return fn();
  } finally {
    if (old === undefined) delete process.env.SDLC_DOCKER;
    else process.env.SDLC_DOCKER = old;
  }
}

test('composeConfig: docker başlatılamazsa (spawn hatası) Docker kurulu değil', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-dk-'));
  withDocker(path.join(d, 'yok'), () => {
    assert.throws(() => composeConfig(d, ['docker-compose.yml']), (e) => e instanceof DockerError && /Docker kurulu değil/.test(e.message));
  });
});

test('composeConfig: config sıfırdan farklı çıkarsa Docker dosyası okunamadı + stderr', { skip: process.platform === 'win32' }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-dk-'));
  const bin = fakeDocker('console.error("  services.web hatası  ");process.exit(1);');
  withDocker(bin, () => {
    assert.throws(
      () => composeConfig(d, ['docker-compose.yml']),
      (e) => e instanceof DockerError && /^Docker dosyası okunamadı: services\.web hatası$/.test(e.message),
    );
  });
});

test('composeConfig: compose dosyası null ise DockerError', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-dk-'));
  assert.throws(() => composeConfig(d, [null]), (e) => e instanceof DockerError && /docker-compose\.yml/.test(e.message));
});

test('CLI docker-check: compose dosyası yoksa hata', { skip: process.platform === 'win32' }, () => {
  const root = makeTempRepo();
  const r = runCli(root, fakeDocker('process.exit(0);'));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /docker-compose\.yml/);
});
