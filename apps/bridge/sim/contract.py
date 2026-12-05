"""
Contrat MQTT Terra côté simulateur — logique pure, sans réseau.

Les simulateurs publient exactement ce que publie une flotte Faucon réelle
(voir docs/robot-link.md et, côté Faucon, docs/mqtt_contract.md) :

  UGV (agent de référence)                Agents distants (brouette, drone)
  telemetry/ugv/gps      {latitude, …}    telemetry/{agent}/gps      {latitude, …}
  telemetry/ugv/imu      {roll_deg, …}    telemetry/{agent}/imu      idem UGV
  telemetry/ugv/odom     {linear_x, …}    telemetry/{agent}/odom     idem UGV
  telemetry/ugv/battery  {percentage}     telemetry/{agent}/battery  idem UGV
  telemetry/system/mode  {mode}           telemetry/{agent}/mode     {mode}
  telemetry/system/health {level, faults} telemetry/{agent}/health   idem
  telemetry/mission/status {state, …}     telemetry/{agent}/status   {state, …}
  telemetry/{agent}/path   {points: [{lat, lon}]}   (trajet affiché sur la carte)
  telemetry/{agent}/event  {type, msg, timestamp}   (journal d'événements)
  presence/{agent}         {agent_id, status, ts}

Commandes consommées : commands/estop, commands/acknowledge,
commands/ugv/{cmd_vel, mode/request, mode/set, mission/command},
commands/{agent}/mission, mission/ugv.
"""
from __future__ import annotations

import math
import time
from datetime import datetime, timezone
from typing import Any, Iterable, Protocol

# ROBOT_TYPE du simulateur → identifiant d'agent Terra
AGENT_BY_TYPE = {"ugv": "ugv", "cart": "brouette", "brouette": "brouette", "drone": "drone"}

Message = tuple[str, dict, int]   # (suffixe après terra/{fleet}/, payload, qos)


class Sink(Protocol):
    """Destination des messages publiés par un simulateur."""

    def publish(self, suffix: str, payload: dict, qos: int = 0) -> None: ...


class NullSink:
    """Sink par défaut (tests, simulateur sans broker) : ignore tout."""

    def publish(self, suffix: str, payload: dict, qos: int = 0) -> None:
        return None


class RecordingSink:
    """Sink de test : garde les messages publiés."""

    def __init__(self) -> None:
        self.messages: list[Message] = []

    def publish(self, suffix: str, payload: dict, qos: int = 0) -> None:
        self.messages.append((suffix, payload, qos))


def agent_for(robot_type: str) -> str:
    t = (robot_type or "ugv").strip().lower()
    if t not in AGENT_BY_TYPE:
        raise ValueError(f"Unknown ROBOT_TYPE={robot_type!r} (expected ugv|cart|drone)")
    return AGENT_BY_TYPE[t]


def derived_state(st: dict) -> str:
    """
    État d'agent affiché par le panneau mission. COMPLETED reste verrouillé
    jusqu'au prochain départ (l'état COMPLETED brut ne dure qu'un tick).
    """
    if st.get("estop"):
        return "ABORTED"
    if st.get("mission_state") == "PAUSED":
        return "PAUSED"
    if st.get("mission_running"):
        return "RUNNING"
    if st.get("mission_complete"):
        return "COMPLETED"
    return "IDLE"


def compass_to_enu_deg(compass_rad: float) -> float:
    """Cap boussole (0 = nord, sens horaire) → lacet ENU ROS (0 = est, sens trigo)."""
    return (90.0 - math.degrees(compass_rad)) % 360.0


def motion_messages(agent: str, snap: dict) -> list[Message]:
    """Flux rapides (5 Hz) : position, attitude, vitesse."""
    gps: dict[str, Any] = {
        "latitude": snap["lat"], "longitude": snap["lon"],
        "altitude": snap["altitude"],
    }
    if agent == "ugv":
        gps["status"] = 2          # NavSatStatus : fix RTK/augmenté
    else:
        gps["fix"] = 1
    return [
        (f"telemetry/{agent}/gps", gps, 0),
        (f"telemetry/{agent}/imu", {
            "roll_deg": snap["roll_deg"], "pitch_deg": snap["pitch_deg"],
            "yaw_deg": snap["yaw_enu_deg"],
        }, 0),
        (f"telemetry/{agent}/odom", {
            "linear_x": snap["linear_x"], "angular_z": snap["angular_z"],
        }, 0),
    ]


