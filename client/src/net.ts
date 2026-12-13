// One interface for both ways to play: a local practice room in this tab, or a live room on the server.
import { io, type Socket } from 'socket.io-client';
import { Room, type Clock } from '../../shared/room.ts';
import { randomSeed } from '../../shared/rng.ts';
import type { View } from '../../shared/types.ts';
import { saveSession } from './profile.ts';

export type ConnState = 'local' | 'connecting' | 'online' | 'reconnecting' | 'offline';

export interface Game {
  mode: 'practice' | 'online';
  subscribe(fn: (v: View) => void): () => void;
  onState(fn: (s: ConnState) => void): () => void;
  state: ConnState;
  clockOffset: number; // server time minus local time
  vote(c: 'TRUST' | 'DEFECT'): Promise<Res>;
  nominate(id: string): Promise<Res>;
  freq(f: 'ALPHA' | 'BETA' | 'GAMMA'): Promise<Res>;
  final(c: 'SHARE' | 'STEAL'): Promise<Res>;
  ready(r: boolean): Promise<Res>;
  start(): Promise<Res>;
  rematch(): Promise<Res>;
  speed(s: number): Promise<Res>;
  leave(): void;
  /** Practice only: freeze the match while OpenGame pauses the game (tab hidden, page overlay). */
  pause?(paused: boolean): void;
}

export type Res = { ok: boolean; error?: string; [k: string]: unknown };

class Emitter<T> {
  private fns = new Set<(x: T) => void>();
  last: T | null = null;
  on(fn: (x: T) => void) {
    this.fns.add(fn);
    if (this.last !== null) fn(this.last);
    return () => void this.fns.delete(fn);
  }
  emit(x: T) {
    this.last = x;
    for (const f of this.fns) f(x);
  }
}

// A real-time clock that can stop. While paused no timer fires and the match's time stands
// still; on resume every timer carries on with the time it had left.
export class PausableClock implements Clock {
  private paused = false;
  private pausedAt = 0;
  lost = 0; // ms spent paused so far
  private nextId = 1;
  private timers = new Map<number, { at: number; fn: () => void; h: ReturnType<typeof setTimeout> | null }>();
  now() {
    return (this.paused ? this.pausedAt : Date.now()) - this.lost;
  }
  setTimeout(fn: () => void, ms: number) {
    const id = this.nextId++;
    const t = { at: this.now() + Math.max(0, ms), fn, h: null as ReturnType<typeof setTimeout> | null };
    this.timers.set(id, t);
    if (!this.paused) this.arm(id);
    return id;
  }
  clearTimeout(h: unknown) {
    const t = this.timers.get(h as number);
    if (t?.h) clearTimeout(t.h);
    this.timers.delete(h as number);
  }
  setPaused(p: boolean) {
    if (p === this.paused) return;
    if (p) {
      this.pausedAt = Date.now();
      this.paused = true;
      for (const t of this.timers.values()) {
        if (t.h) clearTimeout(t.h);
        t.h = null;
      }
    } else {
      this.lost += Date.now() - this.pausedAt;
      this.paused = false;
      for (const id of this.timers.keys()) this.arm(id);
    }
  }
  private arm(id: number) {
    const t = this.timers.get(id);
    if (!t) return;
    t.h = setTimeout(() => {
      this.timers.delete(id);
      t.fn();
    }, Math.max(0, t.at - this.now()));
  }
}

// ---------------- practice: the same rules engine, running in this tab ----------------
export function startPractice(o: { name: string; avatarSeed: number; bots: number; seed?: number; daily?: string | null }): Game {
  const views = new Emitter<View>();
  const states = new Emitter<ConnState>();
  let me = '';
  let push = false;
  const clock = new PausableClock();
  const room: Room = new Room({
    code: o.daily ? 'DAILY' : 'PRACT',
    seed: o.seed ?? randomSeed(),
    clock,
    practice: true,
    daily: o.daily ?? null,
    onChange: () => {
      if (push || !me) return;
      push = true;
      queueMicrotask(() => {
        push = false;
        views.emit(room.viewFor(me));
      });
    },
  });
  const j = room.join(o.name, { avatarSeed: o.avatarSeed });
  if (!j.ok) throw new Error(j.error);
  me = j.player.id;
  room.addBots(o.bots);
  states.emit('local');
  views.emit(room.viewFor(me));
  const ok = (r: Res) => Promise.resolve(r);
  return {
    mode: 'practice',
    state: 'local',
    // deadlines are on the match clock, which falls behind real time by the time spent paused
    get clockOffset() {
      return -clock.lost;
    },
    subscribe: (fn) => views.on(fn),
    onState: (fn) => states.on(fn),
    vote: (c) => ok(room.vote(me, c)),
    nominate: (id) => ok(room.nominate(me, id)),
    freq: (f) => ok(room.pickFreq(me, f)),
    final: (c) => ok(room.finalChoice(me, c)),
    ready: (r) => ok(room.setReady(me, r)),
    start: () => ok(room.start(me)),
    rematch: () => ok(room.rematch(me)),
    speed: (x) => ok(room.setSpeed(me, x)),
    leave: () => room.destroy(),
    pause: (p) => {
      clock.setPaused(p);
      if (!p) views.emit(room.viewFor(me));
    },
  };
}

