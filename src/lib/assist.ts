import type { GameData } from '../data/SetDataContext';
import type { Comp, CompUnit, Item } from '../types';
import { computeTraits, unitTraits } from './traits';

export interface Hand {
  units: string[];
  components: Record<string, number>;
  completed: string[];
  emblems?: string[];
}

export interface EmblemUse {
  emblem: string;
  trait: string;
  unit: string | null;
  from: number;
  to: number;
  next: number | null;
  level: boolean;
  core: boolean;
  listed: boolean;
}

export function placeEmblems(data: GameData, comp: Comp, emblems: string[]): EmblemUse[] {
  const units: CompUnit[] = comp.units.map((u) => ({ ...u, items: [...(u.items ?? [])] }));
  const listed = comp.units.flatMap((u) => (u.items ?? []).map((it) => ({ it, unit: u.id })));
  const countOf = (t: string) => computeTraits(units, data).find((x) => x.trait.id === t);
  const base = new Map(computeTraits(comp.units, data).map((x) => [x.trait.id, x.count]));
  const order = [...emblems].sort((a, b) => {
    const ta = data.item.get(a)?.trait ?? '';
    const tb = data.item.get(b)?.trait ?? '';
    return (base.get(tb) ?? 0) - (base.get(ta) ?? 0);
  });
  const uses: EmblemUse[] = [];
  for (const e of order) {
    const trait = data.item.get(e)?.trait;
    if (!trait) continue;
    const li = listed.findIndex((x) => x.it === e);
    if (li >= 0) {
      const n = countOf(trait)?.count ?? 0;
      uses.push({ emblem: e, trait, unit: listed[li].unit, from: n, to: n, next: null, level: false, core: true, listed: true });
      listed.splice(li, 1);
      continue;
    }
    const before = countOf(trait);
    const holders = units
      .filter((u) => !unitTraits(u, data).includes(trait))
      .sort(
        (a, b) =>
          (a.items?.length ?? 0) - (b.items?.length ?? 0) ||
          (data.champ.get(b.id)?.cost ?? 0) - (data.champ.get(a.id)?.cost ?? 0),
      );
    const holder = holders[0] ?? null;
    if (holder) holder.items = [...(holder.items ?? []), e];
    const after = holder ? countOf(trait) : before;
    uses.push({
      emblem: e,
      trait,
      unit: holder?.id ?? null,
      from: before?.count ?? 0,
      to: after?.count ?? 0,
      next: after?.next ?? null,
      level: (after?.active?.min ?? 0) > (before?.active?.min ?? 0),
      core: (base.get(trait) ?? 0) >= 2,
      listed: false,
    });
  }
  return uses;
}

export function emblemValue(u: EmblemUse) {
  if (!u.unit) return 0;
  if (u.listed || (u.level && u.core)) return 1;
  if (u.level) return u.from > 0 ? 0.55 : 0.35;
  if (u.core) return 0.6;
  return u.from > 0 ? 0.25 : 0.05;
}

export interface CompFit {
  comp: Comp;
  score: number;
  unitPart: number;
  itemPart: number;
  have: string[];
  missing: string[];
  craftable: string[];
  emblems: EmblemUse[];
}

export function recipeMap(data: GameData) {
  const m = new Map<string, Item>();
  for (const it of data.items) {
    if (!it.from || (it.category !== 'completed' && it.category !== 'emblem')) continue;
    m.set([...it.from].sort().join('|'), it);
  }
  return m;
}

function unitWeight(u: Comp['units'][number], cost: number) {
  const n = u.items?.length ?? 0;
  return n >= 3 ? 3 : n === 2 ? 2 : 1 + Math.min(cost, 5) / 10;
}

export function craftInOrder(data: GameData, wanted: string[], hand: Record<string, number>, done: string[] = []) {
  const left = { ...hand };
  const ready = [...done];
  const got: { item: string; from: [string, string] | null }[] = [];
  const miss: string[] = [];
  for (const id of wanted) {
    const k = ready.indexOf(id);
    if (k >= 0) {
      ready.splice(k, 1);
      got.push({ item: id, from: null });
      continue;
    }
    const it = data.item.get(id);
    const [a, b] = it?.from ?? [];
    if (!a || !b) {
      miss.push(id);
      continue;
    }
    const need = a === b ? { [a]: 2 } : { [a]: 1, [b]: 1 };
    if (Object.entries(need).every(([c, n]) => (left[c] ?? 0) >= n)) {
      for (const [c, n] of Object.entries(need)) left[c] -= n;
      got.push({ item: id, from: [a, b] });
    } else miss.push(id);
  }
  return { got, miss, left };
}

export function compItemNeeds(comp: Comp) {
  return comp.units
    .filter((u) => u.items?.length)
    .sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))
    .flatMap((u) => (u.items ?? []).map((item) => ({ unit: u.id, item })));
}

