# Arka plan işleri — tasarım

Tarih: 2026-12-10
Durum: Taslak (kullanıcı onayı bekleniyor)

## 1. Amaç ve neden

SDLC projelerinde Claude uzun işleri (claude-ds ile kodlama, test takımı, derleme) arka planda çalıştırıyor ve
bitince gelen haberi bekliyor. Bunun için her seferinde kendi betiğini kendisi yazıyor. Soft Sensor projesinde
(2026-12-10) şu oldu:

- Betik, görev dosyasını göreli yolla okudu. Ama dosyayı okumadan önce başka bir klasöre geçmişti, bu yüzden
  dosya bulunamadı (`cat: c3-task1.md: No such file or directory`).
- Hata, komutun içine gömülü bir okumada olduğu için betiği durdurmadı. claude-ds görev metni olmadan
  dakikalarca çalıştı.
- Claude yalnızca sürecin bitme haberini bekliyordu. Hata çıktıya ilk saniyede düşmüştü, ama süreç
  kapanmadığı için Claude bunu görmedi. Süre sınırı da yoktu.

Hedef: Claude'un arka planda başlattığı her iş, girdileri başlamadan önce denetleyen, hatada hemen kapanan ve
mutlaka bir süre sınırı olan tek bir yoldan çalışsın. Bu claude-ds'e özel değildir; her komut için geçerlidir.

## 2. Hedefler, hedef dışı, karşı hedefler

**Hedefler**

- Eklentiye `sdlc bg` komutu eklenir: bir komutu süre sınırıyla, girdi denetimiyle ve hata yakalayarak çalıştırır
  ve sonunda tek satırlık bir özet yazar.
- SDLC projelerinde arka planda başlatılan Bash işleri bir hook ile bu komuttan geçmeye zorlanır.
- Skill'ler ve proje kuralları, Claude'un yazdığı betikler için kuralları anlatır.

**Hedef dışı**

- Ön planda (arka plan olmadan) çalışan komutlar: Bash aracının kendi süre sınırı vardır.
- Claude Code'un Monitor, Agent gibi başka araçları.
- claude-ds'in kendisini kurmak veya yapılandırmak.

**Karşı hedefler**

