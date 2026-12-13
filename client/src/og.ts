// A thin, optional bridge to the OpenGame SDK. When the game runs on OpenGame, the SDK is on the
// page as window.OpenGame.og; anywhere else (GitHub Pages, local dev) every call here is a no-op,
// so the same build works in both places. Nothing here is required for the game to play.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Result<T> = { ok: true; value: T } | { ok: false; error?: string; reason?: string };
export type BoardRow = { rank: number; name: string; score: number };

export const BEST_BOARD = 'best_score';

function sdk(): any {
  return typeof window !== 'undefined' ? (window as any).OpenGame?.og ?? null : null;
}

let initPromise: Promise<boolean> | null = null;
let readySent = false;

/** Starts the SDK handshake once. Resolves true when the game is running on OpenGame with the SDK. */
export function ogInit(): Promise<boolean> {
  if (initPromise) return initPromise;
  const og = sdk();
  if (!og || typeof og.init !== 'function') return (initPromise = Promise.resolve(false));
  initPromise = Promise.race([
    Promise.resolve(og.init()).then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((r) => setTimeout(() => r(false), 6000)),
  ]);
  return initPromise;
}

/** Tells OpenGame the game is playable. Call once the menu is on screen. */
export function ogReady() {
  if (readySent) return;
  readySent = true;
  void ogInit().then((on) => {
    try {
      if (on) sdk()?.ready?.();
    } catch {
      /* the game works without it */
    }
  });
}

/** The room code from an OpenGame invite link (?join=CODE), if any. */
export async function ogInviteCode(): Promise<string | null> {
  if (!(await ogInit())) return null;
  try {
    return sdk()?.invite?.code ?? null;
  } catch {
    return null;
  }
}

/** An OpenGame invite link for a room code, or null when not on OpenGame. */
export function ogInviteLink(code: string): string | null {
  try {
    return sdk()?.invite?.link?.(code) ?? null;
  } catch {
    return null;
  }
}

export async function ogSubmitScore(score: number, meta?: Record<string, string | number>) {
  if (!(await ogInit())) return;
  try {
    const r: Result<unknown> = await sdk().leaderboard(BEST_BOARD).submit(Math.round(score), meta);
    if (!r.ok) console.warn('OpenGame score not saved:', r.reason ?? r.error);
  } catch {
    /* scores are a bonus; never break the game over them */
  }
}

/** Top scores from the OpenGame leaderboard, or null when not on OpenGame or it can't be read. */
export async function ogTopScores(limit = 20): Promise<BoardRow[] | null> {
  if (!(await ogInit())) return null;
  try {
    const r: Result<{ entries: any[] }> = await sdk().leaderboard(BEST_BOARD).top({ limit });
    if (!r.ok) return null;
    return r.value.entries.map((e) => ({ rank: e.rank, name: e.name ?? 'Guest', score: e.score }));
  } catch {
    return null;
  }
}
