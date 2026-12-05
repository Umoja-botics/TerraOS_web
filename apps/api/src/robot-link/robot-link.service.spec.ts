import { RobotLinkService } from './robot-link.service';
import type { RobotEntity } from '../robots/robot.entity';
import * as http from './http-bridge.transport';

function robot(partial: Partial<RobotEntity>): RobotEntity {
  return { id: 'r1', mqttFleet: null, mqttAgent: null, bridgeUrl: null, ...partial } as RobotEntity;
}

function makeLink(connected = true) {
  const mqtt = {
    publish: jest.fn().mockResolvedValue(connected ? { ok: true } : { ok: false, error: 'mqtt_disconnected' }),
  };
  const robots = { findById: jest.fn() };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const link = new RobotLinkService(robots as any, mqtt as any);
  return { link, mqtt, robots };
}

describe('RobotLinkService — choix du transport', () => {
  afterEach(() => jest.restoreAllMocks());

  it('mqttFleet défini → MQTT (prioritaire sur bridgeUrl)', async () => {
    const { link, mqtt } = makeLink();
    const httpSpy = jest.spyOn(http, 'sendViaHttpBridge');
    const res = await link.sendToRobot(robot({ mqttFleet: 'terra_1', bridgeUrl: 'http://x' }), { kind: 'estop', active: true });
    expect(res.ok).toBe(true);
    expect(mqtt.publish).toHaveBeenCalledWith('terra_1', [{ suffix: 'commands/estop', payload: { active: true }, qos: 1 }]);
    expect(httpSpy).not.toHaveBeenCalled();
  });

  it('sans fleet → bridge HTTP legacy', async () => {
    const { link, mqtt } = makeLink();
    const httpSpy = jest.spyOn(http, 'sendViaHttpBridge').mockResolvedValue({ ok: true });
    await link.sendToRobot(robot({ bridgeUrl: 'http://bridge:8100' }), { kind: 'acknowledge' });
    expect(httpSpy).toHaveBeenCalledWith('http://bridge:8100', { kind: 'acknowledge' });
    expect(mqtt.publish).not.toHaveBeenCalled();
  });

  it('ni fleet ni bridge → bridge_unavailable', async () => {
    const { link } = makeLink();
    expect(await link.sendToRobot(robot({}), { kind: 'acknowledge' })).toEqual({ ok: false, error: 'bridge_unavailable' });
  });

  it('broker déconnecté → erreur remontée (pas de mise en file)', async () => {
    const { link } = makeLink(false);
    const res = await link.sendToRobot(robot({ mqttFleet: 'f' }), { kind: 'estop', active: false });
    expect(res).toEqual({ ok: false, error: 'mqtt_disconnected' });
  });

  it('robot drone : téléop et modes refusés', async () => {
    const { link, mqtt } = makeLink();
    const drone = robot({ mqttFleet: 'f', mqttAgent: 'drone' });
    expect(await link.sendToRobot(drone, { kind: 'teleop', linear: 0, angular: 0 })).toEqual({ ok: false, error: 'unsupported_for_agent' });
    expect(mqtt.publish).not.toHaveBeenCalled();
  });
});

describe('RobotLinkService — commandes de mission', () => {
  it('START « all » : agents distants ignorés, UGV différé puis libéré par le coordinator', async () => {
    const { link, mqtt } = makeLink();
    const ugv = robot({ mqttFleet: 'f' });
    await link.sendToRobot(ugv, { kind: 'mission_load', agentId: 'ugv', missionId: 'm', payload: {} });
    mqtt.publish.mockClear();

    await link.sendToRobot(ugv, { kind: 'mission_command', agentId: 'all', command: 'START' });
    expect(mqtt.publish).toHaveBeenCalledWith('f', []);   // rien n'est parti

    await link.onMissionStatus('f', 'IDLE', 4);
    expect(mqtt.publish).toHaveBeenLastCalledWith('f', [{ suffix: 'commands/ugv/mission/command', payload: { cmd: 'START' }, qos: 1 }]);
  });

  it('PAUSE « all » depuis l\'UGV → les trois agents', async () => {
    const { link, mqtt } = makeLink();
    await link.sendToRobot(robot({ mqttFleet: 'f' }), { kind: 'mission_command', agentId: 'all', command: 'PAUSE' });
    expect(mqtt.publish.mock.calls[0][1].map((m: { suffix: string }) => m.suffix)).toEqual([
      'commands/ugv/mission/command', 'commands/drone/mission', 'commands/brouette/mission',
    ]);
  });

  it('« all » depuis un robot drone → seulement son agent', async () => {
    const { link, mqtt } = makeLink();
    await link.sendToRobot(robot({ mqttFleet: 'f', mqttAgent: 'drone' }), { kind: 'mission_command', agentId: 'all', command: 'CANCEL' });
    expect(mqtt.publish.mock.calls[0][1]).toEqual([{ suffix: 'commands/drone/mission', payload: { cmd: 'CANCEL' }, qos: 1 }]);
  });
});
