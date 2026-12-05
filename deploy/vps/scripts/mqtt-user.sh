#!/usr/bin/env bash
# Crée ou met à jour un compte MQTT (mosquitto/passwd) puis recharge le broker.
#
#   ./scripts/mqtt-user.sh terra-api "$MQTT_API_PASSWORD"   # compte de l'API
#   ./scripts/mqtt-user.sh terra_1                          # robot : nom = fleet
#
# Sans mot de passe fourni, un mot de passe aléatoire est généré et affiché
# une seule fois : le reporter dans la config du robot.
# Les droits viennent de mosquitto/acl (un robot n'accède qu'à terra/<fleet>/…).
# passwd appartient à l'uid mosquitto (1883, mode 600) : mosquitto 2.1 le lit après
# avoir cédé ses privilèges. On l'édite donc via docker.
set -euo pipefail
cd "$(dirname "$0")/.."

USER_NAME="${1:?usage : mqtt-user.sh <utilisateur|fleet> [mot_de_passe]}"
if [[ ! "$USER_NAME" =~ ^[A-Za-z0-9_-]{1,64}$ ]]; then
  echo "Nom invalide : lettres, chiffres, _ ou - (64 max) — c'est aussi le fleet MQTT" >&2
  exit 1
fi
PASSWORD="${2:-$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)}"
GENERATED=$([[ -z "${2:-}" ]] && echo yes || echo no)

# Identifiants passés par variables d'environnement : aucune interprétation shell.
docker run --rm -e MQTT_U="$USER_NAME" -e MQTT_P="$PASSWORD" -v "$PWD/mosquitto:/work" eclipse-mosquitto:2 \
  sh -c 'touch /work/passwd && chmod 600 /work/passwd \
         && mosquitto_passwd -b /work/passwd "$MQTT_U" "$MQTT_P" 2>/dev/null \
         && chown 1883:1883 /work/passwd'

if docker compose ps --status running mqtt 2>/dev/null | grep -q mqtt; then
  docker compose kill -s HUP mqtt >/dev/null && echo "Broker rechargé."
fi

echo "Compte MQTT « $USER_NAME » enregistré."
if [[ "$GENERATED" == yes ]]; then
  echo "Mot de passe (affiché une seule fois) : $PASSWORD"
fi
