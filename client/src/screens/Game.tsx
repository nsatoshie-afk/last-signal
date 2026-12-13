import { useEffect, useMemo, useRef, useState } from 'react';
import type { View, PublicPlayer, RoundResult, SacrificeResult } from '../../../shared/types.ts';
import { DEFAULT_TIMINGS } from '../../../shared/room.ts';
import { Avatar, PlayerCard, TimerBar, Wave, useCountdown, Logo, Lives } from '../ui/bits.tsx';
import { ArenaScene } from '../ui/ArenaScene.tsx';
import { Bust, FigureBody, lookFor } from '../ui/Figure.tsx';
import { ShareRow, gameUrl } from '../ui/Share.tsx';
import type { ConnState, Game } from '../net.ts';
import { sfx } from '../sound.ts';
import { music } from '../music.ts';

const PHASE_TOTAL: Record<string, number> = {
  briefing: DEFAULT_TIMINGS.briefing,
  signal: DEFAULT_TIMINGS.signal,
  voting: DEFAULT_TIMINGS.voting,
  reveal: DEFAULT_TIMINGS.reveal,
  nominate: DEFAULT_TIMINGS.nominate,
  trial: DEFAULT_TIMINGS.trial,
  final: DEFAULT_TIMINGS.final,
  finalVoting: DEFAULT_TIMINGS.finalVoting,
  finalReveal: DEFAULT_TIMINGS.finalReveal,
};

const SPECIAL_LABEL: Record<string, string> = { SILENT: 'SILENT ROUND', DOUBLE: 'DOUBLE SIGNAL', SACRIFICE: 'SACRIFICE' };
const SPECIAL_TEXT: Record<string, string> = {
  SILENT: 'Vote history is hidden this round.',
  DOUBLE: 'Points are doubled this round.',
  SACRIFICE: 'Nominate one player. They must escape the jammers.',
};

type Act = (f: () => Promise<any>) => void;

export function GameScreen(p: { game: Game; view: View; conn: ConnState; sound: boolean; onSound: () => void; onLeave: () => void; onShare: (text: string) => void; inviteUrl: string | null }) {
  const { view, game } = p;
  const [err, setErr] = useState<string | null>(null);
  useMusicMood(view);
  const act: Act = async (f) => {
    const r = await f();
    setErr(r.ok ? null : r.error || 'That did not work.');
    if (!r.ok) setTimeout(() => setErr(null), 3500);
  };
  return (
    <div className={'game ph-' + view.phase}>
      <TopBar view={view} conn={p.conn} sound={p.sound} onSound={p.onSound} onLeave={p.onLeave} practice={game.mode === 'practice'} />
      {view.phase === 'lobby' && <Lobby view={view} game={game} act={act} inviteUrl={p.inviteUrl} onShare={p.onShare} />}
      {view.phase === 'ended' && <Winner view={view} game={game} act={act} onLeave={p.onLeave} onShare={p.onShare} />}
      {view.phase !== 'lobby' && view.phase !== 'ended' && <Arena view={view} game={game} act={act} />}
      {err && <div className="toast error">{err}</div>}
    </div>
  );
}

function TopBar({ view, conn, sound, onSound, onLeave, practice }: { view: View; conn: ConnState; sound: boolean; onSound: () => void; onLeave: () => void; practice: boolean }) {
  const label = conn === 'local' ? 'PRACTICE · BOTS' : conn === 'online' ? 'ONLINE' : conn === 'reconnecting' ? 'RECONNECTING…' : conn === 'connecting' ? 'CONNECTING…' : 'DISCONNECTED';
  return (
    <header className="topbar">
      <Logo size={0.55} />
      <div className="topbar-mid">
        {view.daily && <span className="special s-daily">DAILY {view.daily}</span>}
        {!practice && view.phase !== 'lobby' && <span className="roomcode">ROOM {view.roomCode}</span>}
      </div>
      <div className="topbar-right">
        <span className={'conn c-' + conn}>
          <i />
          {label}
        </span>
        <button className="icon-btn" onClick={onSound} aria-label={sound ? 'Mute sound' : 'Turn sound on'} title={sound ? 'Sound on' : 'Sound off'}>
          {sound ? '🔊' : '🔇'}
        </button>
        <button className="icon-btn" onClick={onLeave} title="Leave" aria-label="Leave">
          ✕
        </button>
      </div>
    </header>
  );
}

