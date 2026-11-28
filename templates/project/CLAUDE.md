# {{name}}

Alan adı (domain): {{domain}}

Bu proje `sdlc` eklentisiyle yönetilir. Aşağıdaki kurallar her oturumda geçerlidir.

## Projeye özel dersler

@docs/sdlc/lessons.md

## Çalışma kuralları

- İlk iş analizi BRD'dir (sdlc:brd-analysis); sonraki değişiklikler CR'dır (sdlc:cr-analysis).
- Değişiklik talepleri (CR) için `superpowers:brainstorming` yerine `sdlc:cr-analysis` kullan. Analiz onaylandıktan sonra `superpowers:writing-plans` ile devam et.
- Yeni bir CR analizi yazmadan önce `docs/analysis/INDEX.md` dosyasını, varsa `docs/analysis/brd/` altındaki BRD'yi, `docs/analysis/baseline/` klasörünü ve ilgili önceki CR'ları oku.
- Deploy yalnızca `sdlc` deploy akışıyla yapılır; elle ssh veya docker komutu çalıştırma.
- Dosyaları Bash ile (echo/sed yönlendirmesi gibi) değiştirme; Write veya Edit araçlarını kullan.
- Kullanıcı analizde veya testte bir hata söylerse: hatayı düzelt, genellenebilir bir kural olarak `docs/sdlc/lessons.md` dosyasına ekle (tarih, kim, bağlam, kural), sonra commit ve push et.
