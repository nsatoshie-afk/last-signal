// A small frame-rate meter for checking performance: add ?fps to the address to show it.
// It reports the median and the slowest 5% of frames over the last few seconds, and, once
// sound is on, the loudness of everything the game sends to the speakers (so the music can be
// checked for level and clipping without listening).
import { audioOut } from './sound.ts';

let analyser: AnalyserNode | null = null;
let buf: Float32Array<ArrayBuffer> | null = null;
let peakHold = 0;
let clips = 0;

function audioLine(): string {
  const a = audioOut();
  if (!a) return 'audio: off (tap to start)';
  if (!analyser) {
    analyser = a.ctx.createAnalyser();
    analyser.fftSize = 2048;
    a.out.connect(analyser);
    buf = new Float32Array(analyser.fftSize);
  }
  analyser.getFloatTimeDomainData(buf!);
  let sum = 0;
  let peak = 0;
  for (const v of buf!) {
    sum += v * v;
    peak = Math.max(peak, Math.abs(v));
  }
  if (peak >= 0.99) clips++;
  peakHold = Math.max(peakHold * 0.9, peak);
  const db = (x: number) => (x > 0 ? (20 * Math.log10(x)).toFixed(1) : '-inf');
  return `audio ${a.ctx.state}: rms ${db(Math.sqrt(sum / buf!.length))} dB, peak ${db(peakHold)} dB, clips ${clips}`;
}

export function startFpsMeter() {
  const box = document.createElement('div');
  box.style.cssText =
    'position:fixed;left:8px;bottom:8px;z-index:9999;padding:4px 8px;border-radius:6px;background:rgba(0,0,0,.75);color:#7fffb0;font:12px/1.3 monospace;pointer-events:none;white-space:pre';
  document.body.appendChild(box);
  const times: number[] = [];
  let last = performance.now();
  let shown = last;
  const loop = (now: number) => {
    times.push(now - last);
    last = now;
    if (times.length > 300) times.shift();
    if (now - shown > 500 && times.length > 20) {
      shown = now;
      const sorted = [...times].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      const p95 = sorted[Math.floor(sorted.length * 0.95)];
      box.textContent = `${(1000 / med).toFixed(0)} fps median\n${(1000 / p95).toFixed(0)} fps slowest 5%\n${innerWidth}×${innerHeight}\n${audioLine()}`;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
