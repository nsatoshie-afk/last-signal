import { useEffect, useState } from 'react';
import { ogTopScores, type BoardRow } from '../og.ts';
import { Avatar, Logo } from '../ui/bits.tsx';
import { IdleArena } from '../ui/ArenaScene.tsx';
import { makeAvatar, cleanName, cleanRoomCode } from '../../../shared/room.ts';
import { fetchLeaderboard } from '../net.ts';
import { ACHIEVEMENTS, todayKey, type Profile } from '../profile.ts';

export function Home(p: {
  profile: Profile;
  serverOk: boolean | null;
  busy: string | null;
  error: string | null;
  onPlay: () => void;
  onDaily: () => void;
  onCreate: () => void;
  onJoin: () => void;
  onHow: () => void;
  onBoard: () => void;
  onStats: () => void;
  onRename: () => void;
}) {
  const online = p.serverOk === true;
  const today = p.profile.stats.daily[todayKey()];
  return (
    <div className="home">
      <div className="home-hero">
        <Logo size={1.6} />
        <p className="tagline">READ THE CROWD. TRUST YOUR INSTINCT. SURVIVE THE SIGNAL.</p>
      </div>
      <div className="hero-scene" aria-hidden="true">
        <IdleArena />
      </div>
      {p.profile.name && (
        <button className="whoami" onClick={p.onRename} title="Change name or avatar">
          <Avatar a={makeAvatar(p.profile.avatarSeed)} size={28} />
          <span>{p.profile.name}</span>
          <small>edit</small>
        </button>
      )}
      <div className="menu">
        <button className="btn primary big" onClick={p.onPlay} disabled={!!p.busy}>
          PLAY NOW
          <small>Practice match against 7 bots</small>
        </button>
        <button className="btn big" onClick={p.onDaily} disabled={!!p.busy}>
          DAILY CHALLENGE
          <small>{today != null ? `Today's best: ${today} points` : 'Same signal for everyone today'}</small>
        </button>
        <div className="menu-row">
          <button className="btn" onClick={p.onCreate} disabled={!online || !!p.busy} title={online ? '' : 'Online rooms need the game server'}>
            CREATE ROOM
          </button>
          <button className="btn" onClick={p.onJoin} disabled={!online || !!p.busy}>
            JOIN ROOM
          </button>
        </div>
        <div className="menu-row">
          <button className="btn ghost" onClick={p.onHow}>
            HOW TO PLAY
          </button>
          <button className="btn ghost" onClick={p.onBoard}>
            LEADERBOARD
          </button>
          <button className="btn ghost" onClick={p.onStats}>
            MY STATS
          </button>
        </div>
      </div>
      <div className="server-note">
        {p.serverOk === null && <span className="dot wait" />}
        {p.serverOk === true && (
          <>
            <span className="dot ok" /> Online rooms are open: 4 to 20 real players.
          </>
        )}
        {p.serverOk === false && (
          <>
            <span className="dot off" /> Online rooms are offline here. Practice and the daily challenge work fully.
          </>
        )}
      </div>
      {p.busy && <div className="note">{p.busy}</div>}
      {p.error && <div className="note error">{p.error}</div>}
    </div>
  );
}

export function NameEntry({ profile, purpose, onDone, onBack }: { profile: Profile; purpose: string; onDone: (name: string, seed: number) => void; onBack: () => void }) {
  // A ready-made call sign, so a first-time player can press PLAY straight away.
  const [name, setName] = useState(() => profile.name || `Listener ${100 + Math.floor(Math.random() * 900)}`);
  const [seed, setSeed] = useState(profile.avatarSeed);
  const valid = cleanName(name);
  return (
    <div className="panel narrow">
      <h2>Who is listening?</h2>
      <p className="muted">No account. Your name and look stay in this browser.</p>
      <div className="name-row">
        <button className="avatar-btn" onClick={() => setSeed((Math.random() * 2 ** 32) >>> 0)} title="New look">
          <Avatar a={makeAvatar(seed)} size={64} />
          <small>shuffle</small>
        </button>
        <input
          autoFocus
          maxLength={16}
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && valid && onDone(valid, seed)}
          aria-label="Your name"
        />
      </div>
      {!valid && name.length > 0 && <p className="hint">2 to 16 letters, numbers, spaces, dots or dashes.</p>}
      <div className="actions">
        <button className="btn ghost" onClick={onBack}>
          BACK
        </button>
        <button className="btn primary" disabled={!valid} onClick={() => valid && onDone(valid, seed)}>
          {purpose}
        </button>
      </div>
    </div>
  );
}

export function JoinRoom({ initial, busy, error, onJoin, onBack }: { initial: string; busy: boolean; error: string | null; onJoin: (code: string) => void; onBack: () => void }) {
  const [code, setCode] = useState(initial);
  const valid = cleanRoomCode(code);
  return (
    <div className="panel narrow">
      <h2>Join a room</h2>
      <p className="muted">Ask the host for the 5-letter room code.</p>
      <input
        className="code-input"
        autoFocus
        maxLength={5}
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        onKeyDown={(e) => e.key === 'Enter' && valid && onJoin(valid)}
        placeholder="ABCDE"
        aria-label="Room code"
      />
      {error && <p className="note error">{error}</p>}
      <div className="actions">
        <button className="btn ghost" onClick={onBack}>
          BACK
        </button>
        <button className="btn primary" disabled={!valid || busy} onClick={() => valid && onJoin(valid)}>
          {busy ? 'JOINING…' : 'JOIN'}
        </button>
      </div>
    </div>
  );
}

