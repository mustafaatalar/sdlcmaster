---
name: brd-analysis
description: "SDLC projesinde sıfırdan başlayan yeni bir ürünün ilk iş analizini (BRD, iş gereksinimleri dokümanı) kullanıcıyla konuşarak yazar ve onay döngüsünü yürütür; superpowers:brainstorming yerine kullanılır. Tetikleyiciler: yeni proje, sıfırdan bir uygulama yapalım, ilk analiz, BRD, iş gereksinimleri, ürün fikri, şunu yapan bir sistem istiyorum, new product, write the BRD."
---

# BRD analizi (yeni ürünün ilk iş analizi)

BRD, henüz hiç analizi olmayan yeni bir ürünün ilk iş analizidir. Sonraki her değişiklik bunun üzerine bir
CR olur (`cr-analysis`). Projede zaten bir BRD veya CR varsa bu skill kullanılmaz; `sdlc` skill'ine dön.

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, branch, commit, push, CLI gibi terimleri kullanma (kullanıcı
  teknik biriyse kullanabilirsin). Doküman da kodlama bilmeyen birinin okuyup onaylayabileceği dilde olmalı.

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Satır yoksa: `.sdlc/config.json` de yoksa `sdlc`
  skill'ine dön (proje hazırlanmalı); varsa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Adımlar

1. İsterleri kullanıcıyla konuşarak çıkar. Her mesajda tek soru sor; cevabı dinle, sonra sıradakine geç.
   En az şunları öğren: ürünü kimler kullanacak ve rolleri ne; her rol sistemde ne yapacak (ana işler adım
   adım); işin başarılı sayılması için ne görülmeli; neler bu ilk sürümün kapsamı dışında; tutulacak bilgiler
   ve bağlanılacak dış sistemler (ödeme, e-posta vb.). Kullanıcı bilmiyorsa tahmin etme, açık soru olarak not
   al. Yeterince bilgi toplayınca anladığını birkaç cümleyle özetle ve kısa bir başlık belirle.
2. `node "<eklenti>/bin/sdlc.mjs" new-brd --title "<başlık>"` çalıştır. Çıktıda `number` (NNN, işin kimliği; ör.
   `001ma`), `branch` ve `docPath` gelir. "Kişi kodunuz ayarlı değil" hatasında önerilen kodu kullanıcıya onaylat,
   `node "<eklenti>/bin/sdlc.mjs" kod --set <kod>` çalıştır ve tekrar dene. Kaydedilmemiş değişiklik hatası gelirse kullanıcıya sor; onun onayıyla bunları
   `git stash` ile kenara koy. main üzerinde asla commit etme. "Bu projede zaten bir BRD veya CR var" hatası
   gelirse bu yeni ürün değildir: `cr-analysis` ile devam et.
3. Yazmaya başlamadan ÖNCE oku: `docs/analysis/INDEX.md`, `docs/sdlc/lessons.md` (projeye özel dersler;
   hepsine uy) ve varsa projedeki mevcut dosyalar (yalnızca okuyarak).
4. `docPath` dokümanının 12 bölümünün tamamını doldur; şablondaki yönlendirme cümlelerini kaldır:
   1. Amaç ve iş ihtiyacı, 2. Paydaşlar ve kullanıcı rolleri, 3. Kapsam ve kapsam dışı, 4. İş süreçleri,
   5. Fonksiyonel gereksinimler, 6. Fonksiyonel olmayan gereksinimler, 7. Veri ve entegrasyonlar,
   8. Kabul kriterleri, 9. Kısıtlar ve varsayımlar, 10. Riskler, 11. Açık sorular,
   12. Durum bloğu (şablondaki haliyle bırak).
   - `Durum: Taslak` satırına elle dokunma; durumu yalnızca SDLC aracı değiştirir.
   - Kabul kriterleri (8): her biri `AC-<NNN>-<NN>` kimlikli (NNN bu BRD'nin kimliği, ör. `001ma`; NN 01'den artan),
     Given / When / Then biçiminde ve otomatik testle doğrulanabilir olmalı. Her ana iş süreci en az bir
     kriterle karşılanmalı. "Hızlı", "kullanıcı dostu" gibi ölçülemeyen ifadeler yerine gözlenebilir sonuç
     yaz (ör. "Then öğrenci kayıt onayı e-postası alır").
   - Bilmediğin her şeyi tahmin etme; "Açık sorular" bölümüne yaz.
   - Kullanıcı rollerinden ve süreçlerden ürünün ekranları (ön yüzü) olup olmadığını belirle. Varsa "Kısıtlar"
     bölümüne "Ürünün bir kullanıcı arayüzü vardır." yaz; ekranların görünümü onaydan sonra `ui-design` ile
     belirlenir.
