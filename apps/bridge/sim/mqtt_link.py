"""
Lien MQTT d'un simulateur : publie sous terra/{fleet}/… et reçoit les commandes.

Configuration (variables d'environnement) :
  MQTT_HOST      broker (défaut localhost)
  MQTT_PORT      port (défaut 1883)
  MQTT_USERNAME  compte (optionnel)
  MQTT_PASSWORD  mot de passe (optionnel)
  MQTT_CA_FILE   CA du broker → active TLS (optionnel)
  MQTT_FLEET     flotte de démo (défaut « demo »)

Reconnexion automatique ; les messages publiés hors connexion sont perdus
(télémétrie : la suivante arrive dans 200 ms).
"""
from __future__ import annotations

import json
import logging
import os
import re
from typing import Callable

import paho.mqtt.client as mqtt

from .contract import command_topics

log = logging.getLogger("sim_mqtt")

FLEET_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

CommandHandler = Callable[[str, dict], None]


class MqttLink:
    def __init__(self, agent: str, on_command: CommandHandler, fleet: str | None = None):
        self.fleet = fleet or os.environ.get("MQTT_FLEET", "demo")
        if not FLEET_RE.match(self.fleet):
            raise ValueError(f"MQTT_FLEET invalide : {self.fleet!r}")
        self.agent = agent
        self.on_command = on_command
        self.host = os.environ.get("MQTT_HOST", "localhost")
        self.port = int(os.environ.get("MQTT_PORT", "1883"))
        self.connected = False
        self._prefix = f"terra/{self.fleet}/"

        self.client = mqtt.Client(
            mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"terra-sim-{self.fleet}-{agent}",
        )
        user = os.environ.get("MQTT_USERNAME")
        if user:
            self.client.username_pw_set(user, os.environ.get("MQTT_PASSWORD") or None)
        ca = os.environ.get("MQTT_CA_FILE")
        if ca:
            self.client.tls_set(ca_certs=ca)
        self.client.reconnect_delay_set(min_delay=1, max_delay=10)
        self.client.on_connect = self._on_connect
        self.client.on_disconnect = self._on_disconnect
        self.client.on_message = self._on_message

    def start(self) -> None:
        log.info("MQTT %s:%d — flotte %s, agent %s", self.host, self.port, self.fleet, self.agent)
        self.client.connect_async(self.host, self.port, keepalive=15)
        self.client.loop_start()

    def stop(self) -> None:
        self.client.loop_stop()
        self.client.disconnect()

    def publish(self, suffix: str, payload: dict, qos: int = 0) -> None:
        if not self.connected:
            return
        self.client.publish(self._prefix + suffix, json.dumps(payload), qos=qos)

    # ── Callbacks paho ────────────────────────────────────────────────────────

    def _on_connect(self, client, userdata, flags, reason_code, properties) -> None:
        if reason_code.is_failure:
            log.warning("MQTT connexion refusée : %s", reason_code)
            return
        self.connected = True
        for suffix in command_topics():
            client.subscribe(self._prefix + suffix, qos=1)
        log.info("MQTT connecté — commandes sur %s{%s}", self._prefix, ",".join(command_topics()))

    def _on_disconnect(self, client, userdata, flags, reason_code, properties) -> None:
        self.connected = False
        log.warning("MQTT déconnecté (%s) — reconnexion automatique", reason_code)

    def _on_message(self, client, userdata, msg) -> None:
        if not msg.topic.startswith(self._prefix):
            return
        try:
            payload = json.loads(msg.payload.decode("utf-8") or "{}")
        except (UnicodeDecodeError, json.JSONDecodeError):
            log.warning("commande illisible sur %s", msg.topic)
            return
        if not isinstance(payload, dict):
            return
        try:
            self.on_command(msg.topic[len(self._prefix):], payload)
        except Exception:  # noqa: BLE001 — une commande ne doit pas tuer la boucle paho
            log.exception("commande %s en échec", msg.topic)
