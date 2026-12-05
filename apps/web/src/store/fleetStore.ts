import { create } from 'zustand';
import type { Socket } from 'socket.io-client';
import type {
  RobotStatusEvent,
  RobotTelemetryEvent,
  MissionUpdateEvent,
  SystemHealthEvent,
  RobotEventPayload,
  AgentStatusEvent,
} from '@terra-os/types';
import type { RobotLive } from '@/types/fleet';

const EVENT_LOG_MAX = 100;
const TELEMETRY_THROTTLE_MS = 100;

/**
 * Clé de limitation de cadence : robot + champs présents. Les robots publient
 * chaque flux séparément (MQTT : gps, imu, odom, batterie, mode…) ; une clé par
 * robot seul ferait perdre les flux arrivés dans les 100 ms du précédent.
 */
export function throttleKey(base: string, event: object, ignored: readonly string[]): string {
  const fields = Object.keys(event).filter((k) => !ignored.includes(k)).sort();
  return `${base}|${fields.join(',')}`;
}

function normalizeBattery(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return value;
  const ratio = value > 1 ? value / 100 : value;
  return Math.min(1, Math.max(0, ratio));
}

export const SIM_ROBOT_ID = '00000000-0000-0000-0000-000000000001';

interface FleetState {
  robots: Record<string, RobotLive>;
  selectedRobotId: string | null;
  socket: Socket | null;
  simMode: boolean;
  _lastTelemetryTs: Record<string, number>;
  _lastStatusTs: Record<string, number>;
  updateStatus:      (event: RobotStatusEvent) => void;
  updateTelemetry:   (event: RobotTelemetryEvent) => void;
  updateMission:     (event: MissionUpdateEvent) => void;
  updateHealth:      (event: SystemHealthEvent) => void;
  updateAgentStatus: (event: AgentStatusEvent) => void;
  addEvent:          (event: RobotEventPayload) => void;
  selectRobot:       (id: string | null) => void;
  setSocket:         (socket: Socket | null) => void;
  setSimMode:        (enabled: boolean) => void;
  toggleSimMode:     () => void;
}

const empty = (): RobotLive => ({
  status:    null,
  telemetry: null,
  mission:   null,
  health:    null,
  events:    [],
  agents:    {},
  agentTelemetry: {},
});

export const useFleetStore = create<FleetState>()((set, get) => ({
  robots: {},
  selectedRobotId: null,
  socket: null,
  simMode: false,
  _lastTelemetryTs: {},
  _lastStatusTs: {},

  setSocket: (socket) => set({ socket }),
  setSimMode: (enabled) => set({ simMode: enabled }),

  toggleSimMode: () => {
    const { simMode, selectedRobotId, socket } = get();
    const next = !simMode;
    if (next) {
      // Entering sim mode: subscribe to sim robot room
      if (socket) socket.emit('robot:subscribe', { robotId: SIM_ROBOT_ID });
      set({ simMode: true, selectedRobotId: SIM_ROBOT_ID });
    } else {
      // Leaving sim mode: unsubscribe and clear selection if it was the sim
      if (socket) socket.emit('robot:unsubscribe', { robotId: SIM_ROBOT_ID });
      set({ simMode: false, selectedRobotId: selectedRobotId === SIM_ROBOT_ID ? null : selectedRobotId });
    }
  },

  updateStatus: (event) => {
    const now = Date.now();
    const statusKey = throttleKey(event.robotId, event, ['robotId']);
    const last = get()._lastStatusTs[statusKey] ?? 0;
    if (now - last < TELEMETRY_THROTTLE_MS) return;
    set((s) => {
      const prev = s.robots[event.robotId] ?? empty();
      // Statut partiel (ex. mode seul) : ne pas effacer la batterie connue.
      const normalizedEvent = 'battery' in event && event.battery !== undefined
        ? { ...event, battery: normalizeBattery(event.battery) }
        : event;
      return {
        _lastStatusTs: { ...s._lastStatusTs, [statusKey]: now },
        robots: {
          ...s.robots,
          [event.robotId]: {
            ...prev,
            status: { ...(prev.status ?? {}), ...normalizedEvent },
          },
        },
      };
    });
  },

  updateTelemetry: (event) => {
    const now = Date.now();
    const robotKey = event.agentId && event.agentId !== 'ugv'
      ? `${event.robotId}:${event.agentId}`
      : event.robotId;
    const key = throttleKey(robotKey, event, ['robotId', 'agentId']);
    const last = get()._lastTelemetryTs[key] ?? 0;
    if (now - last < TELEMETRY_THROTTLE_MS) return;
    set((s) => {
      const prev = s.robots[event.robotId] ?? empty();
      const mergeTelemetry = (current: RobotTelemetryEvent | null | undefined): RobotTelemetryEvent => ({
        ...(current ?? {}),
        ...event,
        robotId: event.robotId,
        gps: event.gps ?? current?.gps,
        imu: event.imu ?? current?.imu,
        velocity: event.velocity ?? current?.velocity,
        path: event.path ?? current?.path,
      });
      if (event.agentId && event.agentId !== 'ugv') {
        return {
          _lastTelemetryTs: { ...s._lastTelemetryTs, [key]: now },
          robots: {
            ...s.robots,
            [event.robotId]: {
              ...prev,
              agentTelemetry: {
                ...prev.agentTelemetry,
                [event.agentId]: mergeTelemetry(prev.agentTelemetry[event.agentId]),
              },
            },
          },
        };
      }
      return {
        _lastTelemetryTs: { ...s._lastTelemetryTs, [key]: now },
        robots: {
          ...s.robots,
          [event.robotId]: { ...prev, telemetry: mergeTelemetry(prev.telemetry) },
        },
      };
    });
  },

  updateMission: (event) =>
    set((s) => ({
      robots: {
        ...s.robots,
        [event.robotId]: { ...(s.robots[event.robotId] ?? empty()), mission: event },
      },
    })),

  updateHealth: (event) =>
    set((s) => ({
      robots: {
        ...s.robots,
        [event.robotId]: { ...(s.robots[event.robotId] ?? empty()), health: event },
      },
    })),

  updateAgentStatus: (event) =>
    set((s) => {
      const prev = s.robots[event.robotId] ?? empty();
      return {
        robots: {
          ...s.robots,
          [event.robotId]: {
            ...prev,
            agents: { ...prev.agents, [event.agentId]: event },
          },
        },
      };
    }),

  addEvent: (event) =>
    set((s) => {
      const prev = s.robots[event.robotId] ?? empty();
      return {
        robots: {
          ...s.robots,
          [event.robotId]: {
            ...prev,
            events: [event, ...prev.events].slice(0, EVENT_LOG_MAX),
          },
        },
      };
    }),

  selectRobot: (id) => set({ selectedRobotId: id }),
}));
