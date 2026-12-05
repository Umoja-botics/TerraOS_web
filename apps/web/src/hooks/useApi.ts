import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { useAuthStore } from '@/store/authStore';
import type { Robot, Mission, Path, MissionReport, CreateMissionDto, CreateRobotDto, RobotTokenResponse, AuthResponse } from '@terra-os/types';

export function useRobots() {
  return useQuery({
    queryKey: ['robots'],
    queryFn: () => api.get<Robot[]>('/api/v1/robots').then((r) => r.data),
  });
}

export function useMissions(robotId?: string) {
  return useQuery({
    queryKey: ['missions', robotId],
    queryFn: () => {
      const url = robotId ? `/api/v1/missions?robotId=${robotId}` : '/api/v1/missions';
      return api.get<Mission[]>(url).then((r) => r.data);
    },
  });
}

export function usePaths() {
  return useQuery({
    queryKey: ['paths'],
    queryFn: () => api.get<Path[]>('/api/v1/paths').then((r) => r.data),
  });
}

export function useReports(missionId?: string) {
  return useQuery({
    queryKey: ['reports', missionId],
    queryFn: () => {
      const url = missionId ? `/api/v1/reports?missionId=${missionId}` : '/api/v1/reports';
      return api.get<MissionReport[]>(url).then((r) => r.data);
    },
  });
}

export function useCreateRobot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateRobotDto) =>
      api.post<Robot>('/api/v1/robots', dto).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['robots'] }),
  });
}

/**
 * Changer son mot de passe révoque côté serveur toutes les sessions, y compris
 * celle-ci : on se reconnecte aussitôt avec le nouveau mot de passe pour
 * rester connecté sur ce poste (les autres postes sont déconnectés).
 */
export function useChangeOwnPassword() {
  const setAuth = useAuthStore((s) => s.setAuth);
  return useMutation({
    mutationFn: async (dto: { email: string; currentPassword: string; newPassword: string }) => {
      await api.patch('/api/v1/users/me/password', {
        currentPassword: dto.currentPassword, newPassword: dto.newPassword,
      });
      const { data } = await api.post<AuthResponse>('/api/v1/auth/login', {
        email: dto.email, password: dto.newPassword,
      });
      setAuth(data.accessToken, data.user);
    },
  });
}

export function useCreatePath() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file, file.name);
      return api.post<Path>('/api/v1/paths', form).then((r) => r.data);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['paths'] }),
  });
}

export function useDeletePath() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/v1/paths/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['paths'] }),
  });
}

export function useUpdatePath() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const form = new FormData();
      form.append('file', file, file.name);
      return api.put<Path>(`/api/v1/paths/${id}`, form).then((r) => r.data);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['paths'] }),
  });
}

export function useCreateMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateMissionDto) =>
      api.post<Mission>('/api/v1/missions', dto).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useDeleteMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/v1/missions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useStartMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/start`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useLoadMissionProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/load`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function usePauseMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/pause`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useResumeMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/resume`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useResumeMissionFromStandby() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/resume-standby`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useAbortMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/abort`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useCancelLoadedMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/cancel-loaded`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useCompleteMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/complete`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useFailMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<Mission>(`/api/v1/missions/${id}/error`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useDeleteReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/v1/reports/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['reports'] }),
  });
}

export function useStopMission() {
  return useAbortMission();
}

export function useUpdateMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...dto }: { id: string; name?: string; robotId?: string; navMode?: string; agentConfigs?: import('@terra-os/types').AgentConfig[] }) =>
      api.patch<Mission>(`/api/v1/missions/${id}`, dto).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useUpdateRobot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...dto }: { id: string; name?: string; type?: string; bridgeUrl?: string; description?: string }) =>
      api.patch<Robot>(`/api/v1/robots/${id}`, dto).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['robots'] }),
  });
}

export function useRotateRobotToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.post<RobotTokenResponse>(`/api/v1/robots/${id}/token`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['robots'] }),
  });
}

export function useRevokeRobotToken() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/v1/robots/${id}/token`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['robots'] }),
  });
}

export function useDeleteRobot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/v1/robots/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['robots'] }),
  });
}

export function useLoadMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dto: import('@terra-os/types').MissionLoadDto) =>
      api.post<import('@terra-os/types').Mission>('/api/v1/missions/load', dto).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

export function useMissionControl() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, command }: { id: string; command: string }) =>
      api.post(`/api/v1/missions/${id}/control`, { command }).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['missions'] }),
  });
}

// ── Demo mode ─────────────────────────────────────────────────────────────────

export interface DemoStatus {
  scenario?: string;
  state: string;
  phase: string | null;
  phase_index: number;
  total_phases: number;
  running?: boolean;
  error?: string;
}

/** Polls the scenario player status. `enabled` should gate to ADMIN users. */
export function useDemoStatus(enabled: boolean) {
  return useQuery({
    queryKey: ['demo-status'],
    queryFn: () => api.get<DemoStatus>('/api/v1/demo/status').then((r) => r.data),
    enabled,
    refetchInterval: 2000,
    retry: false,
  });
}

export function useDemoInject() {
  return useMutation({
    mutationFn: (failureId: string) =>
      api.post(`/api/v1/demo/inject/${failureId}`).then((r) => r.data),
  });
}

export function useDemoReset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/api/v1/demo/reset').then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['missions'] });
      qc.invalidateQueries({ queryKey: ['demo-status'] });
    },
  });
}

/** Pause / resume / cancel a single agent on a real (non-demo) robot. */
export function useAgentControl() {
  return useMutation({
    mutationFn: ({ missionId, agentId, action }: { missionId: string; agentId: string; action: 'pause' | 'resume' | 'cancel' }) =>
      api
        .post(`/api/v1/missions/${missionId}/agents/${agentId}/${action}`)
        .then((r) => r.data),
  });
}

/** Pause / resume / e-stop a single demo agent (ugv|brouette|drone). */
export function useDemoAgentControl() {
  return useMutation({
    mutationFn: ({ agentId, action, active }: { agentId: string; action: 'pause' | 'resume' | 'estop'; active?: boolean }) =>
      api
        .post(`/api/v1/demo/agent/${agentId}/${action}`, action === 'estop' ? { active } : undefined)
        .then((r) => r.data),
  });
}

/** Global demo E-stop / release. */
export function useDemoEstop() {
  return useMutation({
    mutationFn: (active: boolean) =>
      api.post('/api/v1/demo/estop', { active }).then((r) => r.data),
  });
}
