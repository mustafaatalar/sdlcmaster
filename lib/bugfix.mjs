import { gitRun } from './git.mjs';

// BF şablonundaki bölüm başlıkları ve altlarındaki yönlendirme cümleleri (şablonla birebir).
export const BF_GUIDANCE = Object.freeze({
  '## 1. Belirti': 'Kullanıcı ne gördü? Hata mesajı, yanlış sonuç veya beklenmeyen davranışı sade bir dille yazın.',
  '## 2. Nasıl tekrarlanır': 'Hatayı tekrar oluşturmak için adım adım ne yapılmalı?',
  '## 3. Beklenen davranış ve kaynağı': 'Sistem ne yapmalıydı? Dayanağı nedir (BRD/CR/baseline numarası veya kullanıcının ifadesi)?',
  '## 4. Kök neden': 'Hatanın asıl nedeni nedir? Hangi kodda, hangi koşulda ortaya çıkıyor?',
  '## 5. Çözüm': 'Hata nasıl giderilecek? Değişecek kodu ve yaklaşımı kısaca yazın.',
  '## 6. Ekrana ve kullanım sürecine etkisi': 'Düzeltme ekranda veya kullanım sürecinde bir şey değiştiriyor mu? Değiştiriyorsa ne değişiyor? (Kullanıcı onayı satırı bu bölüme göre seçilir: değişiklik varsa Gerekiyor, yoksa Gerekmiyor.)',
  '## 7. Etki analizi': 'Etkilenen modüller, veri ve riskler. İlişkili önceki CR veya BF varsa belirtin.',
  '## 8. Kabul kriterleri': 'Her kriterin kimliği olmalı ve otomatik test edilebilir olmalı. En az bir kriter, hatanın tekrarlanma adımlarının artık beklenen sonucu verdiğini söyler. Örnek biçim:',
  '## 9. Durum bloğu': "Taslak / Geliştirmede / Önizlemede / Canlıda (dev). Onay gerekmeyen düzeltme 'bf-start' ile, onay gereken 'approve' ile başlar.\nGüncel durum yukarıdaki \"Durum:\" satırında tutulur.",
});

// bf-start'ın doldurulmuş olmasını istediği bölümler (6. bölüm onay yolunu belirler).
const REQUIRED_SECTIONS = Object.freeze([
  '## 4. Kök neden',
  '## 5. Çözüm',
  '## 6. Ekrana ve kullanım sürecine etkisi',
]);

export const BF_ONLY_MSG = "bf-start yalnızca bir hata düzeltme (BF) branch'inde çalışır.";
export const bfAlreadyStartedMsg = (nnn, status) => `BF-${nnn} zaten başlatılmış (durum: ${status}).`;
export const bfNeedsApprovalMsg = (nnn) =>
  `BF-${nnn} ekranı veya kullanım sürecini değiştiriyor; kullanıcı onayı gerekiyor ('sdlc approve').`;
export const bfUnfilledMsg = (nnn) =>
  `BF-${nnn} dokümanında kök neden, çözüm ve etki bölümleri doldurulmadan düzeltmeye başlanamaz.`;
export const bfMergeNeedsApprovalMsg = (nnn) =>
  `BF-${nnn} ekranı veya kullanım sürecini değiştiriyor; birleştirmeden önce kullanıcının onayı gerekiyor ('sdlc approve').`;
export const bfEditNeedsApprovalMsg = (nnn) =>
  `BF-${nnn} ekranı veya kullanım sürecini değiştiriyor; koda devam etmeden önce kullanıcının onayı gerekiyor ('sdlc approve').`;
export const bfNotStartedMsg = (nnn) =>
  `BF-${nnn} henüz başlatılmadı. Kök neden ve çözüm yazılıp 'sdlc bf-start' (onay gerekiyorsa 'sdlc approve') çalıştırılmadan kod yazılamaz.`;
export const bfInvalidApprovalLineMsg = (nnn) =>
  `BF-${nnn} dokümanındaki "Kullanıcı onayı:" satırı eksik veya geçersiz; değeri yalnız Gerekmiyor ya da Gerekiyor olabilir.`;
export const bfNoApprovalNeededMsg = (nnn) =>
  `BF-${nnn} ekranı veya kullanım sürecini değiştirmiyor; onay gerekmez, düzeltmeye 'sdlc bf-start' ile başlanır.`;
export const bfMergeNotStartedMsg = (nnn) =>
  `BF-${nnn} henüz başlatılmadı (durum: Taslak). Önce 'sdlc bf-start' (onay gerekiyorsa 'sdlc approve') çalıştırın.`;
export const bfDocMissingMsg = (nnn) =>
  `BF-${nnn} dokümanı bulunamadı (docs/analysis/bf/).`;

