// Background music, generated live with WebAudio: calm ambient pads and slow strings.
// Nothing is downloaded and nothing repeats exactly: every few chords it moves to a new
// progression, key and tone colour. A tension value (0 calm .. 1 final) shortens the chords,
// opens the filters, adds a soft heartbeat pulse and trembling strings in later rounds.
import { audioOut } from './sound.ts';

const PROGS: number[][][] = [
  [[0, 3, 7, 10], [-4, 0, 3, 7], [3, 7, 10, 14], [-2, 2, 5, 9]], // i VI III VII
  [[0, 3, 7, 14], [5, 8, 12, 15], [-4, 0, 3, 7], [7, 10, 14, 17]], // i iv VI v
  [[0, 3, 7, 14], [-2, 2, 5, 12], [-4, 0, 3, 10], [-2, 2, 5, 9]], // i VII VI VII
  [[0, 3, 7, 10], [5, 9, 12, 16], [0, 3, 7, 14], [5, 9, 12, 17]], // dorian i IV
  [[0, 5, 7, 12], [0, 3, 7, 10], [-4, 3, 7, 12], [-5, 2, 7, 10]], // suspended drift
  [[0, 3, 7, 12], [1, 5, 8, 13], [0, 3, 7, 10], [-2, 2, 5, 10]], // i bII i VII (uneasy)
  [[0, 3, 10, 14], [-3, 0, 7, 12], [-5, 2, 7, 10], [-4, 0, 7, 11]], // open fifths, dark
];
const WIN: number[][] = [[0, 4, 7, 11], [5, 9, 12, 16], [-3, 0, 4, 7], [7, 11, 14, 17]];
const ROOTS = [45, 47, 48, 50, 52, 43, 46];
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

let wanted = false; // sound setting
let running = false;
let tension = 0;
let mood: 'play' | 'win' = 'play';
let bus: GainNode | null = null;
let verb: AudioNode[] = [];
let verbSend: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let nextChord = 0;
let nextBeat = 0;
let chordNo = 0;
let prog = PROGS[0];
let root = 45;
let wave: OscillatorType = 'sawtooth';
let colour = 900;

function pick<T>(a: T[]): T {
  return a[Math.floor(Math.random() * a.length)];
}

function newSection() {
  let p = pick(PROGS);
  if (p === prog) p = PROGS[(PROGS.indexOf(p) + 1) % PROGS.length];
  prog = p;
  root = pick(ROOTS);
  wave = Math.random() < 0.6 ? 'sawtooth' : 'triangle';
  colour = 650 + Math.random() * 600;
}

// A cheap 'room': two soft feedback echoes instead of a convolution reverb, to keep CPU low.
function room(c: AudioContext, input: GainNode, out: AudioNode): AudioNode[] {
  const nodes: AudioNode[] = [];
  for (const [t, fb] of [[0.31, 0.5], [0.47, 0.42]] as const) {
    const d = c.createDelay(1);
    d.delayTime.value = t;
    const g = c.createGain();
    g.gain.value = fb;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    input.connect(d);
    d.connect(lp).connect(g).connect(d);
    d.connect(out);
    nodes.push(d, g, lp);
  }
  return nodes;
}

