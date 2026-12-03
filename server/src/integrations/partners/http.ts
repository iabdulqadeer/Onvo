/** Small JSON-over-HTTPS helper for partner APIs: timeouts and readable errors. */
export class PartnerApiError extends Error {
  constructor(
    readonly partner: string,
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(`${partner}: ${message}`);
  }
}

export async function partnerFetch<T>(
  partner: string,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 10_000);
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? 'GET',
      headers: { accept: 'application/json', ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}), ...init.headers },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    throw new PartnerApiError(partner, 0, (err as Error).name === 'AbortError' ? 'timed out' : `unreachable (${(err as Error).message})`);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const b = body as { message?: string; error?: { message?: string }; code?: string } | null;
    const msg = (typeof b === 'object' && b && (b.message ?? b.error?.message ?? b.code)) || `HTTP ${res.status}`;
    throw new PartnerApiError(partner, res.status, String(msg), body);
  }
  return body as T;
}

export const header = (h: Record<string, string | string[] | undefined>, name: string) => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

export const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
