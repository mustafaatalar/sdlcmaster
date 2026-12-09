---
name: sdlc
description: "SDLC projesinde her yeni iş isteğinde İLK kullanılacak giriş skill'i; projenin süreçte nerede olduğunu bulur ve doğru adıma yönlendirir. Tetikleyiciler: yeni özellik, değişiklik talebi, CR, şunu istiyorum, şunu ekleyelim, bir hata var düzeltelim (bugfix), iş nerede kaldı, onaylıyorum, birleştir, deploy et, new feature, change request, I want, where are we."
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
   - Başarılıysa JSON'daki `branch` ve `cr` alanlarına göre devam et. `cr` bu branch'teki aktif iştir
     (`cr.kind`: `cr` değişiklik talebi, `brd` yeni ürünün ilk iş analizi; `number`, `status`); `null` ise
     aktif iş yoktur. `design` alanı ön yüz tasarımının durumudur (`exists`, `status`).
2. Aktif iş yoksa önce isteğin bir yazılım hatası mı, değişiklik mi olduğuna karar ver (ilgili kodu ve
   dokümanları oku): sistem kararlaştırılmış davranışı yapmıyorsa, çöküyorsa, yanlış hesaplıyorsa veya veri
   kaybediyorsa bu bir hatadır → `bugfix` skill'i (BF; baseline gerekmez). Belirsizse kullanıcıya "Bu, sistemin
   bugün yapması gerekip yapmadığı bir şey mi, yoksa yeni bir istek mi?" diye sor. Değişiklikse projenin
   durumuna bak:
   - `docs/analysis/brd/` altında BRD yok (`_SABLON.md` hariç), `docs/analysis/cr/` altında `CR-000` dışında CR yok ve
     `docs/analysis/baseline/` dosyaları hâlâ doldurulmamış (şablon cümlesini içeriyor) ise:
     - Projede uygulama kodu yoksa veya yalnızca SDLC dosyaları / boş bir iskelet varsa bu yeni bir üründür
       → `brd-analysis` (ilk analiz BRD'dir, `new-brd`).
     - Gerçek uygulama kodu varsa önce kullanıcıya "Bu projede sistemin bugün ne yaptığını anlatan doküman
       yok, mevcut koddan çıkarayım mı?" diye sor; evet → `baseline-analysis`. Bu adım yapılmadan yeni CR
       açılamaz. Kullanıcı istemezse yeni değişikliklerin ancak bu doküman yazıldıktan sonra başlayabileceğini
       sade dille söyle ve bir sonraki istekte yeniden öner.
   - `frontendPaths` boş ama projede ön yüz dosyaları görünüyorsa (eski sürümden yükseltilmiş proje), kullanıcıya
     ekranların kodunu bulduğunu ve bundan sonra ekran değişikliklerinin onaylı tasarıma bakacağını sade dille
     söyle. Bu durumda ekran değişikliği isteği doğrudan `ui-design` Kip 2'ye gider; ayar
     (`node "<eklenti>/bin/sdlc.mjs" design-paths --set "<klasör>/"`) ve eski projenin yükseltmesi
     (`node "<eklenti>/bin/sdlc.mjs" init --upgrade`) o "Tasarım: mevcut ön yüz" CR'ı onaylandıktan sonra
     yazılır (ikisi de `docs/` dışını değiştirir, onaysız işte kaydedilemez). Klasörleri dosyalara bakarak bul
     (`*.html`, `*.css`, `*.tsx`, `*.vue`, `*.svelte`, şablon klasörleri vb.); bir klasörde arka uç dosyaları
     da varsa daha dar önekler seç (ör. `app/` yerine `app/components/`; `app/api/` girmez).
   - Aksi halde → `cr-analysis`. İstek ekranlara (ön yüze) dokunuyorsa önce
     `node "<eklenti>/bin/sdlc.mjs" design-status` çalıştır: `frontendCode` `true` ve `design.exists` `false`
     ise önce `ui-design` Kip 2 (ayrı tasarım CR'ı, hemen ana sürüme alınır), sonra `cr-analysis`.
3. Aktif bir işte yarım iş varsa önce onu ne yapacağını sor (bitirelim mi, kenara mı koyalım). Yeni bir iş
   açmak için çalışma klasöründe kaydedilmemiş değişiklik olmamalı.
4. Aktif iş bir hata düzeltmesiyse (`cr.kind` `bf`, `bf/` branch'i) `bugfix` skill'ine geç ve kaldığı adımdan
   devam et: `Taslak` ise doküman ve onay kararı (`bf-start` ya da onay), `Geliştirmede` ise düzeltme ve bitirme
   adımları; plan ve tasarım adımları BF'te uygulanmaz. Diğer durumlarda aktif işin durumuna göre (`cr/` ve
   `brd/` branch'lerinde aynı; sıra her zaman: onay → `Geliştirmede` → kaydet ve gönder →
   plan → TDD → kod incelemesi). Aşağıda "analiz skill'i" `cr.kind` `brd` ise `brd-analysis`, `cr` ise `cr-analysis` demektir:
   - `Taslak` → analiz skill'inin onay döngüsüne devam et. Onay olmadan kod yazma.
   - `Onaylandı` → `node "<eklenti>/bin/sdlc.mjs" set-status --status Geliştirmede` çalıştır, analiz dokümanını
     ve INDEX'i commit et, origin varsa `git push -u origin <branch>` ile gönder. Tasarım adımı gerekiyorsa
     (aşağıda) önce onu bitir. Sonra `superpowers:writing-plans` ile planı yaz; plan dosyasını
     (`docs/superpowers/plans/` altında) ayrıca
     commit et ve push et. Ardından planı TDD ile uygula (`superpowers:test-driven-development`, uygunsa
     `superpowers:subagent-driven-development`).
   - Tasarım adımı (her zaman plandan önce; `ui-design`): BRD'de "Ürünün bir kullanıcı arayüzü vardır."
     yazıyor ve `design.status` `Onaylandı` değilse Kip 1; CR'da `design-status` çıktısındaki
     `cr.designApproval` `Bekliyor` ise Kip 3. Ön yüz işi olan planda `docs/design/tasarim.md`,
     `docs/design/kurallar.md` ve ilgili örnek sayfa referans gösterilir ve kontrol listesine
     "örnek sayfadaki ekranla karşılaştır" adımı konur.
   - `Geliştirmede` (ör. yeni bir oturumda kalınan yerden devam) → önce yukarıdaki tasarım adımının
     koşullarına bak; gerekiyorsa `ui-design` ile bitir. Sonra `docs/superpowers/plans/` altında bu işin
     planını bul (yoksa `superpowers:writing-plans` ile yaz ve commit et), tamamlanmış adımları ve son
     commit'leri kontrol et, kalan adımlarla TDD'ye devam et. Kullanıcıya nerede kaldığını sade dille söyle.
   - `Önizlemede` → önizleme yapıldı ve kullanıcı deniyor. Kullanıcının açık onayını bekle; onay gelince
     6. adımdan devam et.
   - Her kabul kriteri için en az bir test yaz; testin adında veya açıklamasında kriterin kimliği
     (ör. `AC-014-01`) birebir geçmeli. Testler `.sdlc/config.json` içindeki `testPaths` klasörlerinde olmalı.
   - Geliştirme sırasında her anlamlı adımı commit et (testler otomatik çalışır) ve origin varsa
     `git push -u origin <branch>` ile gönder; ekip çalışmayı yalnızca böyle görür.
5. Geliştirme bitince:
   - `node "<eklenti>/bin/sdlc.mjs" ac-check` çalıştır; eksik kriter varsa testini yaz.
   - `.sdlc/config.json` içindeki `testCommand` ile testleri çalıştır.
   - Sistem bugün nasıl çalışıyorsa `docs/analysis/baseline/` içindeki ilgili bölümü güncelle (aynı branch'te).
     BRD'de bu adım yoktur: baseline birleştirmeden sonra BRD'den türetilir (6. adım).
   - Kalan tüm değişiklikleri (baseline dahil) commit et ve origin varsa `git push -u origin <branch>` ile
     gönder. Birleştirme yalnızca çalışma klasörü temizken yapılabilir.
   - Kod incelemesi (zorunlu, birleştirmeden önce): `superpowers:requesting-code-review` ile branch'in
     `main`'den bu yana tüm değişikliğini (`git diff main...HEAD`) ayrı bir inceleme ajanına incelet.
     İnceleyici analiz dokümanına (kapsam, kabul kriterleri), ön yüz değiştiyse `docs/design/kurallar.md`
     ve `tasarim.md`'ye, `docs/sdlc/lessons.md`'ye ve güvenliğe göre bakar. Kritik ve önemli bulguları
     düzelt, testleri yeniden çalıştır, commit et, push et ve düzeltmeleri yeniden incelet; en fazla 3 tur.
     Kapanmayan bulgu kalırsa birleştirme önerme: kullanıcıya sade dille anlat ve ne yapılacağını sor.
     Küçük bulgular rapora not olarak girer. Yalnızca `docs/` değiştiyse (kod yoksa) bu adım atlanır.
   - Kullanıcıya sade Türkçe rapor ver: ne yapıldı, hangi kabul kriterleri testle doğrulandı, kod
     incelemesinin sonucu (temiz ya da neler düzeltildi), sonuç.
   - "Bilgisayarında açayım mı?" diye sor (önizleme önerilir, zorunlu değildir). İsterse `deploy` skill'ine
     geç ve önizlemeyi çalıştır; istemezse doğrudan birleştirmeye geçilebilir.
     Ekranlar değiştiyse önizlemede "Ekran örnek sayfayla aynı mı?" diye sor.
6. Analiz onaylı ve geliştirme bitmişken kullanıcı açıkça "onaylıyorum", "birleştir" veya "deploy et" derse:
   `node "<eklenti>/bin/sdlc.mjs" merge` çalıştır (5. adımdaki kod incelemesi yapılmadıysa önce onu yap).
   "Tamam", "olur" gibi belirsiz cevaplarda "Ana sürüme birleştireyim mi?" diye açıkça sor; onayı kendin
   çıkarma. Bu kural BF için de geçerlidir: onaysız başlayan bir düzeltme de ancak kullanıcının açık
   cevabıyla birleştirilir. Komut ana sürümü günceller, birleştirir, testleri
   yeniden çalıştırır (başarısızsa birleştirmeyi geri alır) ve remote varsa gönderir. Sonucu sade dille söyle.
   Birleştirme başarılıysa yerel önizleme açıksa durdur: `node "<eklenti>/bin/sdlc.mjs" preview --stop`.
   - "deploy et" dendiyse önce işin ana sürüme girip girmediğine bak: iş henüz birleştirilmediyse yukarıdaki
     `merge` adımını çalıştır; iş zaten birleştirme sonrası ana sürümdeyse doğrudan `deploy` skill'ine geç ve
     dağıtımı oradaki adımlarla yap. Onay yoksa ya da geliştirme bitmemişse deploy yapma, nedenini söyle.
   - Birleştirilen iş bir BRD ise (`cr.kind` `brd`) ardından `baseline-analysis` skill'ini "BRD'den türet"
     modunda kullan; sonraki her yeni istek bir CR'dır.
   - Hata "Çakışma var: ..." ise (ana sürüm bu iş açıldıktan sonra başka bir değişiklikle değişti): iş branch'inde
     `git merge main` çalıştır, çakışan dosyaları çöz (`docs/` altındaki çakışmalarda iki tarafın satırlarını
     da koru), commit et ve `merge` komutunu tekrar çalıştır. Kullanıcıya sade dille anlat: "Bu arada ana
     sürüme başka bir değişiklik girmiş; iki değişikliği birleştirdim, şimdi tekrar deniyorum." Kod
     çakışmasında hangi davranışın korunacağı belirsizse kullanıcıya sade dille sor.

## Koruma kuralları (hook'lar)

Eklentinin kuralları otomatik uygulanır; engellendiğinde nedeni kullanıcıya sade Türkçe anlat ve kuralı
aşmaya çalışma. Asla dosyaları Bash yönlendirmesi, `sed`, `tee` vb. ile değiştirerek düzenleme engelini
atlatma; test kapısını atlatacak bayrak veya ortam değişkeni arama; main üzerinde elle commit/merge yapma.

Sunucuya elle bağlanma; deploy, durum, geri alma ve gizli değerler yalnız `sdlc` komutlarıyla. Kullanıcı "deploy et", "yayına al", "sunucuya koy" gibi bir şey istediğinde `deploy` skill'ine geç ve hiçbir sunucuya, panele, hosting'e veya bulut aracına hiçbir yolla bağlanma (ssh, scp, rsync, `docker -H` / `DOCKER_HOST` / `docker context`, deploy remote'una `git push`, ftp veya curl ile yükleme, bulut CLI'leri). Sunucuya elle bağlanma bir hook ile de engellenir.

Karşılaşabileceğin engeller:

> "Kod değişikliği için önce bir CR, hata düzeltmesi için BF (yeni projede BRD) açılmalı (sdlc new-cr / sdlc new-bf / sdlc new-brd)."

> "<PREFIX>-<NNN> analizi henüz onaylanmadı. Kod yazmadan önce kullanıcının analizi onaylaması gerekiyor."

> "main branch'ine doğrudan commit/merge yapılamaz. Değişiklikler cr/, brd/ veya bf/ branch'inde yapılır, main'e birleştirme deploy akışıyla olur."

> "main'e doğrudan push yapılamaz; birleştirme 'sdlc merge' ile yapılır."

> "Bu projede ön yüz tasarımı henüz onaylanmadı. Ön yüz dosyalarına dokunmadan önce tasarım yapılmalı ve kullanıcı onaylamalı (sdlc:ui-design)."

> "Bu CR'daki yeni ekranın örnek sayfası henüz onaylanmadı (sdlc:ui-design)."

> "Bu projede sunucuya elle bağlanılmaz. Deploy, durum, geri alma ve gizli değerler yalnız sdlc komutlarıyla yapılır (sdlc:deploy skill'i)."

- "Testler başarısız, commit engellendi." veya "... push engellendi." → testleri düzelt, sonra tekrar dene.
  Kullanıcıya hangi davranışın bozulduğunu sade dille özetle; kod bilgisi bekleme.
- Yalnızca `docs/` altındaki değişikliklerin commit'i ve push'u test kapısından geçmez.

## Kullanıcı bir hatayı söylerse

Yazılımın kendisinde bir hata söylerse (çalışmıyor, yanlış hesaplıyor, hata veriyor) `bugfix` skill'ini kullan;
hata henüz birleştirilmemiş aktif bir CR'ın işindeyse o CR'da düzelt. Kullanıcı analizde veya testte bir
yanlışlık söylerse `project-feedback` skill'ini kullan. Görünüm veya kullanım
hakkında bir şey söylerse ("düğmeler çok küçük", "bu menü kafa karıştırıyor") `ui-design` skill'ini kullan.
