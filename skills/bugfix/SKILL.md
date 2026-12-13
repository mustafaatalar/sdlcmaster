---
name: bugfix
description: "SDLC projesinde yazılım hatasını (bugfix, BF) CR'dan ayrı bir süreçle düzeltir: hatayı tekrarlar, kök nedeni bulur, BF dokümanını yazar; çözüm ekranı veya kullanım sürecini değiştirmiyorsa onay beklemeden düzeltir, birleştirme için kullanıcıya sorar. Tetikleyiciler: hata, bug, çalışmıyor, bozuk, yanlış hesaplıyor, hata veriyor, çöktü, açılmıyor, kaydetmiyor, bugfix, fix, it's broken, doesn't work."
---

# Hata düzeltme (BF)

Hata, sistemin kararlaştırılmış davranışı yapmamasıdır. Düzeltme yeni bir şey istemez, kararlaştırılmış olanı
geri getirir. Bu yüzden BF'te analiz yazılır ama, çözüm ekranı veya kullanım sürecini değiştirmiyorsa,
kullanıcının onayı beklenmez. Ana sürüme birleştirme için kullanıcıya her zaman sorulur.

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, branch, commit, push, merge, CLI, JSON gibi terimleri kullanma
  (kullanıcı teknik biriyse kullanabilirsin).
- Teknik işleri kendin yap; kullanıcıya yalnızca sonucu ve ondan beklenen kararı söyle.

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Satır yoksa: `.sdlc/config.json` de yoksa `sdlc`
  skill'ine dön (proje hazırlanmalı); varsa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Hata mı, değişiklik mi?

- **Hata:** sistem BRD'de, baseline'da, onaylı bir CR'da veya kabul kriterlerinde yazanı yapmıyor; ya da
  kullanıcının "şunu yapması gerekiyordu" dediği ve dokümanların çelişmediği bir davranış bozuk. Çökme, hata
  mesajı, yanlış hesap, veri kaybı ve güvenlik açığı dokümanda yazmasa da hatadır.
- **Değişiklik:** kullanıcı kararlaştırılmış davranıştan farklı veya yeni bir davranış istiyor → `cr-analysis`.
- **Belirsizse** tek, sade bir soru sor: "Bu, sistemin bugün yapması gerekip yapmadığı bir şey mi, yoksa yeni
  bir istek mi?"
- Analizde veya testte bir yanlışlık söyleniyorsa `project-feedback`; görünüm veya kullanım geri bildirimi
  ("düğmeler çok küçük") ise `ui-design` kullanılır.
- Kullanıcıya kararını tek cümleyle söyle (ör. "Bu bir hata; BF-012 olarak düzeltiyorum.").

## Adımlar

1. **Nerede olduğunu bul:** `node "<eklenti>/bin/sdlc.mjs" status`.
   - Hata aktif ve henüz birleştirilmemiş bir CR'ın işindeyse BF açma; o CR'da düzelt ve bu skill biter.
   - Başka bir aktif işte yarım iş varsa önce ne yapılacağını sor (bitirelim mi, kenara mı koyalım).
     Yeni bir iş açmak için çalışma klasöründe kaydedilmemiş değişiklik olmamalı.
2. **İncele:** `superpowers:systematic-debugging` ile hatayı tekrarla ve kök nedeni bul. `docs/analysis/INDEX.md`,
   varsa BRD, `docs/analysis/baseline/` ve ilgili CR'ları oku. Bu adımda dosya değiştirme.
3. **Sınıflandır** (yukarıdaki bölüm). Değişiklikse kullanıcıya söyle ve `cr-analysis`'e geç.
4. **Aç:** `node "<eklenti>/bin/sdlc.mjs" new-bf --title "<kısa başlık>"` (çıktıda `number`, `branch`,
   `docPath`; `number` işin kimliğidir, ör. `017ma`). "Kişi kodunuz ayarlı değil" hatasında önerilen kodu kullanıcıya
   onaylat, `node "<eklenti>/bin/sdlc.mjs" kod --set <kod>` çalıştır ve tekrar dene. BF açmak için baseline gerekmez. Dokümanın 1–8. bölümlerini doldur: belirti, nasıl
   tekrarlanır, beklenen davranış ve kaynağı, kök neden, çözüm, ekrana ve kullanım sürecine etkisi, etki
   analizi, kabul kriterleri (`AC-<NNN>-<NN>`; en az biri "hatanın tekrarlanma adımları artık beklenen sonucu
   veriyor"). 9. bölüm durum bloğudur, doldurulmaz; ama tüm şablon yönlendirme cümlelerini (9. bölümdekiler
   dahil) kaldır. `docs/analysis/INDEX.md` satırındaki son hücreye etkilenen modülleri yaz.
