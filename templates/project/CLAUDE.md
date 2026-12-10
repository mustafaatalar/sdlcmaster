# {{name}}

Alan adı (domain): {{domain}}

Bu proje `sdlc` eklentisiyle yönetilir. Aşağıdaki kurallar her oturumda geçerlidir.

## Projeye özel dersler

@docs/sdlc/lessons.md

## Tasarım kuralları

@docs/design/kurallar.md

## Çalışma kuralları

- İlk iş analizi BRD'dir (sdlc:brd-analysis); sonraki değişiklikler CR'dır (sdlc:cr-analysis).
- Yeni bir ürün fikri için `superpowers:brainstorming` yerine `sdlc:brd-analysis` kullan.
- Değişiklik talepleri (CR) için `superpowers:brainstorming` yerine `sdlc:cr-analysis` kullan. Analiz onaylandıktan sonra `superpowers:writing-plans` ile devam et.
- Yeni bir CR analizi yazmadan önce `docs/analysis/INDEX.md` dosyasını, varsa `docs/analysis/brd/` altındaki BRD'yi, `docs/analysis/baseline/` klasörünü ve ilgili önceki CR'ları oku.
- Deploy yalnızca `sdlc deploy` ile yapılır (sdlc:deploy); sunucuya ssh, scp, rsync, uzak docker veya başka bir yolla elle bağlanma.
- Dosyaları Bash ile (echo/sed yönlendirmesi gibi) değiştirme; Write veya Edit araçlarını kullan.
- Kullanıcı analizde veya testte bir hata söylerse: hatayı düzelt, genellenebilir bir kural olarak `docs/sdlc/lessons.md` dosyasına ekle (tarih, kim, bağlam, kural), sonra commit ve push et.
- Ön yüz değişiklikleri docs/design/tasarim.md, docs/design/kurallar.md ve docs/design/ornekler/ altındaki onaylı örneklere birebir uyar; kullanıcı açıkça istemedikçe mevcut görünüm değiştirilmez.
- Görünüm veya kullanım hakkındaki her geri bildirim sdlc:ui-design ile tasarım dosyalarına işlenir.
- Yazılım hataları için `sdlc:bugfix` kullanılır; çözüm ekranı veya kullanım sürecini değiştirmiyorsa analiz onayı beklenmez, birleştirme için kullanıcıya sorulur.
- Arka planda çalışan her iş `sdlc bg` ile, süre sınırı (`--timeout`) ve mutlak yollu girdilerle (`--input`) başlatılır; Claude'un yazdığı betikler hata olunca durur (`set -euo pipefail`) ve girdilerini başta denetler.
