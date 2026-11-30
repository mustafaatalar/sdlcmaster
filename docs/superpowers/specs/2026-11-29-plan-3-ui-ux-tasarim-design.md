# Plan 3: UI/UX tasarım adımı — tasarım

Tarih: 2026-11-29
Durum: Taslak (kullanıcı onayı bekleniyor)

## 1. Amaç ve neden

Ekip 4 kişi, biri yazılımcı değil. Bugün SDLC akışı analiz → onay → plan → TDD şeklinde ilerliyor; görünüm
hiçbir yerde kararlaştırılmıyor. Bu yüzden:

- Yeni bir ön yüz (FE) yazıldığında görünümü Claude kendi seçiyor ve kullanıcı ilk kez önizlemede görüyor.
- Mevcut ön yüzü olan projede yeni ekranlar mevcut görünümden sapabiliyor.
- Kullanıcının görünümle ilgili söyledikleri kalıcı olmuyor; sonraki CR'da unutuluyor.

Hedef:

1. Görünüm kod yazılmadan önce kullanıcıyla kararlaştırılsın.
2. Kararlaştırılan görünüm ve kurallar projede kalıcı dosyalarda yaşasın.
3. Bu dosyalar her yeni geliştirmede ve her CR'da uygulansın.

## 2. Hedefler, hedef dışı, karşı hedefler

**Hedefler**

- Yeni ön yüz: önce örnek bir sayfa tasarlanır ve kullanıcının tarayıcısında gösterilir. Yorumlara göre
  düzeltilir, açık onay alınır. Ön yüz kodu ancak bundan sonra ve bu tasarıma göre yazılır.
