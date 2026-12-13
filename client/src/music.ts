// Background music: upbeat 8-bit chiptune, written live with WebAudio. Two pulse-wave voices
// (lead and arpeggio), a triangle bass and noise drums, like an old console's sound chip.
// Nothing is downloaded and nothing loops: every 8 bars a new section picks a key, chord
// progression, melody, bass line and drum groove at random, so tunes keep changing while
// people play. All melodies are made up on the spot from scales and chords; no existing
// tune is copied. A tension value (0 lobby .. 1 final) raises the tempo, thickens the drums,
// speeds the arpeggio and brings in minor keys for the late rounds.
import { audioOut, audible, onAudibleChange } from './sound.ts';

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
// chord roots as scale degrees, one chord per bar
const MAJOR_PROGS = [
  [0, 4, 5, 3],
  [0, 3, 4, 3],
  [5, 3, 0, 4],
  [0, 5, 1, 4],
  [0, 2, 3, 4],
  [3, 4, 2, 5],
  [0, 3, 5, 4],
  [0, 4, 3, 4],
];
const MINOR_PROGS = [
  [0, 5, 2, 6],
  [0, 3, 4, 0],
  [0, 6, 5, 6],
  [0, 5, 3, 4],
  [5, 6, 0, 0],
];
const WIN_PROGS = [
  [0, 3, 4, 0],
  [3, 4, 0, 0],
  [0, 5, 3, 4],
];
// melody rhythms: note lengths in 16th steps, one bar each (sum 16)
const RHYTHMS = [
  [2, 2, 2, 2, 4, 4],
  [3, 3, 2, 2, 2, 4],
  [1, 1, 2, 2, 2, 2, 2, 4],
  [4, 2, 2, 4, 4],
  [2, 1, 1, 2, 2, 3, 3, 2],
  [2, 2, 1, 1, 2, 4, 4],
  [3, 1, 2, 2, 3, 1, 4],
  [1, 1, 1, 1, 2, 2, 4, 4],
];
const KICKS = [
  [0, 8],
  [0, 6, 8],
  [0, 3, 8, 11],
  [0, 8, 10],
];
const ROOTS = [60, 62, 63, 65, 67, 57, 58]; // C D Eb F G A Bb (lead around this octave)

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (n: number) => Math.floor(Math.random() * n);
const pick = <T,>(a: T[]): T => a[rnd(a.length)];

type Section = {
  root: number;
  scale: number[];
  prog: number[];
  motifA: { len: number[]; moves: number[] };
  motifB: { len: number[]; moves: number[] };
  arp: 'up' | 'updown' | 'pump';
  bass: 'octave' | 'drive' | 'walk';
  kick: number[];
  lead: boolean; // a breakdown section drops the lead
  swingHat: boolean;
};

let wanted = false; // the sound setting
let running = false;
let tension = 0;
let mood: 'play' | 'win' = 'play';
let bus: GainNode | null = null;
let comp: DynamicsCompressorNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let noiseBuf: AudioBuffer | null = null;
let pulse25: PeriodicWave | null = null;
let pulse12: PeriodicWave | null = null;
let waveCtx: BaseAudioContext | null = null;

let sec: Section | null = null;
let bar = 0; // bar within the section, 0..7
let step = 0; // 16th step within the bar
let nextTime = 0;
let stepDur = 0.11;
let leadNote = 0; // last lead pitch, for smooth melodies
let leadQueue: { at: number; len: number; midi: number }[] = [];
let freshSection = true; // start a new section at the next bar
let forceNow = false; // start one on the very next step

function makeMotif() {
  const len = pick(RHYTHMS);
  // moves through the scale: mostly steps, some leaps, a few repeats
  const moves = len.map(() => pick([1, 1, -1, -1, 2, -2, 0, 3, -3, 1, -1, 4]));
  return { len, moves };
}

function newSection(): Section {
  const win = mood === 'win';
  const minor = !win && Math.random() < tension * 0.7;
  return {
    root: pick(ROOTS),
    scale: minor ? MINOR : MAJOR,
    prog: win ? pick(WIN_PROGS) : minor ? pick(MINOR_PROGS) : pick(MAJOR_PROGS),
    motifA: makeMotif(),
    motifB: makeMotif(),
    arp: pick(['up', 'updown', 'pump']),
    bass: pick(['octave', 'drive', 'walk']),
    kick: pick(KICKS),
    lead: win || tension > 0.4 || Math.random() > 0.18,
    swingHat: Math.random() < 0.3,
  };
}

