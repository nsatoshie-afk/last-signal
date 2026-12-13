// Token buckets per IP and kind of request.
const LIMITS = {
  create: { capacity: 6, perSec: 6 / 60 }, // 6 rooms a minute
  join: { capacity: 20, perSec: 20 / 60 },
  act: { capacity: 40, perSec: 8 },
} as const;

type Kind = keyof typeof LIMITS;

export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();

  allow(ip: string, kind: Kind, now = Date.now()): boolean {
    const lim = LIMITS[kind];
    const key = `${kind}:${ip}`;
    const b = this.buckets.get(key) || { tokens: lim.capacity, at: now };
    b.tokens = Math.min(lim.capacity, b.tokens + ((now - b.at) / 1000) * lim.perSec);
    b.at = now;
    if (b.tokens < 1) {
      this.buckets.set(key, b);
      return false;
    }
    b.tokens -= 1;
    this.buckets.set(key, b);
    return true;
  }

  sweep(now = Date.now()) {
    for (const [k, b] of this.buckets) if (now - b.at > 10 * 60 * 1000) this.buckets.delete(k);
  }
}
