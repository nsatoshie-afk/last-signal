// The whole game for one room. The server runs it for online matches; the browser runs the same
// code for practice against bots. Nothing here touches the network or the page.
import { makeRng, randomSeed, type Rng } from './rng.ts';
import { makeSignal } from './clues.ts';
import { botAct, BOT_NAMES } from './bots.ts';
import {
  MAX_PLAYERS, MIN_PLAYERS, START_LIVES,
  type Avatar, type Choice, type FinalChoice, type FinalResult, type Freq, type MatchSummary, type Phase,
  type PublicPlayer, type RoundResult, type RoundResultEntry, type RoundType, type SacrificeResult, type Signal,
  type Special, type View,
} from './types.ts';

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface Timings {
  briefing: number;
  signal: number;
  voting: number;
  reveal: number;
  nominate: number;
  trial: number;
  final: number;
  finalVoting: number;
  finalReveal: number;
  earlyClose: number;
}

export const DEFAULT_TIMINGS: Timings = {
  briefing: 4000,
  signal: 3000,
  voting: 10000,
  reveal: 7000,
  nominate: 12000,
  trial: 12000,
  final: 5000,
  finalVoting: 15000,
  finalReveal: 7500,
  earlyClose: 900,
};

export const ROUND_CAP = 24;
export const ALL_DOUBLE_FROM = 12;

export interface PlayerState {
  id: string;
  token: string;
  profileId: string | null;
  name: string;
  avatar: Avatar;
  lives: number;
  score: number;
  alive: boolean;
  eliminatedRound: number | null;
  connected: boolean;
  isBot: boolean;
  personality: string;
  ready: boolean;
  joinOrder: number;
  history: { round: number; choice: Choice | null }[];
  correct: number;
  stats: { trusts: number; defects: number; consensusWins: number; fractureWins: number; silentCorrect: number; steals: number; stoleWin: boolean; roundsSurvived: number };
  title: string | null;
  // this phase
  choice: Choice | null;
  final: FinalChoice | null;
  nominee: string | null;
  freq: Freq | null;
}

export interface RoomOptions {
  code: string;
  seed?: number;
  clock?: Clock;
  timings?: Partial<Timings>;
  practice?: boolean;
  daily?: string | null;
  onChange?: (room: Room) => void; // something changed: send fresh views
  onEnd?: (room: Room, summary: MatchSummary) => void;
  makeId?: () => string;
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const NAME_RE = /^[\p{L}\p{N} _.\-]{2,16}$/u;

export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  return NAME_RE.test(s) ? s : null;
}

export function makeAvatar(seed: number): Avatar {
  const r = makeRng(seed);
  return { seed, hue: Math.floor(r.range(0, 360)), shape: r.int(0, 5), eyes: r.int(0, 3) };
}

let idCounter = 0;
function defaultId(): string {
  idCounter++;
  return Math.random().toString(36).slice(2, 10) + idCounter.toString(36);
}

export class Room {
  code: string;
  phase: Phase = 'lobby';
  round = 0;
  special: Special = 'NONE';
  type: RoundType | null = null;
  signal: Signal | null = null;
  deadline: number | null = null;
  players: PlayerState[] = [];
  lastResult: RoundResult | SacrificeResult | null = null;
  finalResult: FinalResult | null = null;
  finalists: string[] = [];
  suddenDeath = 0;
  summary: MatchSummary | null = null;
  trialNominee: string | null = null;
  log: string[] = [];
  practice: boolean;
  daily: string | null;
  matchNo = 0;
  /** Practice only: how fast phases run once the human is knocked out (1 = normal). */
  speed = 1;
  createdAt: number;
  lastActivity: number;

  private rng: Rng;
  private clock: Clock;
  private t: Timings;
  private timer: unknown = null;
  private botTimers: unknown[] = [];
  private earlyTimer: unknown = null;
  private usedClues = new Set<string>();
  private typeHistory: RoundType[] = [];
  private lastSpecialRound = 0;
  private lastSacrificeRound = -10;
  private joinCounter = 0;
  private opts: RoomOptions;
  private destroyed = false;

