import type { WebSocket } from 'ws';

/**
 * In-process pub/sub for WebSocket clients. Each socket joins rooms:
 *   user:<id>    a customer's own updates (orders, balances, transfers, KYC)
 *   staff        every signed-in staff member (admin feed)
 *   prices       public price ticks
 * For several API instances, swap `publish` for Redis pub/sub; the room model stays the same.
 */
export interface RealtimeMessage {
  type: string;
  data: unknown;
}

type Listener = (room: string, msg: RealtimeMessage) => void;

class Hub {
  private rooms = new Map<string, Set<WebSocket>>();
  private listeners = new Set<Listener>();

  join(room: string, ws: WebSocket) {
    let set = this.rooms.get(room);
    if (!set) this.rooms.set(room, (set = new Set()));
    set.add(ws);
  }

  leaveAll(ws: WebSocket) {
    for (const [room, set] of this.rooms) {
      set.delete(ws);
      if (set.size === 0) this.rooms.delete(room);
    }
  }

  /** Kick sockets in a room (e.g. after sign-out everywhere). */
  close(room: string, code = 4001, reason = 'Session ended') {
    for (const ws of this.rooms.get(room) ?? []) ws.close(code, reason);
  }

  publish(room: string, type: string, data: unknown) {
    const msg: RealtimeMessage = { type, data };
    const payload = JSON.stringify(msg);
    for (const ws of this.rooms.get(room) ?? []) {
      if (ws.readyState === 1) ws.send(payload);
    }
    for (const l of this.listeners) l(room, msg);
  }

  toUser(userId: string, type: string, data: unknown) {
    this.publish(`user:${userId}`, type, data);
  }

  toStaff(type: string, data: unknown) {
    this.publish('staff', type, data);
  }

  /** Everyone connected: public price room and staff (e.g. a feature was switched on or off). */
  broadcast(type: string, data: unknown) {
    this.publish('prices', type, data);
    this.publish('staff', type, data);
  }

  /** Observe every published message (used by tests). */
  subscribe(l: Listener) {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  size(room: string) {
    return this.rooms.get(room)?.size ?? 0;
  }
}

export const hub = new Hub();
