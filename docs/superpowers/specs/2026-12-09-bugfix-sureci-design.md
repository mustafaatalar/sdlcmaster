# Hata düzeltme (BF) süreci — tasarım

Tarih: 2026-12-09
Durum: Taslak (kullanıcı onayı bekleniyor)

## 1. Amaç ve neden

Kullanıcı bir durum anlattığında ve bu durum bir yazılım hatası olduğunda Claude bugün CR açıyor. CR süreci
yeni bir istek için kurulmuştur: analiz yazılır, kullanıcı onaylar, plan yazılır, geliştirilir, birleştirilir.
Hata düzeltmede bu süreç gereksiz yere ağırdır:

- Hata, sistemin zaten kararlaştırılmış davranışından sapmasıdır. Düzeltme yeni bir şey istemez, kararlaştırılmış
  olanı geri getirir. Analizin onayını beklemek işi yavaşlatır.
- CR'daki plan dosyası, tasarım adımı ve baseline güncellemesi bir hatanın düzeltmesinde çoğunlukla boştur.
- İş dizininde hatalar ile yeni istekler karışıyor; ekip hangi işin düzeltme olduğunu ayırt edemiyor.

Hedef: hata düzeltmesi CR'dan ayrı, kendi adı (Bugfix, kısa kodu BF) ve kendi skill'i olan bir süreç olsun.

## 2. Hedefler, hedef dışı, karşı hedefler

**Hedefler**

- Claude anlatılan durumu inceler; bunun bir hata olduğunu görürse CR yerine BF açar (`BF-012` gibi).
- BF'te de analiz yazılır: belirti, nasıl tekrarlandığı, beklenen davranış, kök neden, çözüm, etki.
- Çözüm ekranları veya kullanım sürecini değiştirmiyorsa Claude analiz onayı beklemeden düzeltmeye geçer.
  Değiştiriyorsa CR'daki gibi kullanıcı onayı gerekir.
- CR'dan farklı olması gereken adımlar BF'e göre düzenlenir (bkz. 6).
- Ana sürüme birleştirme için kullanıcıya yine sorulur (kullanıcının kararı).

**Hedef dışı**

- Hata takip sistemi (öncelik, atama, tekrar açma). BF yalnızca düzeltmenin dokümanı ve dalıdır.
- Canlıdaki hatayı otomatik bulmak (log izleme vb.).
- Halen geliştirilmekte olan bir CR'daki hata: o CR'ın içinde düzeltilir, BF açılmaz.

**Karşı hedefler** (teknik olarak çalışsa bile başarısızlık sayılır)

- Claude'un yeni bir istek veya davranış değişikliğini "hata" diyerek onaysız yapması.
- Onay gerekmeyen düzeltmenin dokümanında kullanıcı onaylamış gibi bir kayıt oluşması.
- Ekranı veya kullanım sürecini değiştiren bir düzeltmenin kullanıcı onayı olmadan ana sürüme girmesi.

## 3. Kısıtlar

- Eklenti kuralları geçerli: Node ≥ 20, bağımlılıksız ESM, `node --test`; CLI başarıda tek JSON nesnesi ve çıkış
  kodu 0, hatada Türkçe mesaj ve çıkış kodu 1.
- Kullanıcıyla iletişim sade Türkçe; ekipte yazılımcı olmayan bir kişi var.
- Mevcut CR ve BRD akışları ve kapıları (kod kapısı, commit kapısı, tasarım kapısı, test kapısı, kod incelemesi)
  BF için de geçerlidir; yalnız aşağıda açıkça değiştirilenler farklıdır.
- Eski sürümle kurulmuş projeler `init --upgrade` ile BF şablonunu alır.

## 4. Yaklaşımlar

1. **BF üçüncü iş türü (seçilen).** Eklenti iş türlerini tek bir tablodan (`WORK_KINDS`) yönetiyor; CR ve BRD
   oradan ayrılıyor. BF buraya eklenir: `bf/NNN-...` dalı, `docs/analysis/bf/` klasörü, dizinde `BF-NNN` satırı.
   Onaysız başlatma için yeni bir komut (`bf-start`) yalnızca BF'te ve yalnızca "onay gerekmiyor" yazıyorsa
   çalışır. Ayrı `bugfix` skill'i akışı yürütür.
2. **CR'da "Tür: Hata" alanı.** Az kod, ama kullanıcının istediği ayrı süreç ve BF kodu olmaz; CR ve hata yine
   karışır. Elendi.
