---
name: sdlc
description: "SDLC projesinde her yeni iş isteğinde İLK kullanılacak giriş skill'i; projenin süreçte nerede olduğunu bulur ve doğru adıma yönlendirir. Tetikleyiciler: yeni özellik, değişiklik talebi, CR, şunu istiyorum, şunu ekleyelim, bir hata var düzeltelim, iş nerede kaldı, onaylıyorum, birleştir, deploy et, new feature, change request, I want, where are we."
---

# SDLC giriş

Bu skill her yeni iş, değişiklik talebi veya "nerede kaldık" sorusunda ilk çalışır. Kullanıcıya nerede
olduğunu sade dille söyler ve doğru skill'e geçer. `superpowers:brainstorming` yerine bu akış kullanılır.

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. Kullanıcı yazılımcı olmayabilir: git, branch, commit, push, merge,
  CLI, JSON, hook gibi terimleri kullanma (kullanıcı teknik biri olduğunu gösterirse kullanabilirsin).
- Teknik işleri kendin yap; kullanıcıya yalnızca sonucu ve ondan beklenen kararı söyle
  (ör. "Analiz hazır, onaylıyor musunuz?").

## SDLC aracı

- Oturum bağlamında `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırı varsa komutları birebir bu yolla çalıştır.
  Aşağıda bu yol `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır.
- Satır yoksa proje henüz SDLC'ye hazırlanmamış olabilir (satır yalnızca hazır projelerde basılır). Bu durumda
  bu skill yüklenirken gösterilen skill klasörünün iki üst klasöründeki `bin/sdlc.mjs` dosyasını kullan.
  O dosya da yoksa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Sözleşme: başarıda çıkış kodu 0 ve çıktı JSON; hatada çıkış kodu 1 ve Türkçe hata mesajı. Hata mesajının
  anlamını kullanıcıya sade Türkçe aktar; komutun kendisini gösterme.

## Yönlendirme

1. `node "<eklenti>/bin/sdlc.mjs" status` çalıştır.
   - "Bu proje SDLC'ye hazır değil" hatası → kullanıcıya "Bu proje henüz ekip sürecine hazırlanmamış,
     hazırlayayım mı?" diye sor; evet derse `project-init` skill'ine geç.
   - Başarılıysa JSON'daki `branch` ve `cr` (`number`, `status`) alanlarına göre devam et.
2. Baseline kontrolü: `docs/analysis/baseline/` altındaki 4 dosyayı oku. Hâlâ yalnızca şablon metnini
   ("İlk analiz (CR-001) sırasında doldurulur.") içeriyorlarsa kullanıcıya "Bu projede sistemin bugün ne
   yaptığını anlatan doküman yok, mevcut koddan çıkarayım mı?" diye sor. Evet → `baseline-analysis`.
   Hayır → devam et, ama CR analizinin etki analizinde baseline eksikliğini belirt.
3. Kullanıcı yeni bir iş istiyorsa → `cr-analysis`. Açık bir CR'da yarım iş varsa önce onu ne yapacağını sor
   (bitirelim mi, kenara mı koyalım). Yeni CR açmak için çalışma klasöründe kaydedilmemiş değişiklik olmamalı.
4. Aktif CR'ın durumuna göre:
   - `Taslak` → `cr-analysis` onay döngüsüne devam et. Onay olmadan kod yazma.
   - `Onaylandı` → `superpowers:writing-plans` ile plan yaz, sonra
     `node "<eklenti>/bin/sdlc.mjs" set-status --status Geliştirmede` çalıştır, CR dokümanını commit et ve
     remote (origin) varsa push et. Ardından planı TDD ile uygula (`superpowers:test-driven-development`,
     uygunsa `superpowers:subagent-driven-development`).
   - Her kabul kriteri için en az bir test yaz; testin adında veya açıklamasında kriterin kimliği
     (ör. `AC-014-01`) birebir geçmeli. Testler `.sdlc/config.json` içindeki `testPaths` klasörlerinde olmalı.
5. Geliştirme bitince:
   - `node "<eklenti>/bin/sdlc.mjs" ac-check` çalıştır; eksik kriter varsa testini yaz.
   - `.sdlc/config.json` içindeki `testCommand` ile testleri çalıştır.
   - Sistem bugün nasıl çalışıyorsa `docs/analysis/baseline/` içindeki ilgili bölümü güncelle (aynı branch'te).
   - Kullanıcıya sade Türkçe rapor ver: ne yapıldı, hangi kabul kriterleri testle doğrulandı, sonuç.
   - "Önizlemeye çıkaralım mı?" sorusunun yerine şimdilik şunu söyle: önizleme ve deploy adımı henüz kurulu
     değil, ileride eklenecek; değişikliği inceleyip onaylarsa ana sürüme birleştirebiliriz.
6. CR onaylı ve geliştirme bitmişken kullanıcı "onaylıyorum", "birleştir" veya "deploy et" derse:
   `node "<eklenti>/bin/sdlc.mjs" merge` çalıştır. Bu komut ana sürümü günceller, birleştirir, testleri yeniden
   çalıştırır (başarısızsa birleştirmeyi geri alır) ve remote varsa gönderir. Sonucu sade dille söyle;
   "deploy et" dendiyse sunucuya çıkarma adımının henüz kurulu olmadığını, ileride geleceğini belirt.

## Koruma kuralları (hook'lar)

Eklentinin kuralları otomatik uygulanır; engellendiğinde nedeni kullanıcıya sade Türkçe anlat ve kuralı
aşmaya çalışma. Asla dosyaları Bash yönlendirmesi, `sed`, `tee` vb. ile değiştirerek düzenleme engelini
atlatma; test kapısını atlatacak bayrak veya ortam değişkeni arama; main üzerinde elle commit/merge yapma.

Karşılaşabileceğin engeller:

> "Kod değişikliği için önce bir CR açılmalı (sdlc new-cr)."

> "CR-<NNN> analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor."

> "main branch'ine doğrudan commit/merge yapılamaz. Değişiklikler cr/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur."

- "Testler başarısız, commit engellendi." veya "... push engellendi." → testleri düzelt, sonra tekrar dene.
  Kullanıcıya hangi davranışın bozulduğunu sade dille özetle; kod bilgisi bekleme.
- Yalnızca `docs/` altındaki değişikliklerin commit'i ve push'u test kapısından geçmez.

## Kullanıcı bir hatayı söylerse

Kullanıcı analizde veya testte bir yanlışlık söylerse `project-feedback` skill'ini kullan.
