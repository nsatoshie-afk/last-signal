// Real server, real Socket.IO connections: several players in one room, a full match,
// a refresh in the middle, a late joiner, and a stranger's origin turned away.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { startServer } from '../server/app.ts';
import type { View } from '../shared/types.ts';

const FAST = { briefing: 150, signal: 120, voting: 700, reveal: 150, nominate: 500, trial: 500, final: 120, finalVoting: 600, finalReveal: 150, earlyClose: 40 };
const dataDir = mkdtempSync(path.join(tmpdir(), 'lastsignal-'));
let srv: Awaited<ReturnType<typeof startServer>>;
let url = '';
const open: Socket[] = [];

before(async () => {
  srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, allowedOrigins: ['https://the-last-signal.opengame.gg'], timings: FAST, lobbyGraceMs: 300, log: false });
  url = `http://127.0.0.1:${srv.port}`;
});
after(async () => {
  for (const s of open) s.close();
  await srv.close();
});

class Player {
  s: Socket;
  view: View | null = null;
  views = 0;
  token = '';
  id = '';
  code = '';
  name: string;
  constructor(name: string, extraHeaders?: Record<string, string>) {
    this.name = name;
    this.s = connect(url, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders });
    open.push(this.s);
    this.s.on('view', (v: View) => {
      this.view = v;
      this.views++;
    });
  }
  ready() {
    return new Promise<void>((res, rej) => {
      if (this.s.connected) return res();
      this.s.once('connect', () => res());
      this.s.once('connect_error', (e) => rej(e));
    });
  }
  call(ev: string, data: unknown = {}): Promise<any> {
    return new Promise((res) => this.s.emit(ev, data, res));
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean, ms = 20000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await wait(15);
  }
}

test('six real connections play a whole match to a champion', async () => {
  const names = ['ADA', 'BAYO', 'CHIOMA', 'DEJI', 'EBUKA', 'FOLA'];
  const ps = names.map((n) => new Player(n));
  await Promise.all(ps.map((p) => p.ready()));
  const created = await ps[0].call('room:create', { name: ps[0].name, profileId: 'prof-ADA' });
  assert.ok(created.ok, created.error);
  ps[0].code = created.code;
  ps[0].token = created.token;
  ps[0].id = created.playerId;

  // start with too few people is refused
  const early = await ps[0].call('match:start');
  assert.equal(early.ok, false);

  for (const p of ps.slice(1)) {
    const j = await p.call('room:join', { code: created.code.toLowerCase(), name: p.name, profileId: `prof-${p.name}` });
    assert.ok(j.ok, j.error);
    p.token = j.token;
    p.id = j.playerId;
    p.code = j.code;
  }
  await until(() => ps.every((p) => p.view?.players.length === 6));
  assert.equal(ps[0].view!.players.find((x) => x.id === ps[0].id)!.isHost, true);

  // only the host can start
  assert.equal((await ps[2].call('match:start')).ok, false);
  assert.ok((await ps[0].call('match:start')).ok);
  await until(() => ps.every((p) => p.view?.phase === 'briefing'));

  // a seventh person cannot join a running match
  const late = new Player('GOZIE');
  await late.ready();
  const lj = await late.call('room:join', { code: created.code, name: 'GOZIE' });
  assert.equal(lj.ok, false);

  let refreshed = false;
  let sawSecretLeak = false;
  // everyone plays: a random vote, nominations, frequencies and final choices
  const play = async () => {
    for (let guard = 0; guard < 4000; guard++) {
      const v = ps[0].view!;
      if (v.phase === 'ended') return;
      for (const p of ps) {
        const pv = p.view;
        if (!pv) continue;
        const me = pv.players.find((x) => x.id === p.id);
        if (pv.phase === 'voting' && me?.alive && !pv.myChoice) {
          if (JSON.stringify(pv).match(/"(CONSENSUS|FRACTURE)"/)) sawSecretLeak = true;
          if (Math.random() < 0.95) await p.call('act:vote', { choice: Math.random() < 0.5 ? 'TRUST' : 'DEFECT' });
        }
        if (pv.phase === 'nominate' && me?.alive && !pv.myNominee) {
          const t = pv.players.filter((x) => x.alive && x.id !== p.id);
          await p.call('act:nominate', { target: t[Math.floor(Math.random() * t.length)].id });
        }
        if (pv.phase === 'trial' && me?.alive && !pv.myFreq) await p.call('act:freq', { freq: ['ALPHA', 'BETA', 'GAMMA'][Math.floor(Math.random() * 3)] });
        if (pv.phase === 'finalVoting' && pv.finalists.includes(p.id) && !pv.myFinal) await p.call('act:final', { choice: Math.random() < 0.5 ? 'SHARE' : 'STEAL' });
      }
      // halfway through, one player refreshes the page: new socket, same token
      if (!refreshed && v.round >= 2 && v.phase === 'voting') {
        refreshed = true;
        const old = ps[3];
        old.s.close();
        await until(() => ps[0].view!.players.find((x) => x.id === old.id)!.connected === false);
        const again = new Player(old.name);
        await again.ready();
        const r = await again.call('room:resume', { code: old.code, token: old.token });
        assert.ok(r.ok, r.error);
        assert.equal(r.playerId, old.id);
        again.id = old.id;
        again.token = old.token;
        again.code = old.code;
        ps[3] = again;
        await until(() => ps[0].view!.players.find((x) => x.id === old.id)!.connected === true);
      }
      await wait(20);
    }
  };
  await play();
  await until(() => ps.every((p) => p.view?.phase === 'ended'));
  assert.equal(sawSecretLeak, false, 'round type leaked during voting');
  assert.ok(refreshed, 'the refresh step ran');
  const s = ps[0].view!.summary!;
  assert.ok(s.champion, 'there is a champion');
  for (const p of ps) assert.equal(p.view!.summary!.champion, s.champion, 'everyone sees the same champion');
  assert.equal(ps[0].view!.players.filter((x) => x.alive).length, 1);

  // a 6-person online match counts for the leaderboard
  await srv.store.flush();
  const file = path.join(dataDir, 'leaderboard.json');
  assert.ok(existsSync(file));
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(saved.matches, 1);
  const res = await fetch(`${url}/api/leaderboard`);
  const lb = await res.json();
  assert.equal(lb.rows.length, 6);
  assert.equal(lb.rows[0].wins, 1);

  // rematch takes everyone back to the lobby
  const host = ps.find((p) => p.view!.players.find((x) => x.id === p.id)?.isHost)!;
  assert.ok((await host.call('match:rematch')).ok);
  await until(() => ps.every((p) => p.view?.phase === 'lobby'));
  for (const p of ps) p.s.close();
  late.s.close();
});