def state_messages(agent: str, snap: dict, st: dict, now: float | None = None) -> list[Message]:
    """Flux lents (1 Hz) : batterie, mode, santé, mission, trajet, présence."""
    ts = time.time() if now is None else now
    state = derived_state(st)
    cur, tot = st.get("current_wp", 0), st.get("total_wp", 0)
    health = {"level": snap["health_level"], "faults": list(snap["faults"])}
    battery = {"percentage": snap["battery"], "voltage": None}
    mode = {"mode": snap["mode"]}

    if agent == "ugv":
        msgs: list[Message] = [
            ("telemetry/ugv/battery", battery, 0),
            ("telemetry/system/mode", mode, 0),
            ("telemetry/system/health", health, 0),
            ("telemetry/mission/status", {
                "state": state, "current_wp": cur, "total_wp": tot,
                "mission_id": st.get("mission_id") or "",
            }, 0),
        ]
    else:
        progress = round(cur / tot * 100) if tot else (100 if state == "COMPLETED" else 0)
        msgs = [
            (f"telemetry/{agent}/battery", battery, 0),
            (f"telemetry/{agent}/mode", mode, 0),
            (f"telemetry/{agent}/health", health, 0),
            (f"telemetry/{agent}/status", {
                "agent_id": agent, "state": state, "current_wp": cur,
                "total_wp": tot, "progress": progress,
            }, 0),
        ]
    msgs.append((f"telemetry/{agent}/path", {"points": list(snap["path"])}, 0))
    msgs.append((f"presence/{agent}", {"agent_id": agent, "status": "online", "ts": ts}, 0))
    return msgs


def event_message(agent: str, type_: str, msg: str) -> Message:
    return (f"telemetry/{agent}/event", {
        "type": type_, "msg": msg,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }, 1)


# ── Commandes TerraOS → simulateur ────────────────────────────────────────────

class Commandable(Protocol):
    def set_estop(self, active: bool) -> dict: ...
    def teleop(self, linear: float, angular: float) -> dict: ...
    def request_mode(self, type_: str) -> dict: ...
    def set_mode(self, mode: str) -> dict: ...
    def command(self, command: str) -> dict: ...
    def load_mission(self, mission_id: str, payload: dict) -> dict: ...


def command_topics() -> Iterable[str]:
    """Suffixes à souscrire (sous terra/{fleet}/)."""
    return ("commands/#", "mission/#")


def apply_command(sim: Commandable, agent: str, suffix: str, payload: dict) -> bool:
    """
    Applique un message de commande au simulateur s'il concerne son agent.
    @returns True si le message a été appliqué.
    """
    if suffix == "commands/estop":
        sim.set_estop(bool(payload.get("active", True)))
        return True
    if suffix == "commands/acknowledge":
        return True        # pas d'ESTOP verrouillé dans le simulateur
    if suffix == "mission/ugv":
        for entry in payload.get("agents") or []:
            if isinstance(entry, dict) and entry.get("id") == agent:
                sim.load_mission(str(payload.get("mission_id", "")),
                                 {"waypoints": entry.get("waypoints") or []})
                return True
        return False
    if agent == "ugv":
        if suffix == "commands/ugv/cmd_vel":
            sim.teleop(_num((payload.get("linear") or {}).get("x")),
                       _num((payload.get("angular") or {}).get("z")))
            return True
        if suffix == "commands/ugv/mode/request":
            sim.request_mode(str(payload.get("type", "")))
            return True
        if suffix == "commands/ugv/mode/set":
            sim.set_mode(str(payload.get("mode", "")))
            return True
        if suffix == "commands/ugv/mission/command":
            sim.command(str(payload.get("cmd", "")))
            return True
        return False
    if suffix == f"commands/{agent}/mission":
        sim.command(str(payload.get("cmd", "")))
        return True
    return False


def _num(v: Any) -> float:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return 0.0
    return n if math.isfinite(n) else 0.0
