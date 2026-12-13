// All sounds are made on the fly with WebAudio, so nothing needs downloading.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true; // the player's own sound button
let hostMuted = false; // OpenGame's mute button
let hostPaused = false; // OpenGame paused the game (tab hidden, overlay, poster before Play)
let listener: (() => void) | null = null;

/** True when sound should play right now. */
export function audible() {
  return enabled && !hostMuted && !hostPaused;
}

function apply() {
  if (master && ctx) {
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(audible() ? 0.5 : 0, ctx.currentTime, 0.02);
  }
  listener?.();
}

export function setSound(on: boolean) {
  enabled = on;
  apply();
}

/** OpenGame's page asks for silence or pause. */
export function setHost(o: { muted?: boolean; paused?: boolean }) {
  if (o.muted !== undefined) hostMuted = o.muted;
  if (o.paused !== undefined) hostPaused = o.paused;
  apply();
}

/** The music follows this, so it stops and starts with the sound state. */
export function onAudibleChange(fn: () => void) {
  listener = fn;
}

export function unlockAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  const AC = window.AudioContext || (window as any).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = audible() ? 0.5 : 0;
  master.connect(ctx.destination);
}

function tone(freq: number, dur: number, o: { type?: OscillatorType; vol?: number; at?: number; slide?: number; attack?: number } = {}) {
  if (!ctx || !master || !audible()) return;
  const t = ctx.currentTime + (o.at || 0);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(freq, t);
  if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * o.slide), t + dur);
  const v = o.vol ?? 0.25;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(v, t + (o.attack ?? 0.01));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function noise(dur: number, vol = 0.15, at = 0, hp = 800) {
  if (!ctx || !master || !audible()) return;
  const t = ctx.currentTime + at;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(master);
  src.start(t);
}

export const sfx = {
  tick: () => tone(880, 0.06, { type: 'square', vol: 0.07 }),
  tickUrgent: () => tone(1320, 0.08, { type: 'square', vol: 0.12 }),
  click: () => tone(520, 0.05, { type: 'triangle', vol: 0.12 }),
  signal: () => {
    noise(0.35, 0.08, 0, 2000);
    tone(220, 0.5, { type: 'sawtooth', vol: 0.06, slide: 2 });
    tone(660, 0.25, { type: 'sine', vol: 0.12, at: 0.25 });
  },
  vote: (trust: boolean) => {
    tone(trust ? 523 : 311, 0.12, { type: 'triangle', vol: 0.2 });
    tone(trust ? 784 : 233, 0.18, { type: 'triangle', vol: 0.18, at: 0.08 });
  },
  reveal: (good: boolean) => {
    noise(0.25, 0.1, 0, 1200);
    const notes = good ? [392, 523, 659] : [330, 277, 220];
    notes.forEach((n, i) => tone(n, 0.3, { type: 'sine', vol: 0.18, at: 0.12 + i * 0.1 }));
  },
  lifeLost: () => {
    tone(180, 0.4, { type: 'sawtooth', vol: 0.15, slide: 0.5 });
    noise(0.2, 0.12, 0.05, 300);
  },
  eliminated: () => {
    tone(440, 0.9, { type: 'sawtooth', vol: 0.14, slide: 0.25 });
    noise(0.8, 0.12, 0.1, 200);
  },
  victory: () => {
    [523, 659, 784, 1047].forEach((n, i) => tone(n, 0.5, { type: 'triangle', vol: 0.2, at: i * 0.13 }));
    tone(1047, 1.2, { type: 'sine', vol: 0.12, at: 0.55 });
  },
  final: () => {
    tone(110, 1.4, { type: 'sawtooth', vol: 0.12, attack: 0.3 });
    tone(165, 1.4, { type: 'sine', vol: 0.1, attack: 0.3 });
  },
};

/** For the background music: the shared audio context and output, once sound is unlocked. */
export function audioOut(): { ctx: AudioContext; out: GainNode } | null {
  return ctx && master ? { ctx, out: master } : null;
}
