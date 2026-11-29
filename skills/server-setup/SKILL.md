---
name: server-setup
description: "Ekibin sunucusunu SDLC deploy hattı için bir kez hazırlar: root SSH anahtar erişimini kullanıcı açar, sunucu adresi ve e-posta sorulur, kurulum çalıştırılır ve mevcut durum sade dille anlatılır. Tetikleyiciler: sunucu kurulumu, sunucuyu hazırla, yeni sunucu, server setup, deploy sunucusu, yeni ekip üyesi anahtarı, server add-key."
---

# Sunucu kurulumu

Bu skill temiz ya da kısmen kullanılmış bir Ubuntu/Debian sunucusunu deploy için bir kez hazırlar. Kurulum
sunucuya yalnız `sdlc` komutlarıyla bağlanır; şifre istemez, mevcut hiçbir şeyi silmez.

## İletişim kuralı

- Kullanıcıyla tüm iletişim sade Türkçe. git, CLI, SSH anahtarı gibi terimleri gerektiğinde birkaç kelimeyle
  açıkla. Teknik işleri kendin yap; kullanıcıdan yalnızca bilgi ve karar iste.

## SDLC aracı

- Oturum bağlamındaki `SDLC aracı: node "<yol>/bin/sdlc.mjs"` satırındaki komutu birebir kullan; aşağıda
  `node "<eklenti>/bin/sdlc.mjs"` diye yazılmıştır. Sunucu kurulumu proje klasörü dışında da çalışır.
- Başarıda çıktı JSON; hatada çıkış kodu 1 ve Türkçe mesaj. Mesajın anlamını sade Türkçe aktar.

## Adımlar

1. Gerekli bilgileri sor: sunucunun adresi (IP ya da alan adı) ve sertifika bildirimleri için bir e-posta
   adresi. E-posta Let's Encrypt sertifika hesabı için kullanılır. `server setup` çalıştırmadan önce
   kullanıcıya bu e-posta ile bir Let's Encrypt hesabı açılacağını ve bunun Let's Encrypt kullanım koşullarını
   kabul etmek anlamına geldiğini açıkça söyle; devam etmek için açık bir "evet" al.
2. Kullanıcının kendi bilgisayarındaki SSH anahtarıyla sunucuya root olarak girebilmesini kullanıcı kendisi
   sağlar. Claude şifre istemez, şifreyi sohbette kabul etmez ve şifreyle bağlanmaya çalışmaz.
   - Kullanıcıya sade dille anlat: bilgisayarında anahtar yoksa bir kez `ssh-keygen -t ed25519` çalıştırır;
     açık anahtarı sunucu sağlayıcısının panelinden ya da kendi terminalinde `ssh-copy-id root@<adres>` ile
     sunucuya ekler. Bu komutları kullanıcı kendi terminalinde çalıştırır; Claude çalıştırmaz.
   - Kullanıcı "hazır" dediğinde devam et. Bağlantı kurulamazsa anahtar erişiminin açılmadığını söyle ve
     yapılacak adımı tekrar anlat.
3. `node "<eklenti>/bin/sdlc.mjs" server setup` komutunu sunucu adresi ve e-posta ile çalıştır: `--host`
   sunucunun adresi, `--email` sertifika e-postasıdır. Anahtar dosyası otomatik bulunamazsa `--key <dosya>` ile
   açık anahtar dosyasını ver. Komut uzun sürebilir; bitince sonucu bekle ve raporla.
   - Bağlantı kurulamazsa adresin ya da anahtar erişiminin yanlış olabileceğini söyle ve komutun verdiği
     mesajı olduğu gibi aktar.
4. Kurulum başarılıysa sunucuyu projeye kaydet. Mevcut bir projede ilk deploy hazırlığı TEK bir CR'dir:
   "Docker ile yayın". Bu CR `node "<eklenti>/bin/sdlc.mjs" init --upgrade` ile eksik `.gitignore`,
   `CLAUDE.md` ve `deploy` bloğunu tamamlar; ayrıca `.sdlc/config.json` içinde `deploy.host` (sunucunun
   adresi), `deploy.user` (`deploy`), `acceptanceCommand`, Docker dosyaları ve Playwright kurulumunu birlikte
   getirir. Bu değişiklikleri o CR/branch içinde yap; `project-init` yalnız henüz hazırlanmamış projede
   kullanılır. Kullanıcıya alan adının DNS A kaydını bu sunucunun IP adresine yönlendirmesini hatırlat;
   sonra `deploy` skill'iyle devam et.
5. Dönen `existing` raporunu sade dille aktar: kurulan bileşenler, sunucuda dinlenen portlar, nginx'teki
   sdlc dışı siteler ve çalışan container'lar. Kurulum hiçbir şeyi silmez.
   - Örnek: 9100 portunda dün elle kurulmuş eski bir uygulama görünüyorsa bunu söyle. Onu kaldırıp
     kaldırmamaya ve nasıl kaldırılacağına kullanıcı karar verir; kaldırma işini de kullanıcı yapar. Claude
     o uygulamaya, portuna veya dosyalarına dokunmaz.
6. Kurulum başarılıysa kullanıcıya root girişini kapatmasını öner: artık günlük işler `deploy` kullanıcısıyla
   yapılır. Kapatma kararı ve işlemi kullanıcıya aittir; Claude sunucu ayarına elle bağlanıp değiştirmez.
7. Ekibe yeni bir üye katıldığında onun açık anahtar dosyasını `node "<eklenti>/bin/sdlc.mjs" server add-key
   <dosya>` ile ekle. Bu, yeni üyenin deploy için sunucuya erişebilmesini sağlar; root yetkisi vermez.

## Kurallar

- Sunucuya ssh, scp, rsync, uzak docker veya başka bir yolla elle bağlanma; kurulum, anahtar ekleme ve durum
  yalnız bu `sdlc` komutlarıyla yapılır.
- Şifreleri sohbette isteme, yazma veya gösterme. Kullanıcının anahtar erişimini kendisi açması esastır.
- Kurulumun silmediği bir şeyi "temizledim" diye anlatma; raporda ne varsa onu söyle.
- Hata olursa hangi adımda durduğunu ve kullanıcının ne yapması gerektiğini sade dille anlat.
