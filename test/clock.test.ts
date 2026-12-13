import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PausableClock } from '../client/src/net.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('the practice clock stops while OpenGame pauses the game', async () => {
  const c = new PausableClock();
  let fired = 0;
  c.setTimeout(() => fired++, 80);
  await sleep(30);
  c.setPaused(true);
  const frozen = c.now();
  await sleep(120); // longer than the timer had left
  assert.equal(fired, 0, 'no timer fires while paused');
  assert.equal(c.now(), frozen, 'match time stands still');
  c.setPaused(false);
  await sleep(30);
  assert.equal(fired, 0, 'it keeps only the time it had left');
  await sleep(60);
  assert.equal(fired, 1);
  assert.ok(c.lost >= 110, 'paused time is counted');
});

test('a cleared timer never fires, paused or not', async () => {
  const c = new PausableClock();
  let fired = 0;
  const h = c.setTimeout(() => fired++, 20);
  c.setPaused(true);
  c.clearTimeout(h);
  c.setPaused(false);
  await sleep(50);
  assert.equal(fired, 0);
});