- Bir işin hata vermesine rağmen Claude'un sonsuza kadar beklemesi.
- Süre dolduğunda alt süreçlerin (ör. claude-ds'in başlattığı test süreçleri) sahipsiz kalıp çalışmaya devam
  etmesi.
- Geçerli bir çıktının (ör. bir testin "No such file" metnini beklemesi) yanlışlıkla hata sayılıp işin
  öldürülmesi.

## 3. Kısıtlar

- Eklenti kuralları geçerlidir: Node ≥ 20, bağımlılıksız ESM, `node --test`. CLI başarıda stdout'a tek JSON
  nesnesi yazar; hatada Türkçe mesaj verir ve çıkış kodu 1'dir. Hook'lar 2 ile engeller.
- Ekip macOS ve Windows kullanır; süreç ağacı her ikisinde de kapatılabilmelidir.
- `sdlc bg`'nin özel çıkış kodları vardır: çocuğun kendi kodu, süre aşımında 124 ve ön denetim veya hata kalıbı
  durumunda 1. Diğer komutlardaki "başarıda 0" sözleşmesinden bu noktada ayrılır (bkz. 6.1).

## 4. Yaklaşımlar

1. **Hazır komut ve onu zorunlu kılan hook (seçilen).** Süre sınırı ve hata yakalama komutun içindedir; hook,
   arka plan işinin bu komuttan geçmesini garanti eder.
2. **Hazır komut, zorunluluk yok.** Claude bazen kendi yolunu seçer; sorun tekrar eder.
3. **Yalnızca kurallar.** Bugünkü sorun zaten Claude'un kuralları her seferinde kendisinin uygulamasından çıkıyor.

Kullanıcı 1. yaklaşımı seçti.

## 5. Kullanıcının kararları

- Çözüm yalnızca claude-ds için değil, arka planda çalışan her komut için geçerlidir.
- Hata takibi ve süre sınırı zorunludur.
- Yaklaşım 1.

## 6. Tasarım

### 6.1 `sdlc bg` komutu

```
node "<eklenti>/bin/sdlc.mjs" bg --timeout <süre> [--input <mutlak yol>]... [--fail-on <düzenli ifade>]...
     [--no-default-fail-on] [--cwd <mutlak klasör>] [--log <mutlak dosya>] -- <program> [argümanlar...]
```

- **`--timeout` (zorunlu).** Biçim: `<sayı>s`, `<sayı>m` ya da `<sayı>h` (ör. `90s`, `20m`, `2h`). En az 1 saniye,
  en çok 12 saat. Eksik veya geçersizse:
  `--timeout zorunlu: süre sınırı verin (ör. --timeout 20m; en çok 12h).`
- **`--input` (tekrarlanabilir).** Komutun okuyacağı dosyalar. Başlamadan önce her biri denetlenir:
  - mutlak yol olmalı, aksi halde: `--input mutlak yol olmalı: <yol>`
  - var olmalı, dosya olmalı ve boş olmamalı, aksi halde: `Girdi dosyası bulunamadı veya boş: <yol>`
- **`--cwd`.** Komutun çalışacağı klasör, mutlak yol olmalı. Verilmezse çağrıldığı klasör kullanılır. Klasör
  yoksa: `Çalışma klasörü bulunamadı: <yol>`
- **Program denetimi.** `--`'den sonraki program PATH'te ya da verilen yolda bulunmalıdır. Bulunamazsa:
  `Program bulunamadı: <ad>`
- **Çalıştırma.**
  - Kabuk kullanılmaz; program argümanlarıyla doğrudan başlatılır. Boru veya `&&` gerekirse komut
    `bash -c "..."` ile verilir.
  - stdin kapalıdır (`/dev/null` ya da Windows'ta eşdeğeri), böylece hiçbir süreç girdi bekleyerek asılı kalmaz.
  - Ortam değişkenleri olduğu gibi aktarılır.
- **Çıktı.** Çocuğun stdout ve stderr'i birlikte günlük dosyasına (`--log`, verilmezse
  `<os.tmpdir()>/sdlc-bg/<zaman damgası>-<program>.log`) ve canlı olarak `sdlc bg`'nin kendi stderr'ine yazılır.
  Böylece arka plan görevinin çıktı dosyasında da görünür.
- **Hata kalıpları.**
  - Çocuğun çıktısında `--fail-on` kalıplarından biri, ya da varsayılan kalıplardan biri görülürse süreç ağacı
    hemen kapatılır.
  - Varsayılan kalıplar, kabuk ve araçların satır başında yazdığı ölümcül biçimdir:
    `^[\w./-]+: (line \d+: )?.*(No such file or directory|command not found|Permission denied)\s*$`.
    Ekrandaki hata (`cat: c3-task1.md: No such file or directory`) bu kalıba uyar.
  - `--no-default-fail-on` varsayılanları kapatır; çıktısı bu biçimde geçerli satırlar içerebilecek işler için
    kullanılır.
  - Eşleştirme tam satır üzerinden yapılır: stdout ve stderr ayrı ayrı satır satır tamponlanır; süreç bittiğinde
    kalan yarım satır da denetlenir. Eşleşme olduğunda çocuk daha sonra 0 ile bitecek olsa bile iş durdurulur.
- **Süre sınırı.** Süre dolunca süreç ağacı kapatılır:
  - POSIX'te süreç ayrı bir süreç grubunda başlatılır; önce gruba SIGTERM gönderilir, 5 saniye sonra hâlâ
    yaşıyorsa SIGKILL.
  - Windows'ta `taskkill /PID <pid> /T /F` kullanılır (SIGTERM→SIGKILL kademesi yalnız POSIX'tedir).
- **Windows'ta program çözümleme.** Program PATHEXT ile çözülür. `.cmd` ve `.bat` dosyaları (ör. `npm.cmd`,
  `claude-ds.cmd`) `cmd.exe /d /s /c` ile, argümanları doğru tırnaklanarak çalıştırılır. stdin `ignore`'dur.
- **Yarış ve başlatma hatası.** Süre aşımı ile hata kalıbı yarışırsa önce tetiklenen kaydedilir. Program başlatılamazsa
  (ör. izin hatası), ya da çocuk bir sinyalle ölürse yine JSON yazılır: `ok: false`, `exitCode: null`, ve
  `failedOn` içinde `başlatılamadı: <hata>` ya da `sinyal: <ad>`; çıkış kodu 1.
