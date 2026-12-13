# Kişi kodlu iş numaraları — tasarım

Tarih: 2026-12-13
Durum: Taslak (kullanıcı onayı bekleniyor)

## 1. Amaç ve neden

İş numarası (CR, BRD, BF) bugün açılış anında yerelde hesaplanıyor. Ortak depodan son durum çekiliyor, sonra
dokümanlar ve dallar arasındaki en büyük numaranın bir fazlası alınıyor. Yeni dal ise ancak analiz yazıldıktan
sonra gönderiliyor. Ekip bağlantısız da çalışıyor. Bu yüzden iki kişi aynı numarayı alabiliyor; nitekim bir
projede iki ayrı CR-016 oluştu.

Git birleştirmesi bunu fark etmiyor, çünkü dosya adları farklı. Ama iki iş aynı kimliği ve aynı `AC-016-01`
kabul kriteri kimliklerini taşıyor. Bunun sonuçları:

- Dizin dosyası karışıyor.
- Kabul kriteri kontrolü yanlış teste bakabiliyor.
- Eklenti, numaradan dokümanı bulurken yanlış dosyayı seçebiliyor.

Hedef: bağlantı olmadan da iki kişinin aynı iş kimliğini üretememesi. Ayrıca mevcut çakışmanın düzeltilebilmesi.

## 2. Hedefler, hedef dışı, karşı hedefler

**Hedefler**

- Her kişinin kısa bir kodu olur ve bu kod yeni işlerin kimliğine girer: `CR-016ma`, dal `cr/016ma-indirim`,
  dosya `CR-016ma-indirim.md`, kabul kriterleri `AC-016ma-01`.
- Numara sırası türler ve kişiler arasında ortak kalır ve artar.
- Eski 3 haneli kimlikler (`CR-001`, `AC-001-01`) olduğu gibi geçerlidir.
- Var olan bir çakışma tek komutla düzeltilir (`renumber`).
- Birleştirme, ana sürümde aynı kimlikli başka bir iş varsa durur ve düzeltme yolunu söyler.

**Hedef dışı**

- Ortak depoda numara ayırma (bağlantısız çalışmada işe yaramaz).
- Eski işlerin toplu olarak yeni biçime çevrilmesi.

**Karşı hedefler**

- Kişi kodunun her işte tekrar sorulması.
- İki kişinin aynı kodu kullanması.
- Eski projelerin veya eski kimliklerin bozulması.

## 3. Kısıtlar

- Eklenti kuralları: Node ≥ 20, bağımlılıksız ESM, `node --test`. CLI başarıda tek JSON, hatada Türkçe mesaj
  ve çıkış kodu 1. Kullanıcıyla sade Türkçe.
- Kişi kodu yalnızca küçük ASCII harflerden oluşur, 2–4 harftir (`^[a-z]{2,4}$`). Dal ve dosya adlarında güvenle
  kullanılabilir.
- Kod, ortak dosyaya yazılmaz; ana sürüme commit gerektirmez. Ana sürümde doğrudan commit zaten engelli.

## 4. Yaklaşımlar

1. **Kişi kodu kimliğin parçası (seçilen).** Bağlantısız çalışmada da çakışma olmaz; eski kimlikler geçerli kalır.
2. **Kişi başına numara aralığı.** Aralık dolar ve sıra karışır.
3. **Yalnızca adlara isim eklemek.** Kimlik (`CR-016`, `AC-016-01`) yine çakışır.

Kullanıcı 1. yaklaşımı seçti. 3. yaklaşım kullanıcının ilk önerisiydi. Kimliği çakışmaktan kurtarmadığı için
1'e evrildi.

## 5. Tasarım

### 5.1 Kimlik biçimi

- **İş kimliği:** `<ÖNEK>-<NNN><kod>`; örnekler `CR-016ma`, `BF-017tu`, `BRD-001ma`.
  - `NNN` üç haneli numaradır.
  - `<kod>` kişi kodudur; eski işlerde boştur.
- **Kabul kriteri:** `AC-<NNN><kod>-<NN>`; örnekler `AC-016ma-01` ve eski biçimde `AC-001-01`.
- **Dal:** `<tür>/<NNN><kod>-<ad>`; örnek `cr/016ma-indirim`.
- **Doküman:** `<ÖNEK>-<NNN><kod>-<ad>.md`.
- **Eklentideki ortak desen:** her yerde kimlik parçası `\d{3}(?:[a-z]{2,4})?` deseniyle tanınır. Buna dal
  ayrıştırma, doküman bulma, numara hesaplama, INDEX satırı ve `AC-` kimlikleri dahildir. Bugün `\d{3}` kullanan
  her yer bu desene geçer. Başta `lib/analysis.mjs`, ama `lib/`, `bin/`, `hooks/` ve testlerde sayıyı 3 hane ya da
  yalnız rakam varsayan her yer.
- **Eşleşme tam kimlikle yapılır.** `CR-016` ile `CR-016ma` farklı işlerdir. `CR-016`'yı arayan, `CR-016ma-...`
  dosyasını seçmemelidir.