function Lobby({ view, game, act, inviteUrl, onShare }: { view: View; game: Game; act: Act; inviteUrl: string | null; onShare: (t: string) => void }) {
  const me = view.players.find((x) => x.id === view.you)!;
  const host = view.players.find((x) => x.isHost);
  const isHost = me?.isHost;
  const practice = game.mode === 'practice';
  const present = view.players.filter((x) => x.connected || x.isBot);
  const readyN = present.filter((x) => x.ready).length;
  const need = Math.max(0, view.minPlayers - present.length);
  const slots = Math.min(view.maxPlayers, Math.max(8, view.players.length + 2));
  const empties = Math.max(0, slots - view.players.length);
  const invite = inviteUrl ? `Join my room in THE LAST SIGNAL. Room code ${view.roomCode}.` : 'Play THE LAST SIGNAL with me: read the crowd, trust or defect, be the last one standing.';
  return (
    <div className="lobby2">
      <header className="lobby-head">
        <div>
          <h1>{host ? `${host.id === view.you ? 'Your' : host.name + "'s"} Room` : 'Room'}</h1>
          <div className="chips">
            <span className="chip">{practice ? (view.daily ? 'DAILY CHALLENGE' : 'PRACTICE · BOTS') : 'PRIVATE'}</span>
            <span className="chip">
              {present.length}/{view.maxPlayers} PLAYERS
            </span>
          </div>
        </div>
      </header>
      <div className="lobby-grid">
        <section className="tiles">
          {view.players.map((pl) => (
            <div key={pl.id} className={'tile' + (pl.ready ? ' ready' : '') + (pl.id === view.you ? ' you' : '') + (!pl.connected && !pl.isBot ? ' gone' : '')}>
              {pl.isHost && (
                <svg className="crown" viewBox="0 0 24 16" aria-label="Host">
                  <path d="M2 14 L4 4 L9 9 L12 2 L15 9 L20 4 L22 14 Z" />
                </svg>
              )}
              <div className="tile-pic">
                <Bust a={pl.avatar} size={74} />
                <i className={'dot' + (pl.connected || pl.isBot ? ' on' : '')} />
              </div>
              <b className="tile-name">{pl.name}</b>
              <span className="tile-tags">
                {pl.id === view.you && <span className="tag you">YOU</span>}
                {pl.isBot && <span className="tag bot">BOT</span>}
              </span>
              <span className={'tile-ready' + (pl.ready ? ' yes' : '')}>{pl.ready ? 'READY' : 'NOT READY'}</span>
            </div>
          ))}
          {Array.from({ length: empties }, (_, i) => (
            <div key={'e' + i} className="tile empty">
              <div className="tile-pic ghost" />
              <span>Waiting…</span>
            </div>
          ))}
        </section>
        <aside className="lobby-side">
          {!practice ? (
            <div className="card code-card">
              <span className="label">ROOM CODE</span>
              <div className="bigcode">{view.roomCode}</div>
              <span className="muted small">Friends join with this code. No account needed.</span>
              <ShareRow text={invite} url={inviteUrl ?? gameUrl()} onCopy={onShare} compact />
            </div>
          ) : (
            <div className="card code-card">
              <span className="label">{view.daily ? `DAILY ${view.daily}` : 'PRACTICE ROOM'}</span>
              <p className="muted small">{view.daily ? 'Everyone in the world gets the same bots and the same signals today. One shot at your best score.' : 'Bots fill the seats. Every bot is labelled BOT. For real people, create an online room from the home screen.'}</p>
              <span className="label">INVITE FRIENDS TO THE GAME</span>
              <ShareRow text={invite} url={gameUrl()} onCopy={onShare} compact />
            </div>
          )}
          <div className="card rules-card">
            <span className="label">ROOM RULES</span>
            <ul>
              <li>
                <b>3</b> lives each · {view.minPlayers}–{view.maxPlayers} players
              </li>
              <li>
                Vote <b className="c-trust">TRUST</b> or <b className="c-defect">DEFECT</b> in 10 seconds
              </li>
              <li>
                <b className="c-cons">CONSENSUS</b>: the majority scores. <b className="c-frac">FRACTURE</b>: the majority loses a life
              </li>
              <li>The last two face the final betrayal</li>
            </ul>
          </div>
          <div className="card start-card">
            <div className="ready-meter">
              <span>
                <b>
                  {readyN}/{present.length}
                </b>{' '}
                PLAYERS READY
              </span>
              <div className="meter">
                <i style={{ transform: `scaleX(${present.length ? readyN / present.length : 0})` }} />
              </div>
            </div>
            <button className={'btn wide ' + (me?.ready ? 'ghost' : '')} onClick={() => act(() => game.ready(!me?.ready))}>
              {me?.ready ? 'NOT READY' : "I'M READY"}
            </button>
            {isHost ? (
              <button className="btn start wide" disabled={need > 0} onClick={() => act(() => game.start())}>
                START GAME
              </button>
            ) : (
              <span className="muted small center">The host starts the match.</span>
            )}
            <span className="muted small center">{need > 0 ? `Waiting for ${need} more. A match needs ${view.minPlayers}.` : isHost ? 'You can start whenever you like.' : 'Get ready while you wait.'}</span>
          </div>
        </aside>
      </div>
    </div>
  );
}

