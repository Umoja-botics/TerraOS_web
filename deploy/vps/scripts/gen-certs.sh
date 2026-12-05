#!/usr/bin/env bash
# Génère une CA privée et le certificat TLS du broker MQTT (mosquitto/certs/).
#
#   ./scripts/gen-certs.sh                 # utilise MQTT_PUBLIC_HOST de .env
#   ./scripts/gen-certs.sh mqtt.example.com
#
# La CA (ca.crt) est à copier sur chaque robot : il vérifie ainsi l'identité
# du broker. La clé de la CA (ca.key) ne quitte pas le serveur.
# Ne régénère pas une CA existante (les robots devraient tous être mis à jour).
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${1:-}"
if [[ -z "$HOST" && -f .env ]]; then
  HOST="$(grep -E '^MQTT_PUBLIC_HOST=' .env | cut -d= -f2- || true)"
fi
HOST="${HOST:-localhost}"
DIR=mosquitto/certs
DAYS_CA=3650
DAYS_SERVER=825
mkdir -p "$DIR"
umask 077

# La clé du broker appartient à l'uid mosquitto (1883) : la rendre à
# l'utilisateur courant le temps de la régénérer.
as_owner() { docker run --rm -v "$PWD/$DIR:/c" eclipse-mosquitto:2 chown "$1" /c/server.key; }
[[ -f "$DIR/server.key" && ! -w "$DIR/server.key" ]] && as_owner "$(id -u):$(id -g)"

if [[ ! -f "$DIR/ca.key" ]]; then
  openssl req -x509 -new -nodes -newkey rsa:4096 -sha256 -days "$DAYS_CA" \
    -keyout "$DIR/ca.key" -out "$DIR/ca.crt" -subj "/CN=TerraOS MQTT CA" 2>/dev/null
  echo "CA créée : $DIR/ca.crt"
else
  echo "CA existante conservée : $DIR/ca.crt"
fi

# SAN : nom public + noms utilisés en local / dans le réseau docker
if [[ "$HOST" =~ ^[0-9.]+$ ]]; then SAN_HOST="IP:$HOST"; else SAN_HOST="DNS:$HOST"; fi
SAN="$SAN_HOST,DNS:mqtt"
[[ "$HOST" != localhost ]] && SAN="$SAN,DNS:localhost"
[[ "$HOST" != 127.0.0.1 ]] && SAN="$SAN,IP:127.0.0.1"

openssl req -new -nodes -newkey rsa:2048 -sha256 \
  -keyout "$DIR/server.key" -out "$DIR/server.csr" -subj "/CN=$HOST" 2>/dev/null
openssl x509 -req -in "$DIR/server.csr" -CA "$DIR/ca.crt" -CAkey "$DIR/ca.key" -CAcreateserial \
  -out "$DIR/server.crt" -days "$DAYS_SERVER" -sha256 \
  -extfile <(printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\n' "$SAN") 2>/dev/null
rm -f "$DIR/server.csr"

# Clés en 600. mosquitto 2.1 lit la sienne après avoir cédé ses privilèges :
# elle appartient donc à son uid (1883). La clé de la CA reste à l'utilisateur.
chmod 644 "$DIR/ca.crt" "$DIR/server.crt"
chmod 600 "$DIR/server.key" "$DIR/ca.key"
as_owner 1883:1883

echo "Certificat broker : $DIR/server.crt  (SAN : $SAN)"
echo "À copier sur chaque robot : $DIR/ca.crt"
