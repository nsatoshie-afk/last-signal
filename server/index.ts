// Start the server from environment settings. See .env.example.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './app.ts';
import { DEFAULT_TIMINGS, type Timings } from '../shared/room.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;

// TIMING_SCALE speeds every phase up or down (for testing). 1 is normal play.
const scale = Math.min(4, Math.max(0.05, Number(env.TIMING_SCALE) || 1));
const timings = Object.fromEntries(Object.entries(DEFAULT_TIMINGS).map(([k, v]) => [k, Math.round(v * scale)])) as unknown as Timings;

const srv = await startServer({
  port: Number(env.PORT) || 3001,
  dataDir: env.DATA_DIR || path.join(root, 'data'),
  allowedOrigins: (env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  timings,
  staticDir: env.SERVE_CLIENT === 'false' ? null : path.join(root, 'dist'),
});

const stop = async () => {
  await srv.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