  constructor(opts: RoomOptions) {
    this.opts = opts;
    this.code = opts.code;
    this.clock = opts.clock || realClock;
    this.t = { ...DEFAULT_TIMINGS, ...(opts.timings || {}) };
    this.rng = makeRng(opts.seed ?? randomSeed());
    this.practice = !!opts.practice;
    this.daily = opts.daily ?? null;
    this.createdAt = this.clock.now();
    this.lastActivity = this.createdAt;
  }

  // ---------- people ----------
  get host(): PlayerState | undefined {
    return this.players.find((p) => !p.isBot && p.connected) || this.players.find((p) => !p.isBot) || this.players[0];
  }

  get alive(): PlayerState[] {
    return this.players.filter((p) => p.alive);
  }

  get humans(): PlayerState[] {
    return this.players.filter((p) => !p.isBot);
  }

  byId(id: string): PlayerState | undefined {
    return this.players.find((p) => p.id === id);
  }

  byToken(token: unknown): PlayerState | undefined {
    if (typeof token !== 'string' || token.length < 16) return undefined;
    return this.players.find((p) => p.token === token);
  }

  join(rawName: unknown, o: { isBot?: boolean; avatarSeed?: number; profileId?: string | null; personality?: string } = {}): Result<{ player: PlayerState }> {
    if (this.phase !== 'lobby') return { ok: false, error: 'This match has already started. Wait for the next one or create a new room.' };
    if (this.players.length >= MAX_PLAYERS) return { ok: false, error: `This room is full (${MAX_PLAYERS} players).` };
    let name = cleanName(rawName);
    if (!name) return { ok: false, error: 'Pick a name of 2 to 16 letters or numbers.' };
    const base = name;
    let n = 2;
    while (this.players.some((p) => p.name.toLowerCase() === name!.toLowerCase())) name = `${base.slice(0, 13)} ${n++}`;
    const makeId = this.opts.makeId || defaultId;
    const p: PlayerState = {
      id: makeId(),
      token: makeId() + makeId() + makeId(),
      profileId: typeof o.profileId === 'string' ? o.profileId.slice(0, 64) : null,
      name,
      avatar: makeAvatar(o.avatarSeed ?? this.rng.int(1, 2 ** 31)),
      lives: START_LIVES,
      score: 0,
      alive: false,
      eliminatedRound: null,
      connected: true,
      isBot: !!o.isBot,
      personality: o.personality || 'reader',
      ready: !!o.isBot,
      joinOrder: this.joinCounter++,
      history: [],
      correct: 0,
      stats: blankStats(),
      title: null,
      choice: null,
      final: null,
      nominee: null,
      freq: null,
    };
    this.players.push(p);
    this.touch();
    this.changed();
    return { ok: true, player: p };
  }

  addBots(count: number): void {
    const names = [...BOT_NAMES];
    const personalities = ['follower', 'contrarian', 'reader', 'chaos', 'cautious', 'reader', 'follower', 'gambler'];
    for (let i = 0; i < count && this.players.length < MAX_PLAYERS; i++) {
      const nm = names.splice(this.rng.int(0, names.length - 1), 1)[0] || `BOT ${i + 1}`;
      this.join(nm, { isBot: true, personality: personalities[(i + this.rng.int(0, 7)) % personalities.length] });
    }
  }

  leave(id: string): void {
    const p = this.byId(id);
    if (!p) return;
    if (this.phase === 'lobby' || this.phase === 'ended') {
      this.players = this.players.filter((x) => x !== p);
    } else {
      p.connected = false;
    }
    this.touch();
    this.changed();
    this.maybeEarlyClose();
  }

  setConnected(id: string, connected: boolean): void {
    const p = this.byId(id);
    if (!p || p.connected === connected) return;
    p.connected = connected;
    this.touch();
    this.changed();
    if (!connected) this.maybeEarlyClose();
  }

  setReady(id: string, ready: boolean): Result {
    const p = this.byId(id);
    if (!p) return { ok: false, error: 'Unknown player.' };
    if (this.phase !== 'lobby') return { ok: false, error: 'The match has started.' };
    p.ready = !!ready;
    this.changed();
    return { ok: true };
  }