5. **Onay kararı** (başlık bloğundaki satır):
   - `Kullanıcı onayı: Gerekiyor` → düzeltme hatanın kendisini gidermenin ötesinde kullanıcının gördüğü veya
     yaptığı bir şeyi değiştiriyor: ekrana alan, düğme, sütun veya mesaj eklemek, kaldırmak, yerini değiştirmek;
     bir adımı eklemek veya çıkarmak; yetkiyi veya veri girme biçimini değiştirmek.
   - `Kullanıcı onayı: Gerekmiyor` → ekran ve süreç aynı kalıyor, yalnız yanlış davranış düzeliyor (yanlış
     toplam doğru hesaplanıyor, çöken sayfa açılıyor, kaydedilmeyen kayıt kaydediliyor).
   - Emin değilsen Gerekiyor seç.
   - Değeri satıra birebir `Gerekmiyor` ya da `Gerekiyor` olarak yaz; satırda başka bir şey olmasın (açıklama,
     parantez, kalın yazı yok). Başka her değer Gerekiyor sayılır ve `bf-start` onu reddeder. Gerekçeyi 6.
     bölüme yaz.
   Dokümanı commit et ve origin varsa `git push -u origin <branch>` ile gönder.
6. **Başlat:**
   - Gerekmiyor → kullanıcıya 2–3 cümlelik bilgi ver (hata ne, neden oluyor, ne düzelecek); bu bir soru
     değildir. Sonra `node "<eklenti>/bin/sdlc.mjs" bf-start` çalıştır, commit et ve push et. Gerekmiyor
     BF'te `approve` çalıştırma; komut reddeder ve `bf-start`'a yönlendirir.
   - Gerekiyor → CR'daki gibi kısa bir özet sun ve açık onay iste ("Bu düzeltme ekranda şunu değiştiriyor,
     onaylıyor musunuz?"). Onay gelince `node "<eklenti>/bin/sdlc.mjs" approve`, ardından
     `node "<eklenti>/bin/sdlc.mjs" set-status --status Geliştirmede`; commit et ve push et. Ekran değişiyorsa
     `docs/design/kurallar.md` ve `tasarim.md` uygulanır; görünüm kararı gerekiyorsa `ui-design` Kip 4.
   - Kullanıcı "yalnız hatayı düzelt, ekranı değiştirme" derse: 5. ve 6. bölümleri ekranı ve kullanım sürecini
     değiştirmeyen daha dar bir düzeltmeye göre yeniden yaz ve yeni özeti göster. `Gerekiyor` satırı commit
     edildiyse (5. adımda edilir) geri çevrilmesi sayılmaz ve `bf-start` reddeder; dar düzeltmeye kullanıcının
     açık onayıyla `approve` + `set-status --status Geliştirmede` ile başla, commit et ve push et. Henüz hiçbir şey commit edilmediyse
     satırı `Gerekmiyor` yap ve Gerekmiyor yolunu izle. Ekran değişikliğini hâlâ istiyorsa ayrı bir CR öner.
   - Komut hata verirse mesajı sade dille aktar (ör. kök neden, çözüm ve etki bölümleri boşsa önce doldur).
7. **Düzelt** (plan dosyası yazılmaz; `superpowers:test-driven-development`):
   - Önce hatayı yakalayan ve şu an başarısız olan testi yaz; testin adında veya açıklamasında kriterin kimliği
     (ör. `AC-012-01`) birebir geçmeli. Testler `.sdlc/config.json` içindeki `testPaths` klasörlerinde olmalı.
   - Sonra en küçük düzeltmeyi yap ve testin geçtiğini gör. Her anlamlı adımı commit et ve push et.
