import { useEffect, useState } from 'react';
import type { Avatar as AvatarT, PublicPlayer } from '../../../shared/types.ts';
import { Bust } from './Figure.tsx';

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

// Every avatar is now a head-and-shoulders crop of the player's arena character.
export function Avatar({ a, size = 40, dim = false }: { a: AvatarT; size?: number; dim?: boolean }) {
  return <Bust a={a} size={size} dim={dim} />;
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
// Ticks every `step` ms instead of every frame, so only the small parts that show time re-render.
export function useCountdown(deadline: number | null, offset: number, step = 100) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now() + offset);
    const t = setInterval(() => setNow(Date.now() + offset), step);
    return () => clearInterval(t);
  }, [deadline, offset, step]);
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
