import { Fragment, memo } from 'react';
import { CircleMarker, Marker, Polyline, Tooltip } from 'react-leaflet';
import L from 'leaflet';
import { intermediateMarkerIndices, type MissionPathLine } from '@/lib/missionPath';

/** Badge de départ (D) ou d'arrivée (A). */
function endpointIcon(color: string, kind: 'start' | 'end') {
  const label = kind === 'start' ? 'D' : 'A';
  const background = kind === 'start' ? color : '#111827';
  const text = kind === 'start' ? '#0a0f12' : color;
  return L.divIcon({
    html: `<div style="width:22px;height:22px;border-radius:50%;background:${background};color:${text};border:2px solid ${color};outline:2px solid #0a0f12;font:800 11px/18px system-ui,sans-serif;text-align:center;box-shadow:0 0 10px ${color}99">${label}</div>`,
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

/** Badge numéroté (chemins courts). */
function numberedIcon(color: string, index: number) {
  return L.divIcon({
    html: `<div style="min-width:18px;height:18px;padding:0 3px;border-radius:9px;background:${color};color:#0a0f12;border:1px solid #f8fafc;font:700 10px/16px system-ui,sans-serif;text-align:center;box-shadow:0 0 6px ${color}66">${index + 1}</div>`,
    className: '',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

/** Au-delà, les numéros encombrent : simples points, numéro au survol. */
const NUMBERED_MAX = 25;

interface Props {
  lines: MissionPathLine[];
}

/**
 * Chemins planifiés d'une mission : trait plein avec halo sombre (lisible sur
 * le satellite), départ D, arrivée A, waypoints intermédiaires numérotés ou
 * échantillonnés. Utilisé par la carte du tableau de bord et le planificateur.
 */
export const MissionPathOverlay = memo(function MissionPathOverlay({ lines }: Props) {
  return (
    <>
      {lines.map((line) => {
        const { points, color } = line;
        if (points.length === 0) return null;
        const numbered = points.length <= NUMBERED_MAX;
        const last = points.length - 1;
        return (
          <Fragment key={line.id}>
            {points.length > 1 && (
              <>
                <Polyline positions={points} pathOptions={{ color: '#0a0f12', weight: 8, opacity: 0.55 }} interactive={false} />
                <Polyline positions={points} pathOptions={{ color, weight: 4, opacity: 0.95 }} />
              </>
            )}

            {intermediateMarkerIndices(points.length).map((i) => (
              numbered ? (
                <Marker key={`${line.id}:${i}`} position={points[i]} icon={numberedIcon(color, i)}>
                  <Tooltip direction="top" offset={[0, -8]}>{`${line.label} · WP ${i + 1}/${points.length}`}</Tooltip>
                </Marker>
              ) : (
                <CircleMarker
                  key={`${line.id}:${i}`}
                  center={points[i]}
                  radius={3.5}
                  pathOptions={{ color: '#0a0f12', weight: 1.5, fillColor: color, fillOpacity: 1 }}
                >
                  <Tooltip direction="top" offset={[0, -4]}>{`${line.label} · WP ${i + 1}/${points.length}`}</Tooltip>
                </CircleMarker>
              )
            ))}

            <Marker position={points[0]} icon={endpointIcon(color, 'start')} zIndexOffset={1000}>
              <Tooltip direction="top" offset={[0, -12]}>{`${line.label} · départ (WP 1)`}</Tooltip>
            </Marker>
            {last > 0 && (
              <Marker position={points[last]} icon={endpointIcon(color, 'end')} zIndexOffset={1000}>
                <Tooltip direction="top" offset={[0, -12]}>{`${line.label} · arrivée (WP ${points.length})`}</Tooltip>
              </Marker>
            )}
          </Fragment>
        );
      })}
    </>
  );
});

