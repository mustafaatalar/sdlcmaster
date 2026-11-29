#!/usr/bin/env bash
# sdlc sunucu kurulumu (root ile bir kez çalışır; idempotent, hiçbir şeyi silmez).
# Kullanım (CLI bunu üretir):
#   ssh root@<host> bash -s -- --email <e-posta> --pubkey-b64 <base64>
# stdin, bu betiğin ÖNÜNE eklenmiş `SDLC_REMOTE_B64='<base64>'` satırı + bu betiğin kendisidir.
# Gömülü sdlc-remote bu değişkenden çözülür; eski tasarımdaki `__SDLC_REMOTE__` işaretinden sonra stdin
# okumak bash'in tampon okuması yüzünden güvenilir değildir (betik stdin'i zaten tüketir).
# Test dikişleri: SDLC_SETUP_DRYRUN=1 (sistem değiştiren komutlar yalnız "> plan:" satırı yazar),
# SDLC_ROOT, SDLC_NGINX_ETC, SDLC_NGINX_DIR, SDLC_SUDOERS_DIR, SDLC_ACME_DIR, SDLC_LE_DIR,
# SDLC_AUTH_KEYS, SDLC_OS_RELEASE, SDLC_VISUDO.
# Taşınabilir bash (bash 3.2+): ilişkisel dizi, ${x,,}, readarray kullanılmaz.
set -euo pipefail

SDLC_SETUP_VERSION=1

DRYRUN="${SDLC_SETUP_DRYRUN:-0}"
OS_RELEASE="${SDLC_OS_RELEASE:-/etc/os-release}"
ROOT="${SDLC_ROOT:-/srv/projects}"
NGINX_ETC="${SDLC_NGINX_ETC:-/etc/nginx}"
NGINX_DIR="${SDLC_NGINX_DIR:-$NGINX_ETC/sdlc-sites}"
ACME_DIR="${SDLC_ACME_DIR:-/var/www/sdlc-acme}"
SUDOERS_DIR="${SDLC_SUDOERS_DIR:-/etc/sudoers.d}"
LE_DIR="${SDLC_LE_DIR:-/etc/letsencrypt}"
AUTH="${SDLC_AUTH_KEYS:-/home/deploy/.ssh/authorized_keys}"
VISUDO="${SDLC_VISUDO:-visudo}"
DEPLOY_USER=deploy

RE_EMAIL='^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
RE_KEY='^(ssh|ecdsa)-[A-Za-z0-9@.-]+ [A-Za-z0-9+/]+=*( [^[:cntrl:]]*)?$'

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