  canStart(): Result {
    if (this.phase !== 'lobby') return { ok: false, error: 'The match has already started.' };
    const present = this.players.filter((p) => p.connected || p.isBot);
    if (present.length < MIN_PLAYERS) {
      const need = MIN_PLAYERS - present.length;
      return { ok: false, error: `The room needs ${need} more player${need > 1 ? 's' : ''}. A match needs at least ${MIN_PLAYERS}.` };
    }
    return { ok: true };
  }

  start(byId: string): Result {
    const host = this.host;
    if (!host || host.id !== byId) return { ok: false, error: 'Only the host can start the match.' };
    const ok = this.canStart();
    if (!ok.ok) return ok;
    // people who left the lobby do not join the match
    this.players = this.players.filter((p) => p.connected || p.isBot);
    this.matchNo++;
    this.speed = 1;
    for (const p of this.players) {
      Object.assign(p, { lives: START_LIVES, score: 0, alive: true, eliminatedRound: null, history: [], correct: 0, stats: blankStats(), title: null, choice: null, final: null, nominee: null, freq: null });
    }
    this.round = 0;
    this.special = 'NONE';
    this.type = null;
    this.signal = null;
    this.lastResult = null;
    this.finalResult = null;
    this.finalists = [];
    this.suddenDeath = 0;
    this.summary = null;
    this.usedClues.clear();
    this.typeHistory = [];
    this.lastSpecialRound = 0;
    this.lastSacrificeRound = -10;
    this.log = [`Match ${this.matchNo} begins with ${this.players.length} players.`];
    this.enter('briefing', this.t.briefing, () => this.nextRound());
    return { ok: true };
  }

  rematch(byId: string): Result {
    const host = this.host;
    if (this.phase !== 'ended') return { ok: false, error: 'The match is not over yet.' };
    if (!host || host.id !== byId) return { ok: false, error: 'Only the host can start a rematch.' };
    this.players = this.players.filter((p) => p.connected || p.isBot);
    for (const p of this.players) {
      p.ready = p.isBot || p.id === host.id;
      p.alive = false;
      p.title = null;
    }
    this.phase = 'lobby';
    this.deadline = null;
    this.summary = null;
    this.lastResult = null;
    this.finalResult = null;
    this.round = 0;
    this.changed();
    return { ok: true };
  }

  // ---------- actions ----------
  vote(id: string, choice: unknown): Result {
    const p = this.byId(id);
    if (!p) return { ok: false, error: 'Unknown player.' };
    if (this.phase !== 'voting') return { ok: false, error: 'Voting is closed.' };
    if (!p.alive) return { ok: false, error: 'Eliminated players cannot vote.' };
    if (choice !== 'TRUST' && choice !== 'DEFECT') return { ok: false, error: 'Choose TRUST or DEFECT.' };
    if (p.choice) return { ok: false, error: 'Your vote is already locked.' };
    p.choice = choice;
    this.touch();
    this.changed();
    this.maybeEarlyClose();
    return { ok: true };
  }

  nominate(id: string, target: unknown): Result {
    const p = this.byId(id);
    if (!p) return { ok: false, error: 'Unknown player.' };
    if (this.phase !== 'nominate') return { ok: false, error: 'Nominations are closed.' };
    if (!p.alive) return { ok: false, error: 'Eliminated players cannot nominate.' };
    const t = typeof target === 'string' ? this.byId(target) : undefined;
    if (!t || !t.alive || t.id === p.id) return { ok: false, error: 'Nominate another player who is still in.' };
    if (p.nominee) return { ok: false, error: 'Your nomination is already locked.' };
    p.nominee = t.id;
    this.changed();
    this.maybeEarlyClose();
    return { ok: true };
  }

  pickFreq(id: string, freq: unknown): Result {
    const p = this.byId(id);
    if (!p) return { ok: false, error: 'Unknown player.' };
    if (this.phase !== 'trial') return { ok: false, error: 'The trial is closed.' };
    if (!p.alive) return { ok: false, error: 'Eliminated players cannot take part.' };
    if (freq !== 'ALPHA' && freq !== 'BETA' && freq !== 'GAMMA') return { ok: false, error: 'Pick ALPHA, BETA or GAMMA.' };
    if (p.freq) return { ok: false, error: 'Your frequency is already locked.' };
    p.freq = freq;
    this.changed();
    this.maybeEarlyClose();
    return { ok: true };
  }