// ---------------- online: Socket.IO to the game server ----------------
export function serverUrl(): string {
  const env = import.meta.env?.VITE_SERVER_URL as string | undefined;
  return (env && env.trim()) || window.location.origin;
}

// Is a game server reachable? (On a static host there is none, and that is fine: practice still works.)
export async function serverAvailable(timeoutMs = 3500): Promise<boolean> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(serverUrl().replace(/\/$/, '') + '/api/health', { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) return false;
    const j = await r.json();
    return !!j?.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

export async function fetchLeaderboard() {
  const r = await fetch(serverUrl().replace(/\/$/, '') + '/api/leaderboard', { cache: 'no-store' });
  if (!r.ok) throw new Error('unavailable');
  return (await r.json()) as { rows: { rank: number; name: string; wins: number; matches: number; bestScore: number; topTitle: string | null }[]; matches: number };
}

export interface JoinIntent {
  kind: 'create' | 'join' | 'resume';
  name?: string;
  code?: string;
  token?: string;
  profileId: string;
  avatarSeed: number;
}

export function connectOnline(intent: JoinIntent): Promise<Game> {
  return new Promise((resolve, reject) => {
    const views = new Emitter<View>();
    const states = new Emitter<ConnState>();
    const socket: Socket = io(serverUrl(), { transports: ['websocket', 'polling'], reconnection: true, reconnectionDelay: 600, reconnectionDelayMax: 4000, timeout: 6000 });
    let session: { code: string; token: string } | null = intent.kind === 'resume' ? { code: intent.code!, token: intent.token! } : null;
    let settled = false;
    let left = false;
    const game: Game = {
      mode: 'online',
      state: 'connecting',
      clockOffset: 0,
      subscribe: (fn) => views.on(fn),
      onState: (fn) => states.on(fn),
      vote: (c) => call('act:vote', { choice: c }),
      nominate: (id) => call('act:nominate', { target: id }),
      freq: (f) => call('act:freq', { freq: f }),
      final: (c) => call('act:final', { choice: c }),
      ready: (r) => call('player:ready', { ready: r }),
      start: () => call('match:start'),
      rematch: () => call('match:rematch'),
      speed: () => Promise.resolve({ ok: false, error: 'Online matches run at one speed for everyone.' }),
      leave: () => {
        left = true;
        saveSession(null);
        socket.emit('room:leave', {}, () => socket.close());
        setTimeout(() => socket.close(), 500);
      },
    };
    const setState = (s: ConnState) => {
      game.state = s;
      states.emit(s);
    };
    setState('connecting');
    function call(ev: string, data: unknown = {}): Promise<Res> {
      return new Promise((res) => {
        if (!socket.connected) return res({ ok: false, error: 'Reconnecting to the server…' });
        socket.timeout(5000).emit(ev, data, (err: unknown, r: Res) => res(err ? { ok: false, error: 'The server did not answer. Try again.' } : r));
      });
    }
    socket.on('view', (v: View) => {
      game.clockOffset = v.now - Date.now();
      views.emit(v);
    });
    socket.on('kicked', () => {
      left = true;
      setState('offline');
      socket.close();
    });
    socket.on('room:closed', () => {
      saveSession(null);
      setState('offline');
    });
    socket.on('disconnect', () => {
      if (!left) setState('reconnecting');
    });
    socket.on('connect_error', () => {
      if (!settled) {
        settled = true;
        socket.close();
        reject(new Error('Could not reach the game server.'));
      } else if (!left) setState('reconnecting');
    });
    socket.on('connect', async () => {
      const first = !session;
      const ev = session ? 'room:resume' : intent.kind === 'create' ? 'room:create' : 'room:join';
      const payload = session ? session : { name: intent.name, code: intent.code, profileId: intent.profileId, avatarSeed: intent.avatarSeed };
      const r: Res = await new Promise((res) => socket.timeout(6000).emit(ev, payload, (err: unknown, x: Res) => res(err ? { ok: false, error: 'The server did not answer.' } : x)));
      if (!r.ok) {
        if (!settled) {
          settled = true;
          socket.close();
          reject(new Error(r.error || 'Could not join.'));
        } else {
          saveSession(null);
          setState('offline');
          socket.close();
        }
        return;
      }
      session = { code: String(r.code), token: String(r.token) };
      saveSession({ ...session, at: Date.now() });
      setState('online');
      if (!settled) {
        settled = true;
        resolve(game);
      } else if (first) resolve(game);
    });
  });
}