- **Sonuç.** Her durumda stdout'a tek satırlık JSON yazılır:
  `{ ok, exitCode, timedOut, failedOn, durationSec, log, tail }`
  - `failedOn` eşleşen satırdır, yoksa `null`.
  - `tail` günlüğün son 20 satırıdır.

  Çıkış kodu:
  - başarıda çocuğun kodu (0);
  - çocuk hata ile biterse onun kodu;
  - süre aşımında 124;
  - hata kalıbında ya da ön denetim hatasında 1.

  Ön denetim hatasında JSON yerine yalnızca Türkçe hata mesajı yazılır (CLI sözleşmesi), çünkü hiçbir şey
  başlatılmamıştır.
- **Türkçe özet satırı.** JSON'dan önce stderr'e tek satır yazılır:
  - başarı: `Arka plan işi bitti (<süre> sn, çıkış 0).`
  - süre aşımı: `Arka plan işi süre sınırını (<süre>) aştı ve durduruldu.`
  - hata kalıbı: `Arka plan işi hata verdiği için durduruldu: <satır>`
  - çocuk hatası: `Arka plan işi hata ile bitti (çıkış <kod>).`

### 6.2 Arka plan hook'u (`hooks/guard-bg.mjs`)

- `PreToolUse` Bash eşleşmesine eklenir.
- Yalnızca SDLC projelerinde çalışır (bugünkü `sdlcRootOf` mantığı). Yalnızca `tool_input.run_in_background === true`
  olan çağrılara bakar.
- **İzin verilen:** zincirdeki (`&&`, `||`, `;`, `|`, `&`) her ana komut ya `cd` ya bir değişken ataması ya da
  `sdlc.mjs` ile `bg`, `preview` veya `deploy` alt komutudur (`node "<yol>/sdlc.mjs" bg ...`). Ana komutlar bugünkü
  `parseCommandHeads` ile çözülür. `preview` ve `deploy` kendi süreç yönetimine sahip olduğu için geçer.
- **Engellenen:** diğer her arka plan Bash çağrısı, ve izin verilen bir komuttan önce ya da sonra zincire eklenmiş
  başka bir komut (ör. `claude-ds ... && node sdlc.mjs bg ...`), ve `bash -c "..."` içine gömülü çağrılar. Komut
  çözümlenemezse de engellenir (kapalı başarısız). Mesaj birebir (`<yol>` hook'un kendi konumundan hesaplanan
  gerçek `bin/sdlc.mjs` yoludur):
  `Bu projede arka plan işleri yalnız 'sdlc bg' ile çalıştırılır (süre sınırı ve hata takibi için). Örnek: node "<yol>" bg --timeout 20m --input <mutlak görev dosyası> -- bash <betik>`
- Ön plandaki Bash çağrılarına dokunmaz.

### 6.3 Skill ve proje kuralları

- **`sdlc` skill'i** "Arka plan işleri" bölümünü alır (kısa):
  - Arka planda çalışan her iş `sdlc bg` ile başlatılır. `--timeout` işin beklenen süresinin yaklaşık iki katıdır;
    claude-ds kodlama görevi için 30m, test takımı için 10m gibi.
  - Komutun okuyacağı her dosya `--input` ile mutlak yolla verilir.
  - Claude'un yazdığı betikler için:
    - `set -euo pipefail` kullanılır;
    - tüm yollar mutlaktır;
    - girdiler betiğin başında `[ -s "$dosya" ] || { echo "Girdi yok: $dosya" >&2; exit 1; }` ile denetlenir;
    - dosya içeriği bir komutun argümanına gömülmeden önce bir değişkene okunur ve denetlenir;
    - uzun süren komutlar `< /dev/null` ile çalıştırılır.
  - Haber gelince JSON'daki `ok`, `timedOut` ve `failedOn` okunur. Başarısızsa günlük (`log`) okunur, neden
    bulunup düzeltilir ve iş yeniden başlatılır. Aynı iş üst üste ikinci kez süre aşımına uğrarsa kullanıcıya
    sade dille söylenir.
  - Haber beklerken çıktı dosyası yoklanmaz; süre sınırı haberin geleceğini garanti eder.