  finalChoice(id: string, choice: unknown): Result {
    const p = this.byId(id);
    if (!p) return { ok: false, error: 'Unknown player.' };
    if (this.phase !== 'finalVoting') return { ok: false, error: 'The final choice is closed.' };
    if (!this.finalists.includes(p.id)) return { ok: false, error: 'Only the two finalists choose.' };
    if (choice !== 'SHARE' && choice !== 'STEAL') return { ok: false, error: 'Choose SHARE or STEAL.' };
    if (p.final) return { ok: false, error: 'Your choice is already locked.' };
    p.final = choice;
    this.changed();
    this.maybeEarlyClose();
    return { ok: true };
  }

  /** Practice only: a knocked-out player may speed up the rest of the match. Takes effect from the next phase. */
  setSpeed(id: string, speed: number): Result {
    const p = this.byId(id);
    if (!p) return { ok: false, error: 'Not in this room.' };
    if (!this.practice) return { ok: false, error: 'Only practice matches can be sped up.' };
    if (p.alive && this.phase !== 'ended') return { ok: false, error: 'You can speed up once you are out.' };
    this.speed = speed >= 3 ? 3 : 1;
    this.changed();
    return { ok: true };
  }

  // ---------- flow ----------
  private enter(phase: Phase, ms: number | null, then: (() => void) | null): void {
    if (this.destroyed) return;
    this.clearTimers();
    this.phase = phase;
    if (ms != null) ms = Math.round(ms / this.speed);
    this.deadline = ms == null ? null : this.clock.now() + ms;
    if (ms != null && then) this.timer = this.clock.setTimeout(then, ms);
    this.scheduleBots();
    this.changed();
  }

  private clearTimers(): void {
    if (this.timer) this.clock.clearTimeout(this.timer);
    if (this.earlyTimer) this.clock.clearTimeout(this.earlyTimer);
    for (const b of this.botTimers) this.clock.clearTimeout(b);
    this.timer = null;
    this.earlyTimer = null;
    this.botTimers = [];
  }

  // When everyone who can act has acted, close a little early instead of waiting out the clock.
  private maybeEarlyClose(): void {
    if (this.earlyTimer) return;
    let need: PlayerState[] = [];
    let done = (p: PlayerState) => false;
    if (this.phase === 'voting') (need = this.alive), (done = (p) => !!p.choice);
    else if (this.phase === 'nominate') (need = this.alive), (done = (p) => !!p.nominee);
    else if (this.phase === 'trial') (need = this.alive), (done = (p) => !!p.freq);
    else if (this.phase === 'finalVoting') (need = this.players.filter((p) => this.finalists.includes(p.id))), (done = (p) => !!p.final);
    else return;
    const waiting = need.filter((p) => (p.connected || p.isBot) && !done(p));
    if (need.length && waiting.length === 0) {
      const phase = this.phase;
      const round = this.round;
      this.earlyTimer = this.clock.setTimeout(() => {
        this.earlyTimer = null;
        if (this.phase !== phase || this.round !== round) return;
        if (this.timer) this.clock.clearTimeout(this.timer);
        this.timer = null;
        if (phase === 'voting') this.resolveVote();
        else if (phase === 'nominate') this.resolveNomination();
        else if (phase === 'trial') this.resolveTrial();
        else if (phase === 'finalVoting') this.resolveFinal();
      }, this.t.earlyClose / this.speed);
    }
  }

