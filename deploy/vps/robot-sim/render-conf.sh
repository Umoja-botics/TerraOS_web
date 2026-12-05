#!/bin/sh
# Rend mosquitto.conf.template (substitution des ${VAR}) puis lance mosquitto.
# Les valeurs ne doivent contenir ni « | » ni « & » : les mots de passe générés
# par scripts/mqtt-user.sh sont alphanumériques.
set -eu

render() {
  sed \
    -e "s|\${FLEET}|${FLEET}|g" \
    -e "s|\${MQTT_HOST}|${MQTT_HOST}|g" \
    -e "s|\${MQTT_PORT}|${MQTT_PORT}|g" \
    -e "s|\${ROBOT_MQTT_PASSWORD}|${ROBOT_MQTT_PASSWORD}|g" \
    -e "s|\${LOCAL_PORT}|${LOCAL_PORT}|g" \
    "$1"
}

render /mosquitto/template.conf > /tmp/mosquitto.conf
exec mosquitto -c /tmp/mosquitto.conf
