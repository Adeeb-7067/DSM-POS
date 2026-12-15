export class ApiError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  roles: { id: string; name: string }[];
  permissions: string[];
  scope: { type: 'all' | 'branches' | 'locations'; branchIds: string[]; locationIds: string[] };
  limits: { maxDiscountPercent: number | null };
  status: string;
}

export interface BranchCard {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  gstin: string;
  status: string;
}

let accessToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;
let onUnauthenticated: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function setUnauthenticatedHandler(handler: () => void): void {
  onUnauthenticated = handler;
}

export async function tryRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) {
          accessToken = null;
          return false;
        }
        const body = (await res.json()) as { accessToken?: string };
        accessToken = body.accessToken ?? null;
        return Boolean(accessToken);
      })
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function api<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(path, { ...init, headers, credentials: 'include' });
  const isAuthAttempt = path.startsWith('/api/v1/auth/login') || path.startsWith('/api/v1/auth/refresh');
  if (res.status === 401 && retry && !isAuthAttempt) {
    const refreshed = await tryRefresh();
    if (refreshed) return api<T>(path, init, false);
    onUnauthenticated?.();
  }
  const text = await res.text();
  const body = (text ? JSON.parse(text) : {}) as T & { code?: string; message?: string };
  if (!res.ok) {
    throw new ApiError(body.code ?? 'INTERNAL', body.message ?? 'Something went wrong. Try again.', res.status);
  }
  return body;
}
