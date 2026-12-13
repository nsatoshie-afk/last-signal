// Shapes shared by the server, the browser and the practice mode.

export type Choice = 'TRUST' | 'DEFECT';
export type FinalChoice = 'SHARE' | 'STEAL';
export type Freq = 'ALPHA' | 'BETA' | 'GAMMA';
export type RoundType = 'CONSENSUS' | 'FRACTURE';
export type Special = 'NONE' | 'SILENT' | 'DOUBLE' | 'SACRIFICE';

export type Phase =
  | 'lobby'
  | 'briefing' // match is starting
  | 'signal' // the signal and clue appear
  | 'voting' // TRUST or DEFECT
  | 'nominate' // sacrifice round: pick someone
  | 'trial' // sacrifice round: the nominee escapes, the rest jam
  | 'reveal' // results of the round
  | 'final' // two remain: the final betrayal is announced
  | 'finalVoting' // SHARE or STEAL
  | 'finalReveal'
  | 'ended';

export interface Avatar {
  seed: number;
  hue: number; // 0..360
  shape: number; // which glyph family
  eyes: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  avatar: Avatar;
  lives: number;
  score: number;
  alive: boolean;
  eliminatedRound: number | null;
  connected: boolean;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  hasActed: boolean; // voted / nominated / picked this phase (never which way)
  history: (Choice | null | 'HIDDEN')[]; // one per finished regular round
  correct: number;
  title: string | null;
}

export interface RoundResultEntry {
  id: string;
  choice: Choice | null;
  points: number;
  livesLost: number;
  eliminated: boolean;
  rewarded: boolean;
}

export interface RoundResult {
  round: number;
  kind: 'vote';
  type: RoundType;
  special: Special;
  outcome: 'MAJORITY' | 'TIE' | 'NOBODY';
  trustCount: number;
  defectCount: number;
  majority: Choice | null;
  entries: RoundResultEntry[];
  eliminated: string[];
  spared: string[]; // would have all died; kept alive by score
}

export interface SacrificeResult {
  round: number;
  kind: 'sacrifice';
  special: 'SACRIFICE';
  nominee: string | null;
  nominations: Record<string, number>;
  escape: Freq | null;
  jams: Record<Freq, number>;
  escaped: boolean;
  entries: RoundResultEntry[];
  eliminated: string[];
  spared: string[];
}

export interface FinalResult {
  kind: 'final';
  choices: Record<string, FinalChoice>;
  defaulted: string[]; // ran out of time or left: counted as SHARE
  outcome: 'BOTH_SHARE' | 'STEAL' | 'BOTH_STEAL';
  winner: string | null; // null means sudden death follows
  suddenDeath: number;
}

export interface Signal {
  code: string; // e.g. "SIG-07 // 41.3 MHz"
  wave: number[]; // 32 samples, -1..1, drawn by the client
  clue: string;
}

export interface ChatLine {
  id: number;
  from: string;
  text: string;
  at: number;
}

export interface MatchSummary {
  champion: string | null;
  ranking: { id: string; name: string; score: number; roundsSurvived: number; correct: number; title: string | null; isBot: boolean; place: number }[];
  rounds: number;
  coopShare: boolean;
}

// Everything one player is allowed to see right now.
export interface View {
  roomCode: string;
  you: string; // your player id
  phase: Phase;
  now: number; // sender's clock when this view was made
  deadline: number | null; // when the current phase ends (sender's clock)
  round: number;
  special: Special;
  signal: Signal | null;
  players: PublicPlayer[];
  myChoice: Choice | null;
  myFinal: FinalChoice | null;
  myNominee: string | null;
  myFreq: Freq | null;
  nominee: string | null; // during trial
  lastResult: RoundResult | SacrificeResult | null;
  finalists: string[];
  finalResult: FinalResult | null;
  summary: MatchSummary | null;
  minPlayers: number;
  maxPlayers: number;
  practice: boolean;
  /** Practice playback speed after you are out (1 or 3). */
  speed: number;
  daily: string | null;
  log: string[];
}

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 16; // OpenGame allows up to 16 players per room
export const START_LIVES = 3;
