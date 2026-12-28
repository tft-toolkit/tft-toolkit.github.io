import type { GameData } from '../data/SetDataContext';
import type { Augment, Comp } from '../types';
import { computeTraits } from './traits';
import { coreUnits, titleOrder } from './comps';


export interface AugmentPick {
  augment: Augment;
  reasons: string[];
  score: number;
}

const baseName = (name: string) => name.replace(/（.*）$/, '');

export function relatedAugments(comp: Comp, data: GameData, limit = 8): AugmentPick[] {
  const traits = computeTraits(comp.units, data)
    .filter((t) => t.active && t.trait.breakpoints.length > 1)
    .sort((a, b) => b.style - a.style || b.count - a.count);
  const traitRank = new Map(traits.map((t, i) => [t.trait.id, i]));
  const carries = new Set(comp.units.filter((u) => (u.items?.length ?? 0) >= 2).map((u) => u.id));
  const unitNames = comp.units
    .map((u) => data.champ.get(u.id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({ id: c.id, name: baseName(c.name) }));

  const picks: AugmentPick[] = [];
  for (const a of data.augments) {
    let score = 0;
    const reasons: string[] = [];
    for (const t of traits) {
      const rank = traitRank.get(t.trait.id) ?? 9;
      const linked = a.traits.includes(t.trait.id);
      const mentioned = t.trait.name.length >= 2 && a.desc.includes(t.trait.name);
      if (linked || mentioned) {
        score += (linked ? 4 : 2) + Math.max(0, 2 - rank);
        reasons.push(t.trait.name);
      }
    }
    for (const u of unitNames) {
      if (u.name.length >= 2 && a.desc.includes(u.name)) {
        score += carries.has(u.id) ? 3 : 1;
        reasons.push(u.name);
      }
    }
    if (score > 0) picks.push({ augment: a, reasons: [...new Set(reasons)], score: score + a.tier * 0.1 });
  }
  return picks.sort((a, b) => b.score - a.score).slice(0, limit);
}


export type GuidePart =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'trait'; id: string; n: number; style: number }
  | { t: 'item'; id: string }
  | { t: 'champ'; id: string; star?: number };

export interface GuideLine {
  label: string;
  text: string;
  champ?: string;
  parts?: GuidePart[];
}

const txt = (v: string): GuidePart => ({ t: 'text', v });
function joinParts<T>(arr: T[], fn: (x: T) => GuidePart | GuidePart[], sep: string): GuidePart[] {
  const between: GuidePart = sep ? txt(sep) : { t: 'br' };
  return arr.flatMap((x, i) => [...(i ? [between] : []), ...([] as GuidePart[]).concat(fn(x))]);
}

function styleAdvice(style: string | undefined): string | null {
  if (!style) return null;
  const reroll = style.match(/(\d)\s*費重搜/);
  if (reroll) {
    const cost = Number(reroll[1]);
    const plan: Record<number, string> = {
      1: '3-1 前後停在 5 級慢慢搜，利息保持 50 以上，湊齊 1 費主力 3 星再升級。',
      2: '3-1／3-2 升到 6 級慢搜 2 費 3 星，穩血後再往 8 級補 4 費。',
      3: '3-5 或 4-1 升到 7 級慢搜 3 費 3 星，湊齊後再升 8 補 4 費強化。',
      4: '4-1 升 8 搜 4 費主力，2 星穩住後再慢慢追 3 星。',
    };
    return plan[cost] ?? null;
  }
  if (/速\s*9/.test(style)) return '前中期保血存錢，4-2 升 8 小搜穩血，5-1 前後升 9 找 5 費與 7 費主力。';
  if (/速\s*8/.test(style)) return '3 階段連勝或連敗攢錢，4-2 升 8 一次搜到 4 費主 C 2 星。';
  if (/7\s*級/.test(style)) return '3-5 或 4-1 升 7 搜牌，把 3 費英雄升到 2 星以上，之後再升 8。';
  if (/(\d)\s*級重搜/.test(style)) return `停在 ${style.match(/(\d)/)![1]} 級慢搜主力 3 星，湊齊後再升級。`;
  return null;
}

