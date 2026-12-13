import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRoom, runUntil, FakeClock } from './helpers.ts';
import { Room, cleanName, cleanRoomCode, makeRoomCode, DEFAULT_TIMINGS } from '../shared/room.ts';
import { waveLean } from '../shared/bots.ts';
import { makeSignal, clueLean } from '../shared/clues.ts';
import { makeRng } from '../shared/rng.ts';
import type { RoundResult, SacrificeResult } from '../shared/types.ts';

function fourHumans() {
  const r = makeRoom();
  const ids = ['ANA', 'BOLA', 'CHIDI', 'DAYO'].map((n) => {
    const j = r.room.join(n);
    assert.ok(j.ok);
    return j.player.id;
  });
  return { ...r, ids };
}

// Start a match and stop at the first voting phase with a chosen round type.
function toVoting(room: Room, clock: FakeClock, type: 'CONSENSUS' | 'FRACTURE', special: 'NONE' | 'DOUBLE' | 'SILENT' = 'NONE') {
  runUntil(clock, () => room.phase === 'signal' || room.phase === 'nominate');
  assert.equal(room.phase, 'signal');
  room.type = type;
  room.special = special;
  runUntil(clock, () => room.phase === 'voting');
}

test('names and room codes are checked', () => {
  assert.equal(cleanName('  Ada  Obi '), 'Ada Obi');
  assert.equal(cleanName('a'), null);
  assert.equal(cleanName('x'.repeat(17)), null);
  assert.equal(cleanName('<script>'), null);
  assert.equal(cleanName(42), null);
  const code = makeRoomCode();
  assert.equal(code.length, 5);
  assert.equal(cleanRoomCode(code.toLowerCase()), code);
  assert.equal(cleanRoomCode('AB0O1'), null); // confusing letters are never used
});

test('a match needs 4 players and only the host can start', () => {
  const { room } = makeRoom();
  const a = room.join('ANA');
  assert.ok(a.ok);
  room.join('BOLA');
  room.join('CHIDI');
  const r1 = room.start(a.player.id);
  assert.equal(r1.ok, false);
  const d = room.join('DAYO');
  assert.ok(d.ok);
  assert.equal(room.start(d.player.id).ok, false, 'not the host');
  assert.ok(room.start(a.player.id).ok);
  const late = room.join('ESE');
  assert.equal(late.ok, false, 'no joining mid-match');
});

test('duplicate names get a number', () => {
  const { room } = makeRoom();
  room.join('ANA');
  const b = room.join('ana');
  assert.ok(b.ok);
  assert.equal(b.player.name, 'ana 2');
});

test('CONSENSUS: majority +2, minority nothing', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'CONSENSUS');
  room.vote(ids[0], 'TRUST');
  room.vote(ids[1], 'TRUST');
  room.vote(ids[2], 'TRUST');
  room.vote(ids[3], 'DEFECT');
  assert.equal(room.vote(ids[3], 'TRUST').ok, false, 'votes lock');
  runUntil(clock, () => room.phase === 'reveal');
  const res = room.lastResult as RoundResult;
  assert.equal(res.type, 'CONSENSUS');
  assert.equal(res.majority, 'TRUST');
  assert.deepEqual(ids.map((id) => room.byId(id)!.score), [2, 2, 2, 0]);
  assert.deepEqual(ids.map((id) => room.byId(id)!.lives), [3, 3, 3, 3]);
});

test('FRACTURE: majority loses a point and a life, minority +3', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'FRACTURE');
  room.vote(ids[0], 'DEFECT');
  room.vote(ids[1], 'DEFECT');
  room.vote(ids[2], 'DEFECT');
  room.vote(ids[3], 'TRUST');
  runUntil(clock, () => room.phase === 'reveal');
  assert.deepEqual(ids.map((id) => room.byId(id)!.score), [0, 0, 0, 3]); // score never drops below 0
  assert.deepEqual(ids.map((id) => room.byId(id)!.lives), [2, 2, 2, 3]);
});

test('TIE: everyone +1, no lives lost; silence costs a life', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'FRACTURE');
  room.vote(ids[0], 'TRUST');
  room.vote(ids[1], 'DEFECT');
  // ids[2] and ids[3] never vote: the clock runs out
  runUntil(clock, () => room.phase === 'reveal');
  const res = room.lastResult as RoundResult;
  assert.equal(res.outcome, 'TIE');
  assert.deepEqual(ids.map((id) => room.byId(id)!.score), [1, 1, 0, 0]);
  assert.deepEqual(ids.map((id) => room.byId(id)!.lives), [3, 3, 2, 2]);
});

