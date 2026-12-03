/** WebSocket feed with automatic reconnect. One connection per principal. */
import { API_URL, tokens, type Principal } from './client';

type Handler = (data: any) => void;

class Feed {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<Handler>>();
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private wanted = false;
  connected = false;
  private statusListeners = new Set<(c: boolean) => void>();

  constructor(private principal: Principal | null) {
    if (principal) tokens.onChange((p) => p === principal && this.wanted && this.reconnect());
  }

  start() {
    this.wanted = true;
    if (!this.ws) this.open();
  }

  stop() {
    this.wanted = false;
    this.close();
  }

  private close() {
    if (this.timer) clearTimeout(this.timer);
    if (this.ping) clearInterval(this.ping);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.setConnected(false);
  }

  private reconnect() {
    this.close();
    if (this.wanted) this.open();
  }

  private open() {
    const token = this.principal ? tokens.get(this.principal)?.accessToken : undefined;
    if (this.principal && !token) return;
    const url = `${API_URL.replace(/^http/, 'ws')}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.setConnected(true);
      this.emit('connected', {});
      this.ping = setInterval(() => ws.readyState === 1 && ws.send('{"type":"ping"}'), 25_000);
    };
    ws.onmessage = (e) => {
      try {
        const m = JSON.parse(e.data);
        this.emit(m.type, m.data);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.ping) clearInterval(this.ping);
      this.setConnected(false);
      if (!this.wanted) return;
      // 4001: token expired. The next API call refreshes it and the change triggers a reconnect.
      const delay = e.code === 4001 ? 5000 : Math.min(15_000, 500 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.open(), delay);
    };
  }

  private setConnected(c: boolean) {
    this.connected = c;
    for (const l of this.statusListeners) l(c);
  }

  onStatus(l: (c: boolean) => void) {
    this.statusListeners.add(l);
    return () => {
      this.statusListeners.delete(l);
    };
  }

  on(type: string, h: Handler) {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(h);
    return () => {
      set!.delete(h);
    };
  }

  private emit(type: string, data: unknown) {
    for (const h of this.handlers.get(type) ?? []) h(data);
    for (const h of this.handlers.get('*') ?? []) h({ type, data });
  }
}

export const staffFeed = new Feed('staff');
export const userFeed = new Feed('user');
export const publicFeed = new Feed(null);
