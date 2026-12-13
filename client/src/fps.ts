// A small frame-rate meter for checking performance: add ?fps to the address to show it.
// It reports the median and the slowest 5% of frames over the last few seconds.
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
      box.textContent = `${(1000 / med).toFixed(0)} fps median\n${(1000 / p95).toFixed(0)} fps slowest 5%\n${innerWidth}×${innerHeight}`;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