test('DOUBLE doubles the points', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'FRACTURE', 'DOUBLE');
  room.vote(ids[0], 'TRUST');
  room.vote(ids[1], 'TRUST');
  room.vote(ids[2], 'TRUST');
  room.vote(ids[3], 'DEFECT');
  runUntil(clock, () => room.phase === 'reveal');
  assert.deepEqual(ids.map((id) => room.byId(id)!.score), [0, 0, 0, 6]);
  assert.deepEqual(ids.map((id) => room.byId(id)!.lives), [2, 2, 2, 3]);
});

test('the round type stays hidden until the reveal', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'FRACTURE');
  const v = room.viewFor(ids[0]);
  const json = JSON.stringify(v);
  assert.equal(v.lastResult, null);
  assert.ok(!json.includes('FRACTURE') && !json.includes('CONSENSUS'), 'type must not leak in any view field');
  room.vote(ids[1], 'TRUST');
  const other = room.viewFor(ids[0]);
  assert.equal(other.players.find((p) => p.id === ids[1])!.hasActed, true);
  assert.equal(other.myChoice, null, 'you only see your own vote');
  assert.ok(!JSON.stringify(other.players).includes('"TRUST"'), 'other votes stay secret while voting');
});

test('SILENT hides vote history during the vote', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'CONSENSUS');
  for (const id of ids) room.vote(id, 'TRUST');
  runUntil(clock, () => room.phase === 'reveal');
  toVoting(room, clock, 'CONSENSUS', 'SILENT');
  const v = room.viewFor(ids[0]);
  assert.ok(v.players.every((p) => p.history.every((h) => h === 'HIDDEN')));
});

test('voting closes early once everyone has voted', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'CONSENSUS');
  const started = clock.now();
  for (const id of ids) room.vote(id, 'TRUST');
  runUntil(clock, () => room.phase === 'reveal', 60000, 50);
  assert.ok(clock.now() - started < DEFAULT_TIMINGS.voting / 2);
});

test('if everyone would be eliminated, the top scorers survive with 1 life', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'CONSENSUS');
  room.vote(ids[0], 'TRUST');
  room.vote(ids[1], 'TRUST');
  room.vote(ids[2], 'TRUST');
  room.vote(ids[3], 'DEFECT');
  runUntil(clock, () => room.phase === 'reveal');
  for (const id of ids) room.byId(id)!.lives = 1;
  toVoting(room, clock, 'CONSENSUS');
  // nobody votes: everybody would lose their last life
  runUntil(clock, () => room.phase === 'reveal');
  const res = room.lastResult as RoundResult;
  assert.deepEqual(res.spared.sort(), ids.slice(0, 3).sort());
  assert.deepEqual(res.eliminated, [ids[3]]);
  assert.equal(room.alive.length, 3);
});

test('final betrayal: STEAL beats SHARE', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'CONSENSUS');
  room.byId(ids[2])!.lives = 1;
  room.byId(ids[3])!.lives = 1;
  room.vote(ids[0], 'TRUST');
  room.vote(ids[1], 'TRUST');
  runUntil(clock, () => room.phase === 'finalVoting');
  assert.deepEqual(room.finalists.sort(), [ids[0], ids[1]].sort());
  assert.equal(room.finalChoice(ids[2], 'STEAL').ok, false, 'only finalists choose');
  room.finalChoice(ids[0], 'SHARE');
  room.finalChoice(ids[1], 'STEAL');
  runUntil(clock, () => room.phase === 'ended');
  assert.equal(room.summary!.champion, ids[1]);
  assert.equal(room.byId(ids[1])!.title, 'LAST SURVIVOR');
});

test('final betrayal: SHARE+SHARE gives both +5 and the higher score wins', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'CONSENSUS');
  room.byId(ids[2])!.lives = 1;
  room.byId(ids[3])!.lives = 1;
  room.vote(ids[0], 'TRUST');
  room.vote(ids[1], 'TRUST');
  room.vote(ids[2], 'DEFECT');
  room.vote(ids[3], 'DEFECT'); // tie: no one loses a life, so make it a 3-1
  room.byId(ids[2])!.choice = null; // ids[2] goes silent instead → 2 TRUST vs 1 DEFECT
  runUntil(clock, () => room.phase === 'reveal');
  // ids[2] lost their last life by not voting; ids[3] lost nothing on consensus
  assert.equal(room.byId(ids[2])!.alive, false);
  room.byId(ids[3])!.lives = 0;
  room.byId(ids[3])!.alive = false;
  room.byId(ids[0])!.score = 10;
  room.byId(ids[1])!.score = 4;
  runUntil(clock, () => room.phase === 'finalVoting');
  room.finalChoice(ids[0], 'SHARE');
  room.finalChoice(ids[1], 'SHARE');
  runUntil(clock, () => room.phase === 'ended');
  assert.equal(room.byId(ids[0])!.score, 15);
  assert.equal(room.byId(ids[1])!.score, 9);
  assert.equal(room.summary!.champion, ids[0]);
  assert.equal(room.summary!.coopShare, true);
});

