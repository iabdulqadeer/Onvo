import type { FastifyInstance } from 'fastify';
import { verifyAccess } from '../auth/tokens.ts';
import { prisma } from '../db.ts';
import { snapshot } from '../services/pricing.ts';
import { hub } from './hub.ts';

/**
 * GET /ws?token=<access token>
 * Anonymous sockets receive price ticks only. Customers also get their own
 * updates; staff get the admin feed. Clients may send {"type":"ping"}.
 */
export async function socketRoutes(app: FastifyInstance) {
  app.get('/ws', { websocket: true }, async (socket, req) => {
    const token = (req.query as { token?: string }).token;
    let rooms = ['prices'];
    if (token) {
      try {
        const c = await verifyAccess(token);
        const s = await prisma.session.findUnique({ where: { id: c.sid } });
        if (!s || s.revokedAt) throw new Error('session ended');
        rooms = c.typ === 'staff' ? ['prices', 'staff', `staff:${c.sub}`] : ['prices', `user:${c.sub}`, `session:${c.sid}`];
      } catch {
        socket.send(JSON.stringify({ type: 'auth.error', data: { message: 'Session expired' } }));
        socket.close(4001, 'Session expired');
        return;
      }
    }
    for (const r of rooms) hub.join(r, socket);
    socket.send(JSON.stringify({ type: 'hello', data: { rooms: rooms.map((r) => r.split(':')[0]), prices: snapshot() } }));
    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw));
        if (msg?.type === 'ping') socket.send(JSON.stringify({ type: 'pong', data: { at: Date.now() } }));
      } catch {
        /* ignore */
      }
    });
    socket.on('close', () => hub.leaveAll(socket));
  });
}
