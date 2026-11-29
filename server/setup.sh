#!/usr/bin/env bash
# sdlc sunucu kurulumu (root ile bir kez çalışır; idempotent, hiçbir şeyi silmez).
# Kullanım (CLI bunu üretir):
#   ssh root@<host> bash -s -- --email <e-posta> --pubkey-b64 <base64>
# stdin, bu betiğin ÖNÜNE eklenmiş `SDLC_REMOTE_B64='<base64>'` satırı + bu betiğin kendisidir.
# Gömülü sdlc-remote bu değişkenden çözülür; eski tasarımdaki `__SDLC_REMOTE__` işaretinden sonra stdin
# okumak bash'in tampon okuması yüzünden güvenilir değildir (betik stdin'i zaten tüketir).
# Test dikişleri: SDLC_SETUP_DRYRUN=1 (sistem değiştiren komutlar yalnız "> plan:" satırı yazar),
# SDLC_ROOT, SDLC_NGINX_ETC, SDLC_NGINX_DIR, SDLC_SUDOERS_DIR, SDLC_ACME_DIR, SDLC_LE_DIR,
# SDLC_AUTH_KEYS, SDLC_OS_RELEASE, SDLC_VISUDO, SDLC_SBIN, SDLC_SETUP_FAIL_STEP (test: o adımda dur),
# SDLC_TEST_DEPLOY_USER_MISSING (test: deploy kullanıcısı yokmuş gibi davran).
# Taşınabilir bash (bash 3.2+): ilişkisel dizi, ${x,,}, readarray kullanılmaz.
# -E: ERR trap main() içinde de çalışsın (fonksiyonlara miras kalır).
set -eEuo pipefail

SDLC_SETUP_VERSION=1

DRYRUN="${SDLC_SETUP_DRYRUN:-0}"
OS_RELEASE="${SDLC_OS_RELEASE:-/etc/os-release}"
ROOT="${SDLC_ROOT:-/srv/projects}"
NGINX_ETC="${SDLC_NGINX_ETC:-/etc/nginx}"
NGINX_DIR="${SDLC_NGINX_DIR:-$NGINX_ETC/sdlc-sites}"
ACME_DIR="${SDLC_ACME_DIR:-/var/www/sdlc-acme}"
SUDOERS_DIR="${SDLC_SUDOERS_DIR:-/etc/sudoers.d}"
LE_DIR="${SDLC_LE_DIR:-/etc/letsencrypt}"
AUTH="${SDLC_AUTH_KEYS:-}"
VISUDO="${SDLC_VISUDO:-visudo}"
SBIN="${SDLC_SBIN:-/usr/local/sbin}"
DEPLOY_USER=deploy
DEPLOY_HOME=""

RE_EMAIL='^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
RE_KEY='^(ssh|ecdsa)-[A-Za-z0-9@.-]+ [A-Za-z0-9+/]+=*( [^[:cntrl:]]*)?$'
RE_DOMAIN='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'

say() { printf '> %s\n' "$*"; }
plan() { printf '> plan: %s\n' "$*"; }
is_dry() { [ "$DRYRUN" = 1 ]; }
matches() { [[ $1 =~ $2 ]]; }

