import { useEffect, useState } from 'react';
import type { Avatar as AvatarT, PublicPlayer } from '../../../shared/types.ts';

export function Logo({ size = 1 }: { size?: number }) {
  return (
    <div className="logo" style={{ fontSize: `${size}em` }} aria-label="The Last Signal">
      <svg className="logo-mark" viewBox="0 0 64 64" aria-hidden="true">
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#36f1ff" />
            <stop offset="1" stopColor="#a55cff" />
          </linearGradient>
        </defs>
        <circle cx="32" cy="32" r="29" fill="none" stroke="url(#lg)" strokeWidth="2" opacity=".5" />
        <circle cx="32" cy="32" r="20" fill="none" stroke="url(#lg)" strokeWidth="2" opacity=".75" />
        <circle cx="32" cy="32" r="5" fill="#36f1ff" />
        <path d="M32 27 L32 6" stroke="#36f1ff" strokeWidth="3" strokeLinecap="round" />
        <path d="M14 46 Q32 30 50 46" fill="none" stroke="#ff3b5c" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <div className="logo-text">
        <span className="logo-the">THE</span>
        <span className="logo-main">LAST SIGNAL</span>
      </div>
    </div>
  );
}

const SHAPES = [
  'M50 6 L88 28 L88 72 L50 94 L12 72 L12 28 Z',
  'M50 6 A44 44 0 1 1 49.9 6 Z',
  'M50 4 L94 50 L50 96 L6 50 Z',
  'M50 8 L94 86 L6 86 Z',
  'M14 14 H86 V86 H14 Z',
  'M32 6 H68 L94 32 V68 L68 94 H32 L6 68 V32 Z',
];

export function Avatar({ a, size = 40, dim = false }: { a: AvatarT; size?: number; dim?: boolean }) {
  const c1 = `hsl(${a.hue} 95% 62%)`;
  const c2 = `hsl(${(a.hue + 50) % 360} 90% 40%)`;
  const shape = SHAPES[a.shape % SHAPES.length];
  const eyeY = a.shape === 3 ? 58 : 48;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={'avatar' + (dim ? ' dim' : '')} aria-hidden="true">
      <defs>
        <radialGradient id={`ag${a.seed}`} cx=".35" cy=".3" r=".9">
          <stop offset="0" stopColor={c1} />
          <stop offset="1" stopColor={c2} />
        </radialGradient>
      </defs>
      <path d={shape} fill={`url(#ag${a.seed})`} stroke={c1} strokeWidth="3" />
      {a.eyes === 0 && (
        <>
          <circle cx="36" cy={eyeY} r="7" fill="#05060d" />
          <circle cx="64" cy={eyeY} r="7" fill="#05060d" />
        </>
      )}
      {a.eyes === 1 && <rect x="26" y={eyeY - 5} width="48" height="10" rx="5" fill="#05060d" />}
      {a.eyes === 2 && <circle cx="50" cy={eyeY} r="11" fill="#05060d" stroke="#fff" strokeWidth="3" />}
      {a.eyes === 3 && (
        <>
          <path d={`M28 ${eyeY} l10 -6 l0 12 z`} fill="#05060d" />
          <path d={`M72 ${eyeY} l-10 -6 l0 12 z`} fill="#05060d" />
        </>
      )}
    </svg>
  );
}

export function Wave({ wave, live = true }: { wave: number[]; live?: boolean }) {
  if (!wave.length) return null;
  const w = 320;
  const h = 70;
  const pts = wave.map((v, i) => `${(i / (wave.length - 1)) * w},${h / 2 - v * (h / 2 - 4)}`).join(' ');
  return (
    <svg className={'wave' + (live ? ' live' : '')} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Signal waveform">
      <line x1="0" y1={h / 2} x2={w} y2={h / 2} className="wave-axis" />
      <polyline points={pts} className="wave-glow" />
      <polyline points={pts} className="wave-line" />
    </svg>
  );
}

// Seconds left in the current phase, using the server's clock.
export function useCountdown(deadline: number | null, offset: number) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    if (!deadline) return;
    let raf = 0;
    const loop = () => {
      setNow(Date.now() + offset);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [deadline, offset]);
  return deadline ? Math.max(0, deadline - now) : 0;
}

export function TimerBar({ msLeft, total, urgentAt = 3000 }: { msLeft: number; total: number; urgentAt?: number }) {
  const pct = total > 0 ? Math.max(0, Math.min(1, msLeft / total)) : 0;
  return (
    <div className={'timer' + (msLeft <= urgentAt ? ' urgent' : '')}>
      <div className="timer-fill" style={{ transform: `scaleX(${pct})` }} />
      <span className="timer-num">{Math.ceil(msLeft / 1000)}</span>
    </div>
  );
}

export function Lives({ n, max = 3 }: { n: number; max?: number }) {
  return (
    <span className="lives" aria-label={`${n} lives`}>
      {Array.from({ length: Math.max(max, n) }, (_, i) => (
        <i key={i} className={i < n ? 'on' : ''} />
      ))}
    </span>
  );
}

export function HistoryDots({ h }: { h: PublicPlayer['history'] }) {
  return (
    <span className="hist">
      {h.slice(-8).map((c, i) => (
        <i key={i} className={c === 'TRUST' ? 't' : c === 'DEFECT' ? 'd' : c === 'HIDDEN' ? 'h' : 'n'} title={c ?? 'no vote'} />
      ))}
    </span>
  );
}

export function PlayerCard({ p, you, badge, onClick, selected, extra }: { p: PublicPlayer; you: boolean; badge?: React.ReactNode; onClick?: () => void; selected?: boolean; extra?: React.ReactNode }) {
  const cls = ['pcard', p.alive ? '' : 'out', you ? 'you' : '', p.connected ? '' : 'gone', onClick ? 'clickable' : '', selected ? 'selected' : ''].join(' ');
  const body = (
    <>
      <Avatar a={p.avatar} size={38} dim={!p.alive} />
      <div className="pcard-main">
        <div className="pcard-name">
          {p.name}
          {p.isBot && <span className="tag bot">BOT</span>}
          {you && <span className="tag you">YOU</span>}
          {p.isHost && <span className="tag host">HOST</span>}
          {!p.connected && !p.isBot && <span className="tag gone">OFFLINE</span>}
        </div>
        <div className="pcard-sub">
          {p.alive ? <Lives n={p.lives} /> : <span className="elim">OUT · R{p.eliminatedRound}</span>}
          <span className="score">{p.score}</span>
          <HistoryDots h={p.history} />
        </div>
      </div>
      {badge}
      {extra}
    </>
  );
  return onClick ? (
    <button type="button" className={cls} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
