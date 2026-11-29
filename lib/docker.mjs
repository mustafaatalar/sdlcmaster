import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export class DockerError extends Error {}

const NOT_AVAILABLE = "Docker kurulu değil veya çalışmıyor. Docker Desktop'ı açıp tekrar deneyin.";
const SECRET_NAME = /PASSWORD|SECRET|KEY/i;

export function dockerBin() {
  return process.env.SDLC_DOCKER || 'docker';
}

export function composeFile(root) {
  for (const f of ['docker-compose.yml', 'compose.yml']) {
    if (fs.existsSync(path.join(root, f))) return f;
  }
  return null;
}

export function composeConfig(root, files = [composeFile(root)]) {
  if (files.length === 0 || files.some((f) => f === null || f === undefined)) {
    throw new DockerError('Proje kökünde docker-compose.yml (ya da compose.yml) yok.');
  }
  const args = ['compose', ...files.flatMap((f) => ['-f', f]), 'config', '--format', 'json'];
  const r = spawnSync(dockerBin(), args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new DockerError(NOT_AVAILABLE);
  if (r.status !== 0) throw new DockerError(`Docker dosyası okunamadı: ${(r.stderr || '').trim()}`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new DockerError('Docker dosyası okunamadı: docker compose config geçerli JSON üretmedi.');
  }
}

// docker compose'u args dizisiyle çalıştırır (kabuk yok); { ok, output }.
export function composeRun(root, args) {
  const r = spawnSync(dockerBin(), ['compose', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) return { ok: false, output: NOT_AVAILABLE };
  return { ok: r.status === 0, output: `${r.stdout || ''}${r.stderr || ''}` };
}

export function hasDb(cfg) {
  const image = cfg?.services?.db?.image;
  return typeof image === 'string' && image.startsWith('postgres');
}

// Spec 6.3 kural 1-5 ve 7. Kural 6 (migration) koddan denetlenemez.
export function checkCompose(cfg, { service, port }) {
  const violations = [];
  const services = cfg?.services ?? {};
  if (!services[service]) {
    violations.push(`Compose dosyasında "${service}" adında bir servis olmalı (uygulama container içinde ${port} portunda HTTP dinlemeli).`);
  }
  for (const [name, svc] of Object.entries(services)) {
    if (Array.isArray(svc.ports) && svc.ports.length > 0) {
      violations.push(`"${name}" servisinde ports: olmamalı; portları deploy katmanı verir (expose kullanın).`);
    }
    if (svc.container_name) {
      violations.push(`"${name}" servisinde container_name kullanılmamalı; compose proje adı ayrışmayı sağlar.`);
    }
    for (const v of svc.volumes ?? []) {
      if (v && v.type === 'bind') {
        violations.push(`"${name}" servisinde bind mount (${v.source}) olmamalı; yalnız adlandırılmış volume kullanın.`);
      }
    }
    for (const key of Object.keys(svc.environment ?? {})) {
      if (SECRET_NAME.test(key) && !(name === 'db' && key === 'POSTGRES_PASSWORD')) {
        violations.push(`"${name}" servisinde ${key}: gizli değer compose'a yazılmamalı; env_file: .env ile okunmalı.`);
      }
    }
  }
  if (services.db) {
    const db = services.db;
    if (!hasDb(cfg)) violations.push('"db" servisinin imajı postgres olmalı.');
    for (const key of ['POSTGRES_DB', 'POSTGRES_USER']) {
      if (!db.environment || db.environment[key] === undefined) violations.push(`"db" servisinde ${key} tanımlı olmalı.`);
    }
    if (!(db.volumes ?? []).some((v) => v && v.type === 'volume')) {
      violations.push('"db" servisinin verisi adlandırılmış bir volume\'da olmalı.');
    }
  }
  return violations;
}