# JSON dize değeri (tırnaklı). Ters bölü, tırnak ve kontrol karakterleri kaçışlanır/atılır.
json_str() {
  local s
  s=$(printf '%s' "$1" | LC_ALL=C tr -d '\000-\010\013\014\016-\037')
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  s=${s//$'\n'/\\n}
  s=${s//$'\r'/\\r}
  s=${s//$'\t'/\\t}
  printf '"%s"' "$s"
}

# Boşlukla ayrılmış sözcükler → JSON dize dizisi. Glob genişletmesi kapalı (dosya adlarındaki * ? [ bozulmaz).
json_words() {
  local first=1 w had_glob=0
  case $- in *f*) had_glob=1 ;; esac
  set -f
  printf '['
  for w in $1; do
    if [ "$first" = 1 ]; then first=0; else printf ','; fi
    json_str "$w"
  done
  printf ']'
  [ "$had_glob" = 1 ] || set +f
}

# Boşlukla ayrılmış sayılar → JSON sayı dizisi.
json_nums() {
  local first=1 w
  printf '['
  for w in $1; do
    if [ "$first" = 1 ]; then first=0; else printf ','; fi
    printf '%s' "$w"
  done
  printf ']'
}

STEP="başlangıç"
# main() içindeki her bölümün başında çağrılır: hata çıkışında hangi adımda durulduğunu bildirir.
# SDLC_SETUP_FAIL_STEP test dikişi: verilen adımda kasıtlı hata (ERR trap'i sınar).
step() {
  STEP="$1"
  if [ "${SDLC_SETUP_FAIL_STEP:-}" = "$1" ]; then false; fi
}

fail_json() {
  printf '{"ok":false,"step":%s,"message":%s}\n' "$(json_str "$STEP")" "$(json_str "$1")"
  exit 1
}

# set -e altında gerçek moddaki herhangi bir hata son satırda JSON bırakır.
on_err() { fail_json "Kurulum '$STEP' adımında durdu (satır ${1:-?})."; }
trap 'on_err $LINENO' ERR

die() {
  printf '{"ok":false,"message":%s}\n' "$(json_str "$1")"
  exit 1
}

# base64 çöz (GNU ve BSD base64). <base64> <çıktı dosyası>
decode_b64_to() {
  if printf '%s' "$1" | base64 --decode > "$2" 2> /dev/null; then return 0; fi
  printf '%s' "$1" | base64 -D > "$2" 2> /dev/null
}

add_word() { # <liste> <sözcük> → "liste sözcük" (yinelenmez)
  case " $1 " in
    *" $2 "*) printf '%s' "$1" ;;
    *) printf '%s %s' "$1" "$2" ;;
  esac
}

# Bir dosyadaki SDLC_REMOTE_VERSION değeri (yoksa 0).
remote_version_of() {
  local v
  v=$(sed -n 's/^SDLC_REMOTE_VERSION=\([0-9][0-9]*\)$/\1/p' "$1" 2> /dev/null | head -n 1)
  if [ -n "$v" ]; then printf '%s' "$v"; else printf '0'; fi
}

# Bir sürüm dosyasındaki sayı (yoksa/geçersizse 0).
version_file_of() {
  local v
  v=$(cat "$1" 2> /dev/null || true)
  case "$v" in
    ''|*[!0-9]*) printf '0' ;;
    *) printf '%s' "$v" ;;
  esac
}