8. **Kapsam büyürse:** düzeltme sırasında ekranın veya kullanım sürecinin de değişmesi gerektiği anlaşılırsa dur.
   - Dokümanda `Kullanıcı onayı: Gerekiyor` yaz ve 6. bölümü güncelle. Henüz commit etme: kaydedilmemiş kod
     varken onaysız commit kapı tarafından engellenir.
   - Kullanıcıya sade dille anlat ve açık onay iste. Onay gelene kadar kod yazma ve commit etme. Kapıyı aşmaya
     çalışma: kodu kenara koyma (stash), satırı kendiliğinden `Gerekmiyor`'a geri çevirme veya başka bir yol
     deneme.
   - Açık "evet" gelince `node "<eklenti>/bin/sdlc.mjs" approve` çalıştır, ardından dokümanı ve bekleyen işi
     commit et ve push et (`Onaylayan` satırı birleştirmeden önce dalda olmalı). Sonra 7. adıma dön.
   - Kullanıcı ekran veya süreç değişikliğini istemezse ("hayır", "ekran aynı kalsın"):
     - `Gerekiyor` satırı commit edilmediyse satırı `Gerekmiyor`'a ve 6. bölümü eski haline geri al, kullanıcıya
       ekranı değiştirmeden yalnız hatayı düzelteceğini söyle ve 7. adıma dar düzeltmeyle dön.
     - Commit edildiyse geri çevirmek sayılmaz; onaysız devam edilemez. Kullanıcıya sade dille anlat ve iki yol
       sun: ekran değişikliği için ayrı bir CR, ya da (açık kabulüyle) 5. ve 6. bölümleri dar düzeltmeye göre
       yeniden yazıp bu dar düzeltme için onayını `approve` ile almak (sonra commit, push ve 7. adım). Kapıyı
       başka yoldan aşmaya çalışma.
   - İstenen şey artık hatayı gidermek değil yeni bir davranışsa kullanıcıya bunun ayrı bir CR olması
     gerektiğini söyle.
9. **Bitir:**
   - `node "<eklenti>/bin/sdlc.mjs" ac-check` çalıştır; eksik kriter varsa testini yaz.
   - `.sdlc/config.json` içindeki `testCommand` ile testleri çalıştır.
   - Kod incelemesi (zorunlu, `sdlc` skill'inin 5. adımındaki kural birebir): `superpowers:requesting-code-review`
     ile `git diff main...HEAD` incelenir; kritik ve önemli bulgular düzeltilir, en fazla 3 tur.
   - Baseline güncellenmez: hata, sistemin yazılı davranıştan sapmasıdır. Kök neden baseline'da yanlış yazılmış
     bir davranışsa bu bir düzeltme değil CR'dır; kullanıcıya söyle.
   - Kalan değişiklikleri commit et ve push et.
10. **Raporla ve sor:** sade Türkçe ile ne bozuktu, neden bozuktu, ne düzeltildi, hangi test bunu kanıtlıyor,
    kod incelemesinin sonucu. `status` çıktısındaki `cr.userApproval` alanına göre "onay gerekmedi" ya da
    "onayınızla" de. "Bilgisayarında açayım mı?" (önizleme isteğe bağlı; isterse `deploy` skill'i) diye sor,
    ardından "Ana sürüme birleştireyim mi?" diye sor. Yalnız açık "evet/birleştir" cevabıyla
    `node "<eklenti>/bin/sdlc.mjs" merge` çalıştır; "tamam", "olur" gibi belirsiz cevaplarda soruyu açıkça
    tekrarla. Birleştirme ve sonrası (çakışma, deploy) `sdlc` skill'inin 6. adımındaki gibidir.
11. **Ders (isteğe bağlı):** hata genellenebilir bir kural ortaya çıkarıyorsa (ör. "tutarlar her zaman kuruşa
    yuvarlanır") kullanıcıya "Bunu bu projenin kuralı olarak kaydedeyim mi?" diye sor; evet derse
    `node "<eklenti>/bin/sdlc.mjs" lesson --context "<ne oldu, hangi BF'te>" --rule "<genel kural>"` ile
    ders dosyasına ekle; aynı kural zaten varsa yeniden ekleme.