  private nextRound(): void {
    for (const p of this.players) (p.choice = null), (p.nominee = null), (p.freq = null);
    this.trialNominee = null;
    const alive = this.alive;
    if (alive.length <= 1) return this.endMatch(alive[0]?.id ?? null);
    if (alive.length === 2) return this.startFinal();
    if (this.round >= ROUND_CAP) {
      // the signal is dying: the two strongest go to the final
      const ranked = [...alive].sort((a, b) => b.score - a.score || b.lives - a.lives || this.rng.next() - 0.5);
      for (const p of ranked.slice(2)) this.eliminate(p, this.round);
      this.log.push('The signal is failing. The two strongest go to the final.');
      return this.startFinal();
    }
    this.round++;
    for (const p of alive) p.stats.roundsSurvived = this.round - 1;
    this.special = this.chooseSpecial(alive.length);
    if (this.special === 'SACRIFICE') {
      this.lastSacrificeRound = this.round;
      this.type = null;
      this.signal = { code: `SIG-${String(this.round).padStart(2, '0')} // SACRIFICE`, wave: [], clue: 'The arena demands an offering. Choose who faces the trial.' };
      this.enter('nominate', this.t.nominate, () => this.resolveNomination());
      return;
    }
    this.type = this.chooseType();
    this.signal = makeSignal(this.round, this.type, this.rng, this.usedClues, this.special);
    this.enter('signal', this.t.signal, () => this.enter('voting', this.t.voting, () => this.resolveVote()));
  }

  private chooseSpecial(aliveCount: number): Special {
    if (this.round >= ALL_DOUBLE_FROM) return 'DOUBLE';
    if (this.round < 3) return 'NONE';
    if (this.round - this.lastSpecialRound < 3) return 'NONE';
    if (!this.rng.chance(0.55)) return 'NONE';
    const opts: Special[] = ['SILENT', 'DOUBLE'];
    if (aliveCount >= 4 && this.round - this.lastSacrificeRound >= 5) opts.push('SACRIFICE', 'SACRIFICE');
    this.lastSpecialRound = this.round;
    return this.rng.pick(opts);
  }

  private chooseType(): RoundType {
    const h = this.typeHistory;
    let p = 0.6;
    if (h.length >= 2 && h[h.length - 1] === h[h.length - 2]) p = h[h.length - 1] === 'CONSENSUS' ? 0.3 : 0.8;
    const t: RoundType = this.rng.chance(p) ? 'CONSENSUS' : 'FRACTURE';
    h.push(t);
    return t;
  }

  private resolveVote(): void {
    if (this.phase !== 'voting' || !this.type) return;
    const type = this.type;
    const dbl = this.special === 'DOUBLE';
    const alive = this.alive;
    const voters = alive.filter((p) => p.choice);
    const t = voters.filter((p) => p.choice === 'TRUST').length;
    const d = voters.length - t;
    let outcome: RoundResult['outcome'] = 'MAJORITY';
    let majority: Choice | null = null;
    if (voters.length === 0) outcome = 'NOBODY';
    else if (t === d) outcome = 'TIE';
    else majority = t > d ? 'TRUST' : 'DEFECT';
    const entries: RoundResultEntry[] = [];
    for (const p of alive) {
      let pts = 0;
      let lost = 0;
      let rewarded = false;
      if (!p.choice) {
        lost = 1; // silence is a choice, and it costs a life
      } else if (outcome === 'TIE') {
        pts = dbl ? 2 : 1;
        rewarded = true;
      } else {
        const inMajority = p.choice === majority;
        if (type === 'CONSENSUS') {
          if (inMajority) (pts = dbl ? 4 : 2), (rewarded = true);
          else lost = 0;
        } else {
          if (inMajority) (pts = dbl ? -2 : -1), (lost = 1);
          else (pts = dbl ? 6 : 3), (rewarded = true);
        }
      }
      if (p.choice === 'TRUST') p.stats.trusts++;
      if (p.choice === 'DEFECT') p.stats.defects++;
      if (rewarded) {
        p.correct++;
        if (outcome === 'MAJORITY' && type === 'CONSENSUS') p.stats.consensusWins++;
        if (outcome === 'MAJORITY' && type === 'FRACTURE') p.stats.fractureWins++;
        if (this.special === 'SILENT') p.stats.silentCorrect++;
      }
      p.score = Math.max(0, p.score + pts);
      p.lives -= lost;
      p.history.push({ round: this.round, choice: p.choice });
      entries.push({ id: p.id, choice: p.choice, points: pts, livesLost: lost, eliminated: false, rewarded });
    }
    const { eliminated, spared } = this.applyEliminations(alive);
    for (const e of entries) e.eliminated = eliminated.includes(e.id);
    this.lastResult = { round: this.round, kind: 'vote', type, special: this.special, outcome, trustCount: t, defectCount: d, majority, entries, eliminated, spared };
    const typeName = outcome === 'TIE' ? 'a TIE' : outcome === 'NOBODY' ? 'silence' : type;
    this.log.push(`Round ${this.round} was ${typeName}${eliminated.length ? `. Lost: ${eliminated.map((id) => this.byId(id)!.name).join(', ')}` : ''}.`);
    this.trimLog();
    this.enter('reveal', this.t.reveal, () => this.nextRound());
  }