- **Numara hesabı:** bilinen tüm kimliklerin sayı kısmının en büyüğü + 1. Kod sayıya katılmaz. İki kişi bağlantısız
  çalışırken aynı sayıyı alabilir (`016ma` ve `016tu`); kimlikler yine farklıdır.
- `crState`, `status` ve diğer komut çıktılarındaki `number` alanı kimlik parçasını taşır (`'016ma'`). Eski işlerde
  bu değer `'016'`'dır.

### 5.2 Kişi kodu

- **Saklama:** kod, git ayarında `sdlc.kod` anahtarında tutulur. Yeni komut:
  `node "<eklenti>/bin/sdlc.mjs" kod --set <kod>`
  - Komut ayarı depo düzeyinde (`git config sdlc.kod`) yazar.
  - `kod` (değersiz) mevcut kodu ve önerilen kodu verir:
    `{ code, suggested, name }`. `code` yoksa `null`'dır.
  - Önerilen kod `git user.name`'in baş harflerinden üretilir: Türkçe harfler ASCII'ye çevrilir, iki harf alınır
    (Mustafa Atalar → `ma`). Tek kelimelik adda ilk iki harf alınır.
- **Biçim denetimi:** kod `^[a-z]{2,4}$` olmalı. Aksi halde:
  `Kişi kodu 2–4 küçük harften oluşmalı (ör. ma).`
- **Tekillik:** yeni dokümanların başlık bloğuna `Açan: <git user.name> (<kod>)` satırı yazılır. `kod --set` ve
  iş açan komutlar, aynı kodu farklı bir adla taşıyan bir doküman (ana sürüm ve fetch edilmiş dallar dahil, bilinen
  her yerde) varsa reddeder. "Bilinen her yer": çalışma ağacı, `main` ve tüm yerel ve fetch edilmiş uzak dallardaki
  iş dokümanları (`git ls-tree`/`git show` ile). Bu denetim en iyi çabadır: henüz gönderilmemiş bir dal görülemez.
  Asıl güvence birleştirmedeki çakışma denetimidir (5.5). Red mesajı:
  `'<kod>' kodu başka bir kişi (<ad>) tarafından kullanılıyor; başka bir kod seçin.`
- **Kod yoksa:** `new-cr`, `new-bf` ve `new-brd` hata verir:
  `Bu bilgisayarda kişi kodunuz ayarlı değil. Önerilen: <öneri>. Ayarlamak için: sdlc kod --set <öneri>`
  Skill, kullanıcıya kodu sorar; öneriyi gösterir, onay alınınca `kod --set` çalıştırır ve işi açmayı tekrar dener.
  Bu, kişi başına bir kez sorulur.
- `Açan:` satırı için `git user.name` gerekir. Ayarlı değilse iş açan komutlar bugünkü `approve` ile aynı mesajla
  reddeder. Proje şablonunda `Açan:` yoksa satır `Durum:` satırının hemen altına eklenir.

### 5.3 Yeni işler

- `new-cr`, `new-bf` ve `new-brd`, numarayı 5.1'e göre hesaplar ve kimliği `<NNN><kod>` olarak kurar. Dal, doküman,
  INDEX satırı ve şablondaki `{{NNN}}` bu kimliği kullanır.
- Kurulum CR'ı (`CR-000`) ve `init` değişmez: koda ihtiyaç duymaz.
- Mevcut testlerin beklediği eski biçim, kod ayarlı değilken çalışan iç yollar için korunmaz. Yeni iş her zaman
  kod ister. Testler kodu ayarlayarak yeni biçimi bekler.

### 5.4 `renumber` komutu (mevcut çakışmayı düzeltme)

```
node "<eklenti>/bin/sdlc.mjs" renumber [--to <yeni kimlik parçası>]
```

- **Yalnızca bir iş dalında ve temiz ağaçta çalışır.** Hedef `--to` verilmezse:
  - kişinin kodu ayarlıysa, mevcut sayı + kod (`016` → `016ma`);
  - ama o kimlik de kullanılıyorsa bir sonraki boş numara + kod.
- **Değiştirdikleri** (aynı commit içinde, eklenti commit atar):
  - doküman dosya adı ve başlıktaki kimlik;
  - doküman içindeki ve `testPaths` altındaki tüm `AC-<eski>-NN` kimlikleri. Yalnızca tam kimlik eşleşmesi
    değişir; `AC-016-01`, `AC-0160-...` gibi başka bir kimliğin parçası olmaz.
  - INDEX satırı: eski satır aynı yerde, aynı hücrelerle, yeni kimlikle yazılır; sıra korunur.
  - yerel dal adı (`git branch -m`). Ardından upstream bağı kaldırılır (`git branch --unset-upstream`), böylece
    sonraki gönderim yeni adla `-u origin <yeni dal>` olur.
  - Yalnızca `AC-` kimlikleri ile dokümanın adı ve başlığı değişir. Testlerde kimliği geçen başka metinler (ör.
    `describe('CR-016 ...')`) değişmez.
