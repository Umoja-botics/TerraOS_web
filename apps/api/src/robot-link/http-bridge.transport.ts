/**
 * Transport legacy : bridge HTTP (apps/bridge, docker/agent_bridge.py).
 * Conservé pour la transition et les robots sans mqttFleet ; à retirer
 * quand plus aucun robot n'utilise de bridgeUrl.
 */
import { Logger } from '@nestjs/common';
import type { LinkResult, RobotCommand } from './robot-command';

const logger = new Logger('HttpBridgeTransport');

function toRequest(cmd: RobotCommand): { path: string; body: object } {
  switch (cmd.kind) {
    case 'teleop':           return { path: '/commands/teleop', body: { linear: cmd.linear, angular: cmd.angular } };
    case 'estop':            return { path: '/commands/estop', body: { active: cmd.active } };
    case 'acknowledge':      return { path: '/commands/acknowledge', body: {} };
    case 'mode_request':     return { path: '/commands/mode', body: { type: cmd.type } };
    case 'set_mode':         return { path: '/commands/set_mode', body: { mode: cmd.mode } };
    case 'mission_command':  return { path: '/commands/mission/command', body: { agent_id: cmd.agentId, command: cmd.command } };
    case 'mission_load':     return { path: '/commands/mission/load', body: { agent_id: cmd.agentId, mission_id: cmd.missionId, payload: cmd.payload } };
    case 'orchestration_load': return {
      path: '/commands/orchestration/load',
      body: {
        mission_id: cmd.profile['mission_id'] ?? 'live',
        name: cmd.profile['name'] ?? 'Live Mission',
        agents: cmd.profile['agents'] ?? [],
      },
    };
    case 'orchestration_command': return { path: '/commands/orchestration/command', body: { command: cmd.command } };
  }
}

export function normalizeBridgeUrl(url: string): string {
  return url.replace('://localhost', '://127.0.0.1').replace(/\/+$/, '');
}

export async function sendViaHttpBridge(bridgeUrl: string, cmd: RobotCommand): Promise<LinkResult> {
  const { path, body } = toRequest(cmd);
  const base = normalizeBridgeUrl(bridgeUrl);
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const raw = await res.text();
    let bridge: unknown = raw;
    try { bridge = raw ? JSON.parse(raw) : undefined; } catch { /* texte brut conservé */ }
    if (!res.ok) {
      logger.warn(`Bridge ${path} returned ${res.status}`);
      return { ok: false, error: `bridge_${res.status}`, bridge };
    }
    return { ok: true, bridge };
  } catch (err) {
    logger.warn(`Bridge ${base}${path} failed: ${String(err)}`);
    return { ok: false, error: 'bridge_failed' };
  }
}
