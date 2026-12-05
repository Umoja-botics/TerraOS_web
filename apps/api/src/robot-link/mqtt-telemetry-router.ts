/**
 * Contrat MQTT Terra — télémétrie robot → actions d'ingestion (logique pure).
 *
 * Reprend les traductions de apps/bridge/mqtt_transport.py (UGV, système,
 * mission) et de docker/agent_bridge.py (agents drone/brouette, ENU → GPS).
 *
 * Flux communs à tous les agents (UGV, drone, brouette) — mêmes payloads :
 *   telemetry/{agent}/imu|odom|battery|path|event, telemetry/{drone|brouette}/mode|health
 * (l'UGV publie son mode et sa santé sur telemetry/system/*).
 *
 * `scope` désigne les robots de la flotte concernés :
 *   'ugv'           → robot(s) dont mqttAgent est ugv (ou null)
 *   'drone'|'brouette' → robot(s) portant cet agent
 *   'fleet'         → tous les robots de la flotte
 */
import type { AgentId } from './robot-command';

export type TelemetryScope = AgentId | 'fleet';

export type TelemetryAction =
  | { kind: 'telemetry'; data: Record<string, unknown> }
  | { kind: 'status'; data: Record<string, unknown> }
  | { kind: 'health'; data: Record<string, unknown> }
  | { kind: 'event'; data: Record<string, unknown> }
  | { kind: 'mission'; data: Record<string, unknown> }
  | { kind: 'agent_status'; agentId: AgentId; data: Record<string, unknown> }
  | { kind: 'datum'; lat: number; lon: number }
  | { kind: 'agent_gps'; agentId: AgentId; data: Record<string, unknown> }
  | { kind: 'seen' };

export interface TelemetryRoute {
  scope: TelemetryScope;
  action: TelemetryAction;
}

const REMOTE_AGENTS = new Set<AgentId>(['drone', 'brouette']);
const DEG = Math.PI / 180;

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Batterie en fraction 0..1 (le robot peut publier en %). */
export function batteryFraction(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return n > 1 ? n / 100 : n;
}

/**
 * Flux de même format pour tous les agents (UGV compris).
 * @returns null si le flux n'en fait pas partie.
 */
function commonStream(agent: AgentId, stream: string, payload: Record<string, unknown>): TelemetryAction | null {
  switch (stream) {
    case 'imu':
      return { kind: 'telemetry', data: { imu: {
        roll: num(payload['roll_deg']) * DEG,
        pitch: num(payload['pitch_deg']) * DEG,
        yaw: num(payload['yaw_deg']) * DEG,
      } } };
    case 'odom':
      return { kind: 'telemetry', data: { velocity: {
        linear: num(payload['linear_x']), angular: num(payload['angular_z']),
      } } };
    case 'battery':
      return { kind: 'status', data: {
        battery: batteryFraction(payload['percentage']), voltage: payload['voltage'], connected: true,
      } };
    case 'path': {
      const points = Array.isArray(payload['points']) ? payload['points'] : [];
      return { kind: 'telemetry', data: { path: points.filter(isLatLon) } };
    }
    case 'event':
      return { kind: 'event', data: {
        type: EVENT_TYPES.has(String(payload['type'])) ? payload['type'] : 'system',
        msg: String(payload['msg'] ?? ''),
        timestamp: typeof payload['timestamp'] === 'string' ? payload['timestamp'] : new Date().toISOString(),
      } };
  }
  if (agent === 'ugv') return null;   // l'UGV publie mode et santé sur telemetry/system/*
  if (stream === 'mode') {
    return { kind: 'status', data: { mode: String(payload['mode'] ?? '').toUpperCase(), connected: true } };
  }
  if (stream === 'health') return { kind: 'health', data: payload };
  return null;
}

const EVENT_TYPES = new Set(['mission', 'wp', 'ok', 'warn', 'alarm', 'system']);

function isLatLon(p: unknown): boolean {
  if (!p || typeof p !== 'object') return false;
  const { lat, lon } = p as Record<string, unknown>;
  return Number.isFinite(Number(lat)) && Number.isFinite(Number(lon));
}

