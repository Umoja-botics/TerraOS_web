import { MissionReportTracker, type TrackerClock } from './mission-report-tracker';

function fakeClock() {
  let ms = 0;
  const clock: TrackerClock = { monotonic: () => ms, wall: () => new Date(Date.UTC(2026, 0, 1) + ms) };
  return { clock, advance: (s: number) => { ms += s * 1000; } };
}

describe('MissionReportTracker', () => {
  it('cycle complet : démarrage, pause, reprise, fin → rapport', () => {
    const { clock, advance } = fakeClock();
    const t = new MissionReportTracker(clock);
    expect(t.onMissionStatus({ state: 'RUNNING', mission_id: 'm1', total_wp: 4, current_wp: 0 })).toBeNull();
    advance(10);
    t.onMissionStatus({ state: 'PAUSED', total_wp: 4, current_wp: 1 });
    advance(5);
    t.onMissionStatus({ state: 'RUNNING', total_wp: 4, current_wp: 1 });
    advance(5);
    const report = t.onMissionStatus({ state: 'COMPLETED', total_wp: 4, current_wp: 4 })!;

    expect(report.mission_id).toBe('m1');
    expect(report.status).toBe('COMPLETED');
    expect(report.duration_s).toBe(20);
    expect(report.completed_wp).toBe(4);
    expect(report.events.map((e) => e.msg)).toEqual([
      'Mission démarrée', 'Mission en pause', 'Mission reprise', 'Mission complétée',
    ]);
    expect(t.recording).toBe(false);
  });

  it('IDLE après RUNNING = annulation implicite (ABORTED perdu en QoS 0)', () => {
    const t = new MissionReportTracker(fakeClock().clock);
    t.onMissionStatus({ state: 'RUNNING', total_wp: 5, current_wp: 2 });
    const report = t.onMissionStatus({ state: 'IDLE', total_wp: 5, current_wp: 2 })!;
    expect(report.status).toBe('ABORTED');
    expect(report.completed_wp).toBe(2);
  });

  it('IDLE sans mission en cours : aucun rapport', () => {
    const t = new MissionReportTracker(fakeClock().clock);
    expect(t.onMissionStatus({ state: 'IDLE' })).toBeNull();
    expect(t.onMissionStatus({ state: 'COMPLETED' })).toBeNull();
  });

  it('trace GPS échantillonnée (2 s, 0,3 m) et distance cumulée', () => {
    const { clock, advance } = fakeClock();
    const t = new MissionReportTracker(clock);
    t.onGps(48, 2);                               // hors mission : ignoré
    t.onMissionStatus({ state: 'RUNNING', total_wp: 1 });
    t.onGps(48, 2);
    advance(1); t.onGps(48.001, 2);               // < 2 s : ignoré
    advance(2); t.onGps(48.000001, 2);            // < 0,3 m : ignoré
    advance(2); t.onGps(48.001, 2);               // ≈ 111 m
    const report = t.onMissionStatus({ state: 'COMPLETED', total_wp: 1, current_wp: 1 })!;
    expect(report.gps_trace).toHaveLength(2);
    expect(report.distance_m).toBeGreaterThan(100);
    expect(report.distance_m).toBeLessThan(120);
  });

  it('chaque source de faute n\'est notée qu\'une fois ; OK ignoré', () => {
    const t = new MissionReportTracker(fakeClock().clock);
    t.onMissionStatus({ state: 'RUNNING' });
    t.onHealth({ level: 'WARNING', source: 'gps', message: 'perdu' });
    t.onHealth({ level: 'WARNING', source: 'gps', message: 'perdu' });
    t.onHealth({ level: 'OK', source: 'lidar' });
    t.onHealth({ level: 'ERROR', source: 'estop', message: 'bouton' });
    const report = t.onMissionStatus({ state: 'ERROR' })!;
    expect(report.fault_history.map((f) => f.source)).toEqual(['gps', 'estop']);
    expect(report.events.filter((e) => e.type === 'alarm').map((e) => e.msg)).toEqual(['estop — bouton', 'Erreur mission']);
  });
});
