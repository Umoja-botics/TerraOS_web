/**
 * Suivi d'une mission à partir de la télémétrie, pour produire son rapport
 * à la fin (COMPLETED / ABORTED / ERROR). Logique pure, une instance par flotte.
 *
 * Reprise de apps/bridge/mqtt_transport.py (_track_mission_report) :
 *   - RUNNING depuis un état non actif  → début d'enregistrement
 *   - PAUSED / reprise                  → événements
 *   - COMPLETED|ABORTED|ERROR, ou IDLE après RUNNING/PAUSED (ABORTED perdu en
 *     QoS 0 = annulation implicite)    → rapport finalisé
 * Trace GPS échantillonnée (≥ 2 s et ≥ 0,3 m entre deux points).
 */
import { randomBytes } from 'node:crypto';
import { haversine } from '../robot-link/mqtt-telemetry-router';

export const GPS_INTERVAL_MS = 2000;
export const GPS_MIN_DIST_M = 0.3;

export interface ReportEvent { t: number; type: string; msg: string }
export interface ReportFault { t: number; severity: string; source: string; msg: string }

/** Format d'ingestion (identique à POST /robots/:id/reports). */
export interface MissionReportPayload {
  report_id: string;
  mission_id: string;
  name: string;
  nav_mode: string;
  started_at: string;
  ended_at: string | null;
  duration_s: number;
  status: string;
  total_wp: number;
  completed_wp: number;
  distance_m: number;
  gps_trace: Array<{ lat: number; lon: number; t: number }>;
  events: ReportEvent[];
  fault_history: ReportFault[];
}

export interface TrackerClock {
  /** Horloge monotone en ms. */
  monotonic(): number;
  wall(): Date;
}

const systemClock: TrackerClock = {
  monotonic: () => performance.now(),
  wall: () => new Date(),
};

const ACTIVE = new Set(['RUNNING', 'PAUSED']);
const TERMINAL: Record<string, [string, string]> = {
  COMPLETED: ['ok', 'Mission complétée'],
  ABORTED: ['warn', 'Mission annulée'],
  ERROR: ['alarm', 'Erreur mission'],
};

export class MissionReportTracker {
  private prevState = 'IDLE';
  private report: MissionReportPayload | null = null;
  private t0: number | null = null;
  private lastGps: { lat: number; lon: number } | null = null;
  private lastGpsT = -Infinity;
  private faultSeen = new Set<string>();

  constructor(private readonly clock: TrackerClock = systemClock) {}

  get recording(): boolean {
    return this.report !== null;
  }

  /** @returns le rapport finalisé quand la mission se termine, sinon null. */
  onMissionStatus(data: Record<string, unknown>): MissionReportPayload | null {
    const state = String(data['state'] ?? 'IDLE').toUpperCase();
    const missionId = String(data['mission_id'] ?? data['missionId'] ?? '');
    const totalWp = toInt(data['total_wp'] ?? data['totalWp']);
    const currentWp = toInt(data['current_wp'] ?? data['currentWp']);
    const previous = this.prevState;
    let finished: MissionReportPayload | null = null;

    if (state === 'RUNNING' && !ACTIVE.has(previous)) {
      this.start(missionId, totalWp);
    } else if ((state in TERMINAL || state === 'IDLE') && ACTIVE.has(previous) && this.report) {
      const effective = state === 'IDLE' ? 'ABORTED' : state;
      const [type, msg] = TERMINAL[effective];
      const r = this.report;
      r.ended_at = this.clock.wall().toISOString();
      r.duration_s = this.elapsed();
      r.status = effective;
      r.total_wp = totalWp;
      r.completed_wp = effective === 'COMPLETED' ? totalWp : currentWp;
      r.distance_m = Math.round(r.distance_m * 10) / 10;
      r.events.push({ t: this.elapsed(), type, msg });
      finished = r;
      this.report = null;
      this.t0 = null;
    } else if (state === 'PAUSED' && this.report) {
      this.report.status = 'PAUSED';
      this.report.events.push({ t: this.elapsed(), type: 'warn', msg: 'Mission en pause' });
    } else if (state === 'RUNNING' && previous === 'PAUSED' && this.report) {
      this.report.status = 'RUNNING';
      this.report.events.push({ t: this.elapsed(), type: 'mission', msg: 'Mission reprise' });
    }

    if (this.report && state === 'RUNNING') {
      this.report.total_wp = totalWp;
      this.report.completed_wp = currentWp;
    }
    this.prevState = state;
    return finished;
  }

  onGps(lat: unknown, lon: unknown): void {
    const la = Number(lat);
    const lo = Number(lon);
    if (!this.report || !Number.isFinite(la) || !Number.isFinite(lo)) return;
    const now = this.clock.monotonic();
    if (now - this.lastGpsT < GPS_INTERVAL_MS) return;
    if (this.lastGps) {
      const d = haversine(this.lastGps.lat, this.lastGps.lon, la, lo);
      if (d < GPS_MIN_DIST_M) return;
      this.report.distance_m += d;
    }
    this.report.gps_trace.push({ lat: round8(la), lon: round8(lo), t: this.elapsed() });
    this.lastGps = { lat: la, lon: lo };
    this.lastGpsT = now;
  }

  onHealth(data: Record<string, unknown>): void {
    const level = String(data['level'] ?? 'OK').toUpperCase();
    const source = String(data['source'] ?? '');
    const msg = String(data['message'] ?? data['msg'] ?? '');
    if (!this.report || (level !== 'WARNING' && level !== 'ERROR') || !source || this.faultSeen.has(source)) return;
    this.faultSeen.add(source);
    const t = this.elapsed();
    this.report.fault_history.push({ t, severity: level, source, msg });
    this.report.events.push({ t, type: level === 'ERROR' ? 'alarm' : 'warn', msg: `${source} — ${msg}` });
  }

  private start(missionId: string, totalWp: number): void {
    this.t0 = this.clock.monotonic();
    this.lastGps = null;
    this.lastGpsT = -Infinity;
    this.faultSeen.clear();
    const wall = this.clock.wall();
    const id = missionId || `M_${stamp(wall)}`;
    this.report = {
      report_id: `${id}_${randomBytes(3).toString('hex')}`,
      mission_id: id,
      name: id,
      nav_mode: 'FOLLOW_WAYPOINTS',
      started_at: wall.toISOString(),
      ended_at: null,
      duration_s: 0,
      status: 'RUNNING',
      total_wp: totalWp,
      completed_wp: 0,
      distance_m: 0,
      gps_trace: [],
      events: [{ t: 0, type: 'mission', msg: 'Mission démarrée' }],
      fault_history: [],
    };
  }

  private elapsed(): number {
    return this.t0 === null ? 0 : Math.round((this.clock.monotonic() - this.t0) / 100) / 10;
  }
}

function toInt(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function round8(v: number): number {
  return Math.round(v * 1e8) / 1e8;
}

function stamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
}