// Başlık bloğundaki `Kullanıcı onayı:` değeri; satır yoksa ya da tanınmıyorsa null.
export function readUserApproval(md) {
  const m = /^Kullanıcı onayı:[ \t]*([^\r\n]*)$/m.exec(String(md));
  const value = m ? m[1].trim() : null;
  return value === 'Gerekmiyor' || value === 'Gerekiyor' ? value : null;
}

// Başlık bloğundaki `Onaylayan:` satırı dolu mu; gövdedeki satırlar sayılmaz.
export function hasApprover(md) {
  const { header } = splitHeader(String(md));
  const m = /^Onaylayan:[ \t]*([^\r\n]*)$/m.exec(header);
  return m !== null && m[1].trim() !== '';
}

// Başlık bloğunda `Başlatan:` satırı var mı; gövdedeki satırlar sayılmaz.
export function hasStarter(md) {
  const { header } = splitHeader(String(md));
  return /^Başlatan:/m.test(header);
}

// Kullanıcı onayının durumu: gerekmedi / onaylandı / bekliyor; metin yoksa null.
// Tanınmayan ya da eksik değer kapalı kapı gereği Gerekiyor sayılır.
export function userApprovalState(md) {
  if (md === null || md === undefined) return null;
  const text = String(md);
  if (readUserApproval(text) === 'Gerekmiyor') return 'gerekmedi';
  return hasApprover(text) ? 'onaylandı' : 'bekliyor';
}

// Belgenin ilk `## ` başlığından önceki başlık bloğu.
function splitHeader(md) {
  const m = /^## /m.exec(md);
  return m ? { header: md.slice(0, m.index), body: md.slice(m.index) } : { header: md, body: '' };
}

// Başlıkta işlem yapar; CRLF'li belgede eklenen satır sonları da CRLF olur.
function mapHeader(md, fn) {
  const { header, body } = splitHeader(String(md));
  if (!header.includes('\r\n')) return fn(header) + body;
  return `${fn(header.replace(/\r\n/g, '\n')).replace(/\n/g, '\r\n')}${body}`;
}

// Başlık bloğundaki `Durum:` satırının dizini; yoksa hata.
function durumIndex(lines) {
  const i = lines.findIndex((l) => /^Durum:/.test(l));
  if (i < 0) throw new Error('Dokümanda "Durum:" satırı bulunamadı.');
  return i;
}

// Verilen başlığın altındaki gövde; başlık yoksa null. Bir sonraki `## ` başlığına kadar okur.
function sectionBody(md, heading) {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('## ')) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n');
}

// 4, 5 ve 6. bölümlerden gövdesi yönlendirme cümlesini içeren ya da boş olanların başlıkları.
export function unfilledSections(md) {
  const text = String(md).replace(/\r\n/g, '\n');
  return REQUIRED_SECTIONS.filter((heading) => {
    const body = sectionBody(text, heading);
    if (body === null) return true;
    return body.includes(BF_GUIDANCE[heading]) || body.trim() === '';
  });
}

// BF'yi geliştirmeye başlatır: Durum: Geliştirmede; Başlatan ve Tarih Durum'un altına yazılır.
export function markStarted(md, startedBy, date) {
  return mapHeader(md, (header) => {
    const lines = header.split('\n').filter((l) => !/^(?:Başlatan|Tarih):/.test(l));
    const i = durumIndex(lines);
    lines[i] = 'Durum: Geliştirmede';
    lines.splice(i + 1, 0, `Başlatan: ${startedBy}`, `Tarih: ${date}`);
    return lines.join('\n');
  });
}

// Onaylayan satırını Başlatan'ın (yoksa Durum'un) altına ekler; Tarih'i onay tarihiyle günceller.
export function addApprover(md, approver, date) {
  return mapHeader(md, (header) => {
    const lines = header.split('\n').filter((l) => !/^(?:Onaylayan|Tarih):/.test(l));
    const baslatan = lines.findIndex((l) => /^Başlatan:/.test(l));
    const anchor = baslatan >= 0 ? baslatan : durumIndex(lines);
    lines.splice(anchor + 1, 0, `Onaylayan: ${approver}`, `Tarih: ${date}`);
    return lines.join('\n');
  });
}

// BF dalında dokümanın herhangi bir commit'inde `Kullanıcı onayı: Gerekiyor` yazmış mı (tek yönlü kilit).
// Git başarısız olursa fırlatmaz, false döner.
export function everRequired(root, branch, docRel) {
  try {
    const r = gitRun(root, ['log', '--no-color', '--no-ext-diff', `main..${branch}`, '-p', '--', docRel]);
    if (!r.ok) return false;
    return /^\+Kullanıcı onayı:[ \t]*Gerekiyor\b/m.test(r.raw);
  } catch {
    return false;
  }
}
