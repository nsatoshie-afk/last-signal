// The bridge to OpenGame, through the official SDK (@opengamehq/sdk, shipped in the bundle so an
// outage can't take it away). On OpenGame it reports when the game is playable, follows the
// page's pause and mute buttons, reads invite links and posts best scores. Anywhere else
// (GitHub Pages, local dev) og.init() resolves at once with connected false and every call
// here is a no-op, so the same build works in both places. The game never waits on it.
import { og } from '@opengamehq/sdk';

export type BoardRow = { rank: number; name: string; score: number };

export const BEST_BOARD = 'best_score';

let initPromise: Promise<boolean> | null = null;

/** Starts the SDK handshake once. Resolves true when the game is running on OpenGame. */
export function ogInit(): Promise<boolean> {
  if (initPromise) return initPromise;
  initPromise = og.init().then(
    (env) => !!env?.connected,
    () => false,
  );
  return initPromise;
}

/** Tells OpenGame the game is playable. Call once, on the first frame the player can act in. */
export function ogReady() {
  try {
    og.ready();
  } catch {
    /* the game works without it */
  }
}

/**
 * Follows OpenGame's pause (tab hidden, page overlay, the poster before Play) and its mute
 * button. Each listener gets the current state at once, then every change. Outside OpenGame
 * nothing is called.
 */
export function ogWatchHost(onPause: (paused: boolean) => void, onMute: (muted: boolean) => void) {
  void ogInit().then((on) => {
    if (!on) return;
    try {
      og.onPause(onPause);
      og.audio.onHostMute(onMute);
    } catch {
      /* older page: nothing to follow */
    }
  });
}

/** The room code from an OpenGame invite link (?join=CODE), if any. */
export async function ogInviteCode(): Promise<string | null> {
  if (!(await ogInit())) return null;
  try {
    return og.invite.code ?? null;
  } catch {
    return null;
  }
}

/** An OpenGame invite link for a room code, or null when not on OpenGame. */
export function ogInviteLink(code: string): string | null {
  try {
    return og.invite.link(code) ?? null;
  } catch {
    return null;
  }
}

/** Posts a match score to the best-score board. The SDK allows only a few meta keys, and short
 * strings without long digit runs, so this sends the mode and a word for how the match ended. */
export async function ogSubmitScore(score: number, meta?: { mode?: string; label?: string }) {
  if (!(await ogInit())) return;
  try {
    const r = await og.leaderboard(BEST_BOARD).submit(Math.round(score), meta);
    if (!r.ok) console.warn('OpenGame score not saved:', r.reason ?? r.error);
  } catch {
    /* scores are a bonus; never break the game over them */
  }
}

/** Top scores from the OpenGame leaderboard, or null when not on OpenGame or it can't be read. */
export async function ogTopScores(limit = 20): Promise<BoardRow[] | null> {
  if (!(await ogInit())) return null;
  try {
    const r = await og.leaderboard(BEST_BOARD).top({ limit });
    if (!r.ok) return null;
    return r.value.entries.map((e) => ({ rank: e.rank, name: e.name ?? 'Guest', score: e.score }));
  } catch {
    return null;
  }
}
