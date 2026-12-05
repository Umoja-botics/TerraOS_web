import { MqttTelemetryService } from './mqtt-telemetry.service';
import type { RobotEntity } from '../robots/robot.entity';

const UGV = { id: 'ugv-1', mqttFleet: 'f', mqttAgent: null } as RobotEntity;
const DRONE = { id: 'drone-1', mqttFleet: 'f', mqttAgent: 'drone' } as RobotEntity;

function setup(robots: RobotEntity[] = [UGV, DRONE]) {
  const ingest = {
    status: jest.fn(), telemetry: jest.fn(), health: jest.fn(),
    mission: jest.fn().mockResolvedValue(undefined), agentStatus: jest.fn(), event: jest.fn(),
  };
  const link = { onMissionStatus: jest.fn().mockResolvedValue(undefined) };
  const reports = { ingest: jest.fn().mockResolvedValue({}) };
  const missions = { findById: jest.fn().mockResolvedValue({ name: 'Inspection serre' }) };
  const robotsSvc = { findByFleet: jest.fn().mockResolvedValue(robots), updateLastSeen: jest.fn().mockResolvedValue(undefined) };
  const config = { get: () => '5' };
  const service = new MqttTelemetryService(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    config as any, {} as any, link as any, ingest as any, robotsSvc as any, missions as any, reports as any,
  );
  const send = (suffix: string, payload: object, retained = false) =>
    service.handle(`terra/f/${suffix}`, Buffer.from(JSON.stringify(payload)), retained);
  return { service, ingest, link, reports, send, robotsSvc };
}

describe('MqttTelemetryService', () => {
  it('GPS UGV → robot UGV uniquement, et le robot passe connecté', async () => {
    const { send, ingest } = setup();
    await send('telemetry/ugv/gps', { latitude: 1, longitude: 2 });
    expect(ingest.telemetry).toHaveBeenCalledWith('ugv-1', expect.objectContaining({ gps: expect.any(Object) }));
    expect(ingest.telemetry).not.toHaveBeenCalledWith('drone-1', expect.anything());
    expect(ingest.status).toHaveBeenCalledWith('ugv-1', { connected: true });
  });

  it('flotte inconnue, topic hors contrat ou JSON invalide : ignorés', async () => {
    const { service, ingest } = setup([]);
    await service.handle('terra/f/telemetry/ugv/gps', Buffer.from('{}'));
    await service.handle('terra/f/telemetry/ugv/gps', Buffer.from('pas du json'));
    await service.handle('autre/f/x', Buffer.from('{}'));
    expect(ingest.telemetry).not.toHaveBeenCalled();
  });

  it('la présence vient de l\'agent émetteur : un message UGV ne réveille pas le drone', async () => {
    const { send, ingest } = setup();
    await send('telemetry/ugv/datum', { latitude: 48, longitude: 2 });
    await send('telemetry/drone/status', { state: 'RUNNING' });
    const connected = ingest.status.mock.calls.filter(([, b]) => b.connected === true).map(([id]) => id);
    expect(connected).toEqual(['ugv-1', 'drone-1']);
    ingest.status.mockClear();
    await send('telemetry/mission/status', { state: 'IDLE' });
    expect(ingest.status).not.toHaveBeenCalledWith('drone-1', expect.anything());
  });

  it('message retenu (datum) : ne prouve pas la présence', async () => {
    const { send, ingest } = setup();
    await send('telemetry/ugv/datum', { latitude: 48, longitude: 2 }, true);
    expect(ingest.status).not.toHaveBeenCalled();
  });

  it('GPS drone en ENU converti avec le datum de la flotte', async () => {
    const { send, ingest } = setup();
    await send('telemetry/ugv/datum', { latitude: 48, longitude: 2 }, true);
    await send('telemetry/drone/gps', { x: 0, y: 0, z: 15 });
    expect(ingest.telemetry).toHaveBeenCalledWith('drone-1', { gps: { lat: 48, lon: 2, altitude: 15, fix: 1 } });
  });

  it('statut mission : diffusé, START différé consulté, rapport enregistré à la fin avec le nom de la mission', async () => {
    const { send, ingest, link, reports } = setup();
    await send('telemetry/mission/status', { state: 'RUNNING', mission_id: 'uuid-m', total_wp: 3 });
    await send('telemetry/mission/status', { state: 'COMPLETED', mission_id: 'uuid-m', total_wp: 3, current_wp: 3 });
    expect(ingest.mission).toHaveBeenCalledTimes(2);
    expect(ingest.mission).toHaveBeenCalledWith('ugv-1', expect.any(Object));
    expect(link.onMissionStatus).toHaveBeenLastCalledWith('f', 'COMPLETED', 3);
    expect(reports.ingest).toHaveBeenCalledWith(expect.objectContaining({
      mission_id: 'uuid-m', name: 'Inspection serre', status: 'COMPLETED',
    }));
  });

  it('flotte simulée : statut diffusé et START consulté, mais pas de rapport (la démo fait les siens)', async () => {
    const sim = (r: RobotEntity) => ({ ...r, isSimulated: true }) as RobotEntity;
    const { send, ingest, link, reports } = setup([sim(UGV), sim(DRONE)]);
    await send('telemetry/mission/status', { state: 'RUNNING', mission_id: '', total_wp: 3 });
    await send('telemetry/mission/status', { state: 'COMPLETED', mission_id: '', total_wp: 3 });
    expect(ingest.mission).toHaveBeenCalledTimes(2);
    expect(link.onMissionStatus).toHaveBeenCalledTimes(2);
    expect(reports.ingest).not.toHaveBeenCalled();
  });

  it('événement d\'un agent → journal de son robot uniquement', async () => {
    const { send, ingest } = setup();
    await send('telemetry/drone/event', { type: 'warn', msg: 'Vent fort', timestamp: '2026-01-01T00:00:00Z' });
    expect(ingest.event).toHaveBeenCalledTimes(1);
    expect(ingest.event).toHaveBeenCalledWith('drone-1', { type: 'warn', msg: 'Vent fort', timestamp: '2026-01-01T00:00:00Z' });
  });

  it('robot muet au-delà du délai → OFFLINE une seule fois', async () => {
    const { send, service, ingest } = setup();
    await send('presence/ugv', {});
    ingest.status.mockClear();
    service.checkPresence(Date.now() + 6000);
    service.checkPresence(Date.now() + 7000);
    expect(ingest.status).toHaveBeenCalledTimes(1);
    expect(ingest.status).toHaveBeenCalledWith('ugv-1', { connected: false });
  });
});