main() {
  # ---------------------------------------------------------------- argümanlar

  step "argümanlar"
  EMAIL=""
  PUBKEY_B64=""
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --email)
        [ "$#" -ge 2 ] || die "Kullanım: setup.sh --email <e-posta> --pubkey-b64 <base64>"
        EMAIL="$2"
        shift 2
        ;;
      --pubkey-b64)
        [ "$#" -ge 2 ] || die "Kullanım: setup.sh --email <e-posta> --pubkey-b64 <base64>"
        PUBKEY_B64="$2"
        shift 2
        ;;
      *) die "Kullanım: setup.sh --email <e-posta> --pubkey-b64 <base64> (bilinmeyen seçenek: $1)" ;;
    esac
  done
  [ -n "$EMAIL" ] || die "Kullanım: setup.sh --email <e-posta> --pubkey-b64 <base64>"
  [ -n "$PUBKEY_B64" ] || die "Kullanım: setup.sh --email <e-posta> --pubkey-b64 <base64>"
  matches "$EMAIL" "$RE_EMAIL" || die "Geçersiz e-posta adresi: $EMAIL"

  if ! PUBKEY=$(printf '%s' "$PUBKEY_B64" | base64 --decode 2> /dev/null); then
    PUBKEY=$(printf '%s' "$PUBKEY_B64" | base64 -D 2> /dev/null) || die "Geçersiz public key: base64 çözülemedi."
  fi
  PUBKEY=${PUBKEY%$'\r'}
  case "$PUBKEY" in
    *$'\n'*|*$'\r'*) die "Geçersiz public key: ssh- ya da ecdsa- ile başlayan tek satır olmalı." ;;
  esac
  matches "$PUBKEY" "$RE_KEY" || die "Geçersiz public key: ssh- ya da ecdsa- ile başlayan tek satır olmalı."

  # ---------------------------------------------------------------- işletim sistemi

  step "işletim sistemi"
  [ -f "$OS_RELEASE" ] || die "Desteklenmeyen sunucu: $OS_RELEASE okunamadı."
  os_val() {
    sed -n "s/^$1=//p" "$OS_RELEASE" < /dev/null | head -n 1 | sed 's/^"//; s/"$//'
  }
  OS_ID=$(os_val ID)
  OS_VER=$(os_val VERSION_ID)
  OS_PRETTY=$(os_val PRETTY_NAME)
  CODENAME=$(os_val VERSION_CODENAME)
  [ -n "$OS_PRETTY" ] || OS_PRETTY="$OS_ID $OS_VER"
  case "$OS_ID/$OS_VER" in
    ubuntu/22.04|ubuntu/24.04|debian/12) ;;
    *) printf '{"ok":false,"message":%s}\n' "$(json_str "Desteklenmeyen sunucu: $OS_PRETTY")"; exit 1 ;;
  esac
  OS="$OS_ID-$OS_VER"
  case "$OS_ID/$OS_VER" in
    ubuntu/22.04) [ -n "$CODENAME" ] || CODENAME=jammy ;;
    ubuntu/24.04) [ -n "$CODENAME" ] || CODENAME=noble ;;
    debian/12) [ -n "$CODENAME" ] || CODENAME=bookworm ;;
  esac

  INSTALLED=""
  SKIPPED=""
  APT_UPDATED=0
  apt_update() {
    if is_dry; then plan "apt-get update"; else DEBIAN_FRONTEND=noninteractive apt-get update < /dev/null; fi
    APT_UPDATED=1
  }
  apt_install() { # <paketler...>
    if is_dry; then plan "apt-get install -y $*"; else DEBIAN_FRONTEND=noninteractive apt-get install -y "$@" < /dev/null; fi
  }

  say "İşletim sistemi: $OS"

  # ---------------------------------------------------------------- paketler

  step "paketler"
  # Docker Engine + compose eklentisi: resmi apt deposu; compose zaten çalışıyorsa dokunulmaz.
  # Deploy hattı compose 2.24+ gerektirir (--project-directory davranışı); eski sürümde paketlere dokunmadan durulur.
  if command -v docker > /dev/null 2>&1 && docker compose version > /dev/null 2>&1 < /dev/null; then
    compose_v=$(docker compose version < /dev/null 2> /dev/null | awk 'match($0, /[0-9]+\.[0-9]+/) { print substr($0, RSTART, RLENGTH); exit }')
    case "$compose_v" in
      *.*) compose_major=${compose_v%%.*}; compose_minor=${compose_v#*.} ;;
      *) compose_major=""; compose_minor="" ;;
    esac
    case "${compose_major:-x}${compose_minor:-x}" in
      *[!0-9]*) die "Docker Compose sürümü okunamadı; deploy için Docker Compose 2.24 ya da üstü gerekli. Sistemdeki Docker'a ve paketlere dokunulmadı." ;;
    esac
    if [ "$compose_major" -lt 2 ] || { [ "$compose_major" -eq 2 ] && [ "$compose_minor" -lt 24 ]; }; then
      die "Docker Compose sürümü 2.24 ya da üstü olmalı (bulunan: $compose_v); sistemdeki Docker'a ve paketlere dokunulmadı. Docker'ı resmi depodan güncelleyin (https://docs.docker.com/engine/install/)."
    fi
    say "Docker Compose hazır (sürüm $compose_v); Docker kurulumu atlandı"
  else
    if command -v docker > /dev/null 2>&1; then
      die "Docker kurulu ancak 'docker compose' eklentisi yok; sistemdeki Docker'a ve paketlere dokunulmadı. Docker'ı resmi depodan güncelleyin ya da docker-compose-plugin paketini kurun (https://docs.docker.com/engine/install/)."
    fi
    INSTALLED=$(add_word "$INSTALLED" docker)
    say "Docker Engine kuruluyor (resmi apt deposu)"
    if is_dry; then
      plan "apt-get update"
      plan "install -m 0755 -d /etc/apt/keyrings"
      plan "curl -fsSL https://download.docker.com/linux/$OS_ID/gpg -o /etc/apt/keyrings/docker.asc"
      plan "apt-get install -y ca-certificates curl gnupg docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin"
      plan "systemctl enable --now docker"
    else
      apt_update
      DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl gnupg < /dev/null
      install -m 0755 -d /etc/apt/keyrings
      curl -fsSL "https://download.docker.com/linux/$OS_ID/gpg" -o /etc/apt/keyrings/docker.asc < /dev/null
      chmod a+r /etc/apt/keyrings/docker.asc
      printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
        "$(dpkg --print-architecture)" "$OS_ID" "$CODENAME" > /etc/apt/sources.list.d/docker.list
      DEBIAN_FRONTEND=noninteractive apt-get update < /dev/null
      DEBIAN_FRONTEND=noninteractive apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin < /dev/null
      systemctl enable --now docker < /dev/null
    fi
  fi

  if command -v nginx > /dev/null 2>&1; then
    say "nginx hazır"
  else
    INSTALLED=$(add_word "$INSTALLED" nginx)
    [ "$APT_UPDATED" = 1 ] || apt_update
    apt_install nginx
    if is_dry; then plan "systemctl enable --now nginx"; else systemctl enable --now nginx < /dev/null; fi
  fi

  if command -v certbot > /dev/null 2>&1; then
    say "certbot hazır"
  else
    INSTALLED=$(add_word "$INSTALLED" certbot)
    [ "$APT_UPDATED" = 1 ] || apt_update
    apt_install certbot
  fi

  # Debian 12 minimal imajlarında sudo/visudo yok; sudoers doğrulaması için gerekli.
  if command -v "$VISUDO" > /dev/null 2>&1; then
    :
  else
    INSTALLED=$(add_word "$INSTALLED" sudo)
    [ "$APT_UPDATED" = 1 ] || apt_update
    apt_install sudo
  fi

  # ---------------------------------------------------------------- kullanıcı ve gruplar

  step "kullanıcı"
  # Test dikişi: SDLC_TEST_DEPLOY_USER_MISSING=1 → test makinesinde deploy kullanıcısı olsa da yok say.
  if [ "${SDLC_TEST_DEPLOY_USER_MISSING:-0}" = 1 ]; then
    deploy_user_exists=0
  elif id -u "$DEPLOY_USER" > /dev/null 2>&1; then
    deploy_user_exists=1
  else
    deploy_user_exists=0
  fi
  if [ "$deploy_user_exists" = 1 ]; then
    say "Kullanıcı hazır: $DEPLOY_USER"
  else
    if is_dry; then
      plan "useradd -m -s /bin/bash $DEPLOY_USER"
    else
      useradd -m -s /bin/bash "$DEPLOY_USER" < /dev/null
    fi
  fi

  if getent group docker > /dev/null 2>&1 || grep -q '^docker:' /etc/group 2> /dev/null; then
    :
  else
    if is_dry; then plan "groupadd docker"; else groupadd docker < /dev/null; fi
  fi
  if is_dry; then plan "usermod -aG docker $DEPLOY_USER"; else usermod -aG docker "$DEPLOY_USER" < /dev/null; fi

  # deploy ev dizini /home/deploy varsayılmaz; passwd veritabanından okunur.
  # Kullanıcı yoksa getent 2 ile çıkar; `|| true` olmadan set -e + ERR trap kurulumu burada durdururdu.
  if command -v getent > /dev/null 2>&1; then
    DEPLOY_HOME=$(getent passwd "$DEPLOY_USER" 2> /dev/null < /dev/null | cut -d: -f6 || true)
  fi
  [ -n "$DEPLOY_HOME" ] || DEPLOY_HOME="/home/$DEPLOY_USER"
  [ -n "$AUTH" ] || AUTH="$DEPLOY_HOME/.ssh/authorized_keys"

  # ---------------------------------------------------------------- dizinler

  step "dizinler"
  mkdir -p "$ROOT" "$ROOT/.sdlc/bin" "$NGINX_ETC/conf.d" "$NGINX_DIR" "$ACME_DIR" "$SUDOERS_DIR"
  [ -f "$ROOT/ports.tsv" ] || : > "$ROOT/ports.tsv"
  say "Dizinler hazır: $ROOT, $NGINX_DIR, $ACME_DIR"

  # ---------------------------------------------------------------- sarmalayıcılar (sudo güvenliği)

  # sudoers'te joker yerine tek argümanlı, doğrulama yapan root sarmalayıcıları kullanılır.
  step "sarmalayıcılar"
  mkdir -p "$SBIN"
  certbot_wrapper="$SBIN/sdlc-certbot"
  certbot_tmp="$certbot_wrapper.$$"
  cat > "$certbot_tmp" <<EOF
