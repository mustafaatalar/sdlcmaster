---
name: deploy
description: "SDLC projesini bilgisayarında önizler ve ekibin sunucusundaki dev ortamına çıkarır; dağıtım sonucunu, doğrulamayı, elle geri almayı ve gizli değerleri yönetir. Tetikleyiciler: önizleme, bilgisayarımda aç, deploy et, yayına al, sunucuya koy, canlıda hangi sürüm var, geri al, deploy durumu, preview, deploy status, rollback."
---

# Önizleme ve deploy

Bu skill bilgisayarda önizlemeyi, sunucudaki dev ortamına dağıtımı, canlı sürüm durumunu, doğrulamayı, elle
geri almayı ve gizli değerleri yürütür. Sunucuya yalnız aşağıdaki `sdlc` komutlarıyla erişilir.

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, branch, commit, push, merge, CLI, container gibi terimleri
  kullanma (kullanıcı teknik biri olduğunu gösterirse kullanabilirsin). Teknik işleri kendin yap; kullanıcıdan
  yalnızca sonucu ve ondan beklenen kararı iste.

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Satır yoksa `.sdlc/config.json` de yoksa `sdlc` skill'ine
  dön (proje hazırlanmalı); varsa kullanıcıya "sdlc eklentisi kurulu görünmüyor" de ve dur.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Önizleme (önerilir, zorunlu değil)

- Geliştirme bitince kullanıcıya "Bilgisayarında açayım mı?" diye sor. İstemezse önizleme atlanır; birleştirme
  ve deploy yine yapılabilir.
- Önce `node "<eklenti>/bin/sdlc.mjs" docker-check` çalıştır. Eksik ya da kurala uymayan Docker dosyaları
  varsa kullanıcıya sade dille söyle ve dosyaları Docker sözleşmesine göre bir CR içinde yaz (doğrudan main'de
  değil).
- `node "<eklenti>/bin/sdlc.mjs" preview` komutunu da arka planda çalıştır (Bash aracında `run_in_background`
  kullan); imajları derler ve kabul testlerini koşar. Bitince adresi ve test sonucunu kullanıcıya raporla.
- Başarılıysa adresi (`http://localhost:<port>`) ve test sonucunu söyle; kullanıcı uygulamayı denesin. Durum
  "Önizlemede" olur, container'lar açık kalır. Kullanıcı düzeltme isterse geliştirmeye dön ve sonra yeniden
  önizleme al.
- Önizlemeyi kapatmak için `node "<eklenti>/bin/sdlc.mjs" preview --stop`; yerel verileri de silmek için
  `node "<eklenti>/bin/sdlc.mjs" preview --stop --clean`.

## Docker sözleşmesi

Docker dosyalarını yazarken bu kurallara uy; `docker-check` ihlal listesini düzelttikten sonra yeniden çalıştır.

- Proje kökünde `docker-compose.yml` (ya da `compose.yml`) olmalı.
- Uygulama servisinin adı `deploy.service` olmalı (varsayılan `web`) ve container içinde `deploy.port`ta
  (varsayılan 8080) HTTP dinlemeli.
- Hiçbir serviste `ports:` olmamalı; portu deploy katmanı verir.
- Hiçbir serviste `container_name` kullanılmamalı.
- Veritabanı varsa servis adı `db`, imaj `postgres:*` ve verisi adlandırılmış volume'da olmalı; `POSTGRES_DB` ve
  `POSTGRES_USER` tanımlanmalı. `POSTGRES_PASSWORD` yalnız `db` servisinde olabilir.
- Bind mount (host yolu bağlama) kullanılmamalı; yalnız adlandırılmış volume.
- Migration'lar uygulama açılırken otomatik çalışmalı; deploy ayrı bir migration komutu çalıştırmaz.
- Gizli değerler compose'a yazılmamalı; `env_file: .env` ve `required: false` ile okunmalı.

## Deploy