function chord(c: AudioContext, t: number, len: number) {
  if (!bus || !verbSend) return;
  const shape = (mood === 'win' ? WIN : prog)[chordNo % 4];
  const tens = tension;
  const notes = shape.map((s) => root + 12 + s);
  if (tens > 0.65 && mood !== 'win') notes.push(root + 24 + (chordNo % 2 ? 1 : 6)); // a quiet rub that sounds uneasy

  // pad: detuned pairs through one slowly opening low-pass
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.6;
  const cut = colour * (1 + tens * 1.6);
  lp.frequency.setValueAtTime(cut * 0.55, t);
  lp.frequency.linearRampToValueAtTime(cut, t + len * 0.7);
  const g = c.createGain();
  const vol = 0.05;
  const att = Math.min(3, len * 0.4);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + att);
  g.gain.setValueAtTime(vol, t + len);
  g.gain.linearRampToValueAtTime(0, t + len + 2.5);
  lp.connect(g);
  g.connect(bus);
  g.connect(verbSend);
  for (const n of notes) {
    for (const det of [-7, 7]) {
      const o = c.createOscillator();
      o.type = wave;
      o.frequency.value = mtof(n);
      o.detune.value = det + (Math.random() - 0.5) * 4;
      o.connect(lp);
      o.start(t);
      o.stop(t + len + 2.6);
    }
  }

  // soft bass under the chord
  const b = c.createOscillator();
  b.type = 'sine';
  b.frequency.value = mtof(root + shape[0] - (shape[0] > 4 ? 12 : 0));
  const bg = c.createGain();
  bg.gain.setValueAtTime(0, t);
  bg.gain.linearRampToValueAtTime(0.07, t + 1.5);
  bg.gain.linearRampToValueAtTime(0, t + len + 1.5);
  b.connect(bg).connect(bus);
  b.start(t);
  b.stop(t + len + 1.6);

  // slow strings: one long bowed line on most chords, louder and trembling as tension grows
  if (Math.random() < 0.55 + tens * 0.4) {
    const top = notes[1 + Math.floor(Math.random() * (notes.length - 1))] + 12;
    const s = c.createOscillator();
    s.type = 'sawtooth';
    s.frequency.value = mtof(top);
    const vib = c.createOscillator();
    vib.frequency.value = 4.6 + Math.random();
    const vibAmt = c.createGain();
    vibAmt.gain.value = mtof(top) * 0.0035;
    vib.connect(vibAmt).connect(s.frequency);
    const sf = c.createBiquadFilter();
    sf.type = 'lowpass';
    sf.frequency.value = 1300 + tens * 1500;
    const sg = c.createGain();
    const sv = 0.018 + tens * 0.022;
    sg.gain.setValueAtTime(0, t);
    sg.gain.linearRampToValueAtTime(sv, t + Math.min(4, len * 0.6));
    sg.gain.linearRampToValueAtTime(0, t + len + 2);
    const out = c.createGain();
    out.gain.value = 1;
    if (tens > 0.5) {
      // tremolo
      const trem = c.createOscillator();
      trem.frequency.value = 5 + tens * 5;
      const tg = c.createGain();
      tg.gain.value = 0.45 * tens;
      trem.connect(tg).connect(out.gain);
      trem.start(t);
      trem.stop(t + len + 2.1);
    }
    s.connect(sf).connect(sg).connect(out);
    out.connect(bus);
    out.connect(verbSend);
    s.start(t);
    vib.start(t);
    s.stop(t + len + 2.1);
    vib.stop(t + len + 2.1);
  }
}

function beat(c: AudioContext, t: number) {
  if (!bus) return;
  // a muffled heartbeat: two soft thumps
  for (const [dt, v] of [[0, 0.11], [0.22, 0.07]] as const) {
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t + dt);
    o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.25);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t + dt);
    g.gain.exponentialRampToValueAtTime(v * tension, t + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.3);
    o.connect(g).connect(bus);
    o.start(t + dt);
    o.stop(t + dt + 0.35);
  }
}

function tick() {
  const a = audioOut();
  if (!a || !running) return;
  const c = a.ctx;
  if (c.state !== 'running') return;
  const now = c.currentTime;
  if (nextChord < now) nextChord = now + 0.1;
  while (nextChord < now + 0.6) {
    const len = (mood === 'win' ? 7 : 9.5 - tension * 5) * (0.9 + Math.random() * 0.2);
    chord(c, nextChord, len);
    nextChord += len;
    chordNo++;
    if (chordNo % 8 === 0) newSection();
  }
  if (tension > 0.35 && mood !== 'win') {
    if (nextBeat < now) nextBeat = now + 0.1;
    const gap = 60 / (54 + tension * 46);
    while (nextBeat < now + 0.6) {
      beat(c, nextBeat);
      nextBeat += gap;
    }
  } else nextBeat = 0;
}

function start() {
  const a = audioOut();
  if (!a || running) return;
  const c = a.ctx;
  running = true;
  bus = c.createGain();
  bus.gain.setValueAtTime(0, c.currentTime);
  bus.gain.linearRampToValueAtTime(0.55, c.currentTime + 3);
  bus.connect(a.out);
  verbSend = c.createGain();
  verbSend.gain.value = 0.45;
  verb = room(c, verbSend, bus);
  newSection();
  chordNo = 0;
  nextChord = c.currentTime + 0.2;
  timer = setInterval(tick, 200);
  tick();
}

function stop() {
  if (!running) return;
  running = false;
  if (timer) clearInterval(timer);
  timer = null;
  const a = audioOut();
  const b = bus;
  const v = verb;
  bus = null;
  verb = [];
  verbSend = null;
  if (a && b) {
    const t = a.ctx.currentTime;
    b.gain.cancelScheduledValues(t);
    b.gain.setValueAtTime(b.gain.value, t);
    b.gain.linearRampToValueAtTime(0, t + 1.2);
    setTimeout(() => {
      b.disconnect();
      for (const n of v) n.disconnect();
    }, 1500);
  }
}

function sync() {
  const hidden = typeof document !== 'undefined' && document.hidden;
  if (wanted && !hidden && audioOut()) start();
  else stop();
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', sync);

export const music = {
  /** Follow the sound setting. */
  enable(on: boolean) {
    wanted = on;
    sync();
  },
  /** Call after a tap unlocks audio, so music can begin. */
  kick() {
    sync();
  },
  setTension(t: number, m: 'play' | 'win' = 'play') {
    tension = Math.max(0, Math.min(1, t));
    if (m !== mood) {
      mood = m;
      chordNo = 0;
      if (m === 'play') newSection();
    }
  },
};
