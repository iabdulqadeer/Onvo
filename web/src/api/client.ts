/** HTTP client for the Onvo API with token storage and automatic refresh. */
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:4000';

export type Principal = 'user' | 'staff';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

const KEY: Record<Principal, string> = { user: 'onvo.session', staff: 'onvo.staff' };
const listeners = new Set<(p: Principal) => void>();

export const tokens = {
  get(p: Principal): Tokens | null {
    try {
      return JSON.parse(localStorage.getItem(KEY[p]) ?? 'null');
    } catch {
      return null;
    }
  },
  set(p: Principal, t: Tokens | null) {
    if (t) localStorage.setItem(KEY[p], JSON.stringify({ accessToken: t.accessToken, refreshToken: t.refreshToken }));
    else localStorage.removeItem(KEY[p]);
    for (const l of listeners) l(p);
  },
  /** Called whenever a principal's tokens change (sign-in, refresh, sign-out). */
  onChange(l: (p: Principal) => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

/** The customer's selected profile (personal or business), sent as x-profile-id. */
const PROFILE_KEY = 'onvo.profile';
const profileListeners = new Set<() => void>();
export const profileStore = {
  get(): string | null {
    try {
      return localStorage.getItem(PROFILE_KEY);
    } catch {
      return null;
    }
  },
  set(id: string | null) {
    if (id === profileStore.get()) return;
    if (id) localStorage.setItem(PROFILE_KEY, id);
    else localStorage.removeItem(PROFILE_KEY);
    for (const l of profileListeners) l();
  },
  subscribe(l: () => void) {
    profileListeners.add(l);
    return () => {
      profileListeners.delete(l);
    };
  },
};

const refreshing: Partial<Record<Principal, Promise<boolean>>> = {};

async function refresh(p: Principal): Promise<boolean> {
  const t = tokens.get(p);
  if (!t) return false;
  refreshing[p] ??= (async () => {
    try {
      const res = await fetch(`${API_URL}${p === 'staff' ? '/admin/v1' : '/v1'}/auth/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: t.refreshToken }),
      });
      if (!res.ok) {
        tokens.set(p, null);
        return false;
      }
      tokens.set(p, await res.json());
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => delete refreshing[p], 0);
    }
  })();
  return refreshing[p]!;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  /** Whose token to send. Omit for public endpoints. */
  as?: Principal;
  signal?: AbortSignal;
}

export async function request<T = unknown>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const t = opts.as ? tokens.get(opts.as) : null;
  if (t) headers.authorization = `Bearer ${t.accessToken}`;
  const profile = opts.as === 'user' ? profileStore.get() : null;
  if (profile) headers['x-profile-id'] = profile;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'network', 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 401 && opts.as && t && !retried) {
    if (await refresh(opts.as)) return request<T>(path, opts, true);
  }
  const type = res.headers.get('content-type') ?? '';
  const data = type.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const e = (data as { error?: { code: string; message: string; details?: unknown } })?.error;
    if (res.status === 401 && opts.as) tokens.set(opts.as, null);
    // The saved profile no longer exists (other account, reseed): fall back to personal.
    if (res.status === 404 && profile && e?.message?.startsWith('Profile') && !retried) {
      profileStore.set(null);
      return request<T>(path, opts, true);
    }
    throw new ApiError(res.status, e?.code ?? 'error', e?.message ?? 'Something went wrong.', e?.details);
  }
  return data as T;
}

/** Download a file (CSV export) with the staff token. */
export async function download(path: string, filename: string) {
  const text = await request<string>(path, { as: 'staff' });
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
