---
name: cr-analysis
description: "SDLC projesinde yeni bir değişiklik talebi (CR) için iş analizi dokümanını yazar ve kullanıcı onay döngüsünü yürütür; superpowers:brainstorming yerine kullanılır. Tetikleyiciler: yeni özellik, değişiklik talebi, CR, şunu istiyorum, şu ekrana şunu ekleyelim, analiz yaz, analizi güncelle, onaylıyorum, new feature, change request, I want, write the analysis."
---

# CR analizi

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, branch, commit, push, CLI gibi terimleri kullanma (kullanıcı
  teknik biriyse kullanabilirsin). Doküman da kodlama bilmeyen birinin okuyup onaylayabileceği dilde olmalı.

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Satır yoksa: `.sdlc/config.json` de yoksa `sdlc`
  skill'ine dön (proje hazırlanmalı); varsa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Adımlar

1. İsteği anla. Eksik bilgi varsa kısa, tek seferde birkaç soru sor. Kısa bir başlık belirle. Anlatılan şey
   yeni bir istek değil, sistemin kararlaştırılmış davranışı yapmaması (yazılım hatası) ise CR açma; `bugfix`
   skill'ine geç.
2. İstek ekranlara (ön yüze) dokunuyorsa önce `node "<eklenti>/bin/sdlc.mjs" design-status` çalıştır:
   `frontendCode` `true` (ya da `frontendPaths` boş ama ön yüz dosyaları görünüyor) ve `design.exists`
   `false` ise önce `ui-design` (Kip 2: mevcut ön yüzden tasarım çıkarma) ile tasarımı onaylatıp ana sürüme al, sonra bu adıma dön.
   `node "<eklenti>/bin/sdlc.mjs" new-cr --title "<başlık>"` çalıştır. Çıktıda `number` (NNN, işin kimliği; ör.
   `016ma`), `branch` ve `docPath` gelir. "Kişi kodunuz ayarlı değil" hatasında önerilen kodu kullanıcıya onaylat,
   `node "<eklenti>/bin/sdlc.mjs" kod --set <kod>` çalıştır ve tekrar dene. Kaydedilmemiş değişiklik hatası gelirse kullanıcıya sor; onun onayıyla bunları ya mevcut
   CR branch'inde commit et ya da `git stash` ile kenara koy. main üzerinde asla commit etme.
   "Bu projede henüz iş analizi yok" hatası gelirse bunu aşmaya çalışma: `sdlc` skill'ine dön; yeni ürün ise
   ilk analiz `brd-analysis` ile BRD olarak, mevcut kod varsa önce `baseline-analysis` ile yapılır.