#!/bin/bash
# sdlc kurulumu tarafından yönetilir; sdlc-remote'un certbot çağrısını sarmalar.
set -eu
if [ "\$#" -ne 1 ]; then
  echo "Kullanım: sdlc-certbot <alan-adı>" >&2
  exit 2
fi
re='$RE_DOMAIN'
# Yeni satır/kontrol karakteri içeren argüman ya da alan adı biçimine uymayan değer reddedilir.
# grep satır satır eşleştiği için iki satırlık ("a.com\\nb.com") girdi geçebilirdi; burada tüm değer sınanır.
if [[ \$1 == *[[:cntrl:]]* ]] || [[ ! \$1 =~ \$re ]]; then
  echo "Geçersiz alan adı: \$1" >&2
  exit 2
fi
exec /usr/bin/certbot certonly --webroot -w '$ACME_DIR' -d "\$1" --non-interactive --deploy-hook "systemctl reload nginx"
EOF
  chmod 755 "$certbot_tmp"
  mv "$certbot_tmp" "$certbot_wrapper"

  ufw_wrapper="$SBIN/sdlc-ufw-allow"
  ufw_tmp="$ufw_wrapper.$$"
  cat > "$ufw_tmp" <<'EOF'
#!/bin/sh
# sdlc kurulumu tarafından yönetilir; yalnız 20000-29999 aralığında TCP portu açar.
set -eu
if [ "$#" -ne 1 ]; then
  echo "Kullanım: sdlc-ufw-allow <port>" >&2
  exit 2
