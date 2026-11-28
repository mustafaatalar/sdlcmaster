---
name: baseline-analysis
description: "SDLC projesinde mevcut koddan sistemin bugün ne yaptığını anlatan baseline iş analizi dokümanlarını oluşturur (önce kullanıcıya sorar). Tetikleyiciler: mevcut sistemi analiz et, baseline oluştur, sistem ne yapıyor dokümanı, iş analizi dokümanı yok, as-is analiz, document the current system, create baseline."
---

# Baseline analizi (mevcut sistem)

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, branch, commit, push, CLI gibi terimleri kullanma (kullanıcı
  teknik biriyse kullanabilirsin).

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Satır yoksa: `.sdlc/config.json` de yoksa `sdlc`
  skill'ine dön (proje hazırlanmalı); varsa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## İki mod

- Mevcut koddan (varsayılan): projede kod var ama sistemin bugünkü halini anlatan doküman yok.
- BRD'den türet: yeni ürünün BRD'si (`docs/analysis/brd/` altında) ana sürüme birleştirildikten sonra
  baseline, BRD'den ve gerçekten yapılmış koddan türetilir. Bu modda 1. adımdaki soru "BRD'ye ve yapılan
  koda göre sistemin bugün ne yaptığını anlatan dokümanı çıkarayım mı?" olur ve 3. adımda koddan
  önce BRD'nin tamamı okunur.

## Adımlar

1. Önce sor: "Mevcut koddan sistemin bugün ne yaptığını anlatan bir doküman çıkarayım mı? Kodda hiçbir şey
   değişmeyecek." Kullanıcı istemezse yeni değişikliklerin ancak bu doküman yazıldıktan sonra
   başlayabileceğini sade dille söyle ve bir sonraki istekte yeniden öner; o zamana kadar CR açma.
2. Ana sürüme doğrudan kayıt yapılamadığı için bu iş de bir değişiklik talebi olarak yürür:
   `node "<eklenti>/bin/sdlc.mjs" new-cr --baseline` çalıştır (çıktıda `number`, `branch`, `docPath`).
   Bu bayrak yalnızca baseline henüz doldurulmamışken çalışır. BRD'den türet modunda BRD olduğu için normal
   `node "<eklenti>/bin/sdlc.mjs" new-cr --title "Baseline: BRD'den türetme"` kullan.
3. BRD'den türet modunda önce BRD'yi oku. Sonra kodu tara (yalnızca oku, değiştirme): klasör yapısı, giriş
   noktaları, ekranlar/sayfalar ve API uçları, veri modelleri ve veritabanı, roller ve yetki kontrolleri,
   hesaplamalar ve doğrulamalar, dış servisler ve entegrasyonlar, ayar dosyaları, mevcut testler.
4. `docs/analysis/baseline/` altındaki 4 dosyayı doldur; şablon cümlelerini kaldır:
   - `00-sistem-ozeti.md`: sistem ne işe yarar, kimler kullanır, roller.
   - `01-is-surecleri.md`: bugün işleyen süreçler adım adım (kullanıcı ne yapar, sistem ne yapar).
   - `02-moduller-ve-veri.md`: modüller, tutulan veriler, dış entegrasyonlar.
   - `03-is-kurallari.md`: kodda gömülü kurallar (hesaplamalar, sınırlar, yetki kuralları).
   Dil: "bugün sistem ne yapıyor". Kodlama bilmeyen biri anlamalı; teknik adları gerekirse parantez içinde ver.
   Emin olmadığın veya koddan çıkaramadığın her şeyi tahmin etme; her dosyanın sonunda "Açık sorular"
   başlığı altında listele.
   BRD'den türet modunda yalnızca kodda gerçekten yapılmış olanı "bugün" diye yaz; BRD'de olup henüz
   yapılmamış her şeyi "Açık sorular" altında "BRD'de var, henüz yapılmadı" diye belirt.
5. CR dokümanını (`docPath`) kısaca doldur: amaç mevcut sistemi belgelemek, kod değişikliği yok, kapsam
   4 baseline dosyası; etki analizinde "Kod değişmez; ilişkili önceki CR yok." (varsa numarasıyla
   yaz; BRD'den türet modunda kaynak BRD'yi numarasıyla yaz, ör. "BRD-001'den türetildi.");
   kabul kriteri bölümüne "Bu CR kod değiştirmez; otomatik kabul kriteri yoktur." yaz. `Durum:` satırına dokunma.
6. Değişiklikleri commit et (ör. `docs: mevcut sistem analizi`). Yalnızca `docs/` değiştiği için test kapısı
   çalışmaz. `git remote` çıktısında origin varsa `git push -u origin <branch>` ile gönder.
7. Kullanıcıya kısa, sade bir özet sun (sistem ne yapıyor, ana süreçler, açık sorular) ve gözden geçirmesini
   iste. Düzeltmeleri işle, commit et, push et; genellenebilir bir hata çıkarsa `project-feedback` kullan.
8. Kullanıcı açıkça onaylarsa ("onaylıyorum", "onay", "uygundur", "evet onaylıyorum"):
   `node "<eklenti>/bin/sdlc.mjs" approve`, commit + push, ardından `node "<eklenti>/bin/sdlc.mjs" merge`.
   Belirsiz cevapta onayı açıkça sor; onayı kendin çıkarma.
   Birleştirme testleri çalıştırır; testler başarısızsa veya proje henüz test içermiyorsa dokümanın bu
   değişiklik talebinde güvenle saklandığını, testler düzeldiğinde ana sürüme alınacağını sade dille söyle.