- Mevcut (daha önce SDLC'ye alınmış) bir projede ilk deploy hazırlığı TEK bir CR'dir: "Docker ile yayın".
  Bu CR `node "<eklenti>/bin/sdlc.mjs" init --upgrade` ile eksik `.gitignore`, `CLAUDE.md` ve `deploy`
  bloğunu tamamlar; ayrıca `deploy.host`, `acceptanceCommand`, Docker dosyaları ve Playwright kurulumunu
  birlikte getirir. `project-init` yalnız henüz hazırlanmamış projede kullanılır.
- Deploy yalnız ana sürümden yapılır. İş henüz birleştirilmediyse önce `sdlc` skill'indeki birleştirme adımını
  uygula; onay yoksa ya da geliştirme bitmemişse deploy yapma ve nedenini söyle.
- Projede `acceptanceCommand` tanımlı değilse komut açık bir hatayla durur. Kullanıcıya söyle ve kabul testi
  altyapısını (Playwright) bir CR içinde kur; yapılandırma hedef adresi `BASE_URL` ortam değişkeninden okumalı.
- `node "<eklenti>/bin/sdlc.mjs" deploy` komutunu arka planda çalıştır (Bash aracında `run_in_background`
  kullan). Komut uzun sürebilir; bitince sonucu kullanıcıya raporla, çıktıyı beklerken oturumu kilitleme.
- Raporda şunları sade dille söyle: canlı adres, yayına çıkan sürüm, testlerin sonucu, alan adı ve sertifika
  durumu, geri dönüş yapıldıysa hangi sürümün çalıştığı ve veri kaybı olabileceği.

## Durum, doğrulama ve geri alma

- Canlıda hangi sürümün olduğunu sormak için `node "<eklenti>/bin/sdlc.mjs" deploy --status` çalıştır.
- Bir sürüm doğrulanmamışken (`verified: false`) yeni deploy reddedilir. Kullanıcı doğrula ya da geri al demeden
  yeniden deploy etme.
- Sunucu sürümü doğrulanmamış derse (`verified: false`), kullanıcıya "doğrula mı, geri al mı?" diye sor.
  "Doğrula" derse `node "<eklenti>/bin/sdlc.mjs" deploy --verify` çalıştır; kabul testleri yeniden koşar.
- Elle geri alma varsayılan olarak yalnız uygulamayı önceki sürüme döndürür:
  `node "<eklenti>/bin/sdlc.mjs" deploy --rollback`.
- Veritabanı da geri alınacaksa önce `node "<eklenti>/bin/sdlc.mjs" deploy --backup-info` çalıştır. Yedeğin
  tarihini ve o tarihten sonra girilen verilerin silineceğini sade dille söyle, açık onay al. Onay yoksa
  veritabanına dokunma. Onay varsa `node "<eklenti>/bin/sdlc.mjs" deploy --rollback --with-db` çalıştır.
- Uygulama eski sürüme döndüğü halde açılmazsa veritabanı yeni şemada kalmış olabilir; bunu söyle ve
  `--with-db` seçeneğini öner.

## Gizli değerler

- Gizli değerleri sohbette isteme ve hiçbir zaman gösterme. Kullanıcı değerleri kendi `.sdlc/secrets.env`
  dosyasına kendisi yazar; dosya sürüm takibine girmez.
- `.sdlc/secrets.env` dosyasını açma, okuma ve içeriğini yazdırma. Kullanıcıya yalnız biçimini söyle: her
  satırda bir `ANAHTAR=değer`.
- Dosya hazırsa `node "<eklenti>/bin/sdlc.mjs" env set` ile sunucuya gönder. Bu komut değerleri ekrana yazmaz;
  yeni değerler bir sonraki deploy'da etkin olur.

## Sunucuya erişim

- Elle erişim yok: sunucuya ssh, scp, rsync, uzak docker veya başka bir yolla bağlanma; deploy, durum, geri
  alma ve gizli değerler yalnız bu `sdlc` komutlarıyla yapılır.
- Bir hata olursa kullanıcıya hangi adımda durduğunu, sunucuda neyin değiştiğini ya da değişmediğini, geri
  dönüş yapıldıysa çalışan sürümü ve çıktının son 40 satırının özetini sade dille anlat.
