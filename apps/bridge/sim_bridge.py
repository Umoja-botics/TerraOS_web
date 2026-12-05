"""
terra-sim — robot simulé (sans ROS2) qui parle le contrat MQTT Terra.

Un processus = un agent d'une flotte de démo. ROBOT_TYPE choisit l'agent
incarné (ugv | cart → brouette | drone). Le simulateur publie sous
terra/{MQTT_FLEET}/… exactement comme une flotte Faucon réelle et reçoit les
commandes TerraOS par MQTT : ni l'API ni le web ne savent qu'il est simulé.

L'API HTTP restante (/sim/*, /health) est le banc de test piloté par le
scenario player ; ce n'est pas un lien robot.

Lancement :
    ROBOT_TYPE=ugv MQTT_HOST=localhost MQTT_FLEET=demo \
        uvicorn sim_bridge:app --host 0.0.0.0 --port 8200
Ou : ./launch_sim.sh / ./launch_demo.sh
"""
import logging
import os
import threading
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from sim import CartSim, DroneSim, UgvSim, make_sim
from sim.contract import apply_command
from sim.mqtt_link import MqttLink

logging.basicConfig(level=logging.INFO, format="%(asctime)s [SIM] %(message)s")
log = logging.getLogger("sim_bridge")

# ── Config ────────────────────────────────────────────────────────────────────

ROBOT_ID   = os.environ.get("ROBOT_ID", "00000000-0000-0000-0000-000000000001")
ROBOT_TYPE = os.environ.get("ROBOT_TYPE", "ugv")
# BRIDGE_PORT for local dev, PORT is injected by hosting platforms.
PORT       = int(os.environ.get("BRIDGE_PORT") or os.environ.get("PORT", "8200"))

robot = make_sim(ROBOT_TYPE, ROBOT_ID)
link = MqttLink(robot.agent_id,
                on_command=lambda suffix, payload: apply_command(robot, robot.agent_id, suffix, payload))
robot.attach(link)


@asynccontextmanager
async def lifespan(app: FastAPI):
    link.start()
    threading.Thread(target=robot.run, daemon=True).start()
    yield
    link.stop()


app = FastAPI(title=f"terra-sim ({robot.agent_id})", version="3.0.0", lifespan=lifespan)


# ── Banc de test (scenario player) ────────────────────────────────────────────

class GotoCmd(BaseModel):
    lat: float
    lon: float

class SurveyCmd(BaseModel):
    area: dict = {}

class InjectCmd(BaseModel):
    effect: str
    duration: float = 0.0
    message: str = ""

class SimMissionCmd(BaseModel):
    command: str

class SimEstopCmd(BaseModel):
    active: bool = True

class SimEventCmd(BaseModel):
    type: str = "system"
    msg: str


@app.get("/sim/state")
def sim_state():
    return robot.state()


@app.post("/sim/reset")
def sim_reset():
    return robot.reset()


@app.post("/sim/command")
def sim_command(cmd: SimMissionCmd):
    """START / PAUSE / RESUME / CANCEL décidé par le scénario."""
    return robot.command(cmd.command)


@app.post("/sim/estop")
def sim_estop(cmd: SimEstopCmd = SimEstopCmd()):
    return robot.set_estop(cmd.active)


@app.post("/sim/event")
def sim_event(cmd: SimEventCmd):
    """Événement narratif du scénario → publié comme événement du robot."""
    robot.push_event(cmd.type, cmd.msg)
    return {"ok": True}


@app.post("/sim/inject")
def sim_inject(cmd: InjectCmd):
    return robot.inject(cmd.effect, cmd.duration, cmd.message)


@app.post("/sim/transfer")
def sim_transfer():
    if not isinstance(robot, UgvSim):
        raise HTTPException(400, "transfer is only available on a ugv sim")
    return robot.transfer()


@app.post("/sim/goto")
def sim_goto(cmd: GotoCmd):
    if not isinstance(robot, CartSim):
        raise HTTPException(400, "goto is only available on a cart sim")
    return robot.goto(cmd.lat, cmd.lon)


@app.post("/sim/patrol")
def sim_patrol():
    if not isinstance(robot, CartSim):
        raise HTTPException(400, "patrol is only available on a cart sim")
    return robot.patrol()


@app.post("/sim/survey")
def sim_survey(cmd: SurveyCmd = SurveyCmd()):
    if not isinstance(robot, DroneSim):
        raise HTTPException(400, "survey is only available on a drone sim")
    return robot.survey(cmd.area or None)


@app.post("/sim/return_base")
def sim_return_base():
    if not hasattr(robot, "return_base"):
        raise HTTPException(400, "return_base is not available on this sim")
    return robot.return_base()


# ── Santé ─────────────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    s = robot.state()
    return {"status": "ok", "simulation": True, "ros2": False,
            "mqtt": link.connected, "fleet": link.fleet, "agent": robot.agent_id,
            "robot_id": ROBOT_ID, "type": robot.robot_type,
            "mode": s["mode"], "battery": s["battery"]}


if __name__ == "__main__":
    uvicorn.run("sim_bridge:app", host="0.0.0.0", port=PORT, reload=False)
