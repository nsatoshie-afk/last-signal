// Original stylised arena characters, drawn as plain SVG so they cost almost nothing to render.
// Every look comes from the player's avatar seed, so a player looks the same on every screen.
import type { Avatar } from '../../../shared/types.ts';

const SKINS = ['#f2c9a8', '#e0a77f', '#c68558', '#9c6340', '#6e4429', '#4a2d1c'];
const HAIRS = ['#14121c', '#3a2416', '#6b3b1d', '#c9a15a', '#e8e3dc', '#ff4fa3', '#36f1ff', '#9b6bff'];

export interface Look {
  skin: string;
  hair: string;
  hairStyle: number; // 0 short, 1 buzz, 2 ponytail, 3 crest, 4 hood, 5 long
  gear: number; // 0 none, 1 visor, 2 glasses, 3 headset
  broad: boolean;
  coat: string;
  coatDark: string;
  glow: string;
  pants: string;
}

export function lookFor(a: Avatar): Look {
  const s = a.seed >>> 0;
  return {
    skin: SKINS[s % SKINS.length],
    hair: HAIRS[(s >>> 3) % HAIRS.length],
    hairStyle: (s >>> 6) % 6,
    gear: (s >>> 9) % 4,
    broad: ((s >>> 11) & 1) === 1,
    coat: `hsl(${a.hue} 62% 42%)`,
    coatDark: `hsl(${a.hue} 55% 24%)`,
    glow: `hsl(${a.hue} 100% 66%)`,
    pants: `hsl(${(a.hue + 200) % 360} 18% 16%)`,
  };
}

// Feet at (0,0), head top near y = -104. Arms are their own groups so CSS can raise them.
export function FigureBody({ look, id }: { look: Look; id: string }) {
  const w = look.broad ? 17 : 14;
  return (
    <g className="fig-body">
      <defs>
        <linearGradient id={`coat${id}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={look.coatDark} />
          <stop offset="0.45" stopColor={look.coat} />
          <stop offset="1" stopColor={look.coatDark} />
        </linearGradient>
      </defs>
      {/* legs and shoes */}
      <rect x={-w * 0.62} y={-44} width={w * 0.55} height={42} rx={4} fill={look.pants} />
      <rect x={w * 0.07} y={-44} width={w * 0.55} height={42} rx={4} fill={look.pants} />
      <ellipse cx={-w * 0.36} cy={-1} rx={6} ry={3.2} fill="#0b0b12" />
      <ellipse cx={w * 0.36} cy={-1} rx={6} ry={3.2} fill="#0b0b12" />
      {/* back arm */}
      <g className="arm arm-l">
        <rect x={-w - 6} y={-76} width={8} height={32} rx={4} fill={look.coatDark} />
        <circle cx={-w - 2} cy={-43} r={4} fill={look.skin} />
      </g>
      {/* torso: jacket with a glowing seam */}
      <path d={`M${-w} -78 Q0 -84 ${w} -78 L${w - 2} -42 Q0 -38 ${-w + 2} -42 Z`} fill={`url(#coat${id})`} />
      <path d={`M0 -80 L0 -41`} stroke={look.glow} strokeWidth="1.6" opacity=".9" className="seam" />
      <path d={`M${-w + 2} -50 L${w - 2} -50`} stroke={look.glow} strokeWidth="1" opacity=".45" />
      {/* front arm (raises when the player locks in) */}
      <g className="arm arm-r">
        <rect x={w - 2} y={-76} width={8} height={32} rx={4} fill={look.coat} />
        <circle cx={w + 2} cy={-43} r={4} fill={look.skin} />
        <rect x={w - 1} y={-60} width={6} height={3} rx={1.5} fill={look.glow} opacity=".85" className="cuff" />
      </g>
      {/* neck and head */}
      <rect x={-3.5} y={-86} width={7} height={8} fill={look.skin} />
      <ellipse cx={0} cy={-94} rx={10} ry={11} fill={look.skin} />
      <Hair look={look} />
      <Gear look={look} />
    </g>
  );
}

function Hair({ look }: { look: Look }) {
  const c = look.hair;
  switch (look.hairStyle) {
    case 0:
      return <path d="M-10.5 -95 Q-11 -108 0 -107 Q11 -108 10.5 -95 Q6 -101 0 -100 Q-6 -101 -10.5 -95 Z" fill={c} />;
    case 1:
      return <path d="M-10 -97 Q-9 -106 0 -106 Q9 -106 10 -97 Q0 -102 -10 -97 Z" fill={c} opacity=".85" />;
    case 2:
      return (
        <>
          <path d="M-10.5 -94 Q-12 -108 0 -107 Q12 -108 10.5 -94 Q5 -102 0 -101 Q-5 -102 -10.5 -94 Z" fill={c} />
          <path d="M8 -100 Q18 -96 14 -78 Q12 -86 8 -92 Z" fill={c} />
        </>
      );
    case 3:
      return <path d="M-4 -103 L0 -114 L4 -103 L3 -96 L-3 -96 Z" fill={c} />;
    case 4:
      return <path d="M-13 -80 Q-15 -110 0 -110 Q15 -110 13 -80 L9 -82 Q10 -101 0 -101 Q-10 -101 -9 -82 Z" fill={look.coatDark} />;
    default:
      return <path d="M-11 -92 Q-13 -109 0 -108 Q13 -109 11 -92 L12 -78 L8 -80 L8 -96 Q0 -101 -8 -96 L-8 -80 L-12 -78 Z" fill={c} />;
  }
}

function Gear({ look }: { look: Look }) {
  switch (look.gear) {
    case 1:
      return <rect x={-9} y={-97} width={18} height={4.5} rx={2.2} fill={look.glow} className="visor" />;
    case 2:
      return (
        <g fill="none" stroke="#0b0b12" strokeWidth="1.4">
          <circle cx={-4} cy={-94} r={3} />
          <circle cx={4} cy={-94} r={3} />
        </g>
      );
    case 3:
      return (
        <>
          <path d="M-11 -95 Q0 -112 11 -95" fill="none" stroke="#1a1c28" strokeWidth="2" />
          <circle cx={-10.5} cy={-94} r={3} fill="#1a1c28" />
          <path d="M-10 -92 Q-8 -86 -3 -86" fill="none" stroke={look.glow} strokeWidth="1.2" />
        </>
      );
    default:
      return (
        <>
          <circle cx={-3.6} cy={-94} r={1.3} fill="#0b0b12" />
          <circle cx={3.6} cy={-94} r={1.3} fill="#0b0b12" />
        </>
      );
  }
}

// A head-and-shoulders crop of the same character, for lobby tiles and result cards.
export function Bust({ a, size = 64, dim = false }: { a: Avatar; size?: number; dim?: boolean }) {
  const look = lookFor(a);
  const id = `b${a.seed}`;
  return (
    <svg width={size} height={size} viewBox="-26 -116 52 52" className={'avatar bust' + (dim ? ' dim' : '')} aria-hidden="true">
      <circle cx={0} cy={-90} r={25} fill={`hsl(${a.hue} 45% 13%)`} stroke={look.glow} strokeWidth="1.2" strokeOpacity=".7" />
      <FigureBody look={look} id={id} />
    </svg>
  );
}
