import { useEffect, useMemo, useRef, useState } from 'react';
import type { View, PublicPlayer, RoundResult, SacrificeResult } from '../../../shared/types.ts';
import { DEFAULT_TIMINGS } from '../../../shared/room.ts';
import { Avatar, PlayerCard, TimerBar, Wave, useCountdown, Logo } from '../ui/bits.tsx';
import type { ConnState, Game } from '../net.ts';
import { sfx } from '../sound.ts';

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

export function GameScreen(p: { game: Game; view: View; conn: ConnState; sound: boolean; onSound: () => void; onLeave: () => void; onShare: (text: string) => void; inviteUrl: string | null }) {
  const { view, game } = p;
  const [err, setErr] = useState<string | null>(null);
  const act = async (f: () => Promise<{ ok: boolean; error?: string }>) => {
    const r = await f();
    setErr(r.ok ? null : r.error || 'That did not work.');
    if (!r.ok) setTimeout(() => setErr(null), 3500);
  };
  return (
    <div className="game">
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
        {view.phase !== 'lobby' && view.phase !== 'ended' && <span className="round">ROUND {view.round || 1}</span>}
        {view.special !== 'NONE' && ['signal', 'voting', 'nominate', 'trial', 'reveal'].includes(view.phase) && <span className={'special s-' + view.special}>{SPECIAL_LABEL[view.special]}</span>}
        {view.daily && <span className="special s-daily">DAILY {view.daily}</span>}
        {!practice && <span className="roomcode">ROOM {view.roomCode}</span>}
      </div>
      <div className="topbar-right">
        <span className={'conn c-' + conn}>
          <i />
          {label}
        </span>
        <button className="icon-btn" onClick={onSound} aria-label={sound ? 'Mute sound' : 'Turn sound on'} title={sound ? 'Sound on' : 'Sound off'}>
          {sound ? '🔊' : '🔇'}
        </button>
        <button className="icon-btn" onClick={onLeave} title="Leave">
          ✕
        </button>
      </div>
    </header>
  );
}

