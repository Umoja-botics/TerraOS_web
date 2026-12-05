import { agentGps, batteryFraction, enuToGps, routeTelemetry, sourceAgent } from './mqtt-telemetry-router';

describe('Contrat MQTT — télémétrie', () => {
  it('GPS UGV → telemetry.gps', () => {
    expect(routeTelemetry('telemetry/ugv/gps', { latitude: 48.1, longitude: 2.3, altitude: 50, status: 2 })).toEqual([
      { scope: 'ugv', action: { kind: 'telemetry', data: { gps: { lat: 48.1, lon: 2.3, altitude: 50, fix: 2 } } } },
    ]);
  });

  it('IMU en degrés → radians', () => {
    const [r] = routeTelemetry('telemetry/ugv/imu', { roll_deg: 180, pitch_deg: 0, yaw_deg: 90 });
    const imu = (r.action as unknown as { data: { imu: Record<string, number> } }).data.imu;
    expect(imu.roll).toBeCloseTo(Math.PI);
    expect(imu.yaw).toBeCloseTo(Math.PI / 2);
  });

  it('batterie en % ou en fraction', () => {
    expect(batteryFraction(87)).toBeCloseTo(0.87);
    expect(batteryFraction(0.5)).toBe(0.5);
    expect(batteryFraction(undefined)).toBeNull();
    expect(batteryFraction('abc')).toBeNull();
  });

  it('mode système → status.mode en majuscules', () => {
    expect(routeTelemetry('telemetry/system/mode', { mode: 'estop' })[0].action)
      .toEqual({ kind: 'status', data: { mode: 'ESTOP', connected: true } });
  });

  it('datum : diffusé à l\'UGV et mémorisé pour la flotte', () => {
    const routes = routeTelemetry('telemetry/ugv/datum', { latitude: 1, longitude: 2 });
    expect(routes.map((r) => r.action.kind)).toEqual(['telemetry', 'datum']);
    expect(routes[1]).toEqual({ scope: 'fleet', action: { kind: 'datum', lat: 1, lon: 2 } });
  });

  it('statut d\'un agent distant → carte agent sur l\'UGV et sur le robot de l\'agent', () => {
    const routes = routeTelemetry('telemetry/drone/status', { state: 'RUNNING' });
    expect(routes.map((r) => r.scope)).toEqual(['ugv', 'drone']);
    expect(routes.every((r) => r.action.kind === 'agent_status')).toBe(true);
  });

  it('autres flux agent → telemetry {stream: payload} sur le robot de l\'agent', () => {
    expect(routeTelemetry('telemetry/brouette/load', { kg: 40 })).toEqual([
      { scope: 'brouette', action: { kind: 'telemetry', data: { load: { kg: 40 } } } },
    ]);
  });

  it('flux communs : mêmes conversions pour un agent que pour l\'UGV', () => {
    expect(routeTelemetry('telemetry/brouette/battery', { percentage: 40 })).toEqual([
      { scope: 'brouette', action: { kind: 'status', data: { battery: 0.4, voltage: undefined, connected: true } } },
    ]);
    const [imu] = routeTelemetry('telemetry/drone/imu', { roll_deg: 0, pitch_deg: 0, yaw_deg: 90 });
    expect(imu.scope).toBe('drone');
    expect((imu.action as unknown as { data: { imu: { yaw: number } } }).data.imu.yaw).toBeCloseTo(Math.PI / 2);
    expect(routeTelemetry('telemetry/drone/odom', { linear_x: 2, angular_z: 0.1 })).toEqual([
      { scope: 'drone', action: { kind: 'telemetry', data: { velocity: { linear: 2, angular: 0.1 } } } },
    ]);
    expect(routeTelemetry('telemetry/drone/mode', { mode: 'mission' })).toEqual([
      { scope: 'drone', action: { kind: 'status', data: { mode: 'MISSION', connected: true } } },
    ]);
    expect(routeTelemetry('telemetry/brouette/health', { level: 'WARNING', faults: [] })).toEqual([
      { scope: 'brouette', action: { kind: 'health', data: { level: 'WARNING', faults: [] } } },
    ]);
  });

  it('trajet : points {lat, lon} valides uniquement, pour tout agent', () => {
    expect(routeTelemetry('telemetry/ugv/path', { points: [{ lat: 1, lon: 2 }, { lat: 'x' }, null] })).toEqual([
      { scope: 'ugv', action: { kind: 'telemetry', data: { path: [{ lat: 1, lon: 2 }] } } },
    ]);
    expect(routeTelemetry('telemetry/drone/path', {})).toEqual([
      { scope: 'drone', action: { kind: 'telemetry', data: { path: [] } } },
    ]);
  });

  it('événement : type borné au journal, horodatage par défaut', () => {
    const [route] = routeTelemetry('telemetry/ugv/event', { type: 'inconnu', msg: 'Bac plein' });
    expect(route.scope).toBe('ugv');
    expect(route.action).toEqual({ kind: 'event', data: { type: 'system', msg: 'Bac plein', timestamp: expect.any(String) } });
  });

  it('mode et santé UGV restent sur telemetry/system/*', () => {
    expect(routeTelemetry('telemetry/ugv/mode', { mode: 'X' })).toEqual([]);
    expect(routeTelemetry('telemetry/ugv/health', {})).toEqual([]);
  });

  it('présence et topics inconnus', () => {
    expect(routeTelemetry('presence/drone', {})).toEqual([{ scope: 'drone', action: { kind: 'seen' } }]);
    expect(routeTelemetry('telemetry/mission/enu_paths', {})).toEqual([]);
    expect(routeTelemetry('presence/../x', {})).toEqual([]);
  });
});

describe('Agent émetteur (présence)', () => {
  it.each([
    ['telemetry/ugv/gps', 'ugv'], ['telemetry/system/health', 'ugv'], ['telemetry/mission/status', 'ugv'],
    ['telemetry/drone/status', 'drone'], ['presence/brouette', 'brouette'], ['telemetry/other/x', null],
  ])('%s → %s', (suffix, agent) => {
    expect(sourceAgent(suffix)).toBe(agent);
  });
});

describe('GPS des agents distants', () => {
  const datum = { lat: 48.0, lon: 2.0 };

  it('WGS-84 transmis tel quel', () => {
    expect(agentGps({ latitude: 48.1, longitude: 2.1, altitude: 30 }, undefined))
      .toEqual({ lat: 48.1, lon: 2.1, altitude: 30, fix: 1 });
  });

  it('ENU converti avec le datum (≈111 km par degré de latitude)', () => {
    const gps = agentGps({ x: 0, y: 111_195, z: 12 }, datum)!;
    expect(gps.lat as number).toBeCloseTo(49.0, 3);
    expect(gps.lon).toBe(2.0);
    expect(gps.altitude).toBe(12);
    const { lon } = enuToGps(1000, 0, datum.lat, datum.lon);
    expect(lon).toBeGreaterThan(2.0);
  });

  it('ENU sans datum → inconvertible', () => {
    expect(agentGps({ x: 1, y: 2 }, undefined)).toBeNull();
  });
});