- **`deploy` skill'i:** `preview` ve `deploy` için mevcut arka plan satırları değişmez; hook bunlara izin verir.
- **Proje `CLAUDE.md` şablonu:** "Çalışma kuralları" bölümüne şu satır eklenir:
  "Arka planda çalışan her iş `sdlc bg` ile, süre sınırı (`--timeout`) ve mutlak yollu girdilerle (`--input`)
  başlatılır; Claude'un yazdığı betikler hata olunca durur (`set -euo pipefail`) ve girdilerini başta denetler."
  - Eski projeler satırı `init --upgrade` ile alır: dosyada `sdlc bg` geçmiyorsa, bugünkü kural satırı ekleme
    düzeniyle eklenir (son madde satırının altına, yoksa dosya sonuna); ikinci çalıştırma bir şey değiştirmez.
- **Sürüm:** 0.6.0 (`.claude-plugin/plugin.json` ve sürüm testi).

### 6.4 Testler

- **`bg` komutu:**
  - `--timeout` eksik veya geçersiz;
  - `--input` göreli veya eksik veya boş;
  - `--cwd` yok;
  - program yok;
  - başarı (JSON alanları, çıkış 0, günlük dosyası dolu);
  - çocuk hatası (çıkış kodu aktarılır);
  - süre aşımı: bir alt süreç başlatan `node` betiği ile; alt sürecin de kapandığı doğrulanır; çıkış 124;
  - `--fail-on` eşleşmesi: hemen kapanır, `failedOn` dolu, çıkış 1;
  - varsayılan kalıp: `cat: x: No such file or directory` satırı yazan betik durdurulur;
    `--no-default-fail-on` ile durdurulmaz;
  - stdin kapalı: stdin'den okumaya çalışan çocuk asılı kalmaz;
  - Windows'a özel kapatma yolu yalnızca `process.platform === 'win32'` iken çalışan bir testle sınanır,
    diğer platformlarda atlanır.
- **Hook:**
  - Arka plan `bash betik.sh` engellenir (mesaj birebir).
  - `cd x && node ".../sdlc.mjs" bg --timeout 1m -- ...` geçer; arka plan `preview` ve `deploy` geçer.
  - Ön plandaki her şey geçer; SDLC olmayan projede hook karışmaz.
- **`init --upgrade`:** satırı ekler; ikinci çalıştırmada değişiklik yapmaz.
- **`skills`:** `sdlc` metninde `sdlc.mjs" bg`, `--timeout`, `--input`, `set -euo pipefail` geçer.

## 7. Yapımcıya kalanlar

- Süreç ağacını kapatma ve canlı çıktı aktarımının iç düzeni.
- Günlük dosyası adındaki zaman damgası biçimi.
- Hook'un `parseCommandHeads` ile tam eşleştirme ayrıntısı; 6.2'deki izin verilen ve engellenen örnekler sağlanmalıdır.

## 8. Benim kararlarım (kullanıcının kontrolü için)

1. **Süre sınırı en çok 12 saat.** Daha uzun bir işin arka planda sahipsiz çalışması istenmez. Yanlışsa sınır
   yükseltilir.
2. **Varsayılan hata kalıbı yalnız satır başındaki kabuk ve araç hata biçimini yakalar.** Geçerli çıktının
   öldürülmesi riskini azaltmak için dar tutuldu. Yakalamadığı bir hata, süre sınırına kadar fark edilmez.
3. **`preview` ve `deploy` hook'tan muaf.** Kendi süreç yönetimleri var; bugünkü deploy skill'i onları zaten
   arka planda çalıştırıyor.
4. **Haber beklerken çıktı yoklanmaz.** Süre sınırı ve hızlı kapanma haberi garanti eder. Erken yoklama
   gereksiz tur harcar.
5. **Ön plandaki komutlar kapsam dışı.** Bash aracının kendi süre sınırı (en çok 10 dakika) zaten var.
6. **Sürüm 0.6.0.**
7. **Hook zincirdeki her komuta bakar ve çözümleyemezse engeller.** Önce ya da sonra eklenmiş bir komutla atlatılmasın
   diye. Yanlışsa: bazı zararsız zincirler (ör. `echo başla && sdlc bg ...`) engellenir; Claude onları ayırır.
