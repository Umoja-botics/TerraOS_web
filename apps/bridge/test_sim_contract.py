"""
Tests du contrat MQTT des simulateurs (sim/contract.py) — sans broker.

Run:  python3 test_sim_contract.py      (or: pytest test_sim_contract.py)
"""
import os
os.environ.setdefault("SIM_AUTO_HEALTH", "false")

import math

from sim import make_sim
from sim.contract import (RecordingSink, agent_for, apply_command, compass_to_enu_deg,
                          derived_state, state_messages)


def _tick(sim, full=True):
    sink = RecordingSink()
    sim.attach(sink)
    with sim.lock:
        snap, st = sim.snapshot(), sim.state()
    sim.publish_tick(snap, st if full else None)
    return {suffix: (payload, qos) for suffix, payload, qos in sink.messages}


def test_agent_ids():
    assert agent_for("ugv") == "ugv"
    assert agent_for("cart") == "brouette"
    assert agent_for("drone") == "drone"
    assert make_sim("cart", "x").agent_id == "brouette"


def test_ugv_publishes_faucon_topics():
    msgs = _tick(make_sim("ugv", "x"))
    assert set(msgs) == {
        "telemetry/ugv/gps", "telemetry/ugv/imu", "telemetry/ugv/odom",
        "telemetry/ugv/battery", "telemetry/system/mode", "telemetry/system/health",
        "telemetry/mission/status", "telemetry/ugv/path", "presence/ugv",
    }
    gps, _ = msgs["telemetry/ugv/gps"]
    assert {"latitude", "longitude", "altitude", "status"} <= set(gps)
    assert msgs["telemetry/ugv/battery"][0]["percentage"] == 100.0
    assert msgs["telemetry/mission/status"][0]["state"] == "IDLE"


def test_agent_publishes_own_namespace():
    msgs = _tick(make_sim("drone", "x"))
    assert "telemetry/drone/status" in msgs and "presence/drone" in msgs
    assert not any(s.startswith(("telemetry/ugv/", "telemetry/system/", "telemetry/mission/"))
                   for s in msgs)
    status, _ = msgs["telemetry/drone/status"]
    assert status["agent_id"] == "drone" and status["state"] == "IDLE"


def test_fast_tick_only_motion():
    msgs = _tick(make_sim("ugv", "x"), full=False)
    assert set(msgs) == {"telemetry/ugv/gps", "telemetry/ugv/imu", "telemetry/ugv/odom"}


def test_heading_published_in_ros_enu_convention():
    assert compass_to_enu_deg(0.0) == 90.0               # cap nord → lacet ENU 90°
    assert compass_to_enu_deg(math.pi / 2) == 0.0        # cap est  → lacet ENU 0°


def test_completed_state_stays_latched():
    st = {"mission_running": False, "mission_complete": True, "mission_state": "IDLE"}
    assert derived_state(st) == "COMPLETED"
    assert derived_state({**st, "estop": True}) == "ABORTED"
    snap = {"battery": 50.0, "mode": "STANDBY", "health_level": "OK", "faults": [], "path": []}
    msgs = {s: p for s, p, _ in state_messages("brouette", snap, {**st, "current_wp": 0, "total_wp": 0})}
    assert msgs["telemetry/brouette/status"]["progress"] == 100


def test_event_published_by_the_robot():
    sim = make_sim("ugv", "x")
    sink = RecordingSink()
    sim.attach(sink)
    sim.push_event("warn", "GPS dégradé")
    (suffix, payload, qos), = sink.messages
    assert suffix == "telemetry/ugv/event" and qos == 1
    assert payload["type"] == "warn" and payload["msg"] == "GPS dégradé"


def test_estop_applies_to_every_agent():
    for robot_type in ("ugv", "cart", "drone"):
        sim = make_sim(robot_type, "x")
        assert apply_command(sim, sim.agent_id, "commands/estop", {"active": True})
        assert sim.state()["estop"] is True and sim.state()["mode"] == "ESTOP"
        apply_command(sim, sim.agent_id, "commands/estop", {"active": False})
        assert sim.state()["estop"] is False


def test_ugv_only_commands_ignored_by_agents():
    drone = make_sim("drone", "x")
    assert not apply_command(drone, "drone", "commands/ugv/cmd_vel", {"linear": {"x": 1.0}})
    assert not apply_command(drone, "drone", "commands/ugv/mission/command", {"cmd": "START"})
    ugv = make_sim("ugv", "x")
    assert apply_command(ugv, "ugv", "commands/ugv/mode/request", {"type": "REQUEST_TELEOP"})
    assert ugv.state()["mode"] == "TELEOP"
    assert apply_command(ugv, "ugv", "commands/ugv/cmd_vel", {"linear": {"x": 0.4}, "angular": {"z": "bad"}})
    assert ugv.linear_x == 0.4 and ugv.angular_z == 0.0


def test_mission_commands_routed_per_agent():
    ugv = make_sim("ugv", "x")
    assert apply_command(ugv, "ugv", "commands/ugv/mission/command", {"cmd": "START"})
    assert ugv.state()["mission_running"] is True
    cart = make_sim("cart", "x")
    assert not apply_command(cart, "brouette", "commands/drone/mission", {"cmd": "CANCEL"})
    cart.patrol()
    assert apply_command(cart, "brouette", "commands/brouette/mission", {"cmd": "PAUSE"})
    assert cart.state()["mission_state"] == "PAUSED"


def test_mission_load_takes_own_agent_entry():
    sim = make_sim("ugv", "x")
    profile = {"mission_id": "m-1", "agents": [
        {"id": "drone", "waypoints": [{"lat": 0, "lon": 0}]},
        {"id": "ugv", "waypoints": [{"lat": 1, "lon": 1}, {"lat": 2, "lon": 2}]},
    ]}
    assert apply_command(sim, "ugv", "mission/ugv", profile)
    st = sim.state()
    assert st["mission_id"] == "m-1" and st["total_wp"] == 2
    cart = make_sim("cart", "x")
    assert not apply_command(cart, "brouette", "mission/ugv", profile)


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t()
    print(f"OK — {len(tests)} tests")
