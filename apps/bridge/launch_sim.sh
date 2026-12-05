#!/usr/bin/env bash
# launch_sim.sh — Start one simulated agent (no ROS2) speaking the Terra MQTT contract
#
# Usage:
#   ./launch_sim.sh
#   ./launch_sim.sh type=cart port=8201 fleet=demo
#   ./launch_sim.sh mqtt_host=192.168.1.10 fleet=terra_1
#
# In terra-api, register a robot with « Flotte MQTT » = fleet and the matching
# agent (ugv | brouette | drone).

set -euo pipefail

SIM_ROBOT_ID="00000000-0000-0000-0000-000000000001"
ROBOT_TYPE="ugv"
MQTT_HOST="${MQTT_HOST:-localhost}"
MQTT_PORT="${MQTT_PORT:-1883}"
FLEET="${MQTT_FLEET:-demo}"
PORT=8200

# Parse CLI args
for arg in "$@"; do
  case "$arg" in
    mqtt_host=*) MQTT_HOST="${arg#mqtt_host=}" ;;
    mqtt_port=*) MQTT_PORT="${arg#mqtt_port=}" ;;
    fleet=*)    FLEET="${arg#fleet=}" ;;
    port=*)     PORT="${arg#port=}" ;;
    type=*)     ROBOT_TYPE="${arg#type=}" ;;
    robot_id=*) SIM_ROBOT_ID="${arg#robot_id=}" ;;
  esac
done

BRIDGE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Activate venv if present
if [ -f "$BRIDGE_DIR/.venv/bin/activate" ]; then
  source "$BRIDGE_DIR/.venv/bin/activate"
else
  echo "[SIM] Warning: no .venv found — using system Python"
fi

echo ""
echo "╔══════════════════════════════════════════════════════╗"
echo "║         TerraOS — SIMULATION BRIDGE                 ║"
echo "╠══════════════════════════════════════════════════════╣"
printf "║  Type     : %-39s║\n" "$ROBOT_TYPE"
printf "║  Flotte   : %-39s║\n" "$FLEET"
printf "║  MQTT     : %-39s║\n" "$MQTT_HOST:$MQTT_PORT"
printf "║  Port     : %-39s║\n" "$PORT"
echo "╚══════════════════════════════════════════════════════╝"
echo ""
echo "  → No ROS2 needed; requires the MQTT broker shared with terra-api"
echo ""

cd "$BRIDGE_DIR"

ROBOT_ID="$SIM_ROBOT_ID" \
ROBOT_TYPE="$ROBOT_TYPE" \
MQTT_HOST="$MQTT_HOST" \
MQTT_PORT="$MQTT_PORT" \
MQTT_FLEET="$FLEET" \
BRIDGE_PORT="$PORT" \
  uvicorn sim_bridge:app --host 0.0.0.0 --port "$PORT"
