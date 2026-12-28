import { useEffect, useState } from 'react';
import type { Comp, Tier } from '../types';
import type { Catalog } from './comps';

export interface TwCompStats {
  games: number;
  avgPlace: number;
  top4: number;
  win: number;
  playRate: number;
  items: Record<string, { n: number; top: [string, number][] }>;
  augs: [string, number][];
}

export interface TwStatsFile {
  fetchedAt: string;
  setNumber: number;
  platform: string;
  rank: string;
  patch: string;
  days: number;
  matches: number;
  boards: number;
  matched: number;
  hasAugments: boolean;
  comps: Record<string, TwCompStats>;
}

export type LadderTier = 'C' | 'GM' | 'M' | 'D' | 'E' | 'P' | 'G';

export interface TwLadderPlayer {
  p: string;
  n?: string;
  g?: string;
  t: LadderTier;
  d?: number;
  lp: number;
  w: number;
  l: number;
  c?: string;
}

export interface TwLadderFile {
  fetchedAt: string;
  platform: string;
  counts: { C: number; GM: number; M: number };
  statsRank?: string;
  players: TwLadderPlayer[];
}

const caches = new Map<string, Promise<unknown>>();
function useJson<T>(file: string, ok: (j: any) => boolean): T | null {
  const [v, setV] = useState<T | null>(null);
  useEffect(() => {
    if (!caches.has(file)) {
      caches.set(
        file,
        fetch(`${import.meta.env.BASE_URL}data/${file}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => (j && ok(j) ? j : null))
          .catch(() => null),
      );
    }
    let alive = true;
    caches.get(file)!.then((x) => alive && setV(x as T | null));
    return () => {
      alive = false;
    };
  }, [file]);
  return v;
}

export interface TwGame {
  t: number;
  pl: number;
  lv: number;
  c?: string;
  u: [string, number, string[]?][];
}

export interface TwPlayersFile {
  fetchedAt: string;
  players: Record<string, TwGame[]>;
}

export const useTwPlayers = () => useJson<TwPlayersFile>('tw-players.json', (j) => j.players && typeof j.players === 'object');
export const useTwStats = () => useJson<TwStatsFile>('tw-stats.json', (j) => j.comps && typeof j.comps === 'object');
export const useTwLadder = () => useJson<TwLadderFile>('tw-ladder.json', (j) => Array.isArray(j.players));

export const TW_PREFIX = 'tw-';
const tierOf = (avg: number): Tier => (avg < 4.25 ? 'S' : avg < 4.5 ? 'A' : avg < 4.75 ? 'B' : avg < 5 ? 'C' : 'D');

export function twGroups(community: Catalog | null, tw: TwStatsFile | null): Comp[][] {
  if (!community || !tw || tw.setNumber !== community.setNumber) return [];
  const out = new Map<string, Comp>();
  for (const c of community.byId.values()) {
    const s = tw.comps[c.id];
    if (!s || c.source !== 'metatft') continue;
    const units = c.units.map((u) => {
      const it = s.items[u.id];
      if (!u.items?.length || !it?.top.length) return u;
      return { ...u, items: it.top.slice(0, 3).map(([id]) => id) };
    });
    out.set(c.id, {
      ...c,
      id: `${TW_PREFIX}${c.id}`,
      tier: tierOf(s.avgPlace),
      units,
      augments: s.augs.length ? s.augs.map(([id]) => id) : c.augments,
      augmentsNote: s.augs.length ? `台服${tw.rank}前四常拿` : c.augmentsNote,
      source: 'tw',
      link: undefined,
      stats: { avgPlace: s.avgPlace, top4: s.top4, win: s.win, games: s.games, playRate: s.playRate },
    });
  }
  return community.groups.map((g) => g.flatMap((c) => out.get(c.id) ?? []))
    .filter((g) => g.length)
    .sort(([a], [b]) => a.stats!.avgPlace - b.stats!.avgPlace);
}

export const tierLabel: Record<LadderTier, string> = { C: '菁英', GM: '宗師', M: '大師', D: '鑽石', E: '翡翠', P: '白金', G: '黃金' };
export const LADDER_TIERS: LadderTier[] = ['C', 'GM', 'M', 'D', 'E', 'P', 'G'];
const DIV = ['', 'I', 'II', 'III', 'IV'];
export const rankText = (p: Pick<TwLadderPlayer, 't' | 'd'>) => `${tierLabel[p.t]}${p.d ? ` ${DIV[p.d]}` : ''}`;
