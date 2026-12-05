import os

ROBOT_ID    = os.environ.get("ROBOT_ID", "robot-01")
API_URL     = os.environ.get("TERRA_API_URL", "http://localhost:4000")
BRIDGE_PORT = int(os.environ.get("BRIDGE_PORT", "8100"))

# Token robot → API (généré dans TerraOS : Paramètres → Robots → Générer un token).
# Envoyé dans l'en-tête X-Robot-Token sur chaque POST vers terra-api.
# Les simulateurs démo utilisent SIM_ROBOT_TOKEN (accepté seulement en DEMO_MODE).
ROBOT_TOKEN = os.environ.get("ROBOT_TOKEN") or os.environ.get("SIM_ROBOT_TOKEN") or ""
ROBOT_TOKEN_HEADER = "X-Robot-Token"


def api_headers() -> dict:
    """En-têtes d'authentification pour les appels bridge → terra-api."""
    return {ROBOT_TOKEN_HEADER: ROBOT_TOKEN} if ROBOT_TOKEN else {}

# MQTT est le seul transport — le bridge se connecte toujours au broker Mosquitto.
MQTT_HOST     = os.environ.get("MQTT_HOST", "localhost")
MQTT_PORT     = int(os.environ.get("MQTT_PORT", "1883"))

# MQTT_ROBOT_ID = namespace MQTT (terra/{MQTT_ROBOT_ID}/...).
# Doit correspondre au robot_id configuré dans agv_bridge / mission_bridge.
MQTT_ROBOT_ID = os.environ.get("MQTT_ROBOT_ID", ROBOT_ID)
