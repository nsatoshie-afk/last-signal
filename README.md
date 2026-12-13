# THE LAST SIGNAL

**READ THE CROWD. TRUST YOUR INSTINCT. SURVIVE THE SIGNAL.**

A multiplayer psychological strategy game for 4 to 16 players in the browser. Every round a signal and a clue appear, and everyone secretly votes **TRUST** or **DEFECT**. The round is secretly **CONSENSUS** (the majority wins) or **FRACTURE** (the minority wins). You only find out after the vote. Three lives each. The last two face the **Final Betrayal**: share the win, or steal it.

No accounts, no install, no payments. Matches last about 3 to 8 minutes.

## Ways to play

- **Play now**: a practice match against bots that runs entirely in your browser. Bots are always marked BOT, and they only ever appear in practice.
- **Daily challenge**: a practice match with the same seeded setup for everyone that day. Your best score is kept in your browser.
- **Online rooms**: create a room, share the 5-letter code or the invite link, and play with 4 to 16 real people. These need the game server below.

## Rules

| Round | Majority | Minority |
|---|---|---|
| CONSENSUS | +2 points | nothing |
| FRACTURE | −1 point, −1 life | +3 points |
| TIE (exact split) | +1 each, no life lost | +1 each |

- Not voting costs a life. At 0 lives you are out and can keep watching.
- If a round would leave fewer than two players standing, the best scorers among the fallen hang on with 1 life, so there is always a final.
- **SILENT** rounds hide everyone's vote history. **DOUBLE SIGNAL** doubles the points. From round 12 every round is double.
- **SACRIFICE** (4+ players): everyone nominates someone. The nominee secretly picks an escape frequency (ALPHA, BETA or GAMMA), and the others pick one to jam. If the nominee's frequency is the least jammed (ties count), they escape with +3. If not, they lose a life and each jammer on that frequency gets +2.
- **FINAL BETRAYAL** (2 left): both SHARE gives +5 each and the higher score wins. One STEAL wins outright. Both STEAL means sudden death, and a second double steal is settled by score. Running out of time or disconnecting counts as SHARE.
- Clues are honest about 70% of the time, misleading about 18%, and unreadable the rest. A smooth wave usually means consensus and a jagged one usually means fracture. Clues never repeat within a match.
- At round 24 the signal fails and the top two by score go to the final.
- Titles at the end: LAST SURVIVOR, MASTER BETRAYER, CROWD READER, SIGNAL BREAKER, SILENT KILLER.

Keys: `T` trust, `D` defect, `S` share, `X` steal, `1` `2` `3` frequencies.

## How it is built

- `shared/`: the whole game as a transport-free state machine (`room.ts`), plus clues, bots and a seeded random generator. The server runs it for online rooms and the browser runs the same code for practice, so both play by identical rules.
- `server/`: Node, Express and Socket.IO. The server owns every timer, round type, vote and score. It never sends the round type before the reveal, and other players' votes stay hidden until everyone has locked in. Every message is validated, actions are rate limited, and connections are only accepted from the exact origins you allow. A JSON file (written atomically) keeps the global leaderboard, and only online matches with 4 or more real players count.
- `client/`: React and TypeScript with Vite, custom CSS, SVG logo and avatars, and sounds and background music made live with WebAudio (original 8-bit chiptune: two pulse-wave voices, a triangle bass and noise drums; a new key, melody and groove every 8 bars, faster and busier in later rounds), so there are no external assets. The first frame draws without a network connection.

Reconnects: your seat is held by a token in your browser. A refresh or a dropped connection puts you straight back into the match. Players who are offline during a vote lose that vote's life as normal, and in the final they count as SHARE.

## Run it locally

Needs Node 22.18 or newer (it runs TypeScript directly, no build step for the server).

```bash
npm install
npm run build      # builds the browser game into dist/
npm start          # server on http://localhost:3001, serving the game too
```

For development with hot reload, run `npm run dev:server` and `npm run dev` in two terminals, then open http://localhost:5173.

Tests:

```bash
npm test           # game rules, a full online match with 6 real socket connections, and every screen rendered
npm run typecheck
```

## Deploy

### Static only (practice and daily challenge)

`npm run build` and upload the `dist/` folder to any static host. Online rooms show as unavailable, and everything else works.

### With online rooms

1. Deploy this repository as a Node web service (for example on Render, using `render.yaml`). Build: `npm ci && npm run build`. Start: `npm start`.
2. Set `ALLOWED_ORIGINS` to the exact address of every page that hosts the game, for example `https://your-game.opengame.gg`. Never use a wildcard.
3. If the game page is hosted somewhere other than the server (like OpenGame), build the page with the server address: `VITE_SERVER_URL=https://your-server.example npm run build`, then upload `dist/`.
4. The leaderboard file lives in `DATA_DIR`. On hosts without a persistent disk (such as Render's free plan) it resets when the server restarts. Attach a disk and point `DATA_DIR` at it to keep it.

See `.env.example` for every setting. Nothing secret goes in the browser build.

## Licence

MIT

## Publishing on OpenGame (Game Jam #1)

- `opengame.json` describes the game for OpenGame: title, controls, the build command (`npm run build` into `dist`) and one leaderboard, `best_score`.
- The game ships the official SDK (`@opengamehq/sdk`, in `client/src/og.ts`): it sends `og.ready()` once the menu is drawn, follows OpenGame's pause (a practice match freezes; an online match only goes quiet) and mute, reads room codes from OpenGame invite links (`?join=CODE`), makes OpenGame invite links for online rooms, and posts each match score to `best_score`. Outside OpenGame `og.init()` reports not connected and these calls do nothing, so the same build runs on GitHub Pages.
- `players` is `"single"` for now because online rooms need the Node server hosted somewhere with a `wss://` address. Once it is, change it to `{ "mode": "private", "min": 4, "max": 16 }` (OpenGame lists 16 as its highest player count) and allow the exact `https://<label>.opengame.gg` origin on the server.
- Performance: add `?fps` to the address to show a frame-rate meter. The arena keeps its backdrop as one still picture and moves only small layers with GPU transforms; the music is a light step sequencer (a few short oscillator notes per beat, no reverb), and `?fps` also shows the audio level and any clipping.
- Typical flow with the CLI: `opengame check . --build`, then `opengame deploy . --wait` for a private preview. Publishing and the jam answers (track, models) are the creator's call.
