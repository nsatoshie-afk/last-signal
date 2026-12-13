// Renders every screen and every phase of real matches with the real React components.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Room } from '../shared/room.ts';
import { FakeClock } from './helpers.ts';
import type { View } from '../shared/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let R: any;

before(async () => {
  execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--ssr', '../test/render/entry.tsx', '--outDir', '.ssr-test', '--emptyOutDir', '--logLevel', 'error'], { cwd: root, stdio: 'inherit' });
  R = await import(pathToFileURL(path.join(root, 'client/.ssr-test/entry.js')).href);
});

test('menus render', () => {
  const profile = { id: 'p1', name: 'ADA', avatarSeed: 5, sound: true, stats: { practiceMatches: 2, practiceWins: 1, onlineMatches: 0, onlineWins: 0, bestScore: 12, roundsSurvived: 9, titles: { 'CROWD READER': 1 }, achievements: ['champion'], daily: {}, dailyStreak: { last: '', count: 0 } } };
  const html: string[] = R.renderMenus(profile);
  assert.equal(html.length, 7);
  assert.ok(html[0].includes('PLAY NOW'));
  assert.ok(html[4].includes('FRACTURE'));
});

test('every phase of many matches renders, for the living, the fallen and spectators', () => {
  const phases = new Set<string>();
  let renders = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const clock = new FakeClock();
    const views: View[] = [];
    let ids: string[] = [];
    const room = new Room({ code: 'ABCDE', seed, clock, practice: seed % 2 === 0, onChange: (r) => { if (ids.length) for (const id of ids.slice(0, 3)) views.push(r.viewFor(id)); } });
    const me = room.join('ADA');
    assert.ok(me.ok);
    room.addBots(4 + (seed % 9));
    ids = room.players.map((p) => p.id);
    room.byId(me.player.id)!.isBot = true;
    for (const v of [room.viewFor(ids[0])]) views.push(v);
    room.start(me.player.id);
    for (let t = 0; t < 4 * 3600e3 && room.phase !== 'ended'; t += 500) clock.advance(500);
    views.push(room.viewFor(ids[0]), room.viewFor(ids[1]));
    // sample views so the test stays quick
    for (let i = 0; i < views.length; i += 3) {
      const v = views[i];
      phases.add(v.phase);
      const html = R.renderGame(v, v.practice ? 'practice' : 'online');
      assert.ok(html.length > 200);
      renders++;
    }
    const last = R.renderGame(views[views.length - 1], 'online');
    assert.ok(last.includes('THE LAST SIGNAL'));
    room.destroy();
  }
  for (const p of ['lobby', 'briefing', 'signal', 'voting', 'reveal', 'finalVoting', 'ended']) assert.ok(phases.has(p), `phase ${p} was rendered`);
  console.log(`rendered ${renders} views across phases: ${[...phases].join(', ')}`);
});
