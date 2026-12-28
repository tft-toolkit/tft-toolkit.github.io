import type { GameData } from '../data/SetDataContext';
import type { Comp, CommunityFile, CompUnit, SetData } from '../types';
import { computeTraits } from './traits';

export type Catalog = CommunityFile & { groups: Comp[][]; byId: Map<string, Comp> };

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replaceAll('姬雅娜', '姬亞娜');

export function titleOrder(comp: Comp, u: CompUnit, data: GameData) {
  const name = data.champ.get(u.id)?.name;
  const index = name ? (' ' + comp.name + ' ').indexOf(' ' + name + ' ') : -1;
  return index < 0 ? Infinity : index;
}

export function coreUnits(comp: Comp, data: GameData) {
  return comp.units.filter((u) => u.items?.length)
    .sort((a, b) => titleOrder(comp, a, data) - titleOrder(comp, b, data) || b.items!.length - a.items!.length);
}

export function buildCatalog(file: CommunityFile, set: SetData): Catalog {
  const champs = new Map(set.champions.map((c) => [c.id, c]));
  const traits = set.traits.map((t) => t.name).sort((a, b) => b.length - a.length);
  const boards = file.comps.flatMap((comp) => {
    const ids = new Set(comp.units.map((u) => u.id));
    if (comp.partial || ids.size !== comp.units.length || comp.units.some((u) => !champs.has(u.id))) return [];
    if (set.setNumber === 19 && comp.source === 'metatft' && ids.size < 7) return [];
    const trait = traits.find((name) => comp.name === name || comp.name.startsWith(name + ' '));
    const geared = comp.units.filter((u) => u.items?.length).map((u) => u.id);
    return [{ comp, ids, trait, geared }];
  });
  const groups: (typeof boards)[] = [];
  const byRoster = new Map<string, typeof boards>();
  boards.sort((a, b) => (b.comp.stats?.games ?? 0) - (a.comp.stats?.games ?? 0) || a.comp.id.localeCompare(b.comp.id));
  for (const board of boards) {
    const roster = [board.comp.source, ...[...board.ids].sort()].join('|');
    const group = byRoster.get(roster) ?? groups.find(([first]) => {
      if (first.comp.source !== board.comp.source) return false;
      const n = board.ids.size, m = first.ids.size;
      if (Math.abs(n - m) > 1) return false;
      const common = board.comp.units.filter((u) => first.ids.has(u.id)).length;
      return !!board.trait && board.trait === first.trait && common >= Math.min(n, m) - 1 &&
        board.geared.filter((id) => first.geared.includes(id)).length >= 2;
    });
    const members = group ?? [];
    members.push(board);
    if (!group) groups.push(members);
    byRoster.set(roster, members);
  }
  const rows = groups.map((g) => g.map(({ comp }) => comp));
  rows.sort(([a], [b]) => (a.stats?.avgPlace ?? 9) - (b.stats?.avgPlace ?? 9));
  return { ...file, groups: rows, comps: rows.map(([rep]) => rep), byId: new Map(boards.map(({ comp }) => [comp.id, comp])) };
}

export function searchComps(groups: Comp[][], query: string, data: GameData, includeSecondary = false) {
  const q = normalize(query);
  const trait = q && data.traits.find((t) => normalize(t.name) === q);
  const named = (c: Comp) => normalize(c.name).includes(q);
  if (!trait) {
    const results = !q ? groups : groups.map((g) => g
      .filter((c) => named(c) || c.units.some((u) => normalize(data.champ.get(u.id)?.name ?? '').includes(q)))
      .sort((a, b) => Number(named(b)) - Number(named(a))),
    ).filter((g) => g.length);
    return { results, trait: null, threshold: 0, extra: 0, hasMain: false };
  }

  const active = new Map<Comp, number>();
  for (const c of groups.flat()) {
    const state = computeTraits(c.units, data).find((s) => s.trait.id === trait.id);
    if (state?.active) active.set(c, state.active.min);
  }
  const titled = [...active.keys()].filter(named);
  const main = titled.length ? titled : [...active.keys()];
  const threshold = Math.max(0, ...main.map((c) => active.get(c)!));
  const strongest = new Set(main.filter((c) => active.get(c) === threshold));
  const focused = groups.map((g) => g.filter((c) => strongest.has(c))).filter((g) => g.length);
  const all = groups.map((g) => g.filter((c) => active.has(c))).filter((g) => g.length);
  return { results: includeSecondary ? all : focused, trait, threshold, extra: active.size - strongest.size, hasMain: titled.length > 0 };
}