fi
case "$1" in
  ''|*[!0-9]*) echo "Geçersiz port: $1" >&2; exit 2 ;;
esac
if [ "$1" -lt 20000 ] || [ "$1" -gt 29999 ]; then
  echo "Geçersiz port: $1 (20000-29999)" >&2
  exit 2
fi
exec /usr/sbin/ufw allow "$1/tcp"
EOF
  chmod 755 "$ufw_tmp"
  mv "$ufw_tmp" "$ufw_wrapper"
  if ! is_dry; then
    chown root:root "$certbot_wrapper" "$ufw_wrapper" 2> /dev/null || true
  fi
  say "Sarmalayıcılar hazır: $certbot_wrapper, $ufw_wrapper"

  # ---------------------------------------------------------------- sudoers (yalnız sdlc-remote'un komutları)

  step "sudoers"
  SUDOERS="$DEPLOY_USER ALL=(root) NOPASSWD: /usr/sbin/nginx -t, /usr/bin/systemctl reload nginx, $certbot_wrapper, /usr/sbin/ufw status, $ufw_wrapper"
  sudoers_tmp="$SUDOERS_DIR/.sdlc.$$"
  printf '%s\n' "$SUDOERS" > "$sudoers_tmp"
  chmod 440 "$sudoers_tmp"
  if ! "$VISUDO" -cf "$sudoers_tmp" > /dev/null 2>&1 < /dev/null; then
    rm -f "$sudoers_tmp"
    die "sudoers dosyası doğrulanamadı (visudo -cf); $SUDOERS_DIR/sdlc yazılmadı."
  fi
  mv "$sudoers_tmp" "$SUDOERS_DIR/sdlc"
  if ! is_dry; then chown root:root "$SUDOERS_DIR/sdlc" 2> /dev/null || true; fi
  say "sudoers hazır: $SUDOERS_DIR/sdlc"

  # ---------------------------------------------------------------- nginx include (yalnız kendi dosyamız)

  step "nginx"
  include_file="$NGINX_ETC/conf.d/sdlc.conf"
  include_line="include $NGINX_DIR/*.conf;"
  nginx_changed=0
  if [ ! -f "$include_file" ] || [ "$(cat "$include_file")" != "$include_line" ]; then
    printf '%s\n' "$include_line" > "$include_file"
    nginx_changed=1
  fi
  if [ "$nginx_changed" = 1 ]; then
    if is_dry; then
      plan "systemctl reload nginx"
    else
      systemctl reload nginx < /dev/null 2> /dev/null || true
    fi
  fi
  say "nginx include hazır: $include_file"
  # conf.d devre dışıysa (nginx.conf içinde include yok) yazdığımız dosya etkisiz kalır; sessizce geçme.
  # Çıktı önce değişkene alınır: `nginx -T | grep -q` pipefail altında erken kapanan boru yüzünden 141
  # (SIGPIPE) dönebilir ve geçerli yapılandırma yanlışlıkla reddedilirdi.
  if ! is_dry; then
    nginx_out=""
    if ! nginx_out=$(nginx -T 2>&1 < /dev/null); then
      nginx_first=$(printf '%s\n' "$nginx_out" | head -n 5)
      fail_json "nginx yapılandırması geçersiz: $nginx_first"
    fi
    case "$nginx_out" in
      *sdlc-sites*) ;;
      *) fail_json "nginx yapılandırması conf.d/*.conf dosyalarını içermiyor (nginx.conf içinde 'include $NGINX_ETC/conf.d/*.conf;' satırı yok); sdlc include etkin değil, kurulum durduruldu." ;;
    esac
  fi

  # ---------------------------------------------------------------- sdlc-remote (gömülü)

  step "sdlc-remote"
  remote_dir="$ROOT/.sdlc/bin"
  remote_file="$remote_dir/sdlc-remote"
  if [ -n "${SDLC_REMOTE_B64:-}" ]; then
    remote_tmp="$remote_dir/.sdlc-remote.$$"
    if ! decode_b64_to "$SDLC_REMOTE_B64" "$remote_tmp"; then
      rm -f "$remote_tmp"
      die "Gömülü sdlc-remote içeriği çözülemedi (SDLC_REMOTE_B64)."
    fi
    chmod 755 "$remote_tmp"
    new_remote_version=$(remote_version_of "$remote_tmp")
    old_remote_version=0
    [ -f "$remote_file" ] && old_remote_version=$(remote_version_of "$remote_file")
    if [ "$old_remote_version" -gt "$new_remote_version" ]; then
      rm -f "$remote_tmp"
      SKIPPED=$(add_word "$SKIPPED" sdlc-remote)
      say "Sunucudaki sdlc-remote daha yeni (sürüm $old_remote_version > $new_remote_version); korundu"
    else
      mv "$remote_tmp" "$remote_file"
      say "sdlc-remote kuruldu: $remote_file (sürüm $new_remote_version)"
    fi
  elif [ -f "$remote_file" ]; then
    chmod 755 "$remote_file" 2> /dev/null || true
    say "Mevcut sdlc-remote korunuyor"
  else
    die "Gömülü sdlc-remote içeriği yok (SDLC_REMOTE_B64); betiği CLI ile çalıştırın."
  fi

  # ---------------------------------------------------------------- certbot hesabı

  step "certbot"
  if [ -d "$LE_DIR/accounts" ] && [ -n "$(ls -A "$LE_DIR/accounts" 2> /dev/null)" ]; then
    say "Let's Encrypt hesabı hazır"
  else
    if is_dry; then
      plan "certbot register --agree-tos -m $EMAIL --non-interactive"
    else
      certbot register --agree-tos -m "$EMAIL" --non-interactive < /dev/null || die "Let's Encrypt hesabı açılamadı."
    fi
  fi

  # ---------------------------------------------------------------- public key (sdlc-remote add-key)

  step "anahtar"
  # deploy kullanıcısı anahtarı ekleyebilmeli ve sdlc-remote'u çalıştırabilmeli. Önceki bir çalıştırmadan
  # kalan root:root .ssh ve kısıtlayıcı root umask'ı (ör. 077) anahtar adımını kilitlemesin diye sahiplik/izin
  # burada, anahtar çağrısından ÖNCE onarılır (sondaki toplu chown tek başına yeterli değildi).
  deploy_ssh_dir=""
  case "$AUTH" in
    */*) deploy_ssh_dir=$(dirname "$AUTH") ;;
  esac
  case "$deploy_ssh_dir" in
    ''|.|/) deploy_ssh_dir="" ;;
  esac
  if [ -n "$deploy_ssh_dir" ] && [ -d "$deploy_ssh_dir" ]; then
    chmod 700 "$deploy_ssh_dir" 2> /dev/null || true
  fi
  for f in "$ROOT" "$ROOT/.sdlc" "$ROOT/.sdlc/bin"; do
    [ -d "$f" ] || continue
    chmod 755 "$f" 2> /dev/null || true
  done
  if [ -f "$remote_file" ]; then chmod 755 "$remote_file" 2> /dev/null || true; fi
  if ! is_dry; then
    if [ -n "$deploy_ssh_dir" ] && [ -d "$deploy_ssh_dir" ]; then
      chown "$DEPLOY_USER:$DEPLOY_USER" "$deploy_ssh_dir" 2> /dev/null || true
    fi
    for f in "$ROOT" "$ROOT/.sdlc" "$ROOT/.sdlc/bin" "$remote_file"; do
      [ -e "$f" ] || continue
      chown "$DEPLOY_USER:$DEPLOY_USER" "$f" 2> /dev/null || true
    done
  fi
  # Önceki bir çalıştırmadan kalan root sahipli authorized_keys deploy tarafından yazılamaz; anahtar
  # eklenmeden önce sahiplik ve izin onarılır.
  if [ -f "$AUTH" ]; then
    chmod 600 "$AUTH" 2> /dev/null || true
    if ! is_dry; then
      chown "$DEPLOY_USER:$DEPLOY_USER" "$AUTH" 2> /dev/null || true
    fi
  fi
  key_result=""
  if is_dry; then
    if ! key_result=$(printf '%s\n' "$PUBKEY" | SDLC_AUTH_KEYS="$AUTH" "$remote_file" add-key); then
      die "Public key eklenemedi: $key_result"
    fi
  else
    if ! key_result=$(printf '%s\n' "$PUBKEY" | runuser -u "$DEPLOY_USER" -- env HOME="$DEPLOY_HOME" "$remote_file" add-key); then
      die "Public key eklenemedi: $key_result"
    fi
  fi
  case "$key_result" in
    *'"added":true'*) say "Public key eklendi: $AUTH" ;;
    *) say "Public key zaten ekli" ;;
  esac
  chmod 700 "$(dirname "$AUTH")" 2> /dev/null || true
  chmod 600 "$AUTH" 2> /dev/null || true
  if ! is_dry; then
    chown "$DEPLOY_USER:$DEPLOY_USER" "$(dirname "$AUTH")" "$AUTH" 2> /dev/null || true
  fi

  # ---------------------------------------------------------------- mevcut durum (hiçbir şey silinmez)

  step "rapor"
  ports=""
  if command -v ss > /dev/null 2>&1; then
    ports=$(ss -ltn < /dev/null 2> /dev/null | awk '{ n = split($4, a, ":"); if (a[n] ~ /^[0-9]+$/) print a[n] }' | sort -n -u | tr '\n' ' ' || true)
  elif command -v netstat > /dev/null 2>&1; then
    ports=$(netstat -an < /dev/null 2> /dev/null | awk '$NF == "LISTEN" { n = split($4, a, "."); if (a[n] ~ /^[0-9]+$/) print a[n] }' | sort -n -u | tr '\n' ' ' || true)
  fi

  sites=""
  for d in sites-enabled sites-available conf.d; do
    [ -d "$NGINX_ETC/$d" ] || continue
    for f in "$NGINX_ETC/$d"/*; do
      [ -f "$f" ] || continue
      rel_path=${f#"$NGINX_ETC"/}
      if [ "$rel_path" = "conf.d/sdlc.conf" ]; then continue; fi
      sites=$(add_word "$sites" "$rel_path")
    done
  done

  containers=""
  if command -v docker > /dev/null 2>&1; then
    containers=$(docker ps --format '{{.Names}}' < /dev/null 2> /dev/null | tr '\n' ' ' || true)
  fi

  # ---------------------------------------------------------------- setup-version (en son)

  step "setup-version"
  version_file="$ROOT/.sdlc/setup-version"
  existing_setup_version=0
  [ -f "$version_file" ] && existing_setup_version=$(version_file_of "$version_file")
  if [ "$SDLC_SETUP_VERSION" -ge "$existing_setup_version" ]; then
    printf '%s\n' "$SDLC_SETUP_VERSION" > "$version_file"
    say "Kurulum sürümü yazıldı: $SDLC_SETUP_VERSION"
  else
    SKIPPED=$(add_word "$SKIPPED" setup-version)
    say "Sunucudaki kurulum sürümü daha yeni ($existing_setup_version > $SDLC_SETUP_VERSION); korundu"
  fi

  # Bu betiğin oluşturduğu/yazdığı dizin ve dosyalar; -R YOK (mevcut release/dump/container verisi korunur).
  if ! is_dry; then
    for f in "$ROOT" "$ROOT/.sdlc" "$ROOT/.sdlc/bin" "$remote_file" "$ROOT/ports.tsv" "$version_file" "$NGINX_DIR" "$ACME_DIR"; do
      [ -e "$f" ] || continue
      chown "$DEPLOY_USER:$DEPLOY_USER" "$f" 2> /dev/null || true
    done
  fi

  printf '{"ok":true,"os":%s,"installed":%s,"skipped":%s,"existing":{"ports":%s,"nginxSites":%s,"containers":%s},"rootLoginAdvice":true}\n' \
    "$(json_str "$OS")" "$(json_words "$INSTALLED")" "$(json_words "$SKIPPED")" "$(json_nums "$ports")" "$(json_words "$sites")" "$(json_words "$containers")"
}

# Tüm gövde önce ayrıştırılır, sonra çalışır: çalışan bir komutun stdin okuması betiğin kalanını yiyemez.
main "$@"
