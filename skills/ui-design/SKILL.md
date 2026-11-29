---
name: ui-design
description: "SDLC projesinde ön yüzün görünümünü (UI/UX tasarımı) kullanıcıyla birlikte belirler: tarayıcıda açılan örnek sayfayla tasarım yazar, mevcut ön yüzden tasarım çıkarır, yeni ekranın örneğini onaylatır ve görünüm geri bildirimini kurala çevirir. Tetikleyiciler: tasarım, görünüm, ekran tasarımı, örnek sayfa, renkler, düğmeler çok küçük, bu menü kafa karıştırıyor, tarih şöyle görünsün, tasarımı onaylıyorum, UI, UX, design, mockup, the button is too small."
---

# Ön yüz tasarımı

Tasarım `docs/design/` altında tutulur: `tasarim.md` (görsel dil, durum, geri bildirim geçmişi),
`kurallar.md` (tek cümlelik tasarım kuralları) ve `ornekler/` (tarayıcıda açılan örnek sayfalar). Tasarım
onaylanmadan ön yüz dosyalarına dokunulamaz; tasarım adımları her zaman plan yazılmadan önce çalışır.

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, branch, commit, push, CLI, CSS, HTML gibi terimleri kullanma
  (kullanıcı teknik biriyse kullanabilirsin). Renkleri, yazıları ve düğmeleri günlük dille anlat.

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Satır yoksa: `.sdlc/config.json` de yoksa `sdlc`
  skill'ine dön (proje hazırlanmalı); varsa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Adımlar

1. `node "<eklenti>/bin/sdlc.mjs" design-status` çalıştır ve kipi seç:
   - Kullanıcı görünüm veya kullanım hakkında bir şey söylediyse → Kip 4.
   - `cr.designApproval` `Bekliyor` → Kip 3.
   - `design.exists` `false` ve `frontendCode` `false` → Kip 1.
   - `design.exists` `false` ve `frontendCode` `true` → Kip 2.
   - `design.status` `Taslak` (yarım kalmış ya da yeniden açılmış tasarım) → düzeltme döngüsüne (4. adım) devam et.
2. Örnek sayfa kuralları (her kipte):
   - Tek bir `.html` dosyası; görünüm kuralları dosyanın içinde. Dış kaynak (CDN, font sunucusu) yok, böylece
     internetsiz de açılır ve yıllar sonra da aynı görünür.
   - Gerçekçi Türkçe örnek veri (gerçek görünen ad, tutar, tarih); lorem ipsum yok.
   - Renk ve boşluk değerleri `tasarim.md`'deki adlarla CSS değişkeni olarak tanımlanır.
   - Menü açılması, sekme geçişi, onay penceresi gibi basit etkileşimler küçük bir satır içi betikle gösterilir.
3. Örneği açma: `node "<eklenti>/bin/sdlc.mjs" design-open docs/design/ornekler/<ad>.html`. Çıktıda
   `opened` `false` ise sayfa açılamamıştır: kullanıcıya dosyanın tam yolunu (`path`) ver ve
   "Bu dosyayı tarayıcınızda açın" de.
4. Düzeltme döngüsü. Her yorumdan sonra:
   - Örnek sayfayı ve `tasarim.md`'yi güncelle; `tasarim.md`'nin geri bildirim geçmişine satır ekle
     (tarih, kişi, ne istendi, ne değişti).
   - Yorum genellenebiliyorsa kurala çevir:
     `node "<eklenti>/bin/sdlc.mjs" design-rule --context "<ne istendi, hangi işte>" --rule "<tek cümlelik kural>"`.
   - Yalnız `docs/` değişikliklerini commit et; origin varsa `git push -u origin <branch>` ile gönder.
   - Sayfayı 3. adımdaki gibi yeniden aç ve "Başka neyi değiştirelim?" diye sor.
5. Onay: yalnız "onaylıyorum", "onay", "uygundur" gibi açık bir onay onaydır. "Tamam", "güzel", "olur" gibi
   belirsiz cevaplarda "Tasarımı onaylıyor musunuz?" diye açıkça sor; onayı kendin çıkarma. Onay gelince
   `node "<eklenti>/bin/sdlc.mjs" design-approve` çalıştır, commit et, origin varsa push et.
   `tasarim.md` ve CR'daki durum satırlarına elle dokunma; onları yalnız SDLC aracı değiştirir.

## Kip 1: Yeni tasarım

Tasarım yok ve henüz ön yüz kodu yok (tipik olarak BRD onaylanıp geliştirmeye geçildikten sonra).

1. `frontendPaths` boşsa ön yüzün hangi klasörde olacağına karar ver, kullanıcıya sade dille söyle
   (ör. "ekranların dosyaları `web/` klasöründe olacak") ve ayarı yaz:
   `node "<eklenti>/bin/sdlc.mjs" design-paths --set "<klasör>/"`. Bu ayarı da commit et.
2. BRD'yi, `docs/sdlc/lessons.md`'yi ve varsa `docs/design/kurallar.md`'yi oku.
3. Görünümle ilgili kısa sorular sor, her mesajda tek soru: beğendiği veya örnek aldığı bir site ya da
   uygulama; kurum renkleri ve logo; ağırlıklı cihaz (masaüstü mü, telefon mu); yoğun bilgi mi, sade mi.
   Bilmiyorsa makul bir varsayılan öner ve bunun varsayılan olduğunu açıkça söyle.