3. **Yalnızca skill metni.** Claude onay komutunu kendisi çalıştırır. Dokümanda "Onaylayan: kullanıcı" diye
   yanlış bir kayıt oluşur ve onay kapısı anlamını yitirir. Elendi.

Kullanıcı 1. yaklaşımı seçti.

## 5. Kararlaştırılanlar (kullanıcının kararları)

- BF, CR'dan ayrı bir süreç ve skill; adı Bugfix, kısa kodu BF.
- Çözüm ekranları veya kullanım sürecini değiştirmiyorsa analiz onayı istenmez; değiştiriyorsa istenir.
- Birleştirme için kullanıcıya yine sorulur ("Ana sürüme birleştireyim mi?"); açık "evet/birleştir" olmadan
  birleştirilmez.

## 6. Tasarım

### 6.1 Hata mı, değişiklik mi?

`sdlc` giriş skill'i, kullanıcının anlattığı durumu yönlendirmeden önce sınıflandırır. Claude ilgili kodu ve
dokümanları (BRD, baseline, ilgili CR'lar) okur, gerekiyorsa hatayı tekrarlamayı dener.

- **Hata (BF):** Sistem kararlaştırılmış davranışı yapmıyor. Kararlaştırılmış davranış BRD'de, baseline'da, onaylı
  bir CR'da ya da kabul kriterlerinde yazar. Kullanıcının "şunu yapması gerekiyordu" dediği ve dokümanların
  çelişmediği durum da buna girer. Ayrıca çökme, hata mesajı, yanlış hesap, veri kaybı ve güvenlik açığı
  dokümanda yazmasa da hatadır.
- **Değişiklik (CR):** Kullanıcı kararlaştırılmış davranıştan farklı veya yeni bir davranış istiyor.
- **Belirsizse** kullanıcıya tek, sade bir soru sorulur: "Bu, sistemin bugün yapması gerekip yapmadığı bir şey
  mi, yoksa yeni bir istek mi?"
- **Diğer durumlar:**
  - Hata halen geliştirilen (birleştirilmemiş) bir CR'ın işindeyse o CR'da düzeltilir, BF açılmaz.
  - Analizde veya testte bir yanlışlık söylenirse bugünkü gibi `project-feedback`'e gider.
  - Görünüm veya kullanım geri bildirimi bugünkü gibi `ui-design`'a gider.

Kullanıcıya hangisine karar verildiği tek cümleyle söylenir (ör. "Bu bir hata; BF-012 olarak düzeltiyorum.").

### 6.2 İş türü ve dosyalar

- `WORK_KINDS.bf = { kind: 'bf', prefix: 'BF', dir: 'docs/analysis/bf', branch: 'bf' }`.
- Numara sırası CR ve BRD ile ortaktır (bugünkü `nextCrNumber`); `BF-012`'den sonra açılan CR `CR-013` olur.
- **BF açma koşulu:** BF açmak için projede BRD, CR veya baseline bulunması gerekmez (CR'dan farklı). Hata
  düzeltmesi mevcut koda dayanır; baseline'ı olmayan eski bir projede küçük bir hatayı düzeltmek için önce tüm
  sistemin analizini yazmak gerekmez.
- **Şablon** `templates/project/docs/analysis/bf/_SABLON.md`:

```
# BF-{{NNN}} — {{BASLIK}}

Durum: Taslak
Tasarım onayı: Gerekmiyor
Kullanıcı onayı: Gerekmiyor

## 1. Belirti
## 2. Nasıl tekrarlanır
## 3. Beklenen davranış ve kaynağı
## 4. Kök neden
## 5. Çözüm
## 6. Ekrana ve kullanım sürecine etkisi
## 7. Etki analizi
## 8. Kabul kriterleri
## 9. Durum bloğu
```

  - Her bölümün altında CR şablonundaki gibi kısa bir yönlendirme cümlesi bulunur.
  - 3. bölüm dayanılan dokümanı (BRD/CR/baseline numarası) veya kullanıcının ifadesini yazar.
  - 6. bölüm "Kullanıcı onayı" kararının gerekçesidir.
  - 8. bölüm `AC-NNN-01` biçimindedir. En az bir kriter "hatanın tekrarlanma adımları artık beklenen sonucu
    veriyor" kriteridir; testi hatayı yakalayan regresyon testidir.
- **Dizin:** `INDEX.md` açıklama cümlesi BF'i de anar ("... değişiklik talepleri (CR) ve hata düzeltmeleri
  (BF) ...").
- **Eski projeler:** `init --upgrade` eksikse `docs/analysis/bf/_SABLON.md` dosyasını kopyalar; idempotenttir.
  `new-bf` proje şablonu yoksa eklentinin şablonunu kullanır (bugünkü `workTemplate` davranışı).

### 6.3 "Kullanıcı onayı" kuralı

BF dokümanının başlık bloğundaki satır `Kullanıcı onayı: Gerekmiyor | Gerekiyor` değerlerinden birini alır.

- **Gerekiyor:** düzeltme hatanın kendisini gidermenin ötesinde kullanıcının gördüğü veya yaptığı bir şeyi
  değiştiriyor. Örnekler: ekrana alan, düğme, sütun veya mesaj eklemek, kaldırmak ya da yerini değiştirmek; bir
  adımı eklemek veya çıkarmak; yetkiyi değiştirmek; kullanıcının veri girme biçimini değiştirmek.
- **Gerekmiyor:** ekran ve süreç aynı kalıyor, yalnız yanlış davranış düzeliyor. Örnekler: yanlış toplam doğru
  hesaplanıyor, çöken sayfa açılıyor, kaydedilmeyen kayıt kaydediliyor.
- **Emin değilse** Claude "Gerekiyor" seçer.

### 6.4 Komutlar

- **`new-bf --title "<başlık>"`:** `openWorkItem(cwd, 'bf', title)`. Temiz ağaç gerekir; fetch yapar, main'i
  günceller, `bf/NNN-slug` dalını ve dokümanı açar, dizine `Taslak` satırı yazar. Çıktı:
  `{ kind: 'bf', number, branch, docPath }`.
- **`bf-start`** (yeni; onaysız başlatma). Yalnızca bir BF dalında ve şu koşullar sağlanınca çalışır:
  - durum `Taslak`;
  - `Kullanıcı onayı: Gerekmiyor`;
  - 4. (Kök neden) ve 5. (Çözüm) bölümleri doldurulmuş, yani yönlendirme cümlesi kaldırılmış ve bölüm boş değil.

  Çalışınca durumu `Geliştirmede` yapar, `Başlatan: <git user.name>` ve `Tarih: <bugün>` satırlarını yazar
  (`Onaylayan:` yazmaz) ve dizini günceller. Çıktı: `{ kind: 'bf', number, status: 'Geliştirmede', startedBy, date }`.

  Hata mesajları (birebir):
  - BF dalı değilse: `bf-start yalnızca bir hata düzeltme (BF) branch'inde çalışır.`
  - Durum Taslak değilse: `BF-NNN zaten başlatılmış (durum: <durum>).`
  - Onay gerekiyorsa: `BF-NNN ekranı veya kullanım sürecini değiştiriyor; kullanıcı onayı gerekiyor ('sdlc approve').`
  - Kök neden veya çözüm boşsa: `BF-NNN dokümanında kök neden ve çözüm bölümleri doldurulmadan düzeltmeye başlanamaz.`
- **`approve`**, BF'te bugünkü gibi `Taslak` → `Onaylandı` çalışır ("Gerekiyor" durumundaki BF'ler için). Ek olarak
  BF'e özel bir durum vardır: `bf-start` ile başlamış (`Başlatan:` var, `Onaylayan:` yok) bir BF'te
  `Kullanıcı onayı: Gerekiyor` yazıyorsa `approve` durumu değiştirmeden `Onaylayan:` ve `Tarih:` yazar. Bu,
  düzeltme sırasında kapsamın büyüdüğü durum içindir (6.6). Diğer durumlarda bugünkü "zaten onaylı" hatası
  verilir.
- **`merge`**, BF'te ek bir koşul uygular: `Kullanıcı onayı: Gerekiyor` yazıyor ve `Onaylayan:` satırı yoksa
  reddeder: `BF-NNN ekranı veya kullanım sürecini değiştiriyor; birleştirmeden önce kullanıcının onayı gerekiyor ('sdlc approve').`
  Diğer her şey (testler, geri alma, gönderme) bugünkü gibidir.
- **Değişmeden çalışanlar:** `set-status`, `status`, `ac-check`, `preview`, `deploy` (canlı işaretleme tür
  bağımsızdır). Bu komutların "yalnızca bir CR veya BRD branch'inde" diyen mesajları "CR, BRD veya BF" olarak
  güncellenir. `status` çıktısında `cr.kind` `bf` olur.

- **Başlık bloğu sırası:** `Durum:`, `Başlatan:` (yalnız `bf-start` sonrası), `Onaylayan:`, `Tarih:`,
  `Tasarım onayı:`, `Kullanıcı onayı:`. Onaylanmamış bir `Gerekiyor` BF'te `approve` çalışırsa `Onaylayan:`
  satırını `Başlatan:`ın altına ekler ve `Tarih:`'i onay tarihiyle günceller. *(Benim kararım.)*
- **Bölüm doluluğu (`bf-start`):** her bölümün şablon yönlendirme cümlesi birebir eşleştirilir. 4. (Kök neden),
  5. (Çözüm) ve 6. (Ekrana ve kullanım sürecine etkisi) bölümleri yönlendirme cümlesini içermemeli ve boş
  olmamalıdır; 6. bölüm onay yolunu belirlediği için denetime dahildir. Bu durumda mesajın sonu "kök neden,
  çözüm ve etki bölümleri doldurulmadan düzeltmeye başlanamaz." olur. *(Benim kararım.)*
- **`status` çıktısı:** BF'te `cr.userApproval` alanı eklenir. Alabileceği değerler:
  - `gerekmedi`: `Gerekmiyor` yazıyor.
  - `onaylandı`: `Gerekiyor` yazıyor ve `Onaylayan:` var.
  - `bekliyor`: `Gerekiyor` yazıyor ve `Onaylayan:` yok.

  Skill raporunda kullanıcıya "onay gerekmedi" ya da "onayınla" bilgisi bu alandan verilir.
- **BF'ler diğer işlerin açılış koşulunu etkilemez:** `new-brd` ve `new-cr` için "analiz var mı" denetimi
  (`hasBrd`, `hasNonSetupCr`, baseline) BF'leri saymaz. Yalnız BF'i olan bir projede de BRD açılabilir; baseline'ı
  olmayan bir projede BF açılmış olması CR açmayı serbest bırakmaz. *(Benim kararım.)*

### 6.5 Kapılar

- **Kod kapısı ve commit kapısı:** `Geliştirmede` ve sonraki durumlar onaylı sayılır; `bf-start` bu durumu
  yazdığı için kod yazılabilir. `Taslak` BF'te kod yazılamaz. BF'e özel ek kural: dokümanda
  `Kullanıcı onayı: Gerekiyor` yazıyor ve `Onaylayan:` yoksa, durum ne olursa olsun kod düzenleme ve commit
  engellenir. Böylece kapsam büyüdüğünde (6.6 adım 7) onay gelene kadar kod yazılamaz. Engelleme mesajı merge
  red mesajıyla aynıdır, yalnız "birleştirmeden önce" yerine "koda devam etmeden önce" der.
- **Tek yönlü kilit:** BF dalında dokümanın herhangi bir commit'inde `Kullanıcı onayı: Gerekiyor` yazmışsa
  (`git log main..<dal> -p -- <doküman>` ya da eşdeğeri), sonradan `Gerekmiyor`'a çevrilmesi sayılmaz; `merge`
  ve `bf-start` bu BF'i `Gerekiyor` kabul eder. Claude'un onay gerektiren bir düzeltmeyi sonradan onaysıza
  çevirmesini engeller. *(Benim kararım.)*
- **Sınır:** onay kararını ilk başta Claude verir ve bu karar dokümandaki satıra dayanır; kullanıcı bunu, onay
  gerektirmeyen hatalarda beklemek istemediği için seçti. Kod bu kararın sonradan gevşetilmesini engeller,
  ilk kararın doğruluğunu denetlemez. Ön yüz dosyalarına dokunan her BF'e onay şartı koymak, ön yüzdeki
  hesaplama hatası gibi görünümü değiştirmeyen düzeltmeleri de onaya bağlayacağından elendi.
- **Mesajlar:** "kod değişikliği için önce bir CR (ya da yeni projede BRD) açılmalı" mesajı ve main'e commit
  mesajı BF'i de anar (`cr/, brd/ veya bf/ branch'inde`). SessionStart bağlam metni de BF'i anar.
- **Tasarım kapısı:** BF için de aynen geçerlidir. Proje tasarımı onaylı değilse ön yüz dosyalarına dokunulamaz;
  bu kullanıcının daha önce seçtiği "sert kapı" kararıdır. Ekran örneği kapısı (`Tasarım onayı: Bekliyor`) BF'te
  de okunur, ancak BF yeni ekran eklemediği için bu satır normalde `Gerekmiyor` kalır. *(Benim kararım; bkz. 8.)*

### 6.6 `bugfix` skill'i (yeni)

Tetikleyiciler: hata, bug, çalışmıyor, bozuk, yanlış hesaplıyor, hata veriyor, çöktü, açılmıyor, bugfix, fix,
it's broken, doesn't work.

Adımlar:

1. **Nerede olduğunu bul:** `status`.
   - Aktif bir işte yarım iş varsa bugünkü kural geçerlidir: önce ne yapılacağı sorulur.
   - Hata aktif ve birleştirilmemiş bir CR'ın işindeyse o CR'da düzeltilir ve bu skill biter.
2. **İncele:** `superpowers:systematic-debugging` ile hatayı tekrarla ve kök nedeni bul. Dokümanları oku
   (INDEX, BRD, baseline, ilgili CR'lar). Bu adımda dosya değiştirilmez.
3. **Sınıflandır** (6.1). Değişiklikse kullanıcıya söyle ve `cr-analysis`'e geç.
4. **Aç:** `new-bf --title "<kısa başlık>"`. Dokümanı doldur ve şablon cümlelerini kaldır. "Kullanıcı onayı"
   değerini 6.3'e göre seç. Commit et, origin varsa push et.
5. **Onay yolu:**
   - **Gerekmiyor:** kullanıcıya 2–3 cümlelik bilgi ver (hata, neden, ne düzelecek). Bu bir soru değildir; ardından
     `bf-start` çalıştır, commit et, push et ve devam et.
   - **Gerekiyor:** CR'daki gibi kısa bir özet sun ve açık onay iste. Onay gelince `approve`, ardından
     `set-status --status Geliştirmede` çalıştır, commit et, push et. Ekran değişiyorsa tasarım kuralları
     uygulanır; görünüm kararı gerekiyorsa `ui-design` Kip 4 kullanılır.
6. **Düzelt** (plan dosyası yazılmaz):
   - Önce hatayı yakalayan, başarısız olan testi yaz. Testin adında `AC-NNN-01` gibi kriter kimliği geçer.
   - Sonra en küçük düzeltmeyi yap ve testin geçtiğini gör (`superpowers:test-driven-development`).
   - Her anlamlı adımda commit et ve push et.
7. **Kapsam büyürse:** düzeltme sırasında ekranın veya kullanım sürecinin de değişmesi gerektiği anlaşılırsa
   dur. Dokümanda "Kullanıcı onayı: Gerekiyor" yaz ve 6. bölümü güncelle. Kullanıcıya sade dille anlat ve
   onay iste; onay gelince `approve` çalıştır. Değişiklik artık hata düzeltmesi değil yeni bir davranışsa
   kullanıcıya bunun ayrı bir CR olması gerektiğini söyle.
8. **Bitir:**
   - `ac-check` çalıştır; ardından `testCommand` ile testleri çalıştır.
   - Zorunlu kod incelemesi yapılır (sdlc 5. adımdaki kural birebir).
   - Baseline güncellenmez: hata, sistemin yazılı davranıştan sapmasıdır. Kök neden baseline'da yanlış yazılmış
     bir davranışsa bu düzeltme değil CR'dır.
   - Kalan değişiklikleri commit et ve push et.
9. **Raporla ve sor:** sade Türkçe ile ne bozuktu, neden bozuktu, ne düzeltildi, hangi test bunu kanıtlıyor ve
   inceleme sonucu. "Bilgisayarında açayım mı?" (isteğe bağlı önizleme) ve ardından "Ana sürüme birleştireyim
   mi?" diye sor. Yalnız açık onayla `merge` çalıştır; deploy bugünkü gibi.
10. **Ders:** hata genellenebilir bir kural ortaya çıkarıyorsa (ör. "tutarlar her zaman kuruşa yuvarlanır")
    kullanıcıya sorup `lesson` ile ders dosyasına ekle. *(İsteğe bağlı; benim kararım.)*

Skill `sdlc`'nin iletişim kuralına ve "SDLC aracı" bölümüne uyar. Uzunluğu 160 satır sınırının altında kalır.

### 6.7 Diğer skill ve şablon değişiklikleri

- **`sdlc`:**
  - "Kullanıcı bir hatayı söylerse" bölümü yazılım hatalarını `bugfix`'e yönlendirir; analiz ve test hataları
    `project-feedback`'te, görünüm `ui-design`'da kalır.
  - Yeni iş yönlendirmesinde 6.1 sınıflandırması yapılır. Tetikleyici açıklamasındaki "bir hata var düzeltelim"
    `bugfix`'e gider.
  - Aktif iş durumları `bf/` dalları için de geçerlidir. `Onaylandı` → plan adımı BF'te uygulanmaz; BF'te bunun
    yerine `bugfix` skill'inin 6. adımı uygulanır.
  - Kurallar bölümündeki dal örnekleri BF'i anar.
- **`cr-analysis`:** anlatılan şey bir hataysa `bugfix`'e yönlendirir (tek satır).
- **Proje `CLAUDE.md` şablonu:** "Çalışma kuralları" bölümüne şu satır eklenir: "Yazılım hataları için
  `sdlc:bugfix` kullanılır; çözüm ekranı veya kullanım sürecini değiştirmiyorsa analiz onayı beklenmez,
  birleştirme için kullanıcıya sorulur."
  - Yeni projeler bu satırı şablondan alır.
  - Eski projeler `init --upgrade` ile alır. Satır, dosyada `sdlc:bugfix` metni geçmiyorsa eklenir; ikinci
    çalıştırma bir şey değiştirmez.
- **`docs/elle-kabul.md`:** yeni senaryolar:
  - onaysız BF;
  - onay gerektiren BF;
  - düzeltme sırasında kapsamın büyümesi;
  - "değişiklik" olarak sınıflandırılan istek;
  - birleştirme sorusu.
- **Sürüm:** `plugin.json` 0.5.0.

### 6.8 Testler

- **`analysis`:** `bf` türü, dal ayrıştırma, ortak numara sırası (`BF-012` sonrası `CR-013`), dizin satırı
  `BF-NNN`.
- **`cli`:**
  - `new-bf` (baseline olmayan projede de açılır);
  - `bf-start`'ın dört hata mesajı ve başarı çıktısı, dokümanda `Onaylayan:` olmaması;
  - BF'te `approve` (Taslak ve `bf-start` sonrası "Gerekiyor" durumu);
  - `merge`'ün onaysız "Gerekiyor" BF'i reddetmesi;
  - `ac-check`'in BF'te çalışması.
- **Kapılar:** Taslak BF'te kod düzenleme ve commit engellenir; `bf-start` sonrası serbesttir. Mesajlar BF'i anar.
- **`init --upgrade`:** BF şablonunu ve CLAUDE.md satırını ekler; ikinci çalıştırmada değişiklik yapmaz.
- **`skills`:** `bugfix` skill'i vardır, frontmatter'ı geçerlidir, komutlar ve mesajlar birebir geçer; `sdlc` ve
  `cr-analysis` `bugfix`'e yönlendirir.

## 7. Yapımcıya kalanlar

- Kod düzeni (`bf-start` ve BF onay/merge koşullarının hangi dosyada tutulacağı) mevcut düzene uygun seçilir.
- Bölüm doluluk denetiminin (kök neden, çözüm) tam yöntemi: şablon yönlendirme cümlelerinin kaldırılmış ve
  bölümde boş olmayan metin bulunması yeterlidir.
- Skill metninin ifadesi; 6.6'daki adımlar ve mesajlar birebir korunur.

## 8. Benim kararlarım (kullanıcının kontrolü için)

1. **BF açmak için baseline gerekmez.** Yanlışsa: baseline'sız eski projede BF'ler belgesiz bir sisteme
   dayanır; sonradan bir koşul eklemek kolaydır.
2. **Tasarım kapısı BF'te de aynen geçerli.** Tasarımı olmayan eski bir projede ön yüz hatası için önce
   tasarımın koddan çıkarılması gerekir (bir kere). Yanlışsa: küçük ön yüz düzeltmeleri bir kez yavaşlar.
3. **Emin olunmayan durumda "Kullanıcı onayı: Gerekiyor" seçilir.**
4. **BF'te plan dosyası yazılmaz ve baseline güncellenmez.**
5. **Ders dosyasına ekleme isteğe bağlıdır ve kullanıcıya sorulur.**
6. **Numara sırası ortaktır.**
7. **Kapsam büyüyüp `Gerekiyor`'a geçen BF'te kod, onay gelene kadar kilitlenir.** `Gerekiyor`'dan `Gerekmiyor`'a
   geri dönüş sayılmaz. Yanlışsa: Claude yanlışlıkla `Gerekiyor` yazarsa onay alınana kadar beklenir.
8. **BF'ler `new-brd`/`new-cr` açılış koşullarını etkilemez.**
9. **Başlık bloğu sırası, `status`'taki `userApproval` alanı ve `bf-start`'ın 4–6. bölüm denetimi** benim
   ayrıntı kararlarımdır.