  private resolveNomination(): void {
    if (this.phase !== 'nominate') return;
    const alive = this.alive;
    const counts: Record<string, number> = {};
    for (const p of alive) if (p.nominee && this.byId(p.nominee)?.alive) counts[p.nominee] = (counts[p.nominee] || 0) + 1;
    let top = Math.max(0, ...Object.values(counts));
    let pool = top > 0 ? Object.keys(counts).filter((k) => counts[k] === top) : alive.map((p) => p.id);
    this.trialNominee = this.rng.pick(pool);
    this.nominationCounts = counts;
    for (const p of this.players) p.freq = null;
    this.enter('trial', this.t.trial, () => this.resolveTrial());
  }

  private nominationCounts: Record<string, number> = {};

  private resolveTrial(): void {
    if (this.phase !== 'trial') return;
    const alive = this.alive;
    const nominee = this.trialNominee ? this.byId(this.trialNominee) : undefined;
    const jams: Record<Freq, number> = { ALPHA: 0, BETA: 0, GAMMA: 0 };
    for (const p of alive) if (p !== nominee && p.freq) jams[p.freq]++;
    const escape = nominee?.freq ?? null;
    const least = Math.min(jams.ALPHA, jams.BETA, jams.GAMMA);
    const escaped = !!escape && jams[escape] === least;
    const entries: RoundResultEntry[] = [];
    for (const p of alive) {
      let pts = 0;
      let lost = 0;
      let rewarded = false;
      if (p === nominee) {
        if (escaped) (pts = 3), (rewarded = true);
        else lost = 1;
      } else if (!escaped && escape && p.freq === escape) {
        pts = 2;
        rewarded = true;
      }
      if (rewarded) p.correct++;
      p.score = Math.max(0, p.score + pts);
      p.lives -= lost;
      entries.push({ id: p.id, choice: null, points: pts, livesLost: lost, eliminated: false, rewarded });
    }
    const { eliminated, spared } = this.applyEliminations(alive);
    for (const e of entries) e.eliminated = eliminated.includes(e.id);
    this.lastResult = { round: this.round, kind: 'sacrifice', special: 'SACRIFICE', nominee: nominee?.id ?? null, nominations: this.nominationCounts, escape, jams, escaped, entries, eliminated, spared };
    this.log.push(`Sacrifice: ${nominee ? nominee.name : 'nobody'} ${escaped ? 'escaped the trial' : 'was caught'}.`);
    this.trimLog();
    this.enter('reveal', this.t.reveal, () => this.nextRound());
  }

  // Players at zero lives are out. The last two always reach the final betrayal: if a round would leave
  // fewer than two standing, the best scorers among the fallen hang on with one life (ties all hang on).
  private applyEliminations(group: PlayerState[]): { eliminated: string[]; spared: string[] } {
    const dying = group.filter((p) => p.lives <= 0);
    const spared: string[] = [];
    const standing = group.length - dying.length;
    if (dying.length && group.length >= 2 && standing < 2) {
      const need = 2 - standing;
      const ranked = [...dying].sort((a, b) => b.score - a.score);
      const cut = ranked[Math.min(need, ranked.length) - 1].score;
      for (const p of ranked.filter((x) => x.score >= cut)) {
        p.lives = 1;
        spared.push(p.id);
      }
    }
    const eliminated: string[] = [];
    for (const p of group) {
      if (p.lives <= 0) {
        p.lives = 0;
        this.eliminate(p, this.round);
        eliminated.push(p.id);
      }
    }
    return { eliminated, spared };
  }

  private eliminate(p: PlayerState, round: number): void {
    p.alive = false;
    p.eliminatedRound = round;
    p.stats.roundsSurvived = Math.max(0, round - 1);
  }