// midi note of a scale degree (any integer, wraps into octaves)
function deg(s: Section, d: number, octave = 0) {
  const o = Math.floor(d / 7);
  const i = ((d % 7) + 7) % 7;
  return s.root + s.scale[i] + 12 * (o + octave);
}

function chordDegrees(s: Section, b: number) {
  const c = s.prog[b % 4];
  return [c, c + 2, c + 4];
}

// ---- sound chip voices ----
function pulseWave(c: BaseAudioContext, duty: number) {
  const n = 24;
  const real = new Float32Array(n);
  const imag = new Float32Array(n);
  for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
  return c.createPeriodicWave(real, imag);
}

function setupContext(c: AudioContext) {
  if (waveCtx === c) return;
  waveCtx = c;
  pulse25 = pulseWave(c, 0.25);
  pulse12 = pulseWave(c, 0.125);
  noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

function note(c: AudioContext, at: number, midi: number, dur: number, vol: number, kind: 'lead' | 'arp' | 'bass') {
  if (!bus) return;
  const o = c.createOscillator();
  if (kind === 'bass') o.type = 'triangle';
  else o.setPeriodicWave(kind === 'lead' ? pulse25! : pulse12!);
  o.frequency.setValueAtTime(mtof(midi), at);
  const g = c.createGain();
  const end = at + dur;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.005);
  g.gain.linearRampToValueAtTime(vol * (kind === 'lead' ? 0.7 : 0.5), Math.max(at + 0.01, end - 0.02));
  g.gain.linearRampToValueAtTime(0, end);
  o.connect(g).connect(bus);
  o.start(at);
  o.stop(end + 0.01);
}

function drum(c: AudioContext, at: number, kind: 'kick' | 'snare' | 'hat', vol: number) {
  if (!bus || !noiseBuf) return;
  if (kind === 'kick') {
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(160, at);
    o.frequency.exponentialRampToValueAtTime(42, at + 0.11);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.13);
    o.connect(g).connect(bus);
    o.start(at);
    o.stop(at + 0.14);
    return;
  }
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = kind === 'hat' ? 'highpass' : 'bandpass';
  f.frequency.value = kind === 'hat' ? 7000 : 1800;
  const g = c.createGain();
  const len = kind === 'hat' ? 0.035 : 0.13;
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + len);
  s.connect(f).connect(g).connect(bus);
  s.start(at, Math.random() * 0.8, len + 0.01);
}

// ---- the sequencer ----
function tempo() {
  const bpm = mood === 'win' ? 150 : 126 + tension * 46;
  return 60 / bpm / 4;
}

function planLead(s: Section, b: number, start: number) {
  // bars 0-5 repeat motif A over the chords, bar 6 plays motif B, bar 7 lands on the root
  const chord = chordDegrees(s, b);
  if (b === 7) {
    leadQueue.push({ at: start, len: 4, midi: deg(s, chord[2]) }, { at: start + 4, len: 12, midi: deg(s, chord[0]) });
    leadNote = chord[0];
    return;
  }
  const m = b === 6 ? s.motifB : s.motifA;
  let d = b === 0 ? chord[0] + pick([0, 2, 4]) : leadNote;
  let pos = 0;
  m.len.forEach((len, i) => {
    d += m.moves[i];
    // keep the melody in a singable range
    if (d > 11) d -= 7;
    if (d < -2) d += 7;
    // on the beat, land on a chord tone so it always fits the harmony
    if ((start + pos) % 4 === 0) {
      let best = d;
      let bestDist = 99;
      for (const c of chord)
        for (const oct of [-7, 0, 7]) {
          const dist = Math.abs(c + oct - d);
          if (dist < bestDist) (best = c + oct), (bestDist = dist);
        }
      d = best;
    }
    leadQueue.push({ at: start + pos, len, midi: deg(s, d) });
    pos += len;
  });
  leadNote = d;
}

