// The arena: an original stylised stage where every player stands on a glowing ring under
// spotlights, with a crowd around the edges. The still backdrop is one picture; every moving part is its
// own small layer moved only by GPU transforms and opacity, so frames stay fast on average laptops.
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PublicPlayer, View, RoundResultEntry } from '../../../shared/types.ts';
import { FigureBody, lookFor } from './Figure.tsx';

const W = 1000;
const H = 560;
const CX = 500;
const CY = 340;
const RING = { rx: 270, ry: 104 };
const OUTER = { rx: 425, ry: 168 };

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// The crowd and its phone lights never change, so build them once.
const CROWD = (() => {
  const r = rng(77);
  let d = '';
  const lights: { x: number; y: number; delay: number }[] = [];
  const person = (x: number, y: number, k: number) => {
    const hw = 13 * k; // shoulder half width
    const hr = 7 * k; // head radius
    d += `M${(x - hw).toFixed(1)} ${(y + 30 * k).toFixed(1)} Q${(x - hw).toFixed(1)} ${(y + 6 * k).toFixed(1)} ${x.toFixed(1)} ${(y + 5 * k).toFixed(1)} Q${(x + hw).toFixed(1)} ${(y + 6 * k).toFixed(1)} ${(x + hw).toFixed(1)} ${(y + 30 * k).toFixed(1)} Z `;
    d += `M${(x - hr).toFixed(1)} ${(y - 4 * k).toFixed(1)} a${hr.toFixed(1)} ${hr.toFixed(1)} 0 1 0 ${(2 * hr).toFixed(1)} 0 a${hr.toFixed(1)} ${hr.toFixed(1)} 0 1 0 ${(-2 * hr).toFixed(1)} 0 Z `;
    if (r() < 0.09) lights.push({ x: x + hw * 0.6, y: y + 4 * k, delay: r() * 4 });
  };
  // back terrace, two rows
  for (let row = 0; row < 2; row++) {
    const y = 128 + row * 22;
    for (let x = 30 + row * 14; x < W - 20; x += 28 + r() * 10) person(x, y + r() * 4, 0.78 + row * 0.08);
  }
  // left and right stands, getting bigger towards the front
  for (const side of [0, 1]) {
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const y = 175 + t * 330;
      const k = 0.9 + t * 0.9;
      const x0 = side === 0 ? 8 + t * 22 + r() * 10 : W - 8 - t * 22 - r() * 10;
      person(x0, y, k);
      const x1 = side === 0 ? x0 + 34 * k + r() * 8 : x0 - 34 * k - r() * 8;
      if (t < 0.85) person(x1, y + 8, k * 0.92);
    }
  }
  return { d, lights };
})();

const BEAMS = [
  { x: 150, to: 330, w: 70, d: 0 },
  { x: 320, to: 420, w: 60, d: 1.3 },
  { x: 500, to: 500, w: 80, d: 0.6 },
  { x: 680, to: 580, w: 60, d: 2.1 },
  { x: 850, to: 670, w: 70, d: 0.9 },
];

interface Spot {
  p: PublicPlayer;
  x: number;
  y: number;
  s: number;
  out: boolean;
}