  private startFinal(): void {
    this.finalists = this.alive.map((p) => p.id);
    for (const p of this.players) p.final = null;
    this.special = 'NONE';
    this.signal = { code: this.suddenDeath ? 'SUDDEN DEATH' : 'FINAL BETRAYAL', wave: [], clue: this.suddenDeath ? 'Both of you stole. Choose again.' : 'Two signals remain. Share the win, or steal it.' };
    this.enter('final', this.t.final, () => this.enter('finalVoting', this.t.finalVoting, () => this.resolveFinal()));
  }

  private resolveFinal(): void {
    if (this.phase !== 'finalVoting') return;
    const [a, b] = this.finalists.map((id) => this.byId(id)!);
    const defaulted: string[] = [];
    for (const p of [a, b]) {
      if (!p.final) {
        p.final = 'SHARE';
        defaulted.push(p.id);
      }
      if (p.final === 'STEAL') p.stats.steals++;
    }
    const choices = { [a.id]: a.final!, [b.id]: b.final! } as Record<string, FinalChoice>;
    let outcome: FinalResult['outcome'];
    let winner: PlayerState | null = null;
    if (a.final === 'SHARE' && b.final === 'SHARE') {
      outcome = 'BOTH_SHARE';
      a.score += 5;
      b.score += 5;
      winner = this.byScore(a, b);
    } else if (a.final === 'STEAL' && b.final === 'STEAL') {
      outcome = 'BOTH_STEAL';
      this.suddenDeath++;
      if (this.suddenDeath >= 2) winner = this.byScore(a, b);
    } else {
      outcome = 'STEAL';
      winner = a.final === 'STEAL' ? a : b;
      winner.score += 5;
      winner.stats.stoleWin = true;
    }
    this.finalResult = { kind: 'final', choices, defaulted, outcome, winner: winner?.id ?? null, suddenDeath: this.suddenDeath };
    this.log.push(outcome === 'BOTH_SHARE' ? 'Both shared.' : outcome === 'STEAL' ? `${winner!.name} stole the signal.` : 'Both stole.');
    this.trimLog();
    this.enter('finalReveal', this.t.finalReveal, () => {
      if (winner) {
        const loser = winner === a ? b : a;
        this.eliminate(loser, this.round + 1);
        this.endMatch(winner.id, outcome === 'BOTH_SHARE');
      } else {
        this.startFinal();
      }
    });
  }

  private byScore(a: PlayerState, b: PlayerState): PlayerState {
    if (a.score !== b.score) return a.score > b.score ? a : b;
    if (a.lives !== b.lives) return a.lives > b.lives ? a : b;
    if (a.correct !== b.correct) return a.correct > b.correct ? a : b;
    return this.rng.chance(0.5) ? a : b;
  }

  private endMatch(winnerId: string | null, coopShare = false): void {
    const champion = winnerId ? this.byId(winnerId) : undefined;
    if (champion) champion.stats.roundsSurvived = this.round;
    for (const p of this.players) if (p.alive && p !== champion) this.eliminate(p, this.round + 1);
    this.assignTitles(champion);
    const ranked = [...this.players].sort((x, y) => {
      if (x === champion) return -1;
      if (y === champion) return 1;
      return (y.eliminatedRound ?? 999) - (x.eliminatedRound ?? 999) || y.score - x.score;
    });
    this.summary = {
      champion: champion?.id ?? null,
      ranking: ranked.map((p, i) => ({ id: p.id, name: p.name, score: p.score, roundsSurvived: p === champion ? this.round : p.stats.roundsSurvived, correct: p.correct, title: p.title, isBot: p.isBot, place: i + 1 })),
      rounds: this.round,
      coopShare,
    };
    this.log.push(champion ? `${champion.name} is the last signal.` : 'No one survived the signal.');
    this.trimLog();
    this.enter('ended', null, null);
    this.opts.onEnd?.(this, this.summary);
  }

