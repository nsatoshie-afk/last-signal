// Clues hint at the hidden round type. Most tell the truth; some mislead; some say nothing.
import type { RoundType, Signal, Special } from './types.ts';
import type { Rng } from './rng.ts';

const CONSENSUS = [
  'Many voices. One frequency.',
  'Tonight the herd is safe.',
  'The signal hums in harmony.',
  'Walk where the footprints are deepest.',
  'A choir is stronger than a soloist.',
  'The tide carries everyone the same way.',
  'Agreement is the password.',
  'Stand with the crowd and the crowd stands with you.',
  'The loudest frequency is the clearest.',
  'Strength gathers where the numbers gather.',
  'No one is punished for nodding along.',
  'The swarm remembers its own.',
  'Echoes return to those who echo.',
  'Follow the brightest light in the room.',
  'The transmission rewards the chorus.',
  'Safe harbour lies in the busiest port.',
  'Unity reads as signal. Dissent reads as noise.',
  'The majority hears the message clearly.',
];

const FRACTURE = [
  'The loudest choir sings off-key.',
  'The herd walks toward the cliff.',
  'Static spreads where the crowd gathers.',
  'Only the outliers hear the true signal.',
  'The crowded door is the trap.',
  'Swim against the current tonight.',
  'When everyone agrees, someone is lying.',
  'The quiet voice carries the key.',
  'The many will pay for the comfort of the many.',
  'Break the pattern or be broken by it.',
  'A single spark outshines the bonfire.',
  'The flock is flying into the storm.',
  'Popularity is the bait.',
  'The road less taken is the only road out.',
  'Noise hides in numbers.',
  'The signal favours the stray.',
  'Every echo is a warning.',
  'The few inherit the frequency.',
];

const NEUTRAL = [
  'The signal is too faint to read.',
  'Interference. Trust nothing. Or everything.',
  'The message arrives in fragments.',
  'Some nights the static decides.',
  'Read the room, not the radio.',
  'Even the transmitter is unsure tonight.',
];

export const CLUE_POOLS = { CONSENSUS, FRACTURE, NEUTRAL };

// Pick a clue: 70% honest, 18% misleading, 12% unreadable. Never repeats inside one match.
export function pickClue(type: RoundType, rng: Rng, used: Set<string>, special: Special): string {
  const r = rng.next();
  const other: RoundType = type === 'CONSENSUS' ? 'FRACTURE' : 'CONSENSUS';
  let pool = r < 0.7 ? CLUE_POOLS[type] : r < 0.88 ? CLUE_POOLS[other] : NEUTRAL;
  if (special === 'SILENT') pool = r < 0.8 ? CLUE_POOLS[type] : NEUTRAL; // no history, so the clue is kinder
  let options = pool.filter((c) => !used.has(c));
  if (!options.length) options = [...CLUE_POOLS[type], ...NEUTRAL].filter((c) => !used.has(c));
  if (!options.length) options = CLUE_POOLS[type];
  const clue = options[rng.int(0, options.length - 1)];
  used.add(clue);
  return clue;
}

// The waveform also leans: smooth for consensus, jagged for fracture, with noise either way.
export function makeSignal(round: number, type: RoundType, rng: Rng, used: Set<string>, special: Special): Signal {
  const honest = rng.next() < 0.65;
  const shapeType = honest ? type : rng.next() < 0.5 ? 'CONSENSUS' : 'FRACTURE';
  const wave: number[] = [];
  const f = rng.range(1.5, 3.5);
  const ph = rng.range(0, Math.PI * 2);
  for (let i = 0; i < 32; i++) {
    const t = i / 31;
    let v = Math.sin(t * Math.PI * 2 * f + ph) * 0.7;
    if (shapeType === 'FRACTURE') v = (rng.next() < 0.35 ? -v : v) + rng.range(-0.45, 0.45);
    else v += rng.range(-0.12, 0.12);
    wave.push(Math.max(-1, Math.min(1, v)));
  }
  const mhz = (rng.range(20, 99)).toFixed(1);
  return {
    code: `SIG-${String(round).padStart(2, '0')} // ${mhz} MHz`,
    wave,
    clue: pickClue(type, rng, used, special),
  };
}

// How a clue reads to a careful player: +1 consensus, -1 fracture, 0 unclear.
export function clueLean(clue: string): number {
  if (CONSENSUS.includes(clue)) return 1;
  if (FRACTURE.includes(clue)) return -1;
  return 0;
}