- **Uzak dal:** komut eski uzak dalı silmez. Çıktıda `oldBranch` ve `pushed: false` döner. Skill yeni dalı gönderir
  ve eski uzak dal için kullanıcıya sorar.
- **Çıktı:** `{ from, to, branch, oldBranch, docPath, changedFiles }`
- **Hatalar:**
  - iş dalı değil;
  - ağaç temiz değil;
  - hedef biçim geçersiz;
  - hedef kimlik zaten kullanılıyor: `<ÖNEK>-<hedef> zaten kullanılıyor.`
  - ana sürüme birleşmiş bir iş: `Ana sürüme birleşmiş bir işin numarası değiştirilemez.`

### 5.5 Birleştirmede çakışma denetimi

- `merge`, birleştirmeden önce ana sürümde aynı türde ve aynı kimlikli, ama farklı dosya adlı bir doküman var mı
  diye bakar. Ayrıca aynı kimliğin INDEX'te başka başlıkla bulunup bulunmadığına bakar. Varsa durur:
  `Ana sürümde aynı numaralı başka bir iş var (<ÖNEK>-<kimlik>: <diğer başlık>). Önce bu işin numarasını değiştirin: sdlc renumber`
- Karşılaştırma tam kimlikle yapılır. Eski biçimdeki iki ayrı `CR-016` (`CR-016-a.md` ve `CR-016-b.md`) çakışma
  sayılır ve birleştirme durur; bugünkü durum böyle yakalanır ve `renumber` ile `016` → `016ma` düzeltilir.
  `CR-016` ile `CR-016ma` çakışma sayılmaz.
- `ac-check`, kendi kimliği dışındaki dokümanların kriterlerini saymaz. Bu, tam kimlik eşleşmesiyle zaten sağlanır.

### 5.6 Skill ve şablonlar

- **Skill'ler** (`sdlc`, `cr-analysis`, `brd-analysis`, `bugfix`, `ui-design`):
  - `AC-<NNN>-<NN>` anlatımı "NNN, işin kimliğidir (ör. `016ma`)" açıklamasıyla güncellenir.
  - İş açan adımlara "kişi kodu ayarlı değil" hatasında yapılacak bir satır eklenir.
- **`sdlc` skill'i:** "Birleştirme" adımına çakışma mesajında `renumber` → yeni dalı gönder → eski uzak dal için
  kullanıcıya sor → `merge` tekrar sırası eklenir.
- **Şablonlar:** başlık bloğuna `Açan:` satırı eklenir. `new-*`, şablonda satır yoksa onu `Durum:` satırının altına
  ekler (eski proje şablonları için).
- **Sürüm:** 0.7.0.

### 5.7 Testler

- **Kimlik deseni:**
  - eski ve yeni biçimde dal ayrıştırma;
  - doküman bulmada `CR-016` ile `CR-016ma`'nın karışmaması;
  - `016ma` ile `016tu` varken sonraki numaranın 017 olması;
  - yeni biçimde `extractAcIds`;
  - INDEX satırı.
- **`kod`:** öneri üretimi (Türkçe harfler dahil), `--set` biçim hatası, başka adla kullanılan kodun reddi,
  değersiz çıktı.
- **`new-cr`, `new-bf`, `new-brd`:** kod yokken birebir hata; kod varken kimlik, dal, dosya, `Açan:` satırı;
  aynı numarayı alan iki ayrı klon (bağlantısız benzetimi) farklı kimlik üretir.
- **`renumber`:** dosya, başlık, AC kimlikleri (başka kimliklere dokunmadan), INDEX, dal adı; hata durumları.
- **`merge`:** ana sürümde aynı kimlikli başka iş varken reddeder ve dal değişmez; eski kimlikli işler normal
  birleşir.
- **`ac-check`:** `CR-016ma` testi `CR-016tu`'nun kriterini karşılamış sayılmaz.

## 6. Yapımcıya kalanlar

- Kimlik deseninin tek bir yerde tanımlanıp tüm modüllerde kullanılması (tekrar yok).
- `renumber`'ın dosya tarama sınırları: `testPaths` ve iş dokümanı; ikili dosyalar ve `node_modules` atlanır, tıpkı
  `ac-check` gibi.

## 7. Benim kararlarım

1. **Kod git ayarında tutulur, ortak dosyada değil.** Ana sürüme commit gerektirmez ve bağlantısız çalışır.
   Tekillik dokümanlardaki `Açan:` satırlarıyla denetlenir. Yanlışsa: iki kişi aynı kodu aynı anda bağlantısız
   seçerse ilk birleştirmede fark edilir (5.5).
2. **Kod 2–4 küçük harf; öneri baş harflerden.**
3. **`renumber` eski uzak dalı silmez;** silme kararı kullanıcıya sorulur.
4. **Eski işler çevrilmez;** yalnız çakışan iş `renumber` ile çevrilir.
5. **Sürüm 0.7.0.**