  private assignTitles(champion: PlayerState | undefined): void {
    const taken = new Set<PlayerState>();
    const give = (p: PlayerState | undefined, title: string) => {
      if (p && !taken.has(p)) {
        p.title = title;
        taken.add(p);
      }
    };
    give(champion, 'LAST SURVIVOR');
    const best = (f: (p: PlayerState) => number, min: number) => {
      const c = this.players.filter((p) => !taken.has(p) && f(p) >= min).sort((a, b) => f(b) - f(a));
      return c[0];
    };
    const thief = this.players.find((p) => p.stats.stoleWin && !taken.has(p));
    give(thief || best((p) => p.stats.defects, 3), 'MASTER BETRAYER');
    give(best((p) => p.stats.consensusWins, 2), 'CROWD READER');
    give(best((p) => p.stats.fractureWins, 2), 'SIGNAL BREAKER');
    give(best((p) => p.stats.silentCorrect, 1), 'SILENT STRATEGIST');
  }

  // ---------- bots ----------
  private scheduleBots(): void {
    const bots = this.players.filter((p) => p.isBot);
    if (!bots.length) return;
    const phase = this.phase;
    const lo = phase === 'finalVoting' ? 2500 : 1200;
    const span = phase === 'voting' ? 6500 : phase === 'finalVoting' ? 7000 : 6000;
    if (!['voting', 'nominate', 'trial', 'finalVoting'].includes(phase)) return;
    for (const b of bots) {
      if (phase === 'finalVoting' ? !this.finalists.includes(b.id) : !b.alive) continue;
      const delay = (lo + this.rng.next() * span) / this.speed;
      const round = this.round;
      this.botTimers.push(
        this.clock.setTimeout(() => {
          if (this.phase !== phase || this.round !== round) return;
          botAct(this, b, this.viewFor(b.id), this.rng);
        }, delay),
      );
    }
  }

  // ---------- views ----------
  viewFor(id: string): View {
    const me = this.byId(id);
    const hideHistory = this.special === 'SILENT' && (this.phase === 'signal' || this.phase === 'voting');
    const host = this.host;
    const players: PublicPlayer[] = this.players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      lives: p.lives,
      score: p.score,
      alive: p.alive,
      eliminatedRound: p.eliminatedRound,
      connected: p.connected,
      isBot: p.isBot,
      isHost: !!host && host.id === p.id,
      ready: p.ready,
      hasActed: this.phase === 'voting' ? !!p.choice : this.phase === 'nominate' ? !!p.nominee : this.phase === 'trial' ? !!p.freq : this.phase === 'finalVoting' ? !!p.final : false,
      history: p.history.slice(-12).map((h) => (hideHistory ? 'HIDDEN' : h.choice)),
      correct: p.correct,
      title: p.title,
    }));
    return {
      roomCode: this.code,
      you: id,
      phase: this.phase,
      now: this.clock.now(),
      deadline: this.deadline,
      round: this.round,
      special: this.special,
      signal: this.signal,
      players,
      myChoice: me?.choice ?? null,
      myFinal: me?.final ?? null,
      myNominee: me?.nominee ?? null,
      myFreq: me?.freq ?? null,
      nominee: this.phase === 'trial' || this.phase === 'reveal' ? this.trialNominee : null,
      lastResult: this.phase === 'reveal' || this.phase === 'ended' || this.phase === 'final' ? this.lastResult : null,
      finalists: this.finalists,
      finalResult: this.phase === 'finalReveal' || this.phase === 'ended' ? this.finalResult : null,
      summary: this.summary,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      practice: this.practice,
      speed: this.speed,
      daily: this.daily,
      log: this.log.slice(-6),
    };
  }

  private trimLog(): void {
    if (this.log.length > 40) this.log.splice(0, this.log.length - 40);
  }

  private touch(): void {
    this.lastActivity = this.clock.now();
  }

  private changed(): void {
    if (!this.destroyed) this.opts.onChange?.(this);
  }

  destroy(): void {
    this.clearTimers();
    this.destroyed = true;
  }
}

function blankStats(): PlayerState['stats'] {
  return { trusts: 0, defects: 0, consensusWins: 0, fractureWins: 0, silentCorrect: 0, steals: 0, stoleWin: false, roundsSurvived: 0 };
}

export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeRoomCode(rng: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length)];
  return s;
}
export function cleanRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== 5) return null;
  for (const c of s) if (!ROOM_ALPHABET.includes(c)) return null;
  return s;
}