3. Yazmaya başlamadan ÖNCE oku:
   - `docs/analysis/INDEX.md` (tüm BRD ve CR'ların listesi),
   - `docs/analysis/brd/` altındaki BRD (varsa; ürünün ilk iş analizi, `_SABLON.md` hariç),
   - `docs/analysis/baseline/` klasöründeki dosyaların tamamı,
   - `docs/analysis/cr/` altında konusu veya etkilediği modüller bu istekle örtüşen her önceki CR
     (emin değilsen hepsini oku; `_SABLON.md` hariç),
   - `docs/sdlc/lessons.md` (projeye özel dersler; hepsine uy),
   - `docs/design/tasarim.md` ve `docs/design/kurallar.md` (ön yüzün görünümü ve tasarım kuralları; hepsine uy),
   - mevcut durumu doğru anlatmak için ilgili kodu (yalnızca okuyarak).
4. `docPath` dokümanının 11 bölümünün tamamını doldur; şablondaki yönlendirme cümlelerini kaldır:
   1. Özet ve iş ihtiyacı, 2. Paydaşlar, 3. Mevcut durum → hedef durum, 4. Kapsam ve kapsam dışı,
   5. Fonksiyonel gereksinimler, 6. Fonksiyonel olmayan gereksinimler, 7. Etki analizi, 8. Kabul kriterleri,
   9. Riskler ve varsayımlar, 10. Açık sorular, 11. Durum bloğu (şablondaki haliyle bırak).
   - `Durum: Taslak` satırına elle dokunma; durumu yalnızca SDLC aracı değiştirir.
   - Etki analizi (7): etkilenen süreç, modül, veri ve entegrasyonlar; ilişkili veya çakışan önceki CR'ları
     numarasıyla yaz (ör. "CR-012 ile aynı ekranı değiştiriyor"). Yoksa açıkça "İlişkili önceki CR yok." yaz.
     Değişen veya yeni eklenen ön yüz ekranlarını da listele.
   - Ekran tasarımı: istek örnek sayfası olmayan bir ekran türü getiriyorsa (rapor, dashboard, sihirbaz, takvim
     vb.) veya kullanıcının görünümle ilgili özel bir isteği varsa dokümana "Ekranlar ve tasarım" notu ekle
     (hangi ekran, neden yeni örnek gerekiyor) ve `node "<eklenti>/bin/sdlc.mjs" design-required` çalıştır.
     Analiz onaylandıktan sonra, plandan önce bu ekranın örneği `ui-design` ile onaylatılır. Mevcut örneklere
     benzeyen standart form, liste ve ayrıntı ekranlarında gerekmez. İstisna: `design-status` çıktısında
     `design.exists` `false` ve `frontendCode` `false` ise ve istek ekran ekliyorsa (projenin ilk ekranları)
     standart ekranlarda da notu ekle ve `design-required` çalıştır; tasarım `ui-design` ile önce kurulur.
   - Kabul kriterleri (8): her biri `AC-<NNN>-<NN>` kimlikli (NNN bu CR'ın kimliği, ör. `016ma`; NN 01'den artan),
     Given / When / Then biçiminde ve otomatik testle doğrulanabilir olmalı. "Hızlı", "kullanıcı dostu" gibi
     ölçülemeyen ifadeler yerine gözlenebilir sonuç yaz (ör. "Then fatura PDF olarak iner").
   - Bilmediğin her şeyi tahmin etme; "Açık sorular" bölümüne yaz.
5. `docs/analysis/INDEX.md` içinde bu CR'ın satırındaki son hücreye (Etkilenen modüller) etki analizindeki
   modülleri kısaca yaz (ör. `Sipariş, Fatura`); diğer hücrelere dokunma.
6. Dokümanı ve `docs/analysis/INDEX.md` dosyasını commit et (ör. `docs: CR-<NNN> analizi`). `git remote`
   çıktısında origin varsa `git push -u origin <branch>` ile gönder. Origin yoksa ekip arkadaşlarının bu
   çalışmayı göremeyeceğini bir kez hatırlat.
7. Kullanıcıya kısa, sade bir özet sun: ne değişiyor ve kimi etkiliyor, neler kapsam dışında, kabul
   kriterleri günlük dille (kimlikleri parantezde), açık sorular. Sonra "Analizi onaylıyor musunuz?" diye sor.

## Düzeltme

- Kullanıcı düzeltme isterse dokümanı güncelle, commit et, origin varsa push et ve özeti tekrar sun.
- Düzeltme genellenebilir bir hatayı gösteriyorsa (ör. "bu projede fiyatlar hep KDV dahil") `project-feedback`
  skill'i ile kalıcı ders olarak kaydet.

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
2. CR dokümanını ve INDEX'i commit et (ör. `docs: CR-<NNN> onaylandı`), origin varsa
   `git push -u origin <branch>` ile gönder.
3. Kullanıcıya analizin onaylandığını ve geliştirmeye geçildiğini söyle.
4. Plandan önce tasarım: `node "<eklenti>/bin/sdlc.mjs" design-status` çıktısında `cr.designApproval`
   `Bekliyor` ise önce `ui-design` (Kip 3) ile yeni ekranın örneğini onaylat.
5. `superpowers:writing-plans` ile plan yaz ve `sdlc` skill'indeki akışla devam et (TDD; her
   `AC-<NNN>-<NN>` kimliği en az bir testte geçmeli).
