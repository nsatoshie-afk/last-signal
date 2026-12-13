// Practice-mode bots. They only ever play in practice rooms and are always labelled BOT.
// They see exactly what a human sees (their own View), never the hidden round type.
import type { Room, PlayerState } from './room.ts';
import type { Choice, Freq, View } from './types.ts';
import type { Rng } from './rng.ts';
import { clueLean } from './clues.ts';

export const BOT_NAMES = [
  'ECHO', 'VESPER', 'NOVA', 'CIPHER', 'RELAY', 'STATIC', 'PULSE', 'ORBIT', 'GHOST', 'KESTREL',
  'MIRAGE', 'QUASAR', 'DRIFT', 'HALO', 'TALON', 'VECTOR', 'LUMEN', 'RIFT', 'SABLE', 'ZENITH',
];

// Smooth waves hint CONSENSUS, jagged waves hint FRACTURE. Returns +1 (consensus) .. -1 (fracture).
export function waveLean(wave: number[]): number {
  if (!wave || wave.length < 3) return 0;
  let jag = 0;
  for (let i = 2; i < wave.length; i++) jag += Math.abs(wave[i] - 2 * wave[i - 1] + wave[i - 2]);
  jag /= wave.length - 2;
  return jag < 0.35 ? 1 : jag > 0.6 ? -1 : 0;
}

// What the bot thinks most players will pick, from the visible histories.
function crowdGuess(view: View, rng: Rng): Choice {
  let t = 0;
  let d = 0;
  for (const p of view.players) {
    if (!p.alive || rng.chance(0.4)) continue; // each bot only notices part of the room
    const last = p.history[p.history.length - 1];
    if (last === 'TRUST') t++;
    else if (last === 'DEFECT') d++;
  }
  if (t === d) return rng.chance(0.55) ? 'TRUST' : 'DEFECT';
  return t > d ? 'TRUST' : 'DEFECT';
}

const flip = (c: Choice): Choice => (c === 'TRUST' ? 'DEFECT' : 'TRUST');

export function botVote(bot: PlayerState, view: View, rng: Rng): Choice {
  const crowd = crowdGuess(view, rng);
  const sig = view.signal;
  const lean = sig ? clueLean(sig.clue) * 0.6 + waveLean(sig.wave) * 0.4 : 0;
  // believes consensus → go with the crowd; believes fracture → go against it
  const read = (bias: number): Choice => {
    const x = lean + bias + (rng.next() - 0.5) * 1.4;
    return x >= 0 ? crowd : flip(crowd);
  };
  switch (bot.personality) {
    case 'follower':
      return read(0.5);
    case 'contrarian':
      return read(-0.5);
    case 'chaos':
      return rng.chance(0.5) ? 'TRUST' : 'DEFECT';
    case 'cautious':
      return bot.lives <= 1 ? read(0.2) : read(0);
    case 'gambler':
      return rng.chance(0.3) ? flip(read(0)) : read(-0.1);
    default:
      return read(0);
  }
}

export function botAct(room: Room, bot: PlayerState, view: View, rng: Rng): void {
  if (view.phase === 'voting') {
    // a bot occasionally freezes, like people do
    if (rng.chance(0.03)) return;
    room.vote(bot.id, botVote(bot, view, rng));
  } else if (view.phase === 'nominate') {
    const others = view.players.filter((p) => p.alive && p.id !== bot.id);
    if (!others.length) return;
    // aim at the leader most of the time
    others.sort((a, b) => b.score - a.score);
    const target = rng.chance(0.6) ? others[0] : rng.pick(others);
    room.nominate(bot.id, target.id);
  } else if (view.phase === 'trial') {
    const f: Freq[] = ['ALPHA', 'BETA', 'GAMMA'];
    room.pickFreq(bot.id, rng.pick(f));
  } else if (view.phase === 'finalVoting') {
    const me = view.players.find((p) => p.id === bot.id);
    const other = view.players.find((p) => view.finalists.includes(p.id) && p.id !== bot.id);
    let steal = 0.4;
    if (bot.personality === 'contrarian' || bot.personality === 'gambler') steal = 0.6;
    if (bot.personality === 'follower' || bot.personality === 'cautious') steal = 0.25;
    if (me && other && me.score < other.score) steal += 0.2;
    room.finalChoice(bot.id, rng.chance(steal) ? 'STEAL' : 'SHARE');
  }
}