export function scoreComps(data: GameData, comps: Comp[], hand: Hand): CompFit[] {
  const emblems = hand.emblems ?? [];
  const ready = [...hand.completed, ...emblems];
  const owned = new Set(hand.units);
  const ownedTraits = new Map<string, number>();
  for (const id of owned) for (const t of data.champ.get(id)?.traits ?? []) ownedTraits.set(t, (ownedTraits.get(t) ?? 0) + 1);
  for (const e of emblems) {
    const t = data.item.get(e)?.trait;
    if (t) ownedTraits.set(t, (ownedTraits.get(t) ?? 0) + 1);
  }
  const hasItems = Object.values(hand.components).some((n) => n > 0) || hand.completed.length > 0;

  return comps
    .filter((c) => c.units.length)
    .map((comp) => {
      let total = 0;
      let got = 0;
      const missing: { id: string; w: number }[] = [];
      const have: string[] = [];
      for (const u of comp.units) {
        const c = data.champ.get(u.id);
        const w = unitWeight(u, c?.cost ?? 1);
        total += w;
        if (owned.has(u.id)) {
          got += w;
          have.push(u.id);
        } else missing.push({ id: u.id, w });
      }
      const compTraits = new Set(comp.units.flatMap((u) => data.champ.get(u.id)?.traits ?? []));
      let traitBonus = 0;
      for (const [t, n] of ownedTraits) if (compTraits.has(t)) traitBonus += Math.min(n, 3) * 0.15;
      const unitPart = total ? Math.min(1, got / total + Math.min(traitBonus, 1.5) / Math.max(total, 1)) : 0;

      const needs = compItemNeeds(comp).map((x) => x.item);
      const { got: crafted } = craftInOrder(data, needs, hand.components, ready);
      const itemPart = needs.length ? crafted.length / Math.min(needs.length, 6) : 0;

      const avg = comp.stats?.avgPlace ?? 4.6;
      const strength = Math.max(0, Math.min(1, (5.2 - avg) / 1.2));
      const uses = emblems.length ? placeEmblems(data, comp, emblems) : [];
      const emblemPart = uses.length ? uses.reduce((a, u) => a + emblemValue(u), 0) / uses.length : 0;
      const parts: [number, number][] = [[0.15, strength]];
      if (owned.size) parts.push([hasItems || uses.length ? 0.55 : 0.8, unitPart]);
      if (hasItems) parts.push([0.3, Math.min(1, itemPart)]);
      if (uses.length) parts.push([0.4, emblemPart]);
      if (!hasItems && !uses.length && owned.size) parts[0][0] = 0.2;
      const wsum = parts.reduce((a, [w]) => a + w, 0);
      const score = parts.reduce((a, [w, v]) => a + w * v, 0) / wsum;
      return {
        comp,
        score: Math.round(score * 1000) / 10,
        unitPart,
        itemPart: Math.min(1, itemPart),
        emblems: uses,
        have,
        missing: missing.sort((a, b) => b.w - a.w).map((m) => m.id),
        craftable: crafted.map((g) => g.item),
      };
    })
    .sort((a, b) => b.score - a.score);
}

export interface ItemStep {
  unit: string;
  item: string;
  from: [string, string] | null;
}

export interface ItemPlan {
  steps: ItemStep[];
  later: { unit: string; item: string; need: string[] }[];
  leftover: { id: string; n: number }[];
  alt: { unit: string; item: string; from: [string, string] }[];
}

export function planItems(data: GameData, comp: Comp, hand: Hand): ItemPlan {
  const needs = compItemNeeds(comp);
  const left = { ...hand.components };
  const ready = [...hand.completed, ...(hand.emblems ?? [])];
  const steps: ItemStep[] = [];
  const later: ItemPlan['later'] = [];
  for (const { unit, item } of needs) {
    const k = ready.indexOf(item);
    if (k >= 0) {
      ready.splice(k, 1);
      steps.push({ unit, item, from: null });
      continue;
    }
    const [a, b] = data.item.get(item)?.from ?? [];
    if (!a || !b) continue;
    const ok = a === b ? (left[a] ?? 0) >= 2 : (left[a] ?? 0) >= 1 && (left[b] ?? 0) >= 1;
    if (ok) {
      left[a]--;
      left[b]--;
      steps.push({ unit, item, from: [a, b] });
    } else {
      const need = a === b ? Array(Math.max(0, 2 - (left[a] ?? 0))).fill(a) : [a, b].filter((c) => !(left[c] > 0));
      later.push({ unit, item, need });
    }
  }
  const alt: ItemPlan['alt'] = [];
  const recipe = recipeMap(data);
  const carries = [...new Set(needs.map((n) => n.unit))];
  const counts = { ...left };
  for (const unit of carries) {
    const pop = data.unitStats?.units[unit]?.items?.filter((x) => data.item.get(x.id)?.category === 'completed').slice(0, 12) ?? [];
    for (const p of pop) {
      const it = data.item.get(p.id);
      const [a, b] = it?.from ?? [];
      if (!a || !b || !recipe.has([a, b].sort().join('|'))) continue;
      const ok = a === b ? (counts[a] ?? 0) >= 2 : (counts[a] ?? 0) >= 1 && (counts[b] ?? 0) >= 1;
      if (!ok || alt.some((x) => x.item === p.id)) continue;
      counts[a]--;
      counts[b]--;
      alt.push({ unit, item: p.id, from: [a, b] });
      if (alt.length >= 4) break;
    }
  }
  const leftover = Object.entries(left)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ id, n }));
  return { steps, later, leftover, alt };
}