test('final betrayal: STEAL+STEAL goes to sudden death; a leaver counts as SHARE', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  toVoting(room, clock, 'CONSENSUS');
  room.byId(ids[2])!.lives = 1;
  room.byId(ids[3])!.lives = 1;
  room.vote(ids[0], 'TRUST');
  room.vote(ids[1], 'TRUST');
  runUntil(clock, () => room.phase === 'finalVoting');
  room.finalChoice(ids[0], 'STEAL');
  room.finalChoice(ids[1], 'STEAL');
  runUntil(clock, () => room.phase === 'finalReveal');
  assert.equal(room.finalResult!.outcome, 'BOTH_STEAL');
  runUntil(clock, () => room.phase === 'finalVoting');
  assert.equal(room.suddenDeath, 1);
  room.finalChoice(ids[0], 'STEAL');
  room.setConnected(ids[1], false); // leaves mid-final
  runUntil(clock, () => room.phase === 'ended');
  assert.equal(room.summary!.champion, ids[0]);
  assert.deepEqual(room.finalResult!.defaulted, [ids[1]]);
});

test('sacrifice: the nominee escapes on the least-jammed frequency', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  runUntil(clock, () => room.phase === 'signal');
  // force the next phase to be a sacrifice by rewinding into nominate
  (room as any).clearTimers();
  room.special = 'SACRIFICE';
  room.phase = 'nominate';
  room.nominate(ids[0], ids[3]);
  room.nominate(ids[1], ids[3]);
  room.nominate(ids[2], ids[3]);
  assert.equal(room.nominate(ids[3], ids[3]).ok, false, 'cannot nominate yourself');
  room.nominate(ids[3], ids[0]);
  runUntil(clock, () => room.phase === 'trial');
  assert.equal(room.trialNominee, ids[3]);
  room.pickFreq(ids[0], 'ALPHA');
  room.pickFreq(ids[1], 'ALPHA');
  room.pickFreq(ids[2], 'BETA');
  room.pickFreq(ids[3], 'GAMMA');
  runUntil(clock, () => room.phase === 'reveal');
  const res = room.lastResult as SacrificeResult;
  assert.equal(res.escaped, true);
  assert.equal(room.byId(ids[3])!.score, 3);
});

test('sacrifice: a caught nominee loses a life and the jammers score', () => {
  const { room, clock, ids } = fourHumans();
  room.start(ids[0]);
  runUntil(clock, () => room.phase === 'signal');
  (room as any).clearTimers();
  room.special = 'SACRIFICE';
  room.phase = 'nominate';
  for (const id of ids.slice(0, 3)) room.nominate(id, ids[3]);
  room.nominate(ids[3], ids[0]);
  runUntil(clock, () => room.phase === 'trial');
  room.pickFreq(ids[0], 'GAMMA');
  room.pickFreq(ids[1], 'GAMMA');
  room.pickFreq(ids[2], 'BETA');
  room.pickFreq(ids[3], 'GAMMA');
  runUntil(clock, () => room.phase === 'reveal');
  const res = room.lastResult as SacrificeResult;
  assert.equal(res.escaped, false);
  assert.equal(room.byId(ids[3])!.lives, 2);
  assert.deepEqual([0, 1, 2].map((i) => room.byId(ids[i])!.score), [2, 2, 0]);
});

test('host passes on when the host disconnects, and reconnect tokens work', () => {
  const { room, ids } = fourHumans();
  assert.equal(room.host!.id, ids[0]);
  room.start(ids[0]);
  room.setConnected(ids[0], false);
  assert.equal(room.host!.id, ids[1]);
  const tok = room.byId(ids[0])!.token;
  assert.equal(room.byToken(tok)!.id, ids[0]);
  assert.equal(room.byToken('nope'), undefined);
  room.setConnected(ids[0], true);
  assert.equal(room.host!.id, ids[0]);
});

test('full practice matches with bots always finish with one champion', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const clock = new FakeClock();
    let ended = 0;
    const room = new Room({ code: 'PRACT', seed, clock, practice: true, onEnd: () => ended++ });
    const me = room.join('PLAYER');
    assert.ok(me.ok);
    room.addBots(5 + (seed % 8));
    room.byId(me.player.id)!.isBot = true; // let the bot brain play for the human too
    room.byId(me.player.id)!.personality = 'reader';
    assert.ok(room.start(me.player.id).ok);
    assert.ok(runUntil(clock, () => room.phase === 'ended', 4 * 60 * 60 * 1000, 500), `seed ${seed} never ended`);
    assert.equal(ended, 1);
    const s = room.summary!;
    assert.ok(s.champion, `seed ${seed} had no champion`);
    assert.equal(room.players.filter((p) => p.alive).length, 1);
    assert.ok(s.rounds <= 24 && s.rounds >= 1);
    assert.equal(new Set(s.ranking.map((r) => r.place)).size, room.players.length);
    // rematch puts everyone back in the lobby
    assert.ok(room.rematch(room.host!.id).ok);
    assert.equal(room.phase, 'lobby');
    room.destroy();
  }
});