/** Retourne les routes d'un message, [] s'il ne concerne pas l'API. */
export function routeTelemetry(suffix: string, payload: Record<string, unknown>): TelemetryRoute[] {
  switch (suffix) {
    case 'telemetry/ugv/gps':
      return [{ scope: 'ugv', action: { kind: 'telemetry', data: { gps: {
        lat: payload['latitude'], lon: payload['longitude'],
        altitude: payload['altitude'] ?? 0, fix: payload['status'] ?? 0,
      } } } }];
    case 'telemetry/ugv/datum': {
      const routes: TelemetryRoute[] = [{ scope: 'ugv', action: { kind: 'telemetry', data: { datum: payload } } }];
      const lat = Number(payload['latitude']);
      const lon = Number(payload['longitude']);
      if (Number.isFinite(lat) && Number.isFinite(lon)) routes.push({ scope: 'fleet', action: { kind: 'datum', lat, lon } });
      return routes;
    }
    case 'telemetry/system/health':
      return [{ scope: 'ugv', action: { kind: 'health', data: payload } }];
    case 'telemetry/system/mode':
      return [{ scope: 'ugv', action: { kind: 'status', data: {
        mode: String(payload['mode'] ?? '').toUpperCase(), connected: true,
      } } }];
    case 'telemetry/mission/status':
      return [{ scope: 'ugv', action: { kind: 'mission', data: payload } }];
  }

  // telemetry/{agent}/{stream} commun (imu, odom, battery, path, event, …)
  const streamMatch = /^telemetry\/(ugv|drone|brouette)\/([a-z_]+)$/.exec(suffix);
  if (streamMatch) {
    const agentId = streamMatch[1] as AgentId;
    const action = commonStream(agentId, streamMatch[2], payload);
    if (action) return [{ scope: agentId, action }];
  }

  // telemetry/{drone|brouette}/{stream}
  const agentMatch = /^telemetry\/(drone|brouette)\/(.+)$/.exec(suffix);
  if (agentMatch) {
    const agentId = agentMatch[1] as AgentId;
    const stream = agentMatch[2];
    if (stream === 'status') {
      // L'UGV affiche les cartes agents ; le robot de l'agent aussi.
      return [
        { scope: 'ugv', action: { kind: 'agent_status', agentId, data: payload } },
        { scope: agentId, action: { kind: 'agent_status', agentId, data: payload } },
      ];
    }
    if (stream === 'gps') return [{ scope: agentId, action: { kind: 'agent_gps', agentId, data: payload } }];
    return [{ scope: agentId, action: { kind: 'telemetry', data: { [stream]: payload } } }];
  }

  // presence/{agent} : signe de vie uniquement
  const presence = /^presence\/(ugv|drone|brouette)$/.exec(suffix);
  if (presence) return [{ scope: presence[1] as AgentId, action: { kind: 'seen' } }];

  return [];
}

/**
 * Agent qui a publié le message — seul lui est « vu » (présence).
 * telemetry/system/* et telemetry/mission/* viennent de l'UGV (référence).
 */
export function sourceAgent(suffix: string): AgentId | null {
  const m = /^(?:telemetry|presence)\/(ugv|drone|brouette)(?:\/|$)/.exec(suffix);
  if (m) return m[1] as AgentId;
  return /^telemetry\/(system|mission)\//.test(suffix) ? 'ugv' : null;
}

export function isRemoteAgent(agent: AgentId): boolean {
  return REMOTE_AGENTS.has(agent);
}

const EARTH_R = 6_371_000;
const DEG2M = DEG * EARTH_R;

/** ENU local (m) → WGS-84, approximation plane autour du datum (missions < quelques km). */
export function enuToGps(east: number, north: number, datumLat: number, datumLon: number): { lat: number; lon: number } {
  return {
    lat: datumLat + north / DEG2M,
    lon: datumLon + east / (DEG2M * Math.cos(datumLat * DEG)),
  };
}

/**
 * GPS d'un agent distant : déjà en WGS-84 ({latitude, longitude}) ou en ENU
 * ({x, y, z}) à convertir avec le datum UGV. null si inconvertible.
 */
export function agentGps(
  payload: Record<string, unknown>,
  datum: { lat: number; lon: number } | undefined,
): Record<string, unknown> | null {
  if (payload['latitude'] !== undefined) {
    return {
      lat: payload['latitude'], lon: payload['longitude'],
      altitude: payload['altitude'] ?? 0, fix: payload['fix'] ?? 1,
    };
  }
  if (payload['x'] !== undefined && datum) {
    const { lat, lon } = enuToGps(num(payload['x']), num(payload['y']), datum.lat, datum.lon);
    return { lat: round8(lat), lon: round8(lon), altitude: num(payload['z']), fix: 1 };
  }
  return null;
}

function round8(v: number): number {
  return Math.round(v * 1e8) / 1e8;
}

export function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG;
  const p2 = lat2 * DEG;
  const dp = (lat2 - lat1) * DEG;
  const dl = (lon2 - lon1) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return EARTH_R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
