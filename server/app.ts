// The online server: Express for the page and a small API, Socket.IO for live rooms.
// The game rules live in shared/room.ts; this file only moves messages and guards the door.
import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import { Room, makeRoomCode, cleanRoomCode, type Timings } from '../shared/room.ts';
import { Store } from './store.ts';
import { RateLimiter } from './ratelimit.ts';

export interface ServerOptions {
  port: number;
  host?: string;
  dataDir: string;
  allowedOrigins: string[]; // exact origins, e.g. https://the-last-signal.opengame.gg
  staticDir?: string | null; // built client to serve, if any
  timings?: Partial<Timings>;
  roomIdleMs?: number;
  lobbyGraceMs?: number;
  log?: boolean;
}

interface Seat {
  room: Room;
  playerId: string;
}

const MAX_ROOMS = 500;

export async function startServer(opts: ServerOptions) {
  const log = (...a: unknown[]) => opts.log !== false && console.log('[last-signal]', ...a);
  const store = new Store(opts.dataDir);
  await store.load();

  const app = express();
  app.disable('x-powered-by');
  const allowed = new Set(opts.allowedOrigins.filter(Boolean));
  const sameHost = (origin: string, host: string | undefined) => {
    try {
      return !!host && new URL(origin).host === host;
    } catch {
      return false;
    }
  };
  // No Origin header (not a browser), an allowed origin, or the page this server serves itself.
  const originOk = (origin: string | undefined, host?: string) => !origin || allowed.has(origin) || (!!host && sameHost(origin, host));

  app.use('/api', (req, res, next) => {
    const o = req.headers.origin;
    if (o && allowed.has(o)) {
      res.setHeader('Access-Control-Allow-Origin', o);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.size, matches: store.totalMatches }));
  app.get('/api/leaderboard', (_req, res) => res.json({ rows: store.leaderboard(20), matches: store.totalMatches }));
  app.get('/api/profile/:id', (req, res) => {
    const p = store.profile(String(req.params.id).slice(0, 64));
    res.json(p ? { name: p.name, matches: p.matches, wins: p.wins, bestScore: p.bestScore, totalScore: p.totalScore, titles: p.titles } : null);
  });
  if (opts.staticDir && existsSync(opts.staticDir)) {
    app.use(express.static(opts.staticDir, { index: 'index.html', maxAge: '1h' }));
    app.get(/^\/(?!api|socket\.io).*/, (_req, res) => res.sendFile(path.join(opts.staticDir!, 'index.html')));
  }

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: (o, cb) => cb(null, originOk(o)), methods: ['GET', 'POST'] },
    allowRequest: (req, cb) => cb(null, originOk(req.headers.origin, req.headers.host)),
    maxHttpBufferSize: 8 * 1024,
    pingInterval: 10000,
    pingTimeout: 8000,
  });

  const rooms = new Map<string, Room>();
  const sockets = new Map<string, Set<Socket>>(); // room code -> sockets
  const seatOf = new WeakMap<Socket, Seat>();
  const pendingPush = new Set<Room>();
  const leaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const limiter = new RateLimiter();

  function push(room: Room) {
    if (pendingPush.has(room)) return;
    pendingPush.add(room);
    queueMicrotask(() => {
      pendingPush.delete(room);
      for (const s of sockets.get(room.code) || []) {
        const seat = seatOf.get(s);
        if (seat && seat.room === room) s.emit('view', room.viewFor(seat.playerId));
      }
    });
  }

  function createRoom(): Room | null {
    if (rooms.size >= MAX_ROOMS) return null;
    let code = makeRoomCode();
    for (let i = 0; i < 20 && rooms.has(code); i++) code = makeRoomCode();
    if (rooms.has(code)) return null;
    const room = new Room({
      code,
      timings: opts.timings,
      onChange: push,
      onEnd: (r, summary) => {
        const counted = store.recordMatch(summary, r.players);
        log(`room ${r.code} match ended after ${summary.rounds} rounds; leaderboard ${counted ? 'updated' : 'not counted (fewer than 4 people)'}`);
      },
    });
    rooms.set(code, room);
    sockets.set(code, new Set());
    return room;
  }

  function seat(socket: Socket, room: Room, playerId: string) {
    const prev = seatOf.get(socket);
    if (prev) unseat(socket, true);
    seatOf.set(socket, { room, playerId });
    sockets.get(room.code)!.add(socket);
    socket.join(room.code);
    const t = leaveTimers.get(playerId);
    if (t) clearTimeout(t), leaveTimers.delete(playerId);
    // one live connection per player: an older tab gets bumped
    for (const other of sockets.get(room.code)!) {
      const s2 = seatOf.get(other);
      if (other !== socket && s2 && s2.playerId === playerId) {
        seatOf.delete(other);
        sockets.get(room.code)!.delete(other);
        other.emit('kicked', { reason: 'You opened this room in another tab.' });
      }
    }
    room.setConnected(playerId, true);
    push(room);
  }

  function unseat(socket: Socket, leaving: boolean) {
    const s = seatOf.get(socket);
    if (!s) return;
    seatOf.delete(socket);
    sockets.get(s.room.code)?.delete(socket);
    socket.leave(s.room.code);
    const { room, playerId } = s;
    if (leaving) {
      room.leave(playerId);
    } else {
      room.setConnected(playerId, false);
      // keep the seat for a moment so a refresh does not lose it
      if (room.phase === 'lobby' || room.phase === 'ended') {
        const t = setTimeout(() => {
          leaveTimers.delete(playerId);
          const p = room.byId(playerId);
          if (p && !p.connected && (room.phase === 'lobby' || room.phase === 'ended')) room.leave(playerId);
        }, opts.lobbyGraceMs ?? 30000);
        leaveTimers.set(playerId, t);
      }
    }
  }

  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const fn = (v: unknown): ((x: unknown) => void) => (typeof v === 'function' ? (v as (x: unknown) => void) : () => {});

  io.on('connection', (socket) => {
    const ip = String(socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || '').split(',')[0].trim();
    const guard = (kind: 'create' | 'join' | 'act', ack: (x: unknown) => void) => {
      if (limiter.allow(kind === 'act' ? socket.id : ip, kind)) return true; // friends on one wifi share an IP, so actions count per connection
      ack({ ok: false, error: 'Slow down a little and try again in a moment.' });
      return false;
    };

    socket.on('room:create', (raw, cb) => {
      const ack = fn(cb);
      if (!guard('create', ack)) return;
      const d = obj(raw);
      const room = createRoom();
      if (!room) return ack({ ok: false, error: 'The server is full right now. Try practice mode.' });
      const j = room.join(d.name, { profileId: str(d.profileId, 64) ?? null, avatarSeed: typeof d.avatarSeed === 'number' ? d.avatarSeed >>> 0 : undefined });
      if (!j.ok) {
        rooms.delete(room.code);
        sockets.delete(room.code);
        room.destroy();
        return ack(j);
      }
      seat(socket, room, j.player.id);
      ack({ ok: true, code: room.code, playerId: j.player.id, token: j.player.token });
      log(`room ${room.code} created`);
    });

    socket.on('room:join', (raw, cb) => {
      const ack = fn(cb);
      if (!guard('join', ack)) return;
      const d = obj(raw);
      const code = cleanRoomCode(d.code);
      const room = code ? rooms.get(code) : undefined;
      if (!room) return ack({ ok: false, error: 'No room with that code. Check the 5 letters and try again.' });
      const j = room.join(d.name, { profileId: str(d.profileId, 64) ?? null, avatarSeed: typeof d.avatarSeed === 'number' ? d.avatarSeed >>> 0 : undefined });
      if (!j.ok) return ack(j);
      seat(socket, room, j.player.id);
      ack({ ok: true, code: room.code, playerId: j.player.id, token: j.player.token });
    });

    socket.on('room:resume', (raw, cb) => {
      const ack = fn(cb);
      if (!guard('join', ack)) return;
      const d = obj(raw);
      const code = cleanRoomCode(d.code);
      const room = code ? rooms.get(code) : undefined;
      const p = room?.byToken(d.token);
      if (!room || !p) return ack({ ok: false, error: 'That match is no longer running.' });
      seat(socket, room, p.id);
      ack({ ok: true, code: room.code, playerId: p.id, token: p.token });
    });

    socket.on('room:leave', (_raw, cb) => {
      unseat(socket, true);
      fn(cb)({ ok: true });
    });

    const act = (event: string, run: (s: Seat, d: Record<string, unknown>) => { ok: boolean; error?: string }) => {
      socket.on(event, (raw, cb) => {
        const ack = fn(cb);
        if (!guard('act', ack)) return;
        const s = seatOf.get(socket);
        if (!s) return ack({ ok: false, error: 'You are not in a room.' });
        ack(run(s, obj(raw)));
      });
    };
    act('player:ready', (s, d) => s.room.setReady(s.playerId, !!d.ready));
    act('match:start', (s) => s.room.start(s.playerId));
    act('match:rematch', (s) => s.room.rematch(s.playerId));
    act('act:vote', (s, d) => s.room.vote(s.playerId, d.choice));
    act('act:nominate', (s, d) => s.room.nominate(s.playerId, d.target));
    act('act:freq', (s, d) => s.room.pickFreq(s.playerId, d.freq));
    act('act:final', (s, d) => s.room.finalChoice(s.playerId, d.choice));

    socket.on('disconnect', () => unseat(socket, false));
  });

  // Close rooms that nobody is using.
  const idleMs = opts.roomIdleMs ?? 30 * 60 * 1000;
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      const anyone = room.players.some((p) => !p.isBot && p.connected);
      if ((!anyone && now - room.lastActivity > 60_000) || now - room.lastActivity > idleMs || room.players.length === 0) {
        for (const s of sockets.get(code) || []) s.emit('room:closed');
        room.destroy();
        rooms.delete(code);
        sockets.delete(code);
      }
    }
    limiter.sweep();
  }, 15_000);
  sweeper.unref();

  await new Promise<void>((resolve) => server.listen(opts.port, opts.host ?? '0.0.0.0', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : opts.port;
  log(`listening on port ${port}; allowed origins: ${[...allowed].join(', ') || '(same origin only)'}`);

  return {
    port,
    rooms,
    store,
    async close() {
      clearInterval(sweeper);
      for (const t of leaveTimers.values()) clearTimeout(t);
      for (const r of rooms.values()) r.destroy();
      io.close();
      await new Promise<void>((r) => server.close(() => r()));
      await store.flush();
    },
  };
}