# Boşlukla ayrılmış sözcükler → JSON dize dizisi.
json_words() {
  local first=1 w
  printf '['
  for w in $1; do
    if [ "$first" = 1 ]; then first=0; else printf ','; fi
    json_str "$w"
  done
  printf ']'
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

# ---------------------------------------------------------------- argümanlar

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

[ -f "$OS_RELEASE" ] || die "Desteklenmeyen sunucu: $OS_RELEASE okunamadı."
os_val() {
  sed -n "s/^$1=//p" "$OS_RELEASE" | head -n 1 | sed 's/^"//; s/"$//'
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
APT_UPDATED=0
apt_update() {
  if is_dry; then plan "apt-get update"; else DEBIAN_FRONTEND=noninteractive apt-get update; fi
  APT_UPDATED=1
}
apt_install() { # <paketler...>
  if is_dry; then plan "apt-get install -y $*"; else DEBIAN_FRONTEND=noninteractive apt-get install -y "$@"; fi
}

say "İşletim sistemi: $OS"

# ---------------------------------------------------------------- paketler

# Docker Engine + compose eklentisi: resmi apt deposu; compose zaten çalışıyorsa dokunulmaz.
if command -v docker > /dev/null 2>&1 && docker compose version > /dev/null 2>&1; then
  say "Docker Compose hazır; Docker kurulumu atlandı"
else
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
    DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl gnupg
    install -m 0755 -d /etc/apt/keyrings
    curl -fsSL "https://download.docker.com/linux/$OS_ID/gpg" -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/%s %s stable\n' \
      "$(dpkg --print-architecture)" "$OS_ID" "$CODENAME" > /etc/apt/sources.list.d/docker.list
    DEBIAN_FRONTEND=noninteractive apt-get update
    DEBIAN_FRONTEND=noninteractive apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    systemctl enable --now docker
  fi
fi

if command -v nginx > /dev/null 2>&1; then
  say "nginx hazır"
else
  INSTALLED=$(add_word "$INSTALLED" nginx)
  [ "$APT_UPDATED" = 1 ] || apt_update
  apt_install nginx
  if is_dry; then plan "systemctl enable --now nginx"; else systemctl enable --now nginx; fi
fi

if command -v certbot > /dev/null 2>&1; then
  say "certbot hazır"
else
  INSTALLED=$(add_word "$INSTALLED" certbot)
  [ "$APT_UPDATED" = 1 ] || apt_update
  apt_install certbot
fi

# ---------------------------------------------------------------- kullanıcı ve gruplar

if id -u "$DEPLOY_USER" > /dev/null 2>&1; then
  say "Kullanıcı hazır: $DEPLOY_USER"
else
  if is_dry; then
    plan "useradd -m -s /bin/bash $DEPLOY_USER"
  else
    useradd -m -s /bin/bash "$DEPLOY_USER"
  fi
fi

if getent group docker > /dev/null 2>&1 || grep -q '^docker:' /etc/group 2> /dev/null; then
  :
else
  if is_dry; then plan "groupadd docker"; else groupadd docker; fi
fi
if is_dry; then plan "usermod -aG docker $DEPLOY_USER"; else usermod -aG docker "$DEPLOY_USER"; fi

# ---------------------------------------------------------------- dizinler

mkdir -p "$ROOT" "$ROOT/.sdlc/bin" "$NGINX_ETC/conf.d" "$NGINX_DIR" "$ACME_DIR" "$SUDOERS_DIR"
[ -f "$ROOT/ports.tsv" ] || : > "$ROOT/ports.tsv"
say "Dizinler hazır: $ROOT, $NGINX_DIR, $ACME_DIR"

# ---------------------------------------------------------------- sudoers (yalnız sdlc-remote'un komutları)

SUDOERS="deploy ALL=(root) NOPASSWD: /usr/sbin/nginx -t, /usr/bin/systemctl reload nginx, /usr/bin/certbot certonly --webroot -w $ACME_DIR -d * --non-interactive, /usr/sbin/ufw status, /usr/sbin/ufw allow [0-9]*/tcp"
sudoers_tmp="$SUDOERS_DIR/.sdlc.$$"
printf '%s\n' "$SUDOERS" > "$sudoers_tmp"
chmod 440 "$sudoers_tmp"
if ! "$VISUDO" -cf "$sudoers_tmp" > /dev/null 2>&1; then
  rm -f "$sudoers_tmp"
  die "sudoers dosyası doğrulanamadı (visudo -cf); $SUDOERS_DIR/sdlc yazılmadı."
fi
mv "$sudoers_tmp" "$SUDOERS_DIR/sdlc"
say "sudoers hazır: $SUDOERS_DIR/sdlc"

# ---------------------------------------------------------------- nginx include (yalnız kendi dosyamız)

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
    systemctl reload nginx 2> /dev/null || true
  fi
fi
say "nginx include hazır: $include_file"

# ---------------------------------------------------------------- sdlc-remote (gömülü)

remote_dir="$ROOT/.sdlc/bin"
remote_file="$remote_dir/sdlc-remote"
if [ -n "${SDLC_REMOTE_B64:-}" ]; then
  remote_tmp="$remote_dir/.sdlc-remote.$$"
  if ! decode_b64_to "$SDLC_REMOTE_B64" "$remote_tmp"; then
    rm -f "$remote_tmp"
    die "Gömülü sdlc-remote içeriği çözülemedi (SDLC_REMOTE_B64)."
  fi
  chmod 755 "$remote_tmp"
  mv "$remote_tmp" "$remote_file"
elif [ -f "$remote_file" ]; then
  chmod 755 "$remote_file" 2> /dev/null || true
  say "Mevcut sdlc-remote korunuyor"
else
  die "Gömülü sdlc-remote içeriği yok (SDLC_REMOTE_B64); betiği CLI ile çalıştırın."
fi
printf '%s\n' "$SDLC_SETUP_VERSION" > "$ROOT/.sdlc/setup-version"
say "sdlc-remote kuruldu: $remote_file (kurulum sürümü $SDLC_SETUP_VERSION)"

if ! is_dry; then
  chown -R "$DEPLOY_USER:$DEPLOY_USER" "$ROOT" "$NGINX_DIR" "$ACME_DIR" 2> /dev/null || true
fi

# ---------------------------------------------------------------- certbot hesabı

if [ -d "$LE_DIR/accounts" ] && [ -n "$(ls -A "$LE_DIR/accounts" 2> /dev/null)" ]; then
  say "Let's Encrypt hesabı hazır"
else
  if is_dry; then
    plan "certbot register --agree-tos -m $EMAIL --non-interactive"
  else
    certbot register --agree-tos -m "$EMAIL" --non-interactive || die "Let's Encrypt hesabı açılamadı."
  fi
fi

# ---------------------------------------------------------------- public key

auth_dir=$(dirname "$AUTH")
mkdir -p "$auth_dir"
chmod 700 "$auth_dir" 2> /dev/null || true
if [ ! -f "$AUTH" ]; then (umask 077 && : > "$AUTH"); fi
chmod 600 "$AUTH" 2> /dev/null || true
key_type=${PUBKEY%% *}
rest=${PUBKEY#* }
key_body=${rest%% *}
if awk -v t="$key_type" -v b="$key_body" '{ for (i = 1; i < NF; i++) if ($i == t && $(i + 1) == b) f = 1 } END { exit !f }' "$AUTH"; then
  say "Public key zaten ekli"
else
  if [ -s "$AUTH" ] && [ -n "$(tail -c 1 "$AUTH")" ]; then printf '\n' >> "$AUTH"; fi
  printf '%s\n' "$PUBKEY" >> "$AUTH"
  say "Public key eklendi: $AUTH"
fi
if ! is_dry; then
  chown "$DEPLOY_USER:$DEPLOY_USER" "$AUTH" 2> /dev/null || true
fi

# ---------------------------------------------------------------- mevcut durum (hiçbir şey silinmez)

ports=""
if command -v ss > /dev/null 2>&1; then
  ports=$(ss -ltn 2> /dev/null | awk '{ n = split($4, a, ":"); if (a[n] ~ /^[0-9]+$/) print a[n] }' | sort -n -u | tr '\n' ' ' || true)
elif command -v netstat > /dev/null 2>&1; then
  ports=$(netstat -an 2> /dev/null | awk '$NF == "LISTEN" { n = split($4, a, "."); if (a[n] ~ /^[0-9]+$/) print a[n] }' | sort -n -u | tr '\n' ' ' || true)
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
  containers=$(docker ps --format '{{.Names}}' 2> /dev/null | tr '\n' ' ' || true)
fi

printf '{"ok":true,"os":%s,"installed":%s,"existing":{"ports":%s,"nginxSites":%s,"containers":%s},"rootLoginAdvice":true}\n' \
  "$(json_str "$OS")" "$(json_words "$INSTALLED")" "$(json_nums "$ports")" "$(json_words "$sites")" "$(json_words "$containers")"