function Lobby({ view, game, act, inviteUrl, onShare }: { view: View; game: Game; act: (f: () => Promise<any>) => void; inviteUrl: string | null; onShare: (t: string) => void }) {
  const me = view.players.find((x) => x.id === view.you)!;
  const isHost = me?.isHost;
  const present = view.players.filter((x) => x.connected || x.isBot).length;
  const need = Math.max(0, view.minPlayers - present);
  return (
    <div className="lobby">
      <div className="panel lobby-code">
        <span className="muted">ROOM CODE</span>
        <div className="bigcode">{view.roomCode}</div>
        {inviteUrl && (
          <button className="btn small" onClick={() => onShare(`Join my room in THE LAST SIGNAL: ${inviteUrl}`)}>
            COPY INVITE LINK
          </button>
        )}
        <p className="muted">
          {present}/{view.maxPlayers} players · {need > 0 ? `waiting for ${need} more (4 needed)` : 'ready to start'}
        </p>
      </div>
      <div className="panel">
        <h3>Players</h3>
        <div className="plist">
          {view.players.map((pl) => (
            <PlayerCard key={pl.id} p={pl} you={pl.id === view.you} badge={<span className={'ready ' + (pl.ready ? 'yes' : '')}>{pl.ready ? 'READY' : 'NOT READY'}</span>} />
          ))}
        </div>
        <div className="actions">
          <button className={'btn ' + (me?.ready ? '' : 'primary')} onClick={() => act(() => game.ready(!me?.ready))}>
            {me?.ready ? 'NOT READY' : "I'M READY"}
          </button>
          {isHost ? (
            <button className="btn primary" disabled={need > 0} onClick={() => act(() => game.start())}>
              START MATCH
            </button>
          ) : (
            <span className="muted">The host starts the match.</span>
          )}
        </div>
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

function Arena({ view, game, act }: { view: View; game: Game; act: (f: () => Promise<any>) => void }) {
  const me = view.players.find((x) => x.id === view.you);
  const alive = !!me?.alive;
  const left = useCountdown(view.deadline, game.clockOffset);
  const total = (PHASE_TOTAL[view.phase] || 10000) / (view.speed || 1);
  usePhaseSounds(view, left);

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

  return (
    <div className="arena">
      <section className="stage">
        {isFinal ? (
          <FinalStage view={view} left={left} total={total} onPick={final} />
        ) : (
          <>
            <SignalPanel view={view} />
            {view.phase !== 'reveal' && view.phase !== 'briefing' && <TimerBar msLeft={left} total={total} />}
            {view.phase === 'briefing' && <Briefing view={view} left={left} />}
            {view.phase === 'signal' && <div className="phase-msg flicker">INCOMING SIGNAL… read it before the vote opens</div>}
            {view.phase === 'voting' &&
              (alive ? (
                <div className="vote-area">
                  <button className={'vote trust' + (view.myChoice === 'TRUST' ? ' picked' : '') + (view.myChoice === 'DEFECT' ? ' faded' : '')} disabled={!!view.myChoice} onClick={() => vote('TRUST')}>
                    TRUST
                    <small>T</small>
                  </button>
                  <button className={'vote defect' + (view.myChoice === 'DEFECT' ? ' picked' : '') + (view.myChoice === 'TRUST' ? ' faded' : '')} disabled={!!view.myChoice} onClick={() => vote('DEFECT')}>
                    DEFECT
                    <small>D</small>
                  </button>
                </div>
              ) : (
                <div className="phase-msg">You are out. Watching the others vote.</div>
              ))}
            {view.phase === 'voting' && (
              <div className="locked-count">
                {view.myChoice ? `Locked in: ${view.myChoice}. ` : ''}
                {acted}/{aliveCount} locked in
              </div>
            )}
            {view.phase === 'nominate' && <Nominate view={view} game={game} act={act} alive={alive} />}
            {view.phase === 'trial' && <Trial view={view} alive={alive} onPick={freq} />}
            {view.phase === 'reveal' && view.lastResult && <Reveal view={view} />}
          </>
        )}
        {game.mode === 'practice' && !alive && view.phase !== 'ended' && view.phase !== 'lobby' && (
          <div className="ff-bar">
            <span>You are out. {view.speed > 1 ? 'Watching at ×3 speed.' : 'Want to see how it ends sooner?'}</span>
            <button className="btn small" onClick={() => act(() => game.speed(view.speed > 1 ? 1 : 3))}>
              {view.speed > 1 ? 'NORMAL SPEED' : 'FAST FORWARD ×3'}
            </button>
          </div>
        )}
      </section>
      <aside className="roster">
        <h3>
          SIGNALS <span className="muted">{aliveCount} left</span>
        </h3>
        <div className="plist">
          {sorted.map((pl) => (
            <PlayerCard key={pl.id} p={pl} you={pl.id === view.you} badge={<ActBadge view={view} p={pl} />} />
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

function Briefing({ view, left }: { view: View; left: number }) {
  return (
    <div className="briefing">
      <h2>{view.practice ? 'PRACTICE MATCH' : 'MATCH STARTING'}</h2>
      <p>
        {view.players.length} signals. 3 lives each. Each round is secretly <b className="c-cons">CONSENSUS</b> or <b className="c-frac">FRACTURE</b>.
      </p>
      <p className="muted">Majority wins in consensus. Minority wins in fracture. Last one standing is the last signal.</p>
      <div className="count">{Math.ceil(left / 1000)}</div>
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
  return (
    <div className="reveal">
      <div className={'stamp st-' + stamp}>{stamp}</div>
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
        {rr.outcome === 'MAJORITY' && rr.type === 'FRACTURE' && `The crowd was wrong. ${rr.majority} loses a life. The few get +${rr.special === 'DOUBLE' ? 6 : 3}.`}
        {' '}
        ({Math.round((rr.trustCount / total) * 100)}% trusted)
      </p>
      {mine && <YourOutcome e={mine} />}
      {rr.spared.length > 0 && <p className="muted">Spared on score, so two can reach the final: {rr.spared.map(name).join(', ')}</p>}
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
  if (e.points) parts.push(`${e.points > 0 ? '+' : ''}${e.points} points`);
  if (e.livesLost) parts.push(`−${e.livesLost} life`);
  return <div className={'you-out ' + (e.eliminated ? 'bad' : e.livesLost ? 'bad' : e.points > 0 ? 'good' : '')}>{e.eliminated ? 'YOU ARE OUT' : parts.length ? `YOU: ${parts.join(', ')}` : 'YOU: no change'}</div>;
}

function FinalStage({ view, left, total, onPick }: { view: View; left: number; total: number; onPick: (c: 'SHARE' | 'STEAL') => void }) {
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
          <TimerBar msLeft={left} total={total} urgentAt={5000} />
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

function Winner({ view, game, act, onLeave, onShare }: { view: View; game: Game; act: (f: () => Promise<any>) => void; onLeave: () => void; onShare: (t: string) => void }) {
  const s = view.summary!;
  const champ = view.players.find((x) => x.id === s.champion);
  const me = s.ranking.find((r) => r.id === view.you);
  const isHost = view.players.find((x) => x.id === view.you)?.isHost;
  const played = useRef(false);
  useEffect(() => {
    if (played.current) return;
    played.current = true;
    if (s.champion === view.you) sfx.victory();
  }, [s.champion, view.you]);
  const shareText = me
    ? `I placed #${me.place} of ${s.ranking.length} in THE LAST SIGNAL${view.daily ? ` (daily ${view.daily})` : ''} with ${me.score} points${me.title ? ` and the title ${me.title}` : ''}. ${champ ? `${champ.name} was the last signal.` : ''}`
    : `${champ?.name ?? 'Nobody'} was the last signal in THE LAST SIGNAL.`;
  return (
    <div className="winner">
      <div className="champ">
        <span className="muted">THE LAST SIGNAL</span>
        {champ && <Avatar a={champ.avatar} size={110} />}
        <h1>{champ ? champ.name : 'NO SURVIVORS'}</h1>
        {s.champion === view.you && <p className="you-won">That's you.</p>}
        <p className="muted">
          {s.rounds} rounds{s.coopShare ? ' · both finalists shared' : ''}
        </p>
      </div>
      <div className="panel">
        <table className="board">
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th>Score</th>
              <th>Rounds</th>
              <th>Right calls</th>
              <th>Title</th>
            </tr>
          </thead>
          <tbody>
            {s.ranking.map((r) => (
              <tr key={r.id} className={r.id === view.you ? 'me' : ''}>
                <td>{r.place}</td>
                <td>
                  {r.name} {r.isBot && <span className="tag bot">BOT</span>}
                </td>
                <td>{r.score}</td>
                <td>{r.roundsSurvived}</td>
                <td>{r.correct}</td>
                <td>{r.title ? <span className="title-chip">{r.title}</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions center">
        <button className="btn" onClick={() => onShare(shareText)}>
          SHARE RESULT
        </button>
        {isHost && (
          <button className="btn primary" onClick={() => act(() => (game.mode === 'practice' ? game.rematch().then((r) => (r.ok ? game.start() : r)) : game.rematch()))}>
            REMATCH
          </button>
        )}
        {!isHost && <span className="muted">The host can start a rematch.</span>}
        <button className="btn ghost" onClick={onLeave}>
          HOME
        </button>
      </div>
    </div>
  );
}

function usePhaseSounds(view: View, left: number) {
  const prev = useRef<{ phase: string; round: number; lives: number; alive: boolean }>({ phase: '', round: 0, lives: 3, alive: true });
  const lastTick = useRef(-1);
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
  useEffect(() => {
    if (view.phase !== 'voting' && view.phase !== 'finalVoting') return;
    const s = Math.ceil(left / 1000);
    if (s !== lastTick.current && s <= 3 && s > 0) {
      lastTick.current = s;
      sfx.tickUrgent();
    } else if (s !== lastTick.current) lastTick.current = s;
  }, [left, view.phase]);
}