function playStep(c: AudioContext, t: number) {
  if (!sec || forceNow || (freshSection && step === 0)) {
    sec = newSection();
    bar = 0;
    step = 0;
    freshSection = false;
    forceNow = false;
  }
  const s = sec;
  if (step === 0) {
    stepDur = tempo();
    leadQueue = [];
    if (s.lead) planLead(s, bar, 0);
  }
  const chord = chordDegrees(s, bar);
  const hot = mood === 'win' ? 0.6 : tension;
  const lastBar = bar === 7;

  // lead
  for (const n of leadQueue) if (n.at === step) note(c, t, n.midi, n.len * stepDur * 0.92, 0.1, 'lead');

  // arpeggio: 8ths when calm, 16ths when it heats up
  const sixteenth = hot > 0.45;
  if (sixteenth || step % 2 === 0) {
    const i = sixteenth ? step : step / 2;
    let d: number;
    if (s.arp === 'up') d = chord[i % 3] + (Math.floor(i / 3) % 2) * 7;
    else if (s.arp === 'updown') d = [chord[0], chord[1], chord[2], chord[1] + 7, chord[2], chord[1]][i % 6];
    else d = i % 2 === 0 ? chord[0] : chord[i % 4 === 1 ? 1 : 2];
    note(c, t, deg(s, d, s.lead ? -1 : 0), stepDur * (sixteenth ? 0.8 : 1.6), s.lead ? 0.035 : 0.06, 'arp');
  }

  // bass
  const root = deg(s, chord[0], -2);
  if (s.bass === 'octave' && step % 2 === 0) note(c, t, root + (step % 4 === 2 ? 12 : 0), stepDur * 1.7, 0.22, 'bass');
  else if (s.bass === 'drive' && step % 2 === 0) note(c, t, root, stepDur * 1.5, 0.22, 'bass');
  else if (s.bass === 'walk' && step % 4 === 0) {
    const walk = [chord[0], chord[2], chord[0] + 7, chord[1]][step / 4];
    note(c, t, deg(s, walk, -2), stepDur * 3.5, 0.22, 'bass');
  }

  // drums
  const fill = lastBar && step >= 12;
  if (s.kick.includes(step) && !fill) drum(c, t, 'kick', 0.5);
  if (step === 4 || step === 12) drum(c, t, 'snare', 0.13);
  if (fill) drum(c, t, 'snare', 0.07 + (step - 12) * 0.02);
  const hat = hot > 0.6 ? true : s.swingHat ? step % 4 === 2 : step % 2 === 0;
  if (hat) drum(c, t, 'hat', step % 4 === 0 ? 0.05 : 0.03);
  if (hot > 0.8 && step % 8 === 7) drum(c, t, 'snare', 0.05);

  // advance
  step++;
  if (step === 16) {
    step = 0;
    bar++;
    if (bar === 8) freshSection = true;
  }
}

function tick() {
  const a = audioOut();
  if (!a || !running) return;
  const c = a.ctx;
  if (nextTime < c.currentTime - 0.5) nextTime = c.currentTime + 0.05; // after a stall, don't play a backlog
  while (nextTime < c.currentTime + 0.12) {
    playStep(c, nextTime);
    nextTime += stepDur;
  }
}

function start() {
  const a = audioOut();
  if (!a || running) return;
  const c = a.ctx;
  setupContext(c);
  running = true;
  comp = c.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  bus = c.createGain();
  bus.gain.setValueAtTime(0, c.currentTime);
  bus.gain.linearRampToValueAtTime(0.42, c.currentTime + 0.6);
  bus.connect(comp).connect(a.out);
  forceNow = true;
  nextTime = c.currentTime + 0.1;
  timer = setInterval(tick, 25);
  tick();
}

function stop() {
  if (!running) return;
  running = false;
  if (timer) clearInterval(timer);
  timer = null;
  const a = audioOut();
  const b = bus;
  const k = comp;
  bus = null;
  comp = null;
  if (a && b) {
    const t = a.ctx.currentTime;
    b.gain.cancelScheduledValues(t);
    b.gain.setValueAtTime(b.gain.value, t);
    b.gain.linearRampToValueAtTime(0, t + 0.3);
    setTimeout(() => {
      b.disconnect();
      k?.disconnect();
    }, 500);
  }
}

function sync() {
  const hidden = typeof document !== 'undefined' && document.hidden;
  if (wanted && audible() && !hidden && audioOut()) start();
  else stop();
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', sync);
onAudibleChange(sync);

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
    const before = tension;
    tension = Math.max(0, Math.min(1, t));
    if (m !== mood) {
      mood = m;
      forceNow = true; // the winner's tune starts right away
    } else if (Math.abs(tension - before) > 0.3) {
      freshSection = true; // a big jump (lobby to match, into the final) gets a new section
    }
  },
};
