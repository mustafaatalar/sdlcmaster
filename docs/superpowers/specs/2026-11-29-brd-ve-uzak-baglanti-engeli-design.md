# BRD Desteği ve Sunucuya Elle Bağlanma Engeli — Kısa Tasarım

Tarih: 2026-11-29 · Durum: Onaylandı (kullanıcı: "yap") · Ana tasarım: `2026-11-28-sdlc-master-design.md`

## Neden

yelken-egitim elle kabul denemesinde iki sorun çıktı:

1. Sıfırdan başlayan projede ilk isterler `CR-001` olarak kaydedildi. Kullanıcı: hiç analiz yokken ilk doküman
   bir **BRD** (iş gereksinimleri dokümanı) olmalı; sonraki değişiklikler bunun üzerine CR olmalı.
   (Ana tasarım 5.3'teki "yeni projelerde ilk analiz CR-001 olur" ifadesi bununla değişir.)
2. "Deploy et" denince Claude, deploy özelliği henüz yokken SSH ile sunucuya bağlanıp frontend'i nginx ile
   `/var/www/html`'e koydu; Docker kullanılmadı. "Elle ssh yapma" kuralı yalnız yazılı talimattı.

## Yaklaşımlar

- Uzak bağlantı: (a) yalnız skill/CLAUDE.md talimatını güçlendirmek — yine insiyatife kalır, reddedildi;
  (b) **SDLC projelerinde Bash hook'uyla ssh/scp/sftp/rsync(uzak) engeli (seçildi)** — deterministik;
  eklentinin ileride gelecek deploy komutu ssh'i kendi süreci içinde çağıracağı için Bash metninde görünmez,
  istisna gerekmez.
- BRD: (a) BRD'yi CR-001'in özel bir şablonu yapmak — isim ve kavram karışık kalır, reddedildi;
  (b) **ayrı doküman türü BRD, ortak numara sırası (seçildi)**.

## Tasarım

### Uzak bağlantı engeli
- Yeni hook `hooks/guard-remote.mjs` (PreToolUse, Bash). Oturum cwd'sinin git kökü bir SDLC projesiyse, komut
  zincirindeki (wrapper'lar, `bash -c`, `eval`, `$( )` dahil — commit kapısındaki ayrıştırıcıyla aynı tarama)
  `ssh`, `scp`, `sftp`, `mosh` çağrıları ve uzak hedefli `rsync` (`host:yol` argümanı veya `-e`/`--rsh`)
  engellenir: "Bu projede sunucuya elle bağlanılmaz. Deploy yalnız sdlc deploy akışıyla yapılır; bu akış henüz
  kurulu değilse kullanıcıya bunu söyle ve deploy etme."
- SDLC olmayan projelerde hiçbir şey engellenmez.
- `sdlc` skill'i: "deploy et" → (deploy kurulana kadar) yalnız `merge`, deploy'un henüz olmadığını açıkça
  söyle, sunucuya hiçbir yolla bağlanma.

### BRD
- Doküman: `docs/analysis/brd/BRD-<NNN>-<slug>.md`; şablon `docs/analysis/brd/_SABLON.md` — bölümler:
  1. Amaç ve iş ihtiyacı, 2. Paydaşlar ve kullanıcı rolleri, 3. Kapsam ve kapsam dışı, 4. İş süreçleri,
  5. Fonksiyonel gereksinimler, 6. Fonksiyonel olmayan gereksinimler, 7. Veri ve entegrasyonlar,
  8. Kabul kriterleri (`AC-NNN-NN`, Given/When/Then), 9. Kısıtlar ve varsayımlar, 10. Riskler,
  11. Açık sorular, 12. Durum bloğu (`Durum:` satırı, CR ile aynı değerler).
- Branch: `brd/<NNN>-<slug>`. Numara sırası CR ile ortak (BRD-001'den sonra ilk değişiklik CR-002).
- CLI: `new-brd --title` — projede BRD yoksa ve 000 dışında CR yoksa açılır; aksi halde hata.
  `new-cr` — projede BRD yok, 000 dışında CR yok ve baseline hâlâ şablon halindeyse hata:
  "Bu projede henüz iş analizi yok. Yeni proje ise önce BRD (sdlc new-brd), mevcut sistem ise önce mevcut
  durum analizi (baseline) yapılmalı."
- `approve`, `set-status`, `status`, `merge`, `ac-check`, iki kapı hook'u ve session-start `brd/` branch'lerini
  `cr/` ile aynı kurallarla tanır; mesajlarda doğru önek (`BRD-001`) kullanılır. INDEX'e `BRD-001` satırı yazılır.
- BRD merge edildikten sonra baseline BRD'den türetilir (skill talimatı).
- Yeni skill `brd-analysis`; `sdlc` yönlendirmesi: analiz yok + yeni proje → `brd-analysis`; mevcut kod + baseline
  yok → `baseline-analysis`; diğer → `cr-analysis`. `cr-analysis` okuma sırasına BRD eklenir.

## Builder'a bırakılanlar
Ortak "iş kalemi türü" soyutlamasının biçimi, rsync uzak hedef tespitinin ayrıntısı, şablon metni.
