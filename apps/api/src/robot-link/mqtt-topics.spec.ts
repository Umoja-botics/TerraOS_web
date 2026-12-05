import {
  commandToMessages, isValidFleet, missionCommandMessages, parseTopic, TELEOP_LIMITS, topic,
} from './mqtt-topics';

describe('Contrat MQTT — commandes', () => {
  it('téléop : saturée et en QoS 0', () => {
    const [m] = commandToMessages({ kind: 'teleop', linear: 5, angular: -9 });
    expect(m).toEqual({
      suffix: 'commands/ugv/cmd_vel',
      payload: { linear: { x: TELEOP_LIMITS.linearMax }, angular: { z: -TELEOP_LIMITS.angular } },
      qos: 0,
    });
    const [back] = commandToMessages({ kind: 'teleop', linear: -5, angular: 0 });
    expect((back.payload.linear as { x: number }).x).toBe(TELEOP_LIMITS.linearMin);
  });

  it('e-stop et acquittement : QoS 1, topics flotte', () => {
    expect(commandToMessages({ kind: 'estop', active: true }))
      .toEqual([{ suffix: 'commands/estop', payload: { active: true }, qos: 1 }]);
    expect(commandToMessages({ kind: 'acknowledge' }))
      .toEqual([{ suffix: 'commands/acknowledge', payload: {}, qos: 1 }]);
  });

  it('REQUEST_AUTO est normalisé en REQUEST_AUTONOMOUS', () => {
    expect(commandToMessages({ kind: 'mode_request', type: 'request_auto' })[0].payload)
      .toEqual({ type: 'REQUEST_AUTONOMOUS' });
  });

  it('chargement de mission : format unifié mission_bridge', () => {
    const [m] = commandToMessages({
      kind: 'mission_load', agentId: 'drone', missionId: 'm1',
      payload: { task: 'inspection', waypoints: [{ latitude: 1, longitude: 2 }] },
    });
    expect(m).toEqual({
      suffix: 'mission/ugv',
      payload: { mission_id: 'm1', agents: [{ id: 'drone', task: 'inspection', waypoints: [{ latitude: 1, longitude: 2 }] }] },
      qos: 1,
    });
  });

  it('agents distants : seulement PAUSE/RESUME/CANCEL (démarrage au chargement)', () => {
    expect(missionCommandMessages('drone', 'start')).toEqual([]);
    expect(missionCommandMessages('brouette', 'abort'))
      .toEqual([{ suffix: 'commands/brouette/mission', payload: { cmd: 'CANCEL' }, qos: 1 }]);
    expect(missionCommandMessages('ugv', 'START'))
      .toEqual([{ suffix: 'commands/ugv/mission/command', payload: { cmd: 'START' }, qos: 1 }]);
  });
});

describe('Contrat MQTT — topics', () => {
  it('refuse un fleet contenant un joker ou un séparateur', () => {
    expect(isValidFleet('terra_1')).toBe(true);
    for (const bad of ['a/b', '+', '#', '', 'x'.repeat(65)]) expect(isValidFleet(bad)).toBe(false);
  });

  it('parseTopic / topic sont réciproques', () => {
    expect(parseTopic(topic('terra_1', 'telemetry/ugv/gps'))).toEqual({ fleet: 'terra_1', suffix: 'telemetry/ugv/gps' });
    expect(parseTopic('other/terra_1/x')).toBeNull();
  });
});
