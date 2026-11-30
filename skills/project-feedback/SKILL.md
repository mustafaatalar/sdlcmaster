---
name: project-feedback
description: "SDLC projesinde kullanıcı analizde, kabul kriterinde veya testte bir hata söylediğinde kullanılır: önce düzeltir, sonra genellenebilir kuralı projenin kalıcı ders dosyasına kaydeder. Tetikleyiciler: analiz yanlış, bu yanlış, öyle değil, yanlış anlamışsın, test yanlış, bu kural hatalı, düzelt, that's wrong, the analysis is wrong, the test is wrong."
---

# Kalıcı geri bildirim

Dersler `docs/sdlc/lessons.md` dosyasında tutulur; proje `CLAUDE.md` dosyası bunu her oturumda, her ekip
üyesinin Claude'una yükler. Kişisel Claude hafızasına yazma; o ekiple paylaşılmaz.

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, commit, push, CLI gibi terimleri kullanma (kullanıcı teknik
  biriyse kullanabilirsin).

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Satır yoksa: `.sdlc/config.json` de yoksa `sdlc`
  skill'ine dön (proje hazırlanmalı); varsa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Adımlar

Görünüm veya kullanım geri bildirimi ("düğmeler çok küçük", "tarih şöyle görünsün", "bu menü kafa
karıştırıyor") bu skill'de değil, `ui-design` skill'inde işlenir. Analiz ve test hataları burada kalır.

0. Nerede olduğunu kontrol et: `node "<eklenti>/bin/sdlc.mjs" status`.
   - Ana sürüm (main) üzerindeysen hiçbir dosyaya dokunmadan önce ayrı bir geri bildirim CR'ı aç:
     `node "<eklenti>/bin/sdlc.mjs" new-cr --title "Geri bildirim: <kısa konu>"`. main'de commit yapılamaz.
   - Bir CR branch'indeysen düzeltmeyi ve dersi o CR'da kaydet; ders o CR ile birlikte ana sürüme girer.
1. Önce hatayı düzelt.
   - Analiz hatası: ilgili CR veya baseline dokümanını güncelle.
   - Test veya kod hatası: CR onaylıysa testi/kodu düzelt ve testleri çalıştır. CR onaylı değilse önce
     analizi düzelt; kod değişikliği onaydan sonra yapılır.
2. Kendine sor: "Bu hatadan, bu projeye özel hangi genel kural çıkıyor?"
   - Kural tek cümle, uygulanabilir ve gelecekteki CR'larda da geçerli olmalı; yalnızca bu düzeltmeyi
     tekrarlamamalı. Örnek: düzeltme "indirim tutarı KDV'den önce düşülür" ise kural "Bu projede tüm fiyat
     hesaplamalarında indirim KDV'den önce uygulanır; analizlerde hesap sırası açıkça yazılır."
   - `docs/sdlc/lessons.md` dosyasını oku; aynı kural zaten varsa yeniden ekleme.
   - Genellenebilir bir kural çıkmıyorsa (tek seferlik yazım hatası gibi) ders kaydetme; sadece düzelt.
3. Kaydet:
   `node "<eklenti>/bin/sdlc.mjs" lesson --context "<ne oldu, hangi CR'da>" --rule "<genel kural>"`
   (tarih ve kişi otomatik eklenir).
4. Ders dosyasını ve düzeltilen dokümanları commit et (ör. `docs: ders kaydı`). `git remote` çıktısında
   origin varsa `git push -u origin <branch>` ile gönder. Kod da değiştiyse commit öncesi testler otomatik
   çalışır; geçmezse önce düzelt.
5. Kullanıcıya düzeltmeyi ve kaydedilen kuralı tek cümleyle söyle: "Bundan sonra bu projede şunu
   uygulayacağım: <kural>."
6. Yalnızca 0. adımda ayrı bir geri bildirim CR'ı açtıysan onu sonuna kadar götür, yoksa ders ana sürüme
   hiç ulaşmaz:
   - Bu CR'ın dokümanına kısaca ne düzeltildiğini ve kaydedilen kuralı yaz (kod değişikliği yoksa kabul
     kriteri bölümüne "Bu CR kod değiştirmez; otomatik kabul kriteri yoktur." yaz), commit et ve gönder.
   - Kullanıcıya düzeltmeyi ve kuralı gösterip açıkça onay iste. Yalnızca "onaylıyorum", "onay",
     "uygundur" gibi açık bir onaydan sonra `node "<eklenti>/bin/sdlc.mjs" approve`; belirsiz cevapta
     tekrar açıkça sor.
   - Onaydan sonra commit + push, ardından `node "<eklenti>/bin/sdlc.mjs" merge` ve sonucu sade dille söyle.
