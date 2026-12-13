// Built with `vite build --ssr` so the real React screens can be rendered to HTML in Node.
import { renderToString } from 'react-dom/server';
import { GameScreen } from '../../client/src/screens/Game.tsx';
import { Home, HowToPlay, JoinRoom, Leaderboard, NameEntry, Stats } from '../../client/src/screens/Menus.tsx';
import type { View } from '../../shared/types.ts';
import type { Game } from '../../client/src/net.ts';

const fakeGame = (mode: 'practice' | 'online'): Game => {
  const no = () => Promise.resolve({ ok: true });
  return { mode, state: mode === 'practice' ? 'local' : 'online', clockOffset: 0, subscribe: () => () => {}, onState: () => () => {}, vote: no, nominate: no, freq: no, final: no, ready: no, start: no, rematch: no, speed: no, leave: () => {} };
};

export function renderGame(view: View, mode: 'practice' | 'online') {
  return renderToString(<GameScreen game={fakeGame(mode)} view={view} conn={mode === 'practice' ? 'local' : 'online'} sound={true} onSound={() => {}} onLeave={() => {}} onShare={() => {}} inviteUrl={mode === 'online' ? 'https://example.test/?room=ABCDE' : null} />);
}

export function renderMenus(profile: any) {
  const f = () => {};
  return [
    renderToString(<Home profile={profile} serverOk={false} busy={null} error={null} onPlay={f} onDaily={f} onCreate={f} onJoin={f} onHow={f} onBoard={f} onStats={f} onRename={f} />),
    renderToString(<Home profile={profile} serverOk={true} busy={'Joining…'} error={'oops'} onPlay={f} onDaily={f} onCreate={f} onJoin={f} onHow={f} onBoard={f} onStats={f} onRename={f} />),
    renderToString(<NameEntry profile={profile} purpose="PLAY" onDone={f} onBack={f} />),
    renderToString(<JoinRoom initial="ABCDE" busy={false} error={null} onJoin={f} onBack={f} />),
    renderToString(<HowToPlay onBack={f} />),
    renderToString(<Leaderboard serverOk={false} onBack={f} />),
    renderToString(<Stats profile={profile} onBack={f} />),
  ];
}