export function HowToPlay({ onBack }: { onBack: () => void }) {
  return (
    <div className="panel how">
      <h2>How to play</h2>
      <ol className="rules">
        <li>
          Everyone starts with <b>3 lives</b>. Each round a <b>signal</b> and a <b>clue</b> appear. You have <b>10 seconds</b> to vote <b className="c-trust">TRUST</b> or <b className="c-defect">DEFECT</b>. Votes stay secret until everyone is locked in.
        </li>
        <li>
          Each round is secretly one of two kinds. You only learn which after the vote.
          <div className="rule-grid">
            <div className="rule c-cons">
              <b>CONSENSUS</b>
              <span>The majority gets +2. The minority gets nothing.</span>
            </div>
            <div className="rule c-frac">
              <b>FRACTURE</b>
              <span>The majority loses 1 point and 1 life. The minority gets +3.</span>
            </div>
            <div className="rule">
              <b>TIE</b>
              <span>An exact split: everyone gets +1 and nobody loses a life.</span>
            </div>
          </div>
        </li>
        <li>
          <b>Not voting costs a life.</b> At 0 lives you are out, and you can keep watching.
        </li>
        <li>
          <b>Read the signal.</b> Most clues tell the truth, some lie, some say nothing. A smooth wave usually means consensus, a jagged one usually means fracture. Everyone's past votes are shown as dots, so you can guess where the crowd will go.
        </li>
        <li>
          <b>Special rounds:</b> <b>SILENT</b> hides everyone's history. <b>DOUBLE SIGNAL</b> doubles the points. <b>SACRIFICE</b>: everyone nominates one player. That player secretly picks an escape frequency while everyone else picks one to jam. If the escape frequency is the least jammed, they escape with +3. If not, they lose a life and the jammers on it get +2.
        </li>
        <li>
          <b>Final betrayal:</b> when two remain, each secretly picks <b>SHARE</b> or <b>STEAL</b>. Both share: +5 each and the higher score wins. One steals: the stealer wins. Both steal: sudden death, choose again. If you run out of time, you share.
        </li>
      </ol>
      <p className="muted">Keys: T = trust, D = defect, S = share, X = steal, 1 2 3 = frequencies.</p>
      <p className="muted">Practice and the daily challenge use bots, always marked BOT. Online rooms are real people only.</p>
      <div className="actions">
        <button className="btn primary" onClick={onBack}>
          GOT IT
        </button>
      </div>
    </div>
  );
}

export function Leaderboard({ serverOk, onBack }: { serverOk: boolean | null; onBack: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchLeaderboard>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [og, setOg] = useState<BoardRow[] | null>(null);
  useEffect(() => {
    void ogTopScores().then(setOg);
  }, []);
  useEffect(() => {
    if (serverOk === false) return setErr('The online-room leaderboard lives on the game server, which is not reachable from this page.');
    fetchLeaderboard()
      .then(setData)
      .catch(() => setErr('The leaderboard could not be loaded right now.'));
  }, [serverOk]);
  return (
    <div className="panel">
      {og && (
        <>
          <h2>Best scores on OpenGame</h2>
          <p className="muted">Your best score from any match, practice and daily challenge included.</p>
          {og.length === 0 ? (
            <p className="note">No scores yet. Finish a match to post the first one.</p>
          ) : (
            <table className="board">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th>Best</th>
                </tr>
              </thead>
              <tbody>
                {og.map((r) => (
                  <tr key={r.rank}>
                    <td>{r.rank}</td>
                    <td>{r.name}</td>
                    <td>{r.score}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      <h2>Global leaderboard</h2>
      <p className="muted">Online matches with at least 4 real players count. Bots never count.</p>
      {err && <p className="note">{err}</p>}
      {data && data.rows.length === 0 && <p className="note">No online matches yet. Be the first signal.</p>}
      {data && data.rows.length > 0 && (
        <table className="board">
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th>Wins</th>
              <th>Matches</th>
              <th>Best</th>
              <th>Title</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.rank}>
                <td>{r.rank}</td>
                <td>{r.name}</td>
                <td>{r.wins}</td>
                <td>{r.matches}</td>
                <td>{r.bestScore}</td>
                <td>{r.topTitle || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="actions">
        <button className="btn ghost" onClick={onBack}>
          BACK
        </button>
      </div>
    </div>
  );
}

export function Stats({ profile, onBack }: { profile: Profile; onBack: () => void }) {
  const s = profile.stats;
  const titles = Object.entries(s.titles).sort((a, b) => b[1] - a[1]);
  return (
    <div className="panel">
      <h2>My stats</h2>
      <div className="stat-grid">
        <div>
          <b>{s.practiceMatches}</b>
          <span>practice matches</span>
        </div>
        <div>
          <b>{s.practiceWins}</b>
          <span>practice wins</span>
        </div>
        <div>
          <b>{s.onlineMatches}</b>
          <span>online matches</span>
        </div>
        <div>
          <b>{s.onlineWins}</b>
          <span>online wins</span>
        </div>
        <div>
          <b>{s.bestScore}</b>
          <span>best score</span>
        </div>
        <div>
          <b>{s.dailyStreak.count}</b>
          <span>daily streak</span>
        </div>
      </div>
      {titles.length > 0 && (
        <>
          <h3>Titles earned</h3>
          <div className="chips">
            {titles.map(([t, n]) => (
              <span key={t} className="chip">
                {t} ×{n}
              </span>
            ))}
          </div>
        </>
      )}
      <h3>Achievements</h3>
      <div className="ach-grid">
        {Object.entries(ACHIEVEMENTS).map(([k, a]) => (
          <div key={k} className={'ach' + (s.achievements.includes(k) ? ' got' : '')}>
            <b>{a.name}</b>
            <span>{a.text}</span>
          </div>
        ))}
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={onBack}>
          BACK
        </button>
      </div>
    </div>
  );
}
