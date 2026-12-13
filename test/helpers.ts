import { Room, type Clock, type RoomOptions } from '../shared/room.ts';

// A clock we move by hand, so a whole match runs in milliseconds and the same way every time.
export class FakeClock implements Clock {
  t = 1_000_000;
  private q: { at: number; fn: () => void; id: number }[] = [];
  private nextId = 1;
  now() {
    return this.t;
  }
  setTimeout(fn: () => void, ms: number) {
    const id = this.nextId++;
    this.q.push({ at: this.t + Math.max(0, ms), fn, id });
    return id;
  }
  clearTimeout(h: unknown) {
    this.q = this.q.filter((x) => x.id !== h);
  }
  // run timers in order until `ms` has passed
  advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.q[0];
      if (!next || next.at > end) break;
      this.q.shift();
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }
  pending() {
    return this.q.length;
  }
}

export function makeRoom(o: Partial<RoomOptions> = {}) {
  const clock = new FakeClock();
  const room = new Room({ code: 'TEST1', seed: 42, clock, ...o });
  return { room, clock };
}

// Step the clock in small slices until `done` is true or the time budget runs out.
export function runUntil(clock: FakeClock, done: () => boolean, budgetMs = 60 * 60 * 1000, step = 250) {
  let spent = 0;
  while (!done() && spent < budgetMs) {
    clock.advance(step);
    spent += step;
  }
  return done();
}