function place(view: View): Spot[] {
  const alive = view.players.filter((p) => p.alive);
  const out = view.players.filter((p) => !p.alive);
  const finalPhase = view.phase === 'final' || view.phase === 'finalVoting' || view.phase === 'finalReveal';
  const trial = view.phase === 'trial' && view.nominee;
  const crowdK = view.players.length > 14 ? 0.78 : view.players.length > 9 ? 0.88 : 1;
  const depth = (y: number, top: number, span: number) => 0.68 + 0.46 * Math.max(0, Math.min(1, (y - top) / span));
  const spots: Spot[] = [];

  // the living stand on the cyan ring, with you at the front
  const centre = finalPhase ? alive.filter((p) => view.finalists.includes(p.id)) : trial ? alive.filter((p) => p.id === view.nominee) : [];
  const onRing = alive.filter((p) => !centre.includes(p));
  const meIdx = onRing.findIndex((p) => p.id === view.you);
  const ordered = meIdx > 0 ? [...onRing.slice(meIdx), ...onRing.slice(0, meIdx)] : onRing;
  ordered.forEach((p, i) => {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, ordered.length);
    const x = CX + RING.rx * Math.cos(a);
    const y = CY + RING.ry * Math.sin(a);
    spots.push({ p, x, y, s: crowdK * depth(y, CY - RING.ry, 2 * RING.ry), out: false });
  });
  centre.forEach((p, i) => {
    const x = centre.length === 1 ? CX : CX + (i === 0 ? -85 : 85);
    spots.push({ p, x, y: CY + 6, s: 1.22, out: false });
  });
  // the fallen step back to the outer ring, behind the others
  out.forEach((p, i) => {
    const a = Math.PI + 0.3 + ((i + 0.5) * (Math.PI - 0.6)) / Math.max(1, out.length);
    const x = CX + OUTER.rx * Math.cos(a);
    const y = CY + OUTER.ry * Math.sin(a);
    spots.push({ p, x, y, s: crowdK * 0.62, out: true });
  });
  return spots.sort((a, b) => a.y - b.y);
}

function resultWord(view: View): { word: string; cls: string } | null {
  if (view.phase === 'finalReveal' && view.finalResult) {
    const o = view.finalResult.outcome;
    return o === 'BOTH_SHARE' ? { word: 'SHARED', cls: 'w-cons' } : o === 'STEAL' ? { word: 'STOLEN', cls: 'w-frac' } : { word: 'BETRAYAL', cls: 'w-frac' };
  }
  if (view.phase !== 'reveal' || !view.lastResult) return null;
  const r = view.lastResult;
  if (r.kind === 'sacrifice') return r.escaped ? { word: 'ESCAPED', cls: 'w-cons' } : { word: 'CAUGHT', cls: 'w-frac' };
  if (r.outcome === 'TIE') return { word: 'TIE', cls: 'w-tie' };
  if (r.outcome === 'NOBODY') return { word: 'SILENCE', cls: 'w-tie' };
  return r.type === 'CONSENSUS' ? { word: 'CONSENSUS', cls: 'w-cons' } : { word: 'FRACTURE', cls: 'w-frac' };
}

