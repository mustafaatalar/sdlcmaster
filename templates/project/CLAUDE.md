# {{name}}

Alan adı (domain): {{domain}}

Bu proje `sdlc` eklentisiyle yönetilir. Aşağıdaki kurallar her oturumda geçerlidir.

## Projeye özel dersler

@docs/sdlc/lessons.md

## Çalışma kuralları

- İlk iş analizi BRD'dir (sdlc:brd-analysis); sonraki değişiklikler CR'dır (sdlc:cr-analysis).
- Yeni bir ürün fikri için `superpowers:brainstorming` yerine `sdlc:brd-analysis` kullan.
- Değişiklik talepleri (CR) için `superpowers:brainstorming` yerine `sdlc:cr-analysis` kullan. Analiz onaylandıktan sonra `superpowers:writing-plans` ile devam et.
- Yeni bir CR analizi yazmadan önce `docs/analysis/INDEX.md` dosyasını, varsa `docs/analysis/brd/` altındaki BRD'yi, `docs/analysis/baseline/` klasörünü ve ilgili önceki CR'ları oku.
- Deploy yalnızca `sdlc` deploy akışıyla yapılır; elle ssh veya docker komutu çalıştırma. Deploy henüz kurulu değil: kullanıcı "deploy et", "yayına al", "sunucuya koy" gibi bir şey istediğinde (her durumda; birleştirmeden sonra ana sürümdeyken de) bunu açıkça söyle ve hiçbir sunucuya, panele, hosting'e veya bulut aracına hiçbir yolla bağlanma (ssh, scp, rsync, `docker -H` / `DOCKER_HOST` / `docker context`, deploy remote'una `git push`, ftp veya curl ile yükleme, bulut CLI'leri).
- Dosyaları Bash ile (echo/sed yönlendirmesi gibi) değiştirme; Write veya Edit araçlarını kullan.
- Kullanıcı analizde veya testte bir hata söylerse: hatayı düzelt, genellenebilir bir kural olarak `docs/sdlc/lessons.md` dosyasına ekle (tarih, kim, bağlam, kural), sonra commit ve push et.
