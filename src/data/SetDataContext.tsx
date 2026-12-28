import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Augment, Champion, CommunityFile, Item, SetData, Trait, UnitStatsFile } from '../types';
import { buildCatalog, type Catalog } from '../lib/comps';

export interface GameData extends SetData {
  champ: Map<string, Champion>;
  trait: Map<string, Trait>;
  item: Map<string, Item>;
  augment: Map<string, Augment>;
  community: Catalog | null;
  unitStats: UnitStatsFile | null;
}

const Ctx = createContext<GameData | null>(null);

const BASE = import.meta.env.BASE_URL;

export function SetDataProvider({ children }: { children: ReactNode }) {
  const [raw, setRaw] = useState<SetData | null>(null);
  const [community, setCommunity] = useState<CommunityFile | null>(null);
  const [unitStats, setUnitStats] = useState<UnitStatsFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const optional = (file: string) =>
      fetch(`${BASE}data/${file}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((m) => (m && Array.isArray(m.comps) ? m : null))
        .catch(() => null);
    Promise.all([
      fetch(`${BASE}data/set.json`).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      }),
      optional('community-comps.json'),
      fetch(`${BASE}data/unit-stats.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((u) => (u && u.units ? u : null))
        .catch(() => null),
    ])
      .then(([set, c, u]) => {
        setCommunity(c);
        setUnitStats(u);
        setRaw(set);
      })
      .catch((e) => setError(String(e)));
  }, []);

  const data = useMemo<GameData | null>(() => {
    if (!raw) return null;
    return {
      ...raw,
      champ: new Map(raw.champions.map((c) => [c.id, c])),
      trait: new Map(raw.traits.map((t) => [t.id, t])),
      item: new Map(raw.items.map((i) => [i.id, i])),
      augment: new Map(raw.augments.map((a) => [a.id, a])),
      community: community && community.setNumber === raw.setNumber ? buildCatalog(community, raw) : null,
      unitStats: unitStats && unitStats.setNumber === raw.setNumber ? unitStats : null,
    };
  }, [raw, community, unitStats]);

  if (error) {
    return (
      <div className="center-msg">
        無法載入 data/set.json（{error}）。請先執行 <code>npm run data</code> 下載遊戲資料。
      </div>
    );
  }
  if (!data) return <div className="center-msg">載入遊戲資料中…</div>;
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export function useGame(): GameData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useGame 必須在 SetDataProvider 內使用');
  return v;
}
