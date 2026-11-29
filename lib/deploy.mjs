import dns from 'node:dns';
import { runCommand } from './run.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const tail40 = (text) => text.split(/\r?\n/).slice(-40).join('\n');

// Sürüm kimliği: YYYYMMDD-HHMMSS-<kısa-sha> (UTC).
export function releaseId(date, shortSha) {
  const p = (n) => String(n).padStart(2, '0');
  const d = `${date.getUTCFullYear()}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}`;
  const t = `${p(date.getUTCHours())}${p(date.getUTCMinutes())}${p(date.getUTCSeconds())}`;
  return `${d}-${t}-${shortSha}`;
}

// Domain tanımlıysa ve DNS'i sunucunun adresini gösteriyorsa HTTPS. Çözümlenemeyen ad HTTPS'siz (dns:"yok").
export async function dnsDecision(domain, host, lookup = dns.promises.lookup) {
  if (!domain) return { domain: null, https: false };
  try {
    const [a, b] = await Promise.all([lookup(domain, { all: true }), lookup(host, { all: true })]);
    const hostAddrs = new Set(b.map((x) => x.address));
    return { domain, https: a.some((x) => hostAddrs.has(x.address)) };
  } catch {
    return { domain, https: false };
  }
}

// GET <url>/__sdlc/release → { ok, sha } ya da { ok:false, error }. Bağlantı/okuma hatasında birkaç kez dener.
async function liveRelease(url, { attempts = 3, intervalMs = 2000 } = {}) {
  let error = '';
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(intervalMs);
    try {
      const res = await fetch(`${url}/__sdlc/release`, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) {
        error = `HTTP ${res.status}`;
        await res.body?.cancel();
        continue;
      }
      const body = await res.json();
      if (body && typeof body.sha === 'string') return { ok: true, sha: body.sha };
      error = 'yanıtta sha yok';
    } catch (e) {
      error = e.message;
    }
  }
  return { ok: false, error };
}

const shaMatches = (got, sha) => got === sha || (got.length >= 7 && sha.startsWith(got));

// Canlı doğrulama: yayındaki sürüm deploy edilen commit mi, kabul testleri canlı adreste geçiyor mu.
// → { ok: true } | { ok: false, stage: 'release' | 'acceptance', message, output }
export async function verifyLive(root, { url, sha, acceptanceCommand }) {
  const live = await liveRelease(url);
  if (!live.ok) {
    return { ok: false, stage: 'release', message: `Yayındaki sürüm okunamadı (${url}/__sdlc/release): ${live.error}.`, output: '' };
  }
  if (!shaMatches(live.sha, sha)) {
    return {
      ok: false,
      stage: 'release',
      message: `Yayındaki sürüm deploy edilen commit değil (beklenen ${sha.slice(0, 7)}, yayında ${live.sha.slice(0, 12) || '(boş)'}).`,
      output: '',
    };
  }
  const accept = runCommand(acceptanceCommand, root, { BASE_URL: url });
  if (!accept.ok) return { ok: false, stage: 'acceptance', message: `Kabul testleri canlı adreste (${url}) başarısız.`, output: accept.output };
  return { ok: true };
}

// Uzak deploy başarısızlığının raporu: aşama, geri dönüş, çalışan sürüm, son 40 satır.
export function deployFailureMessage(result, output) {
  const parts = [];
  if (result === null) {
    parts.push("Sunucudan sonuç alınamadı (bağlantı kopmuş olabilir). Sunucu deploy'u tamamlamış olabilir; durumu 'sdlc deploy --status' ile kontrol edin.");
  } else if (!result.stage) {
    parts.push(`Deploy başarısız: ${result.message ?? 'bilinmeyen hata'}`);
  } else {
    parts.push(`Deploy başarısız (aşama: ${result.stage}). ${result.message ?? ''}`.trim());
    if (result.rolledBack) {
      parts.push(result.previousHealthy === false
        ? 'Geri dönüş yapıldı (veritabanı dahil), ancak önceki sürüm de açılmadı; sunucu kontrol edilmeli.'
        : 'Geri dönüş yapıldı (veritabanı dahil); önceki sürüm çalışıyor.');
    } else parts.push('Geri dönüş yapılmadı.');
  }
  if (output.trim() !== '') parts.push('Son çıktı:', tail40(output.trimEnd()));
  return parts.join('\n');
}

export const UNVERIFIED_HINT = "Kabul testlerini yeniden çalıştırmak için 'sdlc deploy --verify', geri almak için 'sdlc deploy --rollback'.";

// Doğrulama başarısızlığı + otomatik geri almanın (rollback sonucu ya da hata mesajı) raporu.
export function rollbackReport(verify, rb) {
  const parts = [verify.message];
  if (typeof rb === 'string') parts.push(`Geri alma yapılamadı: ${rb} Yeni sürüm çalışıyor ve doğrulanmadı. ${UNVERIFIED_HINT}`);
  else if (rb.result === null) {
    parts.push("Geri alma sonucu alınamadı (sunucu bağlantısı koptu); sunucu durumunu 'sdlc deploy --status' ile kontrol edin.");
  } else if (!rb.result.ok) {
    parts.push(`Geri alma başarısız: ${rb.result.message}`);
    // current doluysa sunucuda yeni sürüm hâlâ çalışıyor (ör. ilk deploy: dönülecek önceki sürüm yok).
    if (rb.result.current) parts.push(`Yeni sürüm (${rb.result.current}) çalışmaya devam ediyor ve doğrulanmadı. ${UNVERIFIED_HINT}`);
  } else if (rb.result.firstDeploy === true || rb.result.current === null) {
    // İlk deploy'da geri dönülecek sürüm yoktu: sunucu container'ları durdurup nginx dosyasını kaldırdı.
    parts.push(rb.result.message ?? 'İlk deploy başarısız, ortam kapatıldı.');
  } else {
    const db = rb.result.dbRestored ? 'veritabanı dahil' : 'veritabanı geri yüklenmedi';
    parts.push(rb.result.previousHealthy === false
      ? `Sürüm geri alındı (${db}), ancak önceki sürüm de açılmadı (${rb.result.current}); sunucu kontrol edilmeli.`
      : `Sürüm geri alındı (${db}); önceki sürüm çalışıyor: ${rb.result.current}.`);
  }
  if (verify.output && verify.output.trim() !== '') parts.push('Son çıktı:', tail40(verify.output.trimEnd()));
  return parts.join('\n');
}
