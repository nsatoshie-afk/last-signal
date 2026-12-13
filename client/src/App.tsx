import { useCallback, useEffect, useRef, useState } from 'react';
import type { View } from '../../shared/types.ts';
import { cleanRoomCode } from '../../shared/room.ts';
import { connectOnline, serverAvailable, startPractice, type ConnState, type Game } from './net.ts';
import { dailySeed, loadProfile, loadSession, saveProfile, saveSession, todayKey, type Profile } from './profile.ts';
import { setHost, setSound, unlockAudio, sfx } from './sound.ts';
import { music } from './music.ts';
import { ogInviteCode, ogInviteLink, ogSubmitScore, ogWatchHost } from './og.ts';
import { Home, HowToPlay, JoinRoom, Leaderboard, NameEntry, Stats } from './screens/Menus.tsx';
import { GameScreen } from './screens/Game.tsx';

type Screen = 'home' | 'name' | 'join' | 'how' | 'board' | 'stats' | 'game';
type After = 'practice' | 'daily' | 'create' | 'join' | 'home';

export function App() {
  const [profile, setProfile] = useState<Profile>(() => loadProfile());
  const [screen, setScreen] = useState<Screen>('home');
  const [after, setAfter] = useState<After>('practice');
  const [serverOk, setServerOk] = useState<boolean | null>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [conn, setConn] = useState<ConnState>('local');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const recorded = useRef<string>('');
  const gameRef = useRef<Game | null>(null);
  const hostPaused = useRef(false);
  gameRef.current = game;

  // OpenGame's page can pause the game (tab hidden, its overlay open) and mute it.
  // A practice match freezes; an online match carries on for the others, so only sound stops.
  useEffect(() => {
    ogWatchHost(
      (paused) => {
        hostPaused.current = paused;
        setHost({ paused });
        gameRef.current?.pause?.(paused);
      },
      (muted) => setHost({ muted }),
    );
  }, []);

  const update = useCallback((f: (p: Profile) => Profile) => {
    setProfile((p) => {
      const n = f(p);
      saveProfile(n);
      return n;
    });
  }, []);

  useEffect(() => {
    setSound(profile.sound);
    music.enable(profile.sound);
  }, [profile.sound]);

  // first load: invite links, server check, and picking up a match after a refresh
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    let invited = cleanRoomCode(params.get('room'));
    if (invited) setJoinCode(invited);
    Promise.all([serverAvailable(), ogInviteCode()]).then(async ([ok, ogCode]) => {
      // OpenGame invite links carry the room as ?join=CODE
      if (!invited && cleanRoomCode(ogCode)) {
        invited = cleanRoomCode(ogCode);
        setJoinCode(invited!);
      }
      setServerOk(ok);
      if (!ok) return;
      const s = loadSession();
      if (s) {
        try {
          setBusy('Rejoining your match…');
          const g = await connectOnline({ kind: 'resume', code: s.code, token: s.token, profileId: profile.id, avatarSeed: profile.avatarSeed });
          attach(g);
          return;
        } catch {
          saveSession(null);
        } finally {
          setBusy(null);
        }
      }
      if (invited) {
        setAfter('join');
        setScreen(profile.name ? 'join' : 'name');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function attach(g: Game) {
    if (hostPaused.current) g.pause?.(true);
    setGame(g);
    g.subscribe(setView);
    g.onState((s) => setConn(s));
    setScreen('game');
    setError(null);
  }

  function leave() {
    game?.leave();
    setGame(null);
    setView(null);
    setScreen('home');
    if (location.search) history.replaceState(null, '', location.pathname);
  }

  async function go(what: After, prof = profile, code?: string) {
    unlockAudio();
    music.kick();
    setError(null);
    if (!prof.name) {
      setAfter(what);
      setScreen('name');
      return;
    }
    if (what === 'practice' || what === 'daily') {
      const daily = what === 'daily' ? todayKey() : null;
      const g = startPractice({ name: prof.name, avatarSeed: prof.avatarSeed, bots: daily ? 9 : 7, seed: daily ? dailySeed(daily) : undefined, daily });
      attach(g); // opens the lobby with the bots, so you see the room before the match
      return;
    }
    if (what === 'join' && !code) {
      setScreen('join');
      return;
    }
    try {
      setBusy(what === 'create' ? 'Opening a room…' : 'Joining…');
      const g = await connectOnline({ kind: what === 'create' ? 'create' : 'join', name: prof.name, code, profileId: prof.id, avatarSeed: prof.avatarSeed });
      attach(g);
    } catch (e: any) {
      setError(e?.message || 'Could not connect.');
      if (what === 'join') setScreen('join');
    } finally {
      setBusy(null);
    }
  }

  // save stats once per finished match
  useEffect(() => {
    if (!view || view.phase !== 'ended' || !view.summary || !game) return;
    const key = `${view.roomCode}:${view.summary.rounds}:${view.summary.champion}:${view.summary.ranking.map((r) => r.score).join(',')}`;
    if (recorded.current === key) return;
    recorded.current = key;
    const me = view.summary.ranking.find((r) => r.id === view.you);
    if (!me) return;
    void ogSubmitScore(me.score, { mode: view.daily ? 'daily' : game.mode, label: view.summary.champion === view.you ? 'champion' : 'played' });
    const won = view.summary.champion === view.you;
    const fr = view.finalResult;
    update((p) => {
      const s = { ...p.stats, titles: { ...p.stats.titles }, daily: { ...p.stats.daily }, achievements: [...p.stats.achievements] };
      const give = (a: string) => !s.achievements.includes(a) && s.achievements.push(a);
      if (game.mode === 'practice') {
        s.practiceMatches++;
        if (won) s.practiceWins++;
      } else {
        s.onlineMatches++;
        if (won) s.onlineWins++;
        give('online');
      }
      s.bestScore = Math.max(s.bestScore, me.score);
      s.roundsSurvived += me.roundsSurvived;
      if (me.title) s.titles[me.title] = (s.titles[me.title] || 0) + 1;
      give('first_signal');
      if (won) give('champion');
      if (won && fr && fr.outcome === 'STEAL' && fr.winner === view.you) give('thief');
      if (fr && fr.choices[view.you] === 'SHARE') give('saint');
      if (me.roundsSurvived >= 10) give('survivor10');
      if (view.daily) {
        give('daily');
        s.daily[view.daily] = Math.max(s.daily[view.daily] ?? 0, me.score);
        const y = todayKey(new Date(Date.now() - 86400000));
        if (s.dailyStreak.last !== view.daily) s.dailyStreak = { last: view.daily, count: s.dailyStreak.last === y ? s.dailyStreak.count + 1 : 1 };
        if (s.dailyStreak.count >= 3) give('streak3');
      }
      return { ...p, stats: s };
    });
  }, [view, game, update]);

  async function share(text: string) {
    try {
      if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        flash('Copied to clipboard');
      }
    } catch {
      flash('Could not copy. Select the text and copy it yourself: ' + text);
    }
  }
  function flash(t: string) {
    setToast(t);
    setTimeout(() => setToast(null), 2600);
  }

  const inviteUrl = view && game?.mode === 'online' ? ogInviteLink(view.roomCode) ?? `${location.origin}${location.pathname}?room=${view.roomCode}` : null;

  return (
    <div className="app" onPointerDown={() => (unlockAudio(), music.kick())}>
      <div className="bg-grid" aria-hidden="true" />
      {screen === 'home' && (
        <Home
          profile={profile}
          serverOk={serverOk}
          busy={busy}
          error={error}
          onPlay={() => go('practice')}
          onDaily={() => go('daily')}
          onCreate={() => go('create')}
          onJoin={() => go('join')}
          onHow={() => setScreen('how')}
          onBoard={() => setScreen('board')}
          onStats={() => setScreen('stats')}
          onRename={() => {
            setAfter('home');
            setScreen('name');
          }}
        />
      )}
      {screen === 'name' && (
        <NameEntry
          profile={profile}
          purpose={after === 'home' ? 'SAVE' : after === 'create' ? 'CREATE ROOM' : after === 'join' ? 'NEXT' : 'PLAY'}
          onBack={() => setScreen('home')}
          onDone={(name, seed) => {
            const p = { ...profile, name, avatarSeed: seed };
            update(() => p);
            sfx.click();
            if (after === 'home') setScreen('home');
            else go(after, p, after === 'join' && joinCode ? undefined : undefined);
          }}
        />
      )}
      {screen === 'join' && (
        <JoinRoom
          initial={joinCode}
          busy={!!busy}
          error={error}
          onBack={() => {
            setError(null);
            setScreen('home');
          }}
          onJoin={(code) => go('join', profile, code)}
        />
      )}
      {screen === 'how' && <HowToPlay onBack={() => setScreen('home')} />}
      {screen === 'board' && <Leaderboard serverOk={serverOk} onBack={() => setScreen('home')} />}
      {screen === 'stats' && <Stats profile={profile} onBack={() => setScreen('home')} />}
      {screen === 'game' && game && view && (
        <GameScreen game={game} view={view} conn={conn} sound={profile.sound} onSound={() => update((p) => ({ ...p, sound: !p.sound }))} onLeave={leave} onShare={share} inviteUrl={inviteUrl} />
      )}
      {screen === 'game' && game?.mode === 'online' && conn === 'offline' && (
        <div className="modal">
          <div className="panel narrow">
            <h2>Connection lost</h2>
            <p className="muted">This match is no longer reachable. It may have ended, or you opened it in another tab.</p>
            <div className="actions">
              <button className="btn primary" onClick={leave}>
                HOME
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