function useKeys(map: Record<string, () => void>, deps: unknown[]) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
      const f = map[e.key.toLowerCase()];
      if (f) {
        e.preventDefault();
        f();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

// Small pieces that show time. Only these re-render while the clock runs.
function Timer({ deadline, offset, total, urgentAt = 3000 }: { deadline: number | null; offset: number; total: number; urgentAt?: number }) {
  const left = useCountdown(deadline, offset);
  return <TimerBar msLeft={left} total={total} urgentAt={urgentAt} />;
}

function BigCount({ deadline, offset, urgentAt = 3000 }: { deadline: number | null; offset: number; urgentAt?: number }) {
  const left = useCountdown(deadline, offset, 200);
  const s = Math.ceil(left / 1000);
  return (
    <div className={'bigcount' + (left <= urgentAt ? ' urgent' : '')} aria-label={`${s} seconds left`}>
      <span className="br">[</span>
      <b key={s}>{s}</b>
      <span className="br">]</span>
    </div>
  );
}

function TickSound({ deadline, offset }: { deadline: number | null; offset: number }) {
  const left = useCountdown(deadline, offset, 200);
  const last = useRef(-1);
  useEffect(() => {
    const s = Math.ceil(left / 1000);
    if (s === last.current) return;
    last.current = s;
    if (s <= 3 && s > 0) sfx.tickUrgent();
  }, [left]);
  return null;
}

function Arena({ view, game, act }: { view: View; game: Game; act: Act }) {
  const me = view.players.find((x) => x.id === view.you);
  const alive = !!me?.alive;
  const total = (PHASE_TOTAL[view.phase] || 10000) / (view.speed || 1);
  const off = game.clockOffset;
  usePhaseSounds(view);

  const vote = (c: 'TRUST' | 'DEFECT') => {
    if (view.phase !== 'voting' || !alive || view.myChoice) return;
    sfx.vote(c === 'TRUST');
    act(() => game.vote(c));
  };
  const final = (c: 'SHARE' | 'STEAL') => {
    if (view.phase !== 'finalVoting' || !view.finalists.includes(view.you) || view.myFinal) return;
    sfx.click();
    act(() => game.final(c));
  };
  const freq = (f: 'ALPHA' | 'BETA' | 'GAMMA') => {
    if (view.phase !== 'trial' || !alive || view.myFreq) return;
    sfx.click();
    act(() => game.freq(f));
  };
  useKeys({ t: () => vote('TRUST'), d: () => vote('DEFECT'), s: () => final('SHARE'), x: () => final('STEAL'), '1': () => freq('ALPHA'), '2': () => freq('BETA'), '3': () => freq('GAMMA') }, [view.phase, view.myChoice, view.myFinal, view.myFreq, alive]);

  const sorted = useMemo(() => [...view.players].sort((a, b) => Number(b.alive) - Number(a.alive) || b.score - a.score || b.lives - a.lives), [view.players]);
  const isFinal = view.phase === 'final' || view.phase === 'finalVoting' || view.phase === 'finalReveal';
  const acted = view.players.filter((x) => x.alive && x.hasActed).length;
  const aliveCount = view.players.filter((x) => x.alive).length;
  const clockOn = ['voting', 'nominate', 'trial', 'finalVoting'].includes(view.phase);
  const myRank = sorted.findIndex((x) => x.id === view.you) + 1;
  const spectating = !alive && !(isFinal && view.finalists.includes(view.you));

  return (
    <div className="arena">
      <div className="arena-main">
        <div className="scene-wrap">
          <ArenaScene view={view} />
          <div className="hud">
            <div className="hud-l">
              <span className="hud-round">{isFinal ? 'FINAL' : `ROUND ${view.round || 1}`}</span>
              {view.special !== 'NONE' && ['signal', 'voting', 'nominate', 'trial', 'reveal'].includes(view.phase) && <span className={'special s-' + view.special}>{SPECIAL_LABEL[view.special]}</span>}
            </div>
            <div className="hud-c">{clockOn && <BigCount deadline={view.deadline} offset={off} urgentAt={view.phase === 'finalVoting' ? 5000 : 3000} />}</div>
            <div className="hud-r">
              <span className="alive-n">
                <b>{aliveCount}</b> ALIVE
              </span>
              {spectating && <span className="spec-badge">SPECTATOR MODE</span>}
            </div>
          </div>
          {view.phase === 'briefing' && <Briefing view={view} offset={off} />}
          {view.phase === 'signal' && <div className="scene-banner flicker">INCOMING SIGNAL</div>}
          {view.phase === 'voting' && (
            <div className="scene-banner small">
              {acted}/{aliveCount} locked in{view.myChoice ? ` · you: ${view.myChoice}` : ''}
            </div>
          )}
          {clockOn && (
            <div className="scene-timer">
              <Timer deadline={view.deadline} offset={off} total={total} urgentAt={view.phase === 'finalVoting' ? 5000 : 3000} />
            </div>
          )}
          {(view.phase === 'voting' || view.phase === 'finalVoting') && <TickSound deadline={view.deadline} offset={off} />}
        </div>

        <div className="console">
          {isFinal ? (
            <FinalStage view={view} onPick={final} />
          ) : (
            <>
              {view.phase !== 'reveal' && view.phase !== 'nominate' && view.phase !== 'trial' && <SignalPanel view={view} />}
              {view.phase === 'voting' &&
                (alive ? (
                  <div className="vote-area">
                    <button className={'vote trust' + (view.myChoice === 'TRUST' ? ' picked' : '') + (view.myChoice === 'DEFECT' ? ' faded' : '')} disabled={!!view.myChoice} onClick={() => vote('TRUST')}>
                      <span className="vote-ico">◎</span>
                      TRUST
                      <small>T</small>
                    </button>
                    <button className={'vote defect' + (view.myChoice === 'DEFECT' ? ' picked' : '') + (view.myChoice === 'TRUST' ? ' faded' : '')} disabled={!!view.myChoice} onClick={() => vote('DEFECT')}>
                      <span className="vote-ico">✕</span>
                      DEFECT
                      <small>D</small>
                    </button>
                  </div>
                ) : (
                  <div className="phase-msg">You are out. Watching the others vote.</div>
                ))}
              {view.phase === 'nominate' && <Nominate view={view} game={game} act={act} alive={alive} />}
              {view.phase === 'trial' && <Trial view={view} alive={alive} onPick={freq} />}
              {view.phase === 'reveal' && view.lastResult && <Reveal view={view} />}
            </>
          )}
          {me && (
            <div className={'mystrip' + (alive ? '' : ' out')}>
              <Avatar a={me.avatar} size={36} dim={!alive} />
              <span className="ms-name">{me.name}</span>
              {alive ? <Lives n={me.lives} /> : <span className="elim">OUT · R{me.eliminatedRound}</span>}
              <span className="ms-score">
                <b key={me.score}>{me.score}</b> pts
              </span>
              <span className="ms-rank">
                #{myRank} of {view.players.length}
              </span>
            </div>
          )}
          {game.mode === 'practice' && !alive && (
            <div className="ff-bar">
              <span>{view.speed > 1 ? 'Watching at ×3 speed.' : 'You are out. Want to see how it ends sooner?'}</span>
              <button className="btn small" onClick={() => act(() => game.speed(view.speed > 1 ? 1 : 3))}>
                {view.speed > 1 ? 'NORMAL SPEED' : 'FAST FORWARD ×3'}
              </button>
            </div>
          )}
        </div>
      </div>
      <aside className="roster">
        <h3>
          LEADERBOARD <span className="muted">{aliveCount} left</span>
        </h3>
        <div className="plist">
          {sorted.map((pl, i) => (
            <div key={pl.id} className="rank-row">
              <span className="rank-n">{i + 1}</span>
              <PlayerCard p={pl} you={pl.id === view.you} badge={<ActBadge view={view} p={pl} />} />
            </div>
          ))}
        </div>
        <div className="log">
          {view.log.slice(-4).map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      </aside>
    </div>
  );
}

function ActBadge({ view, p }: { view: View; p: PublicPlayer }) {
  if (!p.alive) return null;
  const live = ['voting', 'nominate', 'trial', 'finalVoting'].includes(view.phase);
  if (!live) return null;
  if (view.phase === 'finalVoting' && !view.finalists.includes(p.id)) return null;
  return <span className={'acted ' + (p.hasActed ? 'yes' : '')}>{p.hasActed ? 'LOCKED' : '…'}</span>;
}

function SignalPanel({ view }: { view: View }) {
  const s = view.signal;
  return (
    <div className={'signal-panel' + (view.phase === 'signal' ? ' incoming' : '')}>
      <div className="signal-head">
        <span className="sig-code">{s?.code || 'AWAITING SIGNAL'}</span>
        {view.special !== 'NONE' && <span className="sig-special">{SPECIAL_TEXT[view.special]}</span>}
      </div>
      {s && s.wave.length > 0 && <Wave wave={s.wave} live={view.phase === 'signal' || view.phase === 'voting'} />}
      {s && <blockquote className="clue">“{s.clue}”</blockquote>}
    </div>
  );
}

function Briefing({ view, offset }: { view: View; offset: number }) {
  return (
    <div className="briefing">
      <h2>{view.daily ? 'DAILY CHALLENGE' : view.practice ? 'PRACTICE MATCH' : 'MATCH STARTING'}</h2>
      <p>
        {view.players.length} signals. 3 lives each. Each round is secretly <b className="c-cons">CONSENSUS</b> or <b className="c-frac">FRACTURE</b>.
      </p>
      <p className="muted">Majority wins in consensus. Minority wins in fracture. Last one standing is the last signal.</p>
      <BigCount deadline={view.deadline} offset={offset} urgentAt={0} />
    </div>
  );
}

function Nominate({ view, game, act, alive }: { view: View; game: Game; act: (f: () => Promise<any>) => void; alive: boolean }) {
  const targets = view.players.filter((x) => x.alive && x.id !== view.you);
  return (
    <div className="nominate">
      <h3>SACRIFICE: who faces the trial?</h3>
      <p className="muted">The player with the most nominations must escape. They pick an escape frequency in secret, and everyone else picks one to jam. If their frequency is the least jammed, they escape with +3. If not, they lose a life and the jammers on it get +2.</p>
      {alive ? (
        <div className="plist pick">
          {targets.map((t) => (
            <PlayerCard
              key={t.id}
              p={t}
              you={false}
              selected={view.myNominee === t.id}
              onClick={view.myNominee ? undefined : () => {
                sfx.click();
                act(() => game.nominate(t.id));
              }}
            />
          ))}
        </div>
      ) : (
        <div className="phase-msg">You are out. Watching the nomination.</div>
      )}
      {view.myNominee && <div className="locked-count">Nomination locked.</div>}
    </div>
  );
}

function Trial({ view, alive, onPick }: { view: View; alive: boolean; onPick: (f: 'ALPHA' | 'BETA' | 'GAMMA') => void }) {
  const nominee = view.players.find((x) => x.id === view.nominee);
  const amNominee = view.nominee === view.you;
  return (
    <div className="trial">
      <div className="trial-head">
        {nominee && <Avatar a={nominee.avatar} size={56} />}
        <h3>{amNominee ? 'YOU WERE NOMINATED' : `${nominee?.name ?? 'Someone'} is on trial`}</h3>
      </div>
      <p className="muted">{amNominee ? 'Pick the frequency you think the fewest people will jam. Escape for +3, or lose a life.' : 'Pick a frequency to jam. If the nominee is caught on yours, you get +2.'}</p>
      {alive ? (
        <div className="freqs">
          {(['ALPHA', 'BETA', 'GAMMA'] as const).map((f, i) => (
            <button key={f} className={'freq' + (view.myFreq === f ? ' picked' : '') + (view.myFreq && view.myFreq !== f ? ' faded' : '')} disabled={!!view.myFreq} onClick={() => onPick(f)}>
              {f}
              <small>{i + 1}</small>
            </button>
          ))}
        </div>
      ) : (
        <div className="phase-msg">You are out. Watching the trial.</div>
      )}
    </div>
  );
}

function Reveal({ view }: { view: View }) {
  const r = view.lastResult!;
  const mine = r.entries.find((e) => e.id === view.you);
  const name = (id: string) => view.players.find((x) => x.id === id)?.name ?? '?';
  if (r.kind === 'sacrifice') return <SacrificeReveal r={r} view={view} />;
  const rr = r as RoundResult;
  const stamp = rr.outcome === 'TIE' ? 'TIE' : rr.outcome === 'NOBODY' ? 'SILENCE' : rr.type;
  const total = Math.max(1, rr.trustCount + rr.defectCount);
  const cards = [...rr.entries].sort((a, b) => Number(b.eliminated) - Number(a.eliminated) || b.points - a.points || a.livesLost - b.livesLost);
  const top = Math.max(0, ...rr.entries.map((e) => e.points));
  // only crown a top signal when it stands out (not when everyone got the same)
  const best = rr.entries.filter((e) => e.points === top).length <= Math.max(2, Math.floor(rr.entries.length / 3)) ? top : 0;
  return (
    <div className="reveal">
      <div className="reveal-top">
        <div className={'stamp st-' + stamp}>
          <small>THE ROUND WAS</small>
          {stamp}
        </div>
        <div className="reveal-mid">
          <div className="split">
            <div className="split-t" style={{ flex: rr.trustCount || 0.001 }}>
              TRUST {rr.trustCount}
            </div>
            <div className="split-d" style={{ flex: rr.defectCount || 0.001 }}>
              DEFECT {rr.defectCount}
            </div>
          </div>
          <p className="reveal-line">
            {rr.outcome === 'TIE' && 'An exact split. Everyone who voted gets +1.'}
            {rr.outcome === 'NOBODY' && 'Nobody voted. Silence costs a life.'}
            {rr.outcome === 'MAJORITY' && rr.type === 'CONSENSUS' && `The crowd was right. ${rr.majority} gets +${rr.special === 'DOUBLE' ? 4 : 2}.`}
            {rr.outcome === 'MAJORITY' && rr.type === 'FRACTURE' && `The crowd was wrong. ${rr.majority} loses a life. The few get +${rr.special === 'DOUBLE' ? 6 : 3}.`} ({Math.round((rr.trustCount / total) * 100)}% trusted)
          </p>
        </div>
        {mine && <YourOutcome e={mine} />}
      </div>
      <div className="rcards">
        {cards.map((e) => {
          const pl = view.players.find((x) => x.id === e.id);
          if (!pl) return null;
          return (
            <div key={e.id} className={'rcard' + (e.eliminated ? ' elim' : e.livesLost ? ' hurt' : e.points > 0 ? ' up' : '') + (e.id === view.you ? ' you' : '')}>
              {best > 0 && e.points === best && !e.eliminated && <span className="top-tag">TOP SIGNAL</span>}
              <Bust a={pl.avatar} size={46} dim={e.eliminated} />
              <b className="rc-name">{e.id === view.you ? 'YOU' : pl.name}</b>
              <span className={'rc-vote ' + (e.choice === 'TRUST' ? 't' : e.choice === 'DEFECT' ? 'd' : 'n')}>{e.choice ?? 'NO VOTE'}</span>
              <span className="rc-delta">{e.eliminated ? 'OUT' : e.points ? `${e.points > 0 ? '+' : ''}${e.points}` : e.livesLost ? `−${e.livesLost} ♥` : '±0'}</span>
            </div>
          );
        })}
      </div>
      {rr.spared.length > 0 && <p className="muted small">Spared on score, so two can reach the final: {rr.spared.map(name).join(', ')}</p>}
      {rr.eliminated.length > 0 && <p className="elim-line">SIGNAL LOST: {rr.eliminated.map(name).join(', ')}</p>}
    </div>
  );
}

function SacrificeReveal({ r, view }: { r: SacrificeResult; view: View }) {
  const nominee = view.players.find((x) => x.id === r.nominee);
  const mine = r.entries.find((e) => e.id === view.you);
  const name = (id: string) => view.players.find((x) => x.id === id)?.name ?? '?';
  return (
    <div className="reveal">
      <div className={'stamp ' + (r.escaped ? 'st-ESCAPED' : 'st-CAUGHT')}>{r.escaped ? 'ESCAPED' : 'CAUGHT'}</div>
      <div className="jams">
        {(['ALPHA', 'BETA', 'GAMMA'] as const).map((f) => (
          <div key={f} className={'jam' + (r.escape === f ? ' esc' : '')}>
            <b>{f}</b>
            <span>{r.jams[f]} jamming</span>
            {r.escape === f && <em>{nominee?.name} hid here</em>}
          </div>
        ))}
      </div>
      <p className="reveal-line">{nominee ? (r.escaped ? `${nominee.name} slipped away: +3.` : r.escape ? `${nominee.name} was caught and loses a life.` : `${nominee.name} never picked and was caught.`) : ''}</p>
      {mine && <YourOutcome e={mine} />}
      {r.eliminated.length > 0 && <p className="elim-line">SIGNAL LOST: {r.eliminated.map(name).join(', ')}</p>}
    </div>
  );
}

function YourOutcome({ e }: { e: { points: number; livesLost: number; eliminated: boolean; choice: string | null } }) {
  const parts: string[] = [];
  if (e.points) parts.push(`${e.points > 0 ? '+' : ''}${e.points} point${Math.abs(e.points) === 1 ? '' : 's'}`);
  if (e.livesLost) parts.push(`−${e.livesLost} life`);
  return <div className={'you-out ' + (e.eliminated ? 'bad' : e.livesLost ? 'bad' : e.points > 0 ? 'good' : '')}>{e.eliminated ? 'YOU ARE OUT' : parts.length ? `YOU: ${parts.join(', ')}` : 'YOU: no change'}</div>;
}

function FinalStage({ view, onPick }: { view: View; onPick: (c: 'SHARE' | 'STEAL') => void }) {
  const [a, b] = view.finalists.map((id) => view.players.find((x) => x.id === id)!);
  const amIn = view.finalists.includes(view.you);
  const fr = view.finalResult;
  return (
    <div className="final">
      <h2 className="final-title">{fr && fr.suddenDeath && view.phase !== 'finalReveal' ? 'SUDDEN DEATH' : 'FINAL BETRAYAL'}</h2>
      <div className="duel">
        {[a, b].map(
          (pl) =>
            pl && (
              <div key={pl.id} className={'duelist' + (fr?.winner === pl.id && view.phase === 'finalReveal' ? ' won' : '')}>
                <Avatar a={pl.avatar} size={84} />
                <b>{pl.name}</b>
                <span>{pl.score} pts</span>
                {view.phase === 'finalReveal' && fr && <em className={'fchoice ' + fr.choices[pl.id]}>{fr.choices[pl.id]}</em>}
                {view.phase === 'finalVoting' && <em className="fchoice">{pl.hasActed ? 'LOCKED' : 'deciding…'}</em>}
              </div>
            ),
        )}
        <div className="vs">VS</div>
      </div>
      {view.phase === 'final' && <p className="final-rules">Both SHARE: +5 each, higher score wins. One STEALS: the stealer wins. Both STEAL: sudden death.</p>}
      {view.phase === 'finalVoting' && (
        <>
          {amIn ? (
            <div className="vote-area">
              <button className={'vote share' + (view.myFinal === 'SHARE' ? ' picked' : '') + (view.myFinal === 'STEAL' ? ' faded' : '')} disabled={!!view.myFinal} onClick={() => onPick('SHARE')}>
                SHARE
                <small>S</small>
              </button>
              <button className={'vote steal' + (view.myFinal === 'STEAL' ? ' picked' : '') + (view.myFinal === 'SHARE' ? ' faded' : '')} disabled={!!view.myFinal} onClick={() => onPick('STEAL')}>
                STEAL
                <small>X</small>
              </button>
            </div>
          ) : (
            <div className="phase-msg">The last two decide. Watch closely.</div>
          )}
          <p className="muted center">If time runs out, you share.</p>
        </>
      )}
      {view.phase === 'finalReveal' && fr && (
        <p className="reveal-line big">
          {fr.outcome === 'BOTH_SHARE' && 'Both shared. +5 each, and the higher score takes the win.'}
          {fr.outcome === 'STEAL' && `${view.players.find((x) => x.id === fr.winner)?.name} stole the last signal.`}
          {fr.outcome === 'BOTH_STEAL' && (fr.winner ? 'Both stole again. The higher score survives.' : 'Both stole. Sudden death: choose again.')}
        </p>
      )}
    </div>
  );
}

function Winner({ view, game, act, onLeave, onShare }: { view: View; game: Game; act: Act; onLeave: () => void; onShare: (t: string) => void }) {
  const s = view.summary!;
  const champ = view.players.find((x) => x.id === s.champion);
  const me = s.ranking.find((r) => r.id === view.you);
  const mePlayer = view.players.find((x) => x.id === view.you);
  const isHost = mePlayer?.isHost;
  const played = useRef(false);
  useEffect(() => {
    if (played.current) return;
    played.current = true;
    if (s.champion === view.you) sfx.victory();
  }, [s.champion, view.you]);
  const shareText = me
    ? `I placed #${me.place} of ${s.ranking.length} in THE LAST SIGNAL${view.daily ? ` (daily ${view.daily})` : ''} with ${me.score} point${me.score === 1 ? '' : 's'}${me.title ? ` and the title ${me.title}` : ''}. ${champ ? (champ.id === view.you ? 'I was the last signal.' : `${champ.name} was the last signal.`) : ''} Can you outlast me?`
    : `${champ?.name ?? 'Nobody'} was the last signal in THE LAST SIGNAL.`;
  const pct = me && me.roundsSurvived > 0 ? Math.round((me.correct / me.roundsSurvived) * 100) : 0;
  const rematch = () => act(() => (game.mode === 'practice' ? game.rematch().then((r) => (r.ok ? game.start() : r)) : game.rematch()));
  const sparks = useMemo(() => Array.from({ length: 22 }, (_, i) => ({ l: (i * 37) % 100, d: (i % 7) * 0.45, t: 3 + (i % 5) * 0.7, s: 2 + (i % 3) })), []);
  return (
    <div className="winner2">
      <div className="sparks" aria-hidden="true">
        {sparks.map((p, i) => (
          <i key={i} style={{ left: `${p.l}%`, animationDelay: `${p.d}s`, animationDuration: `${p.t}s`, width: p.s, height: p.s }} />
        ))}
      </div>
      <section className="win-centre">
        <span className="label">THE LAST SIGNAL</span>
        <svg className="crown-big" viewBox="0 0 120 80" aria-hidden="true">
          <defs>
            <linearGradient id="crown-g" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff3c4" />
              <stop offset="0.5" stopColor="#ffd36b" />
              <stop offset="1" stopColor="#c48a1c" />
            </linearGradient>
          </defs>
          <path d="M8 70 L14 20 L38 44 L60 6 L82 44 L106 20 L112 70 Z" fill="url(#crown-g)" stroke="#fff1b8" strokeWidth="2" strokeLinejoin="round" />
          <rect x="8" y="66" width="104" height="10" rx="3" fill="#c48a1c" />
          <circle cx="60" cy="40" r="6" fill="#36f1ff" />
          <circle cx="34" cy="54" r="4" fill="#ff3b5c" />
          <circle cx="86" cy="54" r="4" fill="#a55cff" />
        </svg>
        {champ ? (
          <svg className="champ-fig" viewBox="-60 -130 120 150" aria-hidden="true">
            <ellipse cx="0" cy="0" rx="52" ry="12" className="pedestal" />
            <ellipse cx="0" cy="0" rx="36" ry="8" className="pedestal-in" />
            <g className="champ-pose">
              <FigureBody look={lookFor(champ.avatar)} id={'champ' + champ.id} />
            </g>
          </svg>
        ) : null}
        <h1 className="champ-name">{champ ? champ.name : 'NO SURVIVORS'}</h1>
        {s.champion === view.you && <p className="you-won">That's you. You are the last signal.</p>}
        <p className="muted">
          {s.rounds} rounds{s.coopShare ? ' · both finalists shared' : ''}
          {view.daily ? ` · daily ${view.daily}` : ''}
        </p>
      </section>

      <section className="card win-stats">
        <span className="label">SURVIVAL STATS</span>
        {me ? (
          <>
            <div className="stat-big">
              <b>#{me.place}</b>
              <span>of {s.ranking.length}</span>
            </div>
            <div className="stat-grid">
              <div>
                <b>{me.score}</b>
                <span>total points</span>
              </div>
              <div>
                <b>{me.roundsSurvived}</b>
                <span>rounds survived</span>
              </div>
              <div>
                <b>{me.correct}</b>
                <span>right calls</span>
              </div>
              <div>
                <b>{pct}%</b>
                <span>accuracy</span>
              </div>
            </div>
            {me.title ? <span className="title-chip big">{me.title}</span> : <span className="muted small">No title this time.</span>}
          </>
        ) : (
          <span className="muted">You watched this one.</span>
        )}
      </section>

      <section className="card win-ranks">
        <span className="label">FINAL RANKINGS</span>
        <ol className="ranks">
          {s.ranking.map((r) => {
            const pl = view.players.find((x) => x.id === r.id);
            return (
              <li key={r.id} className={(r.id === view.you ? 'me ' : '') + (r.place === 1 ? 'first' : '')}>
                <span className="rk">{r.place}</span>
                {pl && <Bust a={pl.avatar} size={34} />}
                <span className="rn">
                  {r.name} {r.isBot && <span className="tag bot">BOT</span>}
                  {r.title && <span className="title-chip">{r.title}</span>}
                </span>
                <span className="rs">
                  <b>{r.score}</b>
                  <small>{r.roundsSurvived} rds</small>
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="win-actions">
        {isHost ? (
          <button className="btn start" onClick={rematch}>
            PLAY AGAIN
          </button>
        ) : (
          <span className="muted">The host can start a rematch with the same group.</span>
        )}
        <div className="share-block">
          <span className="label">SHARE RESULTS</span>
          <ShareRow text={shareText} url={gameUrl()} onCopy={onShare} />
        </div>
        <button className="btn ghost" onClick={onLeave}>
          HOME
        </button>
      </section>
    </div>
  );
}

function usePhaseSounds(view: View) {
  const prev = useRef<{ phase: string; round: number; lives: number; alive: boolean }>({ phase: '', round: 0, lives: 3, alive: true });
  const me = view.players.find((x) => x.id === view.you);
  useEffect(() => {
    const p = prev.current;
    if (view.phase !== p.phase || view.round !== p.round) {
      if (view.phase === 'signal' || view.phase === 'nominate') sfx.signal();
      if (view.phase === 'final') sfx.final();
      if (view.phase === 'reveal' && view.lastResult) {
        const mine = view.lastResult.entries.find((e) => e.id === view.you);
        if (mine) sfx.reveal(mine.rewarded);
      }
    }
    if (me) {
      if (me.lives < p.lives && me.alive) sfx.lifeLost();
      if (!me.alive && p.alive) sfx.eliminated();
      prev.current = { phase: view.phase, round: view.round, lives: me.lives, alive: me.alive };
    } else prev.current = { ...p, phase: view.phase, round: view.round };
  }, [view.phase, view.round, me?.lives, me?.alive]);
}

// Background music follows the match: calm in the lobby, more tension each round,
// a little more in special rounds and as players drop, most in the final, a warm resolve at the end.
function useMusicMood(view: View) {
  const alive = view.players.filter((p) => p.alive).length;
  const total = Math.max(1, view.players.length);
  let t = 0;
  let mood: 'play' | 'win' = 'play';
  if (view.phase === 'lobby') t = 0.05;
  else if (view.phase === 'ended') mood = 'win';
  else if (view.phase === 'final' || view.phase === 'finalVoting' || view.phase === 'finalReveal') t = 1;
  else {
    t = Math.min(0.85, 0.1 + (view.round / 12) * 0.6 + (1 - alive / total) * 0.2);
    if (view.special !== 'NONE') t = Math.min(0.9, t + 0.12);
  }
  useEffect(() => music.setTension(t, mood), [t, mood]);
  useEffect(() => () => music.setTension(0.05, 'play'), []);
}
