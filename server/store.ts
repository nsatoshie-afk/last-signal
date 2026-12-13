// Small persistent store for the global leaderboard. One JSON file, written atomically
// (write to a temp file, then rename), so a crash never leaves half a file behind.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { MatchSummary } from '../shared/types.ts';

export interface ProfileStats {
  id: string;
  name: string;
  matches: number;
  wins: number;
  totalScore: number;
  bestScore: number;
  roundsSurvived: number;
  titles: Record<string, number>;
  lastPlayed: number;
}

interface Data {
  version: 1;
  matches: number;
  profiles: Record<string, ProfileStats>;
}

export interface LeaderRow {
  rank: number;
  name: string;
  wins: number;
  matches: number;
  bestScore: number;
  totalScore: number;
  topTitle: string | null;
}

export class Store {
  private file: string;
  private data: Data = { version: 1, matches: 0, profiles: {} };
  private saving: Promise<void> | null = null;
  private dirty = false;

  constructor(dir: string) {
    this.file = path.join(dir, 'leaderboard.json');
  }

  async load(): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true });
    try {
      const raw = JSON.parse(await fs.readFile(this.file, 'utf8'));
      if (raw && raw.version === 1 && raw.profiles && typeof raw.profiles === 'object') this.data = raw;
    } catch (e: any) {
      if (e?.code !== 'ENOENT') console.error('[store] could not read leaderboard, starting fresh:', e?.message);
    }
  }

  // Only online matches with at least `minHumans` real players count.
  recordMatch(summary: MatchSummary, players: { id: string; profileId: string | null; isBot: boolean; name: string }[], minHumans = 4): boolean {
    const humans = players.filter((p) => !p.isBot && p.profileId);
    if (humans.length < minHumans) return false;
    this.data.matches++;
    const now = Date.now();
    for (const p of humans) {
      const row = summary.ranking.find((r) => r.id === p.id);
      if (!row) continue;
      const key = p.profileId!;
      const s = (this.data.profiles[key] ||= { id: key, name: p.name, matches: 0, wins: 0, totalScore: 0, bestScore: 0, roundsSurvived: 0, titles: {}, lastPlayed: 0 });
      s.name = p.name;
      s.matches++;
      if (summary.champion === p.id) s.wins++;
      s.totalScore += row.score;
      s.bestScore = Math.max(s.bestScore, row.score);
      s.roundsSurvived += row.roundsSurvived;
      if (row.title) s.titles[row.title] = (s.titles[row.title] || 0) + 1;
      s.lastPlayed = now;
    }
    this.save();
    return true;
  }

  leaderboard(limit = 20): LeaderRow[] {
    return Object.values(this.data.profiles)
      .sort((a, b) => b.wins - a.wins || b.bestScore - a.bestScore || b.totalScore - a.totalScore)
      .slice(0, limit)
      .map((s, i) => ({
        rank: i + 1,
        name: s.name,
        wins: s.wins,
        matches: s.matches,
        bestScore: s.bestScore,
        totalScore: s.totalScore,
        topTitle: Object.entries(s.titles).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      }));
  }

  profile(id: string): ProfileStats | null {
    return this.data.profiles[id] || null;
  }

  get totalMatches() {
    return this.data.matches;
  }

  private save(): void {
    this.dirty = true;
    if (this.saving) return;
    this.saving = (async () => {
      while (this.dirty) {
        this.dirty = false;
        const tmp = `${this.file}.${process.pid}.tmp`;
        try {
          await fs.writeFile(tmp, JSON.stringify(this.data));
          await fs.rename(tmp, this.file);
        } catch (e: any) {
          console.error('[store] save failed:', e?.message);
        }
      }
      this.saving = null;
    })();
  }

  async flush(): Promise<void> {
    while (this.saving) await this.saving;
  }
}