- Mevcut ön yüz, tasarım dosyası yok: tasarım ve kural dosyaları önce mevcut koddan çıkarılır ("bugün nasıl
  görünüyor"). Ön yüze dokunan iş bunlar olmadan başlamaz.
- Mevcut ön yüz, tasarım dosyası var: yeni ekranlar mevcut görünüme ve kullanım alışkanlıklarına birebir
  uyar. Kullanıcının açıkça istediği görünüm değişiklikleri uygulanır ve dosyalara işlenir.
- Sert kapı: tasarım onayı olmadan ön yüz dosyaları değiştirilemez. Bu, analiz onayı gibi bir kural ile
  zorunlu tutulur.
- CR'da yeni ekran:
  - Örneği olan standart ekranlar (form, liste, ayrıntı) mevcut tasarıma uyar ve ayrı onay istemez.
  - Örneği olmayan ekranlar (rapor, dashboard vb.) ve kullanıcının görünümle ilgili özel istekleri için
    örnek sayfa gösterilir ve onay alınır.
- Kullanıcının herhangi bir anda verdiği görünüm veya kullanım geri bildirimi tasarım dosyasına işlenir.
  Genellenebiliyorsa kurallar dosyasına kural olarak eklenir.

**Hedef dışı**

- PNG veya başka bir resim çıktısı; görsel üreten yapay zekâ modelleri.
- Figma gibi tasarım araçlarıyla bağlantı.
- Görsel karşılaştırma (piksel farkı) testleri.
- Bileşen kütüphanesi üretmek veya bir CSS çatısı dayatmak.

**Karşı hedefler** (iş teknik olarak çalışsa da başarısız sayılır)

- Arka uç işleri, testler veya dokümanlar tasarım kapısına takılırsa.
- Mevcut ön yüzü olan bir projede, kullanıcı istemediği halde görünüm "iyileştirilirse".
- Yazılımcı olmayan kullanıcıdan teknik bir işlem (dosya açmak, komut yazmak) beklenirse.

## 3. Kısıtlar

- Eklenti kuralları (Plan 1/2 ile aynı):
  - Node ≥ 20, bağımlılıksız ES modülleri, `node --test`.
  - CLI sözleşmesi: başarıda stdout'ta JSON ve çıkış 0; hatada Türkçe stderr ve çıkış 1.
- Kullanıcıyla iletişim sade Türkçe.
- Örnek sayfalar `docs/` altında durur. `docs/` düzenleme ve commit kapılarından zaten muaf olduğu için
  tasarım çalışması kapıya takılmaz.
- Mac, Windows ve Linux'ta çalışmalı (ekip Mac ve Windows kullanıyor).
- Ön yüzü olmayan projelerde (yalnız API, komut satırı aracı) akış hiç devreye girmez.

## 4. Yaklaşımlar

Örnek sayfanın kullanıcıya nasıl gösterileceği:

- **A. HTML örnek + Docker içinde başsız tarayıcıyla PNG.**
  - Artı: makineden bağımsız aynı görüntü; Docker zaten var.
  - Eksi: ilk kullanımda ~1,5 GB imaj iner; kullanıcı yalnız durağan bir resim görür.
- **B. HTML örnek kullanıcının kendi tarayıcısında açılır.** Kullanıcının seçimi. Kurulum gerekmez ve sayfa
  anında açılır. Kullanıcı sayfada gezinir, düğmelere ve menüye tıklayabilir; böylece kullanım akışını da
  görür. Aynı HTML ön yüz kodu için birebir referans olur.
- **C. Görsel üreten model ile resim.** Elendi: çıkan resim koda dönüşmez, düzeltmelerde tutarlılık
  kaybolur.

## 5. Kullanıcının kararları

1. Sert kapı: tasarım onayı olmadan ön yüz dosyaları değiştirilemez.
2. Mevcut ön yüzü olup tasarım dosyası olmayan projede dosyalar önce mevcut koddan çıkarılır; sonraki CR'lar
   bunları kullanır.
3. CR'da yalnız örneği olmayan ekranlar (rapor, dashboard vb.) ve kullanıcının görünümle ilgili özel
   istekleri için örnek sayfa ve onay istenir. Standart ekranlar mevcut tasarıma uyar.
4. PNG yok. Örnek sayfa HTML'dir ve kullanıcının tarayıcısında açılır.
5. Tasarım kuralları ayrı bir dosyadadır; hem yeni geliştirmede hem CR'larda dikkate alınır.
6. Kullanıcının görünüm veya kullanım hakkındaki her geri bildirimi tasarım dosyasına işlenir.

## 6. Tasarım

### 6.1 Projedeki dosyalar

```
docs/design/
  tasarim.md          # görsel dil + durum + geri bildirim geçmişi
  kurallar.md         # tek cümlelik, uygulanabilir tasarım kuralları
  ornekler/
    <ad>.html         # tek dosyalık, kendi kendine yeten örnek sayfalar
```

**`tasarim.md`** başlığın hemen altında durum satırları taşır. Biçim, analiz dokümanlarındaki gibi madde
işaretsiz satırlardır; böylece mevcut `cr.mjs` okuma/yazma kalıbı genelleştirilerek kullanılır. Onaylayan ve
tarih, analiz dokümanlarındaki gibi ayrı satırlara yazılır:

```
# Tasarım

Kaynak: Yeni tasarım | Mevcut koddan çıkarıldı
Durum: Taslak | Onaylandı
```

Bölümler:

1. Genel izlenim ve hedef kullanıcı (kimin için, hangi duyguyu vermeli).
2. Renkler (ad, değer, kullanım yeri).
3. Yazı (font aileleri, boyut ölçeği, başlık/gövde).
4. Boşluk ve ızgara (aralık ölçeği, sayfa genişlikleri, kırılma noktaları).
5. Sayfa iskeleti (menü, üst bar, içerik alanı, alt bilgi).
6. Bileşenler: düğme, form alanı, tablo, kart, uyarı, onay penceresi, boş durum, yükleniyor, hata. Her biri
   için görünüm ve davranış.
7. Etkileşim ve kullanım (geri bildirim mesajları, onay gerektiren işlemler, klavye, erişilebilirlik).
8. Örnek sayfalar: `ornekler/` altındaki dosyaların listesi; her biri ne gösteriyor, hangi BRD/CR ile
   onaylandı.
9. Geri bildirim geçmişi (tarih, kişi, ne istendi, ne değişti).

Durum satırlarına elle dokunulmaz; yalnız SDLC aracı değiştirir (bkz. 6.9/4).

**`kurallar.md`**:
- `lessons.md` ile aynı biçimdedir (tarih, kişi, bağlam, kural).
- Proje `CLAUDE.md` dosyası `@docs/design/kurallar.md` ile bunu her oturumda yükler.
- Örnek kurallar: "Silme işlemleri her zaman onay penceresi açar." "Tablolarda tarih GG.AA.YYYY gösterilir."
  "Birincil düğme her formda sağ alttadır."

**Örnek sayfa HTML'i**:
- Tek dosyadır ve CSS içindedir.
- Dış kaynak (CDN, font sunucusu) kullanmaz; böylece çevrimdışı açılır ve yıllar sonra da aynı görünür.
- Gerçekçi Türkçe örnek veri içerir; lorem ipsum kullanılmaz.
- Renk ve boşluk değerleri `tasarim.md`'deki adlarla CSS değişkeni olarak tanımlanır. Ön yüz kodu aynı
  değerleri birebir taşır.
- Basit etkileşimler (menü açılması, sekme geçişi, onay penceresi) küçük bir satır içi betikle gösterilebilir.

### 6.2 Proje ayarı

`.sdlc/config.json` dosyasına yeni bir alan eklenir: `"frontendPaths": []`.

- Proje köküne göre yol önekleridir (ör. `["src/web/", "frontend/", "app/templates/"]`).
- Boş liste "ön yüz yok" demektir; kapı devreye girmez.
- Ayarı Claude yapar:
  - Ön yüz klasörlerini dosyalara bakarak tespit eder (`*.html`, `*.css`, `*.tsx`, `*.vue`, `*.svelte`,
    şablon klasörleri vb.).
  - Bunu `project-init` sırasında, `init --upgrade` sonrasında ya da yeni üründe Kip 1'in ilk adımında yapar.
  - Öneriyi kullanıcıya sade dille onaylatır, sonra yazar.
- Bir yol hem ön yüz hem arka uç dosyası içeriyorsa daha dar önekler seçilir.
- Doğrulama (`config.mjs`): önek göreli olmalı, `..` içermemeli ve `/` ile bitmeli. `docs/` ve `.sdlc/` önek
  olamaz.

### 6.3 Sert kapı (`guard-edit`)

Mevcut sıra korunur: repo dışı, `.git/` ve `docs/` serbest; ardından analiz onayı kontrolü. Analiz onayı
geçtiyse ve hedef dosya bir `frontendPaths` önekiyle başlıyorsa, şu iki koşuldan biri tutunca düzenleme
engellenir:

- **a.** Tasarım yok (dosya yok ya da hâlâ şablon) veya durumu `Onaylandı` değil. Mesaj:
  > "Bu projede ön yüz tasarımı henüz onaylanmadı. Ön yüz dosyalarına dokunmadan önce tasarım yapılmalı ve
  > kullanıcı onaylamalı (sdlc:ui-design)."
- **b.** Aktif CR dokümanında `Tasarım onayı: Bekliyor`. Mesaj:
  > "Bu CR'daki yeni ekranın örnek sayfası henüz onaylanmadı (sdlc:ui-design)."

Tasarım durumu önce çalışma klasöründen okunur. Orada onaylı değilse yerel `main` ref'indeki
`docs/design/tasarim.md` okunur (`git show main:…`, mevcut `fromRef` yaklaşımıyla). Böylece main'e girmiş
onaylı bir tasarım, henüz `git merge main` yapılmamış eski bir branch'i kilitlemez.

Kapı yalnız ön yüz dosyalarını etkiler; testler, arka uç kodu ve `docs/` etkilenmez (karşı hedefin teknik
karşılığı).
- Commit kapısı (`guard-commit`) değişmez: düzenleme yapılamıyorsa commit edilecek ön yüz değişikliği de
  oluşmaz.
- Bash ile dosya yazmayı yasaklayan mevcut kural korunur.

### 6.4 CR dokümanında tasarım satırı

Yalnız `cr/_SABLON.md` şablonuna, `Durum:` satırının hemen altına bir satır eklenir:

```
Durum: Taslak
Tasarım onayı: Gerekmiyor
```

- BRD'de bu satır yoktur; yeni ürünün tasarım onayı `tasarim.md`'nin kendi durumudur.
- Değerler: `Gerekmiyor | Bekliyor | Onaylandı`. Değeri yalnız SDLC aracı değiştirir.
- Satır olmayan eski CR'larda değer `Gerekmiyor` sayılır.
- Mevcut `Durum:` regex'lerinin bu satırdan etkilenmediğini bir test doğrular.

### 6.5 Yeni CLI komutları

Hepsi mevcut sözleşmeye uyar.

- **`sdlc design-status`**
  - Çıktı: `{ frontendPaths, frontendCode, design: { exists, source, status, from }, cr: { designApproval } | null }`.
  - `frontendCode`: önekler altında git'te izlenen en az bir dosya var mı.
  - `from`: durumun okunduğu yer, `worktree` veya `main`.
  - `status` JSON'una da aynı `design` alanı eklenir.
- **`sdlc design-required`**
  - Aktif CR'ın tasarım satırını `Bekliyor` yapar.
  - Aktif iş CR değilse (BRD ya da hiç iş yok) veya satır zaten `Onaylandı` ise Türkçe hata verir.
- **`sdlc design-approve`**
  - Yalnız kullanıcının sohbette verdiği açık onaydan sonra çalıştırılır; kural analiz onayıyla aynıdır.
  - Onay bekleyen işleri sırasıyla onaylar:
    - Çalışma klasöründeki `tasarim.md` `Taslak` ise `Onaylandı` yapar ve onaylayanı ve tarihi yazar.
    - Aktif CR'ın satırı `Bekliyor` ise `Onaylandı` yapar.
    - İkisi de yoksa "Onay bekleyen bir tasarım yok" hatası verir.
  - Çıktıda neyin onaylandığı yazar.
- **`sdlc design-reopen`**
  - `tasarim.md` durumunu `Taslak`'a döndürür ve onay satırlarını temizler.
  - Kullanıcı genel görünümü değiştirmek isteyince (ör. renk paleti) kullanılır. Yeniden onaylanana kadar ön
    yüz kapısı kapanır.
  - CR'lardaki `Tasarım onayı` satırlarına dokunmaz; geçmiş onaylar geçerli kalır.
  - Küçük, tek ekranlık değişiklikler bunu gerektirmez.
- **`sdlc design-rule --context "<…>" --rule "<…>"`**
  - `kurallar.md`'ye kayıt ekler; tarih ve kişi otomatik yazılır.
  - `lessons.mjs`'deki ekleme mantığı ortak bir yardımcıya taşınır ve iki dosya için kullanılır.
- **`sdlc design-open <dosya>`**
  - `docs/design/ornekler/` altındaki bir HTML dosyasını varsayılan tarayıcıda açar.
  - Açıcı işletim sistemine göre seçilir: macOS'ta `open`, Windows'ta `cmd /c start "" <dosya>`, Linux'ta
    `xdg-open`. Testte `SDLC_OPEN` ile değiştirilir.
  - Dosya o klasörün dışındaysa veya yoksa çıkış 1.
  - Açıcı başlatılamaz ya da hata koduyla biterse (ör. ekransız Linux) çıkış yine 0'dır:
    `{ path, opened: false }`. Bu durumda skill dosya yolunu kullanıcıya söyler.

### 6.6 Yeni skill: `ui-design`

Dört kipi vardır. Hangisinin çalışacağına `design-status` çıktısına ve bağlama bakarak karar verir.

**Kip 1 — Yeni tasarım**

Ne zaman: `tasarim.md` yok ve `frontendCode: false`. Tipik olarak BRD onayından sonra, BRD bir ön yüz
içeriyorsa.

1. `frontendPaths` boşsa önce ön yüzün hangi klasörde olacağına karar ver, kullanıcıya sade dille söyle ve
   ayarı yaz. Kapı bundan sonra devrededir.
2. BRD'yi, `lessons.md`'yi ve varsa `kurallar.md`'yi oku.
3. Kullanıcıya görünümle ilgili birkaç kısa soru sor, her mesajda bir tane:
   - Beğendiği veya örnek aldığı bir site ya da uygulama.
   - Kurum renkleri ve logo.
   - Ağırlıklı cihaz: masaüstü mü, telefon mu.
   - Yoğun veri mi, sade mi.
   Bilmiyorsa makul bir varsayılan öner ve bunu açıkça varsayılan olarak belirt.
4. BRD'nin en temsilî ekranını seç (ör. ana liste ve ayrıntı ekranı) ve hangi ekranın örnek olacağını
   kullanıcıya söyle.
5. `tasarim.md` dosyasını (durum: Taslak) ve `ornekler/<ad>.html` örneğini yaz.
6. `design-open` ile örneği aç. Kullanıcıya şunu söyle: "Tarayıcınızda örnek sayfayı açtım; düğmelere ve
   menüye tıklayabilirsiniz. Neyi değiştirelim?"
7. Her yorumdan sonra:
   - HTML'i ve `tasarim.md`'yi güncelle.
   - Geri bildirim geçmişine satır ekle.
   - Genellenebilir yorumları `design-rule` ile kurala çevir.
   - Yalnız `docs/` değişikliklerini commit ve push et.
   - Sayfayı yeniden aç.
8. Kullanıcı açıkça onaylayınca `design-approve` çalıştır, commit ve push et.

**Kip 2 — Mevcut koddan çıkarma**

Ne zaman: `frontendCode: true` ve `tasarim.md` yok.

Ayrı ve yalnız doküman içeren bir CR'da çalışır ("Tasarım: mevcut ön yüz"); onaydan sonra hemen main'e
birleştirilir. Böylece tasarım dosyaları tüm ekibe ve paralel branch'lere hızla ulaşır ve iki kişi aynı
çıkarmayı iki ayrı branch'te yapmaz.

Kullanıcı ön yüze dokunan bir iş isterken tasarım yoksa `sdlc` skill'i önce bu tasarım CR'ını açar ve
kapatır, sonra asıl CR'a geçer. Asıl CR main'den sonra açıldığı için dosyaları zaten taşır.

1. Ön yüz kodunu yalnız okuyarak incele:
   - Renk ve yazı değerleri (CSS, tema dosyaları, Tailwind ayarı vb.).
   - Bileşenler.
   - Sayfa iskeleti.
   - Tekrar eden davranışlar (onay pencereleri, mesajlar, tarih biçimi).
2. `tasarim.md` dosyasını yaz (Kaynak: Mevcut koddan çıkarıldı, Durum: Taslak). Gözlenen tutarlı
   davranışlardan `kurallar.md`'yi yaz.
3. Gözlenen tutarsızlıkları düzeltme; `tasarim.md`'de "Tutarsızlıklar" alt başlığı altında listele.
4. İsteğe bağlı: mevcut ekranlardan birini yansıtan bir örnek HTML yaz. Kullanıcıya gösterilecek özet için
   faydalıdır.
5. CR dokümanına kısaca bu tasarım çıkarmasını yaz. Kabul kriterine "Bu CR kod değiştirmez; otomatik kabul
   kriteri yoktur." yaz (`project-feedback` CR'ıyla aynı kalıp).
6. Kullanıcıya sade bir özet sun ve açık onay iste. Tek bir açık onayla önce `approve`, sonra
   `design-approve` çalıştır.
7. Commit, push ve `merge`.

**Kip 3 — CR'da özel ekran**

`cr-analysis` analiz yazarken iki durumda dokümana "Ekranlar ve tasarım" notu ekler ve `design-required`
çalıştırır:
- Örneği olmayan bir ekran türü (rapor, dashboard, sihirbaz, takvim vb.).
- Kullanıcının görünümle ilgili özel bir isteği.

Analiz onaylandıktan sonra, plan yazılmadan önce `ui-design` bu kipte çalışır:

1. Mevcut `tasarim.md` ve `kurallar.md`'ye uyan bir `ornekler/<cr-no>-<ad>.html` örneği yazar.
2. Kip 1'in 6–8. adımlarıyla açar, düzeltir ve onaylatır. Onayda yalnız CR satırı `Onaylandı` olur.
3. Örneği `tasarim.md`'nin örnek sayfalar listesine ekler.
4. Kullanıcının özel isteği genel görünümü değiştiriyorsa önce `design-reopen` çalıştırır. Bu durumda tek
   onay hem `tasarim.md`'yi hem CR satırını kapsar.

**Kip 4 — Geri bildirim**

Kullanıcı herhangi bir anda görünüm veya kullanım hakkında bir şey söylerse ("düğmeler çok küçük", "tarih
şöyle olsun", "bu menü kafa karıştırıyor"):

1. `project-feedback` gibi önce nerede olunduğuna bakar:
   - Ana sürümdeyse "Geri bildirim: <konu>" CR'ı açar.
   - CR branch'indeyse o CR'da kalır.
2. `tasarim.md`'yi günceller ve geri bildirim geçmişine satır ekler.
3. Genellenebiliyorsa `design-rule` ile kural ekler.
4. Değişiklikten etkilenen örnek sayfaları da günceller.
5. Değişiklik mevcut ön yüz kodunda da uygulanacaksa bu bir kod değişikliğidir; CR'ın analiz/onay akışıyla
   yapılır.
6. Kullanıcıya "Bundan sonra bu projede şunu uygulayacağım: <kural>." der.

### 6.7 Mevcut skill'lerdeki değişiklikler

- **`sdlc` (yönlendirme)**
  - `status` çıktısındaki `design` alanını kullanır. Tasarım adımları her zaman plan yazılmadan önce çalışır.
  - BRD onaylanıp `Geliştirmede` yapıldıktan sonra: BRD bir ön yüz içeriyorsa ve tasarım onaylı değilse
    `ui-design` Kip 1.
  - CR'da tasarım satırı `Bekliyor` ise: Kip 3.
  - Yeni CR açılırken istek ön yüze dokunuyorsa, `frontendCode: true` ise ve tasarım yoksa: önce ayrı tasarım
    CR'ı (Kip 2).
  - Görünüm veya kullanım geri bildirimi: Kip 4.
- **`brd-analysis`**
  - Kullanıcı rollerinden ve süreçlerden ürünün bir ön yüzü olup olmadığını belirler.
  - Varsa BRD'nin "Kısıtlar" bölümüne "Ürünün bir kullanıcı arayüzü vardır" yazar ve kullanıcıya onaydan sonra
    tasarımın gösterileceğini söyler.
  - `frontendPaths` Kip 1'in ilk adımında ayarlanır.
- **`cr-analysis`**
  - Yazmadan önce okunanlara `docs/design/tasarim.md` ve `kurallar.md` eklenir.
  - Etki analizinde ön yüz ekranları listelenir.
  - Kip 3'ün tetikleme kuralı uygulanır.
- **`project-feedback`**: görünüm veya kullanım geri bildirimini `ui-design` Kip 4'e devreder. Analiz ve test
  hataları eskisi gibi burada kalır.
- **`project-init`**: ön yüz klasörlerini tespit eder ve `frontendPaths` ayarını kullanıcı onayıyla yazar. Ön yüz
  varsa tasarım dosyalarının ilk ön yüz işinden önce mevcut koddan çıkarılacağını söyler.
- **Ön yüz kodu yazarken (plan ve TDD)**
  - Plan `tasarim.md`, `kurallar.md` ve ilgili örnek HTML'i referans gösterir.
  - CSS değişkenleri ve bileşen davranışları örnekten birebir taşınır.
  - Planın kontrol listesinde "örnek sayfadaki ekranla karşılaştır" adımı yer alır.
  - Önizlemede (Plan 2 `preview`) kullanıcıya ekranın örnekle aynı olup olmadığı sorulur.

### 6.8 Şablonlar ve yükseltme

- **Tasarım şablonları**: `templates/project/docs/design/tasarim.md` ve `kurallar.md` eklenir.
  - Tasarım şablonu "henüz tasarım yok" cümlesini içerir; şablon varken `exists: false` sayılır. Baseline
    şablonuyla aynı yöntem.
- **`templates/project/CLAUDE.md`**
  - `## Tasarım kuralları` başlığı ve altına `@docs/design/kurallar.md` eklenir.
  - Çalışma kurallarına iki satır eklenir: "Ön yüz değişiklikleri `docs/design/` dosyalarına uyar" ve
    "Görünümle ilgili geri bildirim `sdlc:ui-design` ile işlenir".
- **Ayar dosyası**: `.sdlc/config.json` dosyasına `"frontendPaths": []` eklenir.
- **CR şablonu**: `Tasarım onayı: Gerekmiyor` satırı eklenir (6.4).
- **`init --upgrade`**
  - Eksik `docs/design/` şablonlarını, `CLAUDE.md` satırlarını ve CR şablonu satırını ekler.
  - `frontendPaths` yoksa `[]` ekler; mevcut değerlere dokunmaz.
  - Yükseltilen Plan 1/2 projesinde `frontendPaths` boş kalır ve kapı devre dışıdır. `sdlc` skill'i ön yüz
    dosyaları görürse kullanıcıya ayarı önerir.
- **Sürüm**: eklenti sürümü 0.4.0 olur.

### 6.9 Okuyucu sorularına verilen kararlar (Claude'un kararları; kullanıcı düzeltebilir)

1. Kapı tasarım durumunu önce çalışma klasöründen, olmazsa yerel `main`'den okur (6.3).
2. BRD'de tasarım satırı yoktur; yeni ürünün onayı `tasarim.md` durumudur (6.4).
3. Tasarım adımları her zaman plandan önce çalışır. Kip 2, ayrı ve hemen birleştirilen bir tasarım CR'ında
   yapılır (6.6).
4. Durum satırlarını elle değiştirmeye karşı koruma bugünkü analiz onayıyla aynı düzeydedir (kural ve skill
   metni). Commit kancasına durum geçişi doğrulaması eklenmez.
5. Durum satırları mevcut, madde işaretsiz biçimdedir; mevcut kalıp genelleştirilir.
6. Kip 1 ile Kip 2 `design-status.frontendCode` ile ayrılır. Kip 1 `frontendPaths` ayarını kendisi yapar.
7. `design-open` sayfayı açamazsa çıkış 0 ve `opened: false` döner.
8. `design-reopen` CR satırlarına dokunmaz.

## 7. Test

- **Birim testleri**
  - `config.mjs` içinde `frontendPaths` doğrulaması.
  - Tasarım durumu okuma/yazma: şablon cümlesi, durum satırları, satırı eksik eski CR, `main`'den okuma.
  - `design-*` komutlarının başarı ve hata yolları.
  - `design-open`: `SDLC_OPEN` sahtesiyle Mac, Windows ve Linux komut biçimi; açıcı hata verirse
    `opened: false`.
- **`guard-edit` testleri**
  - Tasarım yokken ön yüz dosyası engellenir; tasarım onaylıyken serbesttir.
  - Çalışma klasöründe şablon olup `main`'de onaylı tasarım varsa serbesttir.
  - CR satırı `Bekliyor` iken engellenir.
  - Arka uç dosyası ve `docs/design/ornekler/x.html` hiçbir durumda tasarım kapısına takılmaz.
  - `frontendPaths` boşken kapı çalışmaz.
  - Sembolik link ve `..` ile öneki atlatma denemeleri engellenir (mevcut `physicalResolve`).
- **`init --upgrade`**: eski proje yükseltilir, mevcut `frontendPaths` korunur.
- **Skill metin testleri** (`skills.test.mjs`): yeni skill kayıtlı, yönlendirmeler mevcut.
- **Elle kabul** (`docs/elle-kabul.md`) senaryoları:
  - Yeni ürün: tarayıcıda örnek sayfa ve düzeltme döngüsü.
  - Mevcut ön yüzden tasarım çıkarma CR'ı.
  - CR'da dashboard.
  - Görünüm geri bildirimi.

## 8. Builder'a bırakılanlar

- `tasarim.md` şablonunun yönlendirme cümleleri ve tam başlık metinleri.
- Durum okuma/yazmanın mevcut `cr.mjs` / `analysis.mjs` koduna nasıl yerleşeceği.
- `lessons.mjs` ekleme mantığının ortak yardımcıya taşınması.
- Windows'ta `start` komutunun boşluklu yollarla güvenli çağrılması.
- Hata mesajlarının tam metinleri; bu dokümandakiler yön göstericidir.