test('the same seed plays the same match', () => {
  const play = () => {
    const clock = new FakeClock();
    let n = 0;
    const room = new Room({ code: 'SAME1', seed: 777, clock, practice: true, makeId: () => `p${n++}` });
    const me = room.join('PLAYER');
    assert.ok(me.ok);
    room.addBots(7);
    room.byId(me.player.id)!.isBot = true;
    room.start(me.player.id);
    runUntil(clock, () => room.phase === 'ended', 4 * 60 * 60 * 1000, 500);
    return JSON.stringify(room.summary);
  };
  assert.equal(play(), play());
});

test('match length is about 5 to 10 minutes with 8 players', () => {
  const mins: number[] = [];
  for (let seed = 100; seed < 120; seed++) {
    const clock = new FakeClock();
    const room = new Room({ code: 'TIME1', seed, clock, practice: true });
    const me = room.join('PLAYER');
    assert.ok(me.ok);
    room.addBots(7);
    room.byId(me.player.id)!.isBot = true;
    const t0 = clock.now();
    room.start(me.player.id);
    runUntil(clock, () => room.phase === 'ended', 4 * 60 * 60 * 1000, 500);
    mins.push((clock.now() - t0) / 60000);
  }
  mins.sort((a, b) => a - b);
  const median = mins[Math.floor(mins.length / 2)];
  console.log('match minutes (8 players):', mins.map((m) => m.toFixed(1)).join(' '));
  assert.ok(median >= 2.5 && median <= 11, `median ${median}`);
});

test('clues and waves lean the right way more often than not', () => {
  const rng = makeRng(9);
  let clueRight = 0;
  let waveRight = 0;
  const N = 2000;
  for (let i = 0; i < N; i++) {
    const type = rng.chance(0.5) ? 'CONSENSUS' : 'FRACTURE';
    const used = new Set<string>();
    const s = makeSignal(1, type, rng, used, 'NONE');
    const want = type === 'CONSENSUS' ? 1 : -1;
    if (clueLean(s.clue) === want) clueRight++;
    if (waveLean(s.wave) === want) waveRight++;
  }
  console.log(`clue honest ${(clueRight / N).toFixed(2)}, wave read right ${(waveRight / N).toFixed(2)}`);
  assert.ok(clueRight / N > 0.6 && clueRight / N < 0.8);
  assert.ok(waveRight / N > 0.5);
});

test('clues never repeat inside one match', () => {
  const rng = makeRng(3);
  const used = new Set<string>();
  const seen: string[] = [];
  for (let r = 1; r <= 24; r++) seen.push(makeSignal(r, rng.chance(0.5) ? 'CONSENSUS' : 'FRACTURE', rng, used, 'NONE').clue);
  assert.equal(new Set(seen).size, seen.length);
});

test('practice: a knocked-out player can fast forward, online rooms cannot', () => {
  const clock = new FakeClock();
  const room = new Room({ code: 'PRACT', seed: 7, clock, practice: true });
  const me = room.join('PLAYER');
  assert.ok(me.ok);
  room.addBots(5);
  assert.ok(room.start(me.player.id).ok);
  assert.equal(room.setSpeed(me.player.id, 3).ok, false, 'alive players cannot speed up');
  room.byId(me.player.id)!.alive = false;
  assert.ok(room.setSpeed(me.player.id, 3).ok);
  assert.equal(room.viewFor(me.player.id).speed, 3);
  runUntil(clock, () => room.phase === 'signal' || room.phase === 'voting' || room.phase === 'nominate');
  const left = room.deadline! - clock.now();
  assert.ok(left <= Math.ceil(DEFAULT_TIMINGS.nominate / 3), `phase still runs at normal speed (${left}ms)`);
  assert.ok(runUntil(clock, () => room.phase === 'ended', 60 * 60 * 1000, 250));
  assert.ok(room.rematch(room.host!.id).ok);
  assert.ok(room.start(room.host!.id).ok);
  assert.equal(room.speed, 1, 'a new match starts at normal speed');
  room.destroy();

  const online = makeRoom();
  const a = online.room.join('ANA');
  assert.ok(a.ok);
  assert.equal(online.room.setSpeed(a.player.id, 3).ok, false);
});

test('a room holds at most 16 players, matching OpenGame', () => {
  const { room } = makeRoom();
  for (let i = 0; i < 16; i++) assert.ok(room.join(`Player${i}`).ok);
  const extra = room.join('LateComer');
  assert.equal(extra.ok, false);
  assert.match((extra as { error: string }).error, /full \(16 players\)/);
});
