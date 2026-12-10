import type {
  AdminAuthStatus,
  AdminState,
  GeneratedPin,
  PublicStatus,
  RevealResult,
} from './types';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof data?.error === 'string' ? data.error : 'Ocurrió un error inesperado.',
      typeof data?.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export const api = {
  getPublicStatus: () => request<PublicStatus>('/api/public/status'),
  reveal: (pin: string) =>
    request<RevealResult>('/api/reveal', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  getAdminAuthStatus: () => request<AdminAuthStatus>('/api/admin/auth/status'),
  setupAdmin: (password: string) =>
    request<{ ok: boolean }>('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  loginAdmin: (password: string) =>
    request<{ ok: boolean }>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logoutAdmin: () =>
    request<{ ok: boolean }>('/api/admin/auth/logout', { method: 'POST' }),

  getAdminState: () => request<AdminState>('/api/admin/state'),
  addParticipants: (names: string[]) =>
    request<{ added: unknown[]; skipped: string[] }>('/api/admin/participants', {
      method: 'POST',
      body: JSON.stringify({ names }),
    }),
  updateParticipant: (id: string, updates: { name?: string; excludedIds?: string[] }) =>
    request<{ ok: boolean }>(`/api/admin/participants/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  deleteParticipant: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/participants/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  unlockParticipant: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/participants/${encodeURIComponent(id)}/unlock`, {
      method: 'POST',
    }),
  unlockAllAttempts: () =>
    request<{ ok: boolean }>('/api/admin/unlock-all', {
      method: 'POST',
    }),
  runDraw: () => request<{ ok: boolean }>('/api/admin/draw', { method: 'POST' }),
  reopenDraft: () => request<{ ok: boolean }>('/api/admin/reopen-draft', { method: 'POST' }),
  generatePins: (options: { participantId?: string; onlyMissing?: boolean; length?: 4 | 6 }) =>
    request<{ generated: GeneratedPin[] }>('/api/admin/pins/generate', {
      method: 'POST',
      body: JSON.stringify(options),
    }),
  updateSettings: (updates: { publicLookupEnabled?: boolean; eventTitle?: string }) =>
    request<{ ok: boolean }>('/api/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),
  closeDraw: () => request<{ ok: boolean }>('/api/admin/close', { method: 'POST' }),
  resetEvent: (keepParticipants: boolean) =>
    request<{ ok: boolean }>('/api/admin/reset', {
      method: 'POST',
      body: JSON.stringify({ keepParticipants }),
    }),
};