export function buildGuide(comp: Comp, data: GameData): GuideLine[] {
  const lines: GuideLine[] = [];
  const champ = (id: string) => data.champ.get(id);
  const name = (id: string) => champ(id)?.name ?? id;

  const levels = comp.notes?.match(/升級節奏：(.+)/)?.[1];
  const plan = styleAdvice(comp.style);
  if (plan) lines.push({ label: comp.style ? `打法（${comp.style}）` : '打法', text: plan });
  if (comp.levelling?.length) lines.push({ label: '升級節奏', text: comp.levelling.map((l) => `${l.stage} 升 ${l.level}`).join(' → ') });
  else if (levels) lines.push({ label: '升級節奏', text: levels.replace(/then/g, '之後').replace(/@/g, '於') });

  const traits = computeTraits(comp.units, data)
    .filter((t) => t.active && t.trait.breakpoints.length > 1)
    .sort((a, b) => b.style - a.style || b.count - a.count);
  if (traits.length)
    lines.push({
      label: '目標羈絆',
      text: traits.map((t) => `${t.trait.name} ${t.active!.min}`).join('、'),
      parts: traits.map((t) => ({ t: 'trait', id: t.trait.id, n: t.active!.min, style: t.style })),
    });

  const itemized = coreUnits(comp, data);
  const itemText = (ids?: string[]) => (ids ?? []).map((i) => data.item.get(i)?.name ?? i).join('、');
  const itemParts = (ids?: string[]): GuidePart[] => (ids ?? []).map((id) => ({ t: 'item', id }));
  for (const u of itemized.slice(0, 3)) {
    const role = Number.isFinite(titleOrder(comp, u, data)) ? '主力' : u.pos != null && u.pos < 14 ? '前排' : '出裝';
    lines.push({ label: `${role}：${name(u.id)}`, champ: u.id, text: itemText(u.items), parts: itemParts(u.items) });
  }

  const comp_ = new Map<string, number>();
  for (const u of itemized) for (const i of u.items ?? []) for (const f of data.item.get(i)?.from ?? []) comp_.set(f, (comp_.get(f) ?? 0) + 1);
  const topIds = [...comp_].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id);
  const topComponents = topIds.map((id) => data.item.get(id)?.name ?? id);
  if (topComponents.length)
    lines.push({
      label: '散件優先',
      text: `${topComponents.join(' ＞ ')}（選秀與裝備分配時優先拿）`,
      parts: [...joinParts(topIds, (id) => ({ t: 'item', id }), '＞'), txt('選秀與裝備分配時優先拿')],
    });

  const threeStarUnits = comp.units.filter((u) => u.star === 3);
  const threeStars = threeStarUnits.map((u) => name(u.id));
  if (threeStars.length)
    lines.push({ label: '3 星目標', text: threeStars.join('、'), parts: threeStarUnits.map((u) => ({ t: 'champ', id: u.id, star: 3 })) });

  const coreTraitIds = new Set(traits.slice(0, 2).map((t) => t.trait.id));
  const inComp = new Set(comp.units.map((u) => u.id));
  const early = data.champions
    .filter((c) => !c.variant && c.cost <= 2 && c.traits.some((t) => coreTraitIds.has(t)))
    .sort((a, b) => Number(inComp.has(b.id)) - Number(inComp.has(a.id)) || a.cost - b.cost)
    .slice(0, 5);
  if (comp.early?.length) {
    let prev = new Set<string>();
    const steps = comp.early.map((e) => {
      const added = e.units.filter((u) => !prev.has(u));
      const first = prev.size === 0;
      prev = new Set(e.units);
      return { level: e.level, added, first };
    });
    lines.push({
      label: '前期過渡',
      text: steps.map((s) => `${s.level} 級${s.first ? '' : ' +'} ${s.added.map(name).join('、')}`).join('；'),
      parts: joinParts(
        steps.filter((s) => s.added.length),
        (s) => [txt(`${s.level} 級${s.first ? '' : ' +'}`), ...s.added.map((id): GuidePart => ({ t: 'champ', id }))],
        '',
      ),
    });
  } else if (early.length) {
    const tail = `先湊出${traits.slice(0, 2).map((t) => t.trait.name).join('／')}保血`;
    lines.push({
      label: '前期過渡',
      text: `${early.map((c) => c.name).join('、')}：${tail}。`,
      parts: [...early.map((c): GuidePart => ({ t: 'champ', id: c.id })), txt(tail)],
    });
  }

  if (comp.flex?.length)
    lines.push({ label: '彈性位', text: comp.flex.map(name).join('、'), parts: comp.flex.map((id): GuidePart => ({ t: 'champ', id })) });

  return lines;
}