4. BRD'nin en temsilî ekranını seç (ör. ana liste ve ayrıntı ekranı) ve hangisinin örnek olacağını söyle.
5. `docs/design/tasarim.md` (şablondaki bölümlerle; durum satırlarına dokunma) ve
   `docs/design/ornekler/<ad>.html` dosyalarını yaz; örneği `tasarim.md`'nin örnek sayfalar listesine ekle.
6. Örneği aç ve söyle: "Tarayıcınızda örnek sayfayı açtım; düğmelere ve menüye tıklayabilirsiniz. Neyi
   değiştirelim?" Sonra düzeltme döngüsü ve onay (4. ve 5. adım).

## Kip 2: Mevcut ön yüzden tasarım çıkarma

Ön yüz kodu var ama tasarım yok. Ayrı, yalnız doküman içeren bir CR'da yapılır ve hemen ana sürüme alınır.

1. `node "<eklenti>/bin/sdlc.mjs" new-cr --title "Tasarım: mevcut ön yüz"` çalıştır.
2. Ön yüz kodunu yalnız okuyarak incele: renk ve yazı değerleri (stil ve tema dosyaları, Tailwind ayarı vb.),
   bileşenler, sayfa iskeleti, tekrar eden davranışlar (onay pencereleri, mesajlar, tarih biçimi).
3. `tasarim.md`'yi yaz (kaynak: mevcut koddan çıkarıldı). Gözlenen tutarlı davranışları `design-rule` ile
   `kurallar.md`'ye yaz. Tutarsızlıkları düzeltme; `tasarim.md`'de "Tutarsızlıklar" alt başlığında listele.
4. İsteğe bağlı: mevcut ekranlardan birini yansıtan bir örnek sayfa yaz; kullanıcıya özet için faydalıdır.
5. CR dokümanına kısaca bu tasarım çıkarmasını yaz; kabul kriteri bölümüne
   "Bu CR kod değiştirmez; otomatik kabul kriteri yoktur." yaz. Commit et, origin varsa push et.
6. Kullanıcıya sade bir özet sun (renkler, yazılar, ekran düzeni, bulunan tutarsızlıklar) ve açık onay iste.
   Tek bir açık onayla önce `node "<eklenti>/bin/sdlc.mjs" approve`, sonra
   `node "<eklenti>/bin/sdlc.mjs" design-approve` çalıştır.
7. `node "<eklenti>/bin/sdlc.mjs" set-status --status Geliştirmede`, commit, push, ardından
   `node "<eklenti>/bin/sdlc.mjs" merge`. Sonra kullanıcının asıl isteğine `cr-analysis` ile dön.

## Kip 3: CR'da yeni ekranın örneği

CR'ın tasarım onayı `Bekliyor`: `cr-analysis` örneği olmayan bir ekran türü ya da görünüme özel bir istek
için `design-required` ile işaretlemiştir. Analiz onaylandıktan sonra, plan yazılmadan önce çalışır.

1. Kullanıcının isteği genel görünümü değiştiriyorsa (ör. renk paleti) önce
   `node "<eklenti>/bin/sdlc.mjs" design-reopen` çalıştır; tek onay hem `tasarim.md`'yi hem CR'ı kapsar.
   Tek ekranlık değişiklikler bunu gerektirmez.
2. `tasarim.md` ve `kurallar.md`'ye uyan `docs/design/ornekler/<NNN>-<ad>.html` örneğini yaz (NNN CR numarası)
   ve `tasarim.md`'nin örnek sayfalar listesine ekle.
3. Aç, düzeltme döngüsü ve onay (3–5. adım). Sonra `sdlc` skill'indeki plan adımına dön.

## Kip 4: Görünüm geri bildirimi

Kullanıcı herhangi bir anda görünüm veya kullanım hakkında bir şey söyler ("düğmeler çok küçük", "bu menü
kafa karıştırıyor").

1. Önce `node "<eklenti>/bin/sdlc.mjs" status`. Ana sürümdeysen hiçbir dosyaya dokunmadan
   `node "<eklenti>/bin/sdlc.mjs" new-cr --title "Geri bildirim: <konu>"` aç; bir CR'daysan o CR'da kal.
2. `tasarim.md`'yi güncelle, geri bildirim geçmişine satır ekle; genellenebiliyorsa `design-rule` ile kural
   ekle; etkilenen örnek sayfaları da güncelle. Commit et, origin varsa push et.
3. Değişiklik mevcut ön yüz kodunda da uygulanacaksa bu bir kod değişikliğidir: CR'ın analiz ve onay
   akışıyla yapılır (`cr-analysis`). Yalnız doküman değiştiyse ayrı açılan CR'ı `project-feedback`'teki gibi
   onaylatıp ana sürüme al.
4. Kullanıcıya söyle: "Bundan sonra bu projede şunu uygulayacağım: <kural>."

## Ön yüz kodu yazılırken

- Plan ve kod `docs/design/tasarim.md`, `docs/design/kurallar.md` ve ilgili örnek sayfayı referans alır.
- CSS değişkenleri (ad ve değer) ve bileşen davranışları örnek sayfadan birebir taşınır; yeni renk veya
  boşluk değeri uydurulmaz.