function ArenaSceneInner({ view }: { view: View }) {
  const spots = useMemo(() => place(view), [view]);
  const word = resultWord(view);
  const showVotes = view.phase === 'reveal' && view.lastResult;
  const entries = new Map<string, RoundResultEntry>();
  if (showVotes) for (const e of view.lastResult!.entries) entries.set(e.id, e);
  const fr = view.phase === 'finalReveal' ? view.finalResult : null;
  const mood = word ? word.cls : view.phase === 'voting' || view.phase === 'finalVoting' ? 'w-live' : view.special === 'SACRIFICE' ? 'w-frac' : '';
  const champ = view.phase === 'finalReveal' && fr?.winner;

  return (
    <Stage className={'scene ' + mood + (word ? ' revealing' : '')} label="The arena: players standing on a glowing ring">
      {/* Static backdrop: drawn once, never animated, so the browser can keep it as one still picture. */}
      <svg className="layer" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          <linearGradient id="sc-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0a0717" />
            <stop offset="0.55" stopColor="#090b1c" />
            <stop offset="1" stopColor="#04050b" />
          </linearGradient>
          <radialGradient id="sc-floor" cx="0.5" cy="0.45" r="0.6">
            <stop offset="0" className="floor-hot" />
            <stop offset="0.55" stopColor="#0b0f22" />
            <stop offset="1" stopColor="#05060d" />
          </radialGradient>
          <linearGradient id="sc-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" className="beam-top" />
            <stop offset="1" className="beam-bottom" />
          </linearGradient>
        </defs>
        <rect width={W} height={H} fill="url(#sc-bg)" />
        <g className="backwall">
          <path d="M120 150 Q500 -40 880 150" className="neon-arc glow" />
          <path d="M120 150 Q500 -40 880 150" className="neon-arc" />
          <path d="M60 196 Q500 40 940 196" className="neon-arc thin" />
          {[0, 1, 2, 3].map((i) => (
            <rect key={i} x={430 - i * 14} y={150 + i * 12} width={140 + i * 28} height={6} rx={2} className="stair" />
          ))}
        </g>
      </svg>

      {/* Each moving part is its own small layer that moves with GPU transforms only, so nothing is redrawn per frame. */}
      <svg className="layer crowd-layer" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <path d={CROWD.d} className="crowd-body" />
        {CROWD.lights.map((l, i) => (
          <circle key={i} cx={l.x} cy={l.y} r={2.2} className={'phone' + (i % 3 === 0 ? ' lit' : '')} />
        ))}
      </svg>

      <svg className="layer" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <ellipse cx={CX} cy={CY + 8} rx={480} ry={196} fill="url(#sc-floor)" />
        <ellipse cx={CX} cy={CY} rx={OUTER.rx} ry={OUTER.ry} className="ring-outer glow" />
        <ellipse cx={CX} cy={CY} rx={OUTER.rx} ry={OUTER.ry} className="ring-outer" />
        <ellipse cx={CX} cy={CY} rx={RING.rx} ry={RING.ry} className="ring-inner" />
        <ellipse cx={CX} cy={CY} rx={RING.rx - 34} ry={RING.ry - 13} className="ring-dash" />
      </svg>

      <svg className="layer ring-glow" style={{ left: CX - RING.rx - 16, top: CY - RING.ry - 16 }} width={2 * RING.rx + 32} height={2 * RING.ry + 32} viewBox={`${CX - RING.rx - 16} ${CY - RING.ry - 16} ${2 * RING.rx + 32} ${2 * RING.ry + 32}`} aria-hidden="true">
        <ellipse cx={CX} cy={CY} rx={RING.rx} ry={RING.ry} className="ring-inner glow" />
      </svg>

      <div className="layer emblem-flat" style={{ left: CX - 72, top: CY - 72 }}>
        <svg className="emblem" width={144} height={144} viewBox="-72 -72 144 144" aria-hidden="true">
          <circle r={70} className="emblem-c" />
          <path d="M0 -62 L14 -14 L62 0 L14 14 L0 62 L-14 14 L-62 0 L-14 -14 Z" className="emblem-star" />
          <circle r={12} className="emblem-dot" />
        </svg>
      </div>

      {BEAMS.map((b, i) => {
        const x0 = Math.min(b.x - 6, b.to - b.w);
        const x1 = Math.max(b.x + 6, b.to + b.w);
        const h = CY + 40;
        return (
          <svg key={i} className="layer beam" style={{ left: x0, top: 0, animationDelay: `${b.d}s`, transformOrigin: `${b.x - x0}px 0px` }} width={x1 - x0} height={h} viewBox={`${x0} 0 ${x1 - x0} ${h}`} aria-hidden="true">
            <polygon points={`${b.x - 6},0 ${b.x + 6},0 ${b.to + b.w},${h} ${b.to - b.w},${h}`} fill="url(#sc-beam)" />
          </svg>
        );
      })}

      {word && (
        <svg className="layer bigword-layer" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <text x={CX} y={300} className={'bigword ' + word.cls} textAnchor="middle" textLength={word.word.length > 6 ? 900 : undefined} lengthAdjust="spacingAndGlyphs">
            {word.word}
          </text>
        </svg>
      )}

      {/* players */}
      {spots.map(({ p, x, y, s, out }) => {
        const e = entries.get(p.id);
        const look = lookFor(p.avatar);
        const me = p.id === view.you;
        const cls = ['fig'];
        if (out) cls.push('out');
        if (me) cls.push('me');
        if (p.alive && p.hasActed && (view.phase === 'voting' || view.phase === 'nominate' || view.phase === 'trial' || view.phase === 'finalVoting')) cls.push('locked');
        if (e && e.choice) cls.push(e.choice === 'TRUST' ? 'vote-T' : 'vote-D');
        if (e && (e.livesLost > 0 || e.eliminated)) cls.push('hit');
        if (e && e.points > 0) cls.push('gain');
        if (champ && champ === p.id) cls.push('winner');
        if (view.phase === 'trial' && view.nominee === p.id) cls.push('accused');
        const fc = fr?.choices[p.id];
        return (
          <div key={p.id} className={cls.join(' ')} style={{ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(3)})` }}>
            <svg className="fpart" {...FIG_BOX} aria-hidden="true">
              <ellipse cx={0} cy={0} rx={24} ry={8} className="base" />
            </svg>
            <svg className="fpart fbody" {...FIG_BOX} style={{ animationDelay: `${-(p.avatar.seed % 17) / 10}s` }} aria-hidden="true">
              <FigureBody look={look} id={p.id} />
              <circle cx={look.broad ? 21 : 18} cy={-116} r={3.2} className="spark" />
            </svg>
            <svg className="fpart" {...FIG_BOX} aria-hidden="true">
              <g className="tag-under">
                <text y={20} textAnchor="middle" className={'fname' + (me ? ' you' : '')}>
                  {me ? 'YOU' : p.name.length > 11 ? p.name.slice(0, 10) + '…' : p.name}
                </text>
                {!out && (
                  <g transform="translate(0 30)">
                    {[0, 1, 2].map((i) => (
                      <rect key={i} x={-13 + i * 9} y={-3} width={7} height={5} rx={1.5} className={i < p.lives ? 'life on' : 'life'} />
                    ))}
                  </g>
                )}
              </g>
              {e && (
                <g className="chip" transform="translate(0 -128)">
                  <rect x={-34} y={-14} width={68} height={22} rx={11} className={'chip-bg ' + (e.choice === 'TRUST' ? 'c-t' : e.choice === 'DEFECT' ? 'c-d' : 'c-n')} />
                  <text y={2} textAnchor="middle" className="chip-t">
                    {e.choice ? e.choice[0] : '—'} {e.points ? `${e.points > 0 ? '+' : ''}${e.points}` : e.livesLost ? '♥−' + e.livesLost : '0'}
                  </text>
                </g>
              )}
              {fc && (
                <g className="chip" transform="translate(0 -138)">
                  <rect x={-40} y={-15} width={80} height={24} rx={12} className={'chip-bg ' + (fc === 'SHARE' ? 'c-t' : 'c-d')} />
                  <text y={2} textAnchor="middle" className="chip-t">
                    {fc}
                  </text>
                </g>
              )}
            </svg>
          </div>
        );
      })}
    </Stage>
  );
}

// One figure's drawing box, in figure units (feet at 0,0).
const FIG_BOX = { width: 130, height: 220, viewBox: '-65 -165 130 220', style: undefined as React.CSSProperties | undefined };

// A 1000 x 560 stage scaled to cover its box (like SVG "slice"), so HTML layers and SVG layers line up.
function Stage({ className, label, children }: { className: string; label: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ k: number; x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (!w || !h) return;
      const k = Math.max(w / W, h / H);
      setFit((f) => (f && Math.abs(f.k - k) < 1e-4 && Math.abs(f.x - (w - W * k) / 2) < 0.5 ? f : { k, x: (w - W * k) / 2, y: (h - H * k) / 2 }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className={className} role="img" aria-label={label}>
      <div className="stage" style={fit ? { transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.k})` } : { visibility: 'hidden' }}>
        {children}
      </div>
    </div>
  );
}

export const ArenaScene = memo(ArenaSceneInner);

// A calm scene with stand-in characters, for the home page.
export function IdleArena() {
  const view = useMemo<View>(() => {
    const names = ['NOVA', 'KITE', 'ECHO', 'RUNE', 'VOLT', 'MIRA', 'ONYX', 'JADE'];
    const players = names.map(
      (name, i) =>
        ({
          id: 'idle' + i,
          name,
          avatar: { seed: 1013 * (i + 3) + i * 7, hue: (i * 47 + 180) % 360, shape: i % 6, eyes: i % 4 },
          lives: 3,
          score: 0,
          alive: true,
          eliminatedRound: null,
          connected: true,
          isBot: true,
          isHost: false,
          ready: true,
          hasActed: i % 3 === 0,
          history: [],
          correct: 0,
          title: null,
        }) as unknown as PublicPlayer,
    );
    return { you: 'none', phase: 'voting', players, finalists: [], nominee: null, lastResult: null, finalResult: null, special: 'NONE' } as unknown as View;
  }, []);
  return <ArenaScene view={view} />;
}