test('bad input is refused without crashing the server', async () => {
  const p = new Player('ZED');
  await p.ready();
  assert.equal((await p.call('act:vote', { choice: 'TRUST' })).ok, false); // not in a room
  assert.equal((await p.call('room:join', { code: 'ZZZZZ', name: 'ZED' })).ok, false);
  assert.equal((await p.call('room:join', null)).ok, false);
  assert.equal((await p.call('room:create', { name: '' })).ok, false);
  const c = await p.call('room:create', { name: 'ZED' });
  assert.ok(c.ok);
  assert.equal((await p.call('act:vote', { choice: 'MAYBE' })).ok, false);
  assert.equal((await p.call('room:resume', { code: c.code, token: 'x' })).ok, false);
  p.s.emit('act:vote', 'no callback'); // no ack function: must not throw
  const h = await fetch(`${url}/api/health`);
  assert.equal((await h.json()).ok, true);
  p.s.close();
});

test('only the allowed origins can connect', async () => {
  const good = new Player('OK', { Origin: 'https://the-last-signal.opengame.gg' });
  await good.ready();
  assert.ok(good.s.connected);
  good.s.close();
  const bad = new Player('NO', { Origin: 'https://evil.example' });
  await assert.rejects(bad.ready());
  const alsoBad = new Player('NO2', { Origin: 'https://other.opengame.gg' });
  await assert.rejects(alsoBad.ready());
});

test('creating rooms too fast is slowed down', async () => {
  const p = new Player('SPAM');
  await p.ready();
  let refused = 0;
  for (let i = 0; i < 10; i++) {
    const r = await p.call('room:create', { name: 'SPAM' });
    if (!r.ok && /Slow down/.test(r.error)) refused++;
  }
  assert.ok(refused >= 3);
  p.s.close();
});
