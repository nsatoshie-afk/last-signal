// Everything this browser remembers about the player. No accounts: a random id kept in localStorage.
import { hashString } from '../../shared/rng.ts';

const KEY = 'lastsignal.profile.v1';
const SESSION = 'lastsignal.session.v1';

export interface LocalStats {
  practiceMatches: number;
  practiceWins: number;
  onlineMatches: number;
  onlineWins: number;
  bestScore: number;
  roundsSurvived: number;
  titles: Record<string, number>;
  achievements: string[];
  daily: Record<string, number>; // date -> best score
  dailyStreak: { last: string; count: number };
}

export interface Profile {
  id: string;
  name: string;
  avatarSeed: number;
  sound: boolean;
  stats: LocalStats;
}

function blank(): Profile {
  const rnd = crypto.getRandomValues(new Uint32Array(3));
  return {
    id: 'p_' + Array.from(rnd, (x) => x.toString(36)).join(''),
    name: '',
    avatarSeed: rnd[0],
    sound: true,
    stats: { practiceMatches: 0, practiceWins: 0, onlineMatches: 0, onlineWins: 0, bestScore: 0, roundsSurvived: 0, titles: {}, achievements: [], daily: {}, dailyStreak: { last: '', count: 0 } },
  };
}

export function loadProfile(): Profile {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw.id === 'string') {
      const b = blank();
      return { ...b, ...raw, stats: { ...b.stats, ...(raw.stats || {}) } };
    }
  } catch {
    /* storage blocked or broken: start fresh */
  }
  const p = blank();
  saveProfile(p);
  return p;
}

export function saveProfile(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* private mode: play on without saving */
  }
}

export interface Session {
  code: string;
  token: string;
  at: number;
}

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION) || localStorage.getItem(SESSION) || 'null');
    if (s && typeof s.code === 'string' && typeof s.token === 'string' && Date.now() - s.at < 2 * 60 * 60 * 1000) return s;
  } catch {
    /* ignore */
  }
  return null;
}

export function saveSession(s: Session | null) {
  try {
    if (s) {
      localStorage.setItem(SESSION, JSON.stringify(s));
      sessionStorage.setItem(SESSION, JSON.stringify(s));
    } else {
      localStorage.removeItem(SESSION);
      sessionStorage.removeItem(SESSION);
    }
  } catch {
    /* ignore */
  }
}

export function todayKey(d = new Date()) {
  return d.toISOString().slice(0, 10); // UTC date, the same daily signal for everyone
}

export function dailySeed(day = todayKey()) {
  return hashString('the-last-signal/' + day);
}

export const ACHIEVEMENTS: Record<string, { name: string; text: string }> = {
  first_signal: { name: 'First Contact', text: 'Finish your first match.' },
  champion: { name: 'Last Signal', text: 'Win a match.' },
  thief: { name: 'Cold Hands', text: 'Win the final by stealing.' },
  saint: { name: 'Open Palm', text: 'Share in the final.' },
  survivor10: { name: 'Long Wave', text: 'Survive 10 rounds in one match.' },
  daily: { name: 'Daily Static', text: 'Play a daily challenge.' },
  streak3: { name: 'Tuned In', text: 'Play the daily challenge 3 days in a row.' },
  online: { name: 'Real Voices', text: 'Finish an online match.' },
};