5. `docs/analysis/INDEX.md` içinde bu BRD'nin satırındaki son hücreye (Etkilenen modüller) planlanan
   modülleri kısaca yaz (ör. `Kayıt, Ödeme, Raporlar`); diğer hücrelere dokunma.
6. Dokümanı ve `docs/analysis/INDEX.md` dosyasını commit et (ör. `docs: BRD-<NNN> analizi`). `git remote`
   çıktısında origin varsa `git push -u origin <branch>` ile gönder. Origin yoksa ekip arkadaşlarının bu
   çalışmayı göremeyeceğini bir kez hatırlat.
7. Kullanıcıya kısa, sade bir özet sun: ürün ne işe yarayacak ve kimler kullanacak, ilk sürümde neler var ve
   neler yok, kabul kriterleri günlük dille (kimlikleri parantezde), açık sorular. Ürünün ekranları varsa
   onaydan sonra tarayıcıda açılan bir örnek sayfayla görünümü birlikte belirleyeceğinizi söyle. Sonra
   "Analizi onaylıyor musunuz?" diye sor.

## Düzeltme

- Kullanıcı düzeltme isterse dokümanı güncelle, commit et, origin varsa push et ve özeti tekrar sun.
- Düzeltme genellenebilir bir hatayı gösteriyorsa `project-feedback` skill'i ile kalıcı ders olarak kaydet.

## Onay

- Yalnızca kullanıcının sohbette açıkça onay vermesi onaydır: "onaylıyorum", "onay", "uygundur",
  "evet onaylıyorum" gibi. "Tamam", "güzel", "olur" gibi belirsiz cevaplarda "Analizi onaylıyor musunuz?"
  diye açıkça sor. Onayı asla kendin çıkarma; kullanıcı onay demeden `approve` çalıştırma.
- Onay gelince önce `node "<eklenti>/bin/sdlc.mjs" status` çalıştır. `approve` yalnızca durum `Taslak`
  ise çalışır. Durum `Onaylandı` ise analiz zaten onaylı ama geliştirme başlamamıştır: aşağıdaki
  "Geliştirmeye geçiş" adımlarına geç (birleştirme yapma). Durum `Geliştirmede` veya `Önizlemede` ise bu
  "onaylıyorum" analiz onayı değildir: `sdlc` skill'indeki birleştirme adımına (6. adım) geç.
- Durum `Taslak` ise `node "<eklenti>/bin/sdlc.mjs" approve` çalıştır (onaylayan git kullanıcı adı ve
  tarih dokümana yazılır).

## Geliştirmeye geçiş

Sıra her zaman aynıdır (`sdlc` skill'iyle birebir): onay → `Geliştirmede` → kaydet ve gönder → plan → TDD → kod incelemesi.

1. `node "<eklenti>/bin/sdlc.mjs" set-status --status Geliştirmede` çalıştır.
2. BRD dokümanını ve INDEX'i commit et (ör. `docs: BRD-<NNN> onaylandı`), origin varsa
   `git push -u origin <branch>` ile gönder.
3. Kullanıcıya analizin onaylandığını ve geliştirmeye geçildiğini söyle.
4. Plandan önce tasarım: BRD'nin Kısıtlar bölümünde "Ürünün bir kullanıcı arayüzü vardır." yazıyorsa ve
   `node "<eklenti>/bin/sdlc.mjs" design-status` çıktısında `design.status` `Onaylandı` değilse önce
   `ui-design` (Kip 1) ile tasarımı onaylat.
5. `superpowers:writing-plans` ile plan yaz ve `sdlc` skill'indeki akışla devam et (TDD; her
   `AC-<NNN>-<NN>` kimliği en az bir testte geçmeli).

## Birleştirmeden sonra

- BRD ana sürüme birleştirildikten sonra sistemin bugünkü halini anlatan baseline dokümanları BRD'den
  türetilir: `baseline-analysis` skill'ini "BRD'den türet" modunda kullan. Bundan sonraki her yeni istek
  bir CR'dır (`cr-analysis`).
