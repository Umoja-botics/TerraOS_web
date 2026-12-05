import type { AgentConfig, AgentId, Path } from '@terra-os/types';

/** Couleur et libellé par agent : mêmes valeurs dans le planificateur et la carte. */
export const AGENT_PATH_META: Record<AgentId, { label: string; color: string }> = {
  ugv:      { label: 'UGV',      color: '#00ff9d' },
  brouette: { label: 'Brouette', color: '#ff9a00' },
  drone:    { label: 'Drone',    color: '#a78bfa' },
};

/** Un chemin d'agent prêt à dessiner. */
export interface MissionPathLine {
  id: string;
  label: string;
  color: string;
  points: [number, number][];
}

/** Au-delà, les waypoints intermédiaires sont échantillonnés (lisibilité et rendu). */
export const MAX_WAYPOINT_MARKERS = 40;

/** Zoom maximal pour cadrer un chemin : un champ de 50 m reste lisible. */
export const PATH_FIT_MAX_ZOOM = 20;

const EARTH_RADIUS_M = 6_371_000;

function haversineM([lat1, lon1]: [number, number], [lat2, lon2]: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

/** Longueur cumulée du chemin, en mètres. */
export function pathLengthM(points: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += haversineM(points[i - 1], points[i]);
  return total;
}

/**
 * Indices des waypoints intermédiaires à marquer (départ et arrivée exclus,
 * ils ont leur propre marqueur). Tous si le chemin est court, sinon un sur k.
 */
export function intermediateMarkerIndices(count: number, max = MAX_WAYPOINT_MARKERS): number[] {
  if (count <= 2) return [];
  const step = count <= max ? 1 : Math.ceil((count - 2) / max);
  const indices: number[] = [];
  for (let i = 1; i < count - 1; i += step) indices.push(i);
  return indices;
}

/** Lignes à dessiner pour les agents d'une mission (agents sans chemin ignorés). */
export function missionPathLines(
  agentConfigs: AgentConfig[] | null | undefined,
  pathById: Map<string, Path>,
): MissionPathLine[] {
  return (agentConfigs ?? []).flatMap((config) => {
    const path = config.pathId ? pathById.get(config.pathId) : undefined;
    if (!path || path.waypoints.length === 0) return [];
    const meta = AGENT_PATH_META[config.agentId];
    return [{
      id: config.agentId,
      label: meta?.label ?? config.agentId,
      color: meta?.color ?? '#3b82f6',
      points: path.waypoints.map((wp) => [wp.lat, wp.lon] as [number, number]),
    }];
  });
}
