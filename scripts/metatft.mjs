import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = process.env.TFT_CACHE_DIR ? path.resolve(process.env.TFT_CACHE_DIR) : path.join(ROOT, 'scripts', '.cache');
const API = process.env.METATFT_API_BASE ?? 'https://api-hc.metatft.com';
const QUEUE = '1100'; 
const RANK_ORDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'];
const RANK_NAME = { GOLD: '黃金', PLATINUM: '白金', EMERALD: '翡翠', DIAMOND: '鑽石', MASTER: '大師', GRANDMASTER: '宗師', CHALLENGER: '菁英' };
const STYLE = { 'Fast 8': '速 8', 'Fast 9': '速 9', 'lvl 5': '5 級重搜', 'lvl 6': '6 級重搜', 'lvl 7': '7 級重搜', Standard: '標準營運' };

function parseArgs(argv) {
  const o = { rank: 'PLATINUM', days: 3, minShare: 0.001, delay: 1500, limit: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => argv[++i];
    if (a === '--rank') o.rank = String(v()).toUpperCase().replace(/\+$/, '');
    else if (a === '--days') o.days = Number(v());
    else if (a === '--min-share') o.minShare = Number(v());
    else if (a === '--delay') o.delay = Number(v());
    else if (a === '--limit') o.limit = Number(v());
    else if (a === '--out') o.out = path.resolve(v());
    else if (a === '--no-units') o.noUnits = true;
    else if (a === '--units-out') o.unitsOut = path.resolve(v());
    else if (a === '-h' || a === '--help') o.help = true;
    else {
      console.error(`不認得的參數：${a}（用 --help 看說明）`);
      process.exit(1);
    }
  }
  return o;
}

const o = parseArgs(process.argv.slice(2));
if (o.help) {
  console.log(`用法：node scripts/metatft.mjs [--rank PLATINUM] [--days 3] [--min-share 0.001] [--delay 1500] [--limit N] [--out 檔案]
  --rank       最低牌位，統計這個牌位以上（預設 PLATINUM，即白金+）
  --days       最近幾天（1–7，預設 3）
  --min-share  陣容至少佔所有盤面的比例才列入（預設 0.001 = 0.1%）
  --delay      每次請求間隔毫秒（預設 1500，請不要調太低）
  --limit      最多抓幾個陣容的詳細資料（除錯用）
  --no-units   不抓英雄個別統計（推薦出裝、熱門道具、站位；約多 5 分鐘）`);
  process.exit(0);
}
const rankIdx = RANK_ORDER.indexOf(o.rank);
if (rankIdx < 0) {
  console.error(`--rank 必須是 ${RANK_ORDER.join('/')} 其中之一`);
  process.exit(1);
}
const ranks = RANK_ORDER.slice(rankIdx);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rawDir = path.join(CACHE, 'metatft');
fs.mkdirSync(rawDir, { recursive: true });

async function get(pathname, params, saveAs) {
  const url = `${API}${pathname}?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'tft-toolkit/0.1 (personal, non-commercial)' },
        signal: AbortSignal.timeout(30_000),
      });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}：${url}`), { fatal: true });
      const j = await r.json();
      if (saveAs) fs.writeFileSync(path.join(rawDir, saveAs), JSON.stringify(j));
      return j;
    } catch (e) {
      if (e.fatal || attempt >= 4) throw e;
      const wait = 5000 * attempt;
      console.log(`  ${e.message}，${wait / 1000} 秒後重試…`);
      await sleep(wait);
    }
  }
}

const set = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'data', 'set.json'), 'utf8'));
let aliases = {};
try {
  aliases = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'overrides', `set${set.setNumber}.json`), 'utf8')).aliases ?? {};
} catch {
}
const champById = new Map(set.champions.map((c) => [c.id, c]));
const traitById = new Map(set.traits.map((t) => [t.id, t]));
const itemById = new Map(set.items.map((i) => [i.id, i]));
const augById = new Map((set.augments ?? []).map((a) => [a.id, a]));
const unknown = new Map();
const miss = (kind, id) => unknown.set(`${kind}:${id}`, (unknown.get(`${kind}:${id}`) ?? 0) + 1);

function resolveUnit(id) {
  if (champById.has(id)) return id;
  const a = aliases[id];
  if (a && champById.has(a)) return a;
  const base = id.match(/^(\w+?\d+)_\w+$/)?.[1];
  if (base && champById.has(base)) return base;
  miss('英雄', id);
  return null;
}
function resolveItem(id) {
  if (itemById.has(id)) return id;
  const a = aliases[id];
  if (a && itemById.has(a)) return a;
  miss('裝備', id);
  return null;
}
function resolveAug(id) {
  if (augById.has(id)) return id;
  const a = aliases[id];
  if (a && augById.has(a)) return a;
  miss('海克斯', id);
  return null;
}
function proAugments(d) {
  const pros = [...(d?.proComps ?? [])].sort((a, b) => (a.distance ?? 9) - (b.distance ?? 9));
  for (const p of pros) {
    const g = p?.content?.content;
    if (!g) continue;
    const raw = [...(g.augments ?? []), ...(g.variations ?? []).flatMap((v) => [...(v.augments ?? []), ...(v.augments2 ?? [])])];
    const ids = [...new Set(raw.map(resolveAug).filter(Boolean))].slice(0, 6);
    if (ids.length) return ids;
  }
  return [];
}
const traitName = (id) => traitById.get(id)?.name ?? traitById.get(aliases[id])?.name ?? (miss('羈絆', id), null);
const unitName = (id) => {
  const r = resolveUnit(id);
  return r ? champById.get(r).name : null;
};

console.log(`MetaTFT 陣容：${RANK_NAME[o.rank] ?? o.rank}+、最近 ${o.days} 天`);
const patchInfo = await get('/tft-stat-api/patch', {}).catch(() => null);
const compsData = await get('/tft-comps-api/comps_data', { queue: QUEUE }, 'comps_data.json');
await sleep(o.delay);
const compsStats = await get(
  '/tft-comps-api/comps_stats',
  { queue: QUEUE, patch: 'current', days: String(o.days), rank: ranks.join(','), permit_filter_adjustment: 'true' },
  'comps_stats.json',
);

const data = compsData.results?.data;
if (!data?.cluster_details) throw new Error('comps_data 格式不符，MetaTFT 可能改版了');
const setNumber = Number(String(data.tft_set ?? compsData.tft_set).match(/\d+/)?.[0]);
if (setNumber !== set.setNumber) {
  console.log(`⚠️ MetaTFT 是第 ${setNumber} 季，set.json 是第 ${set.setNumber} 季；請先執行 npm run data 更新遊戲資料。`);
}
const clusterId = String(data.cluster_id ?? compsData.cluster_id);
const patch = compsStats.resolved_patch ? `${compsStats.resolved_patch.patch}${compsStats.resolved_patch.b_patch_version ?? ''}` : patchInfo ? `${patchInfo.patch}${patchInfo.b_patch_version ?? ''}` : '';

const statsRows = compsStats.results ?? [];
const totalBoards = statsRows.find((r) => r.cluster === '')?.places?.[0] ?? statsRows.reduce((s, r) => s + (r.count ?? 0), 0);
const stats = new Map();
for (const r of statsRows) {
  if (!r.cluster || !r.count) continue;
  const p = r.places.slice(0, 8);
  const n = p.reduce((a, b) => a + b, 0) || r.count;
  stats.set(String(r.cluster), {
    avgPlace: p.reduce((s, c, i) => s + c * (i + 1), 0) / n,
    top4: (p[0] + p[1] + p[2] + p[3]) / n,
    win: p[0] / n,
    games: r.count,
    playRate: totalBoards ? r.count / totalBoards : undefined,
  });
}

const tierOf = (avg) => (avg < 4.25 ? 'S' : avg < 4.5 ? 'A' : avg < 4.75 ? 'B' : avg < 5 ? 'C' : 'D');

let candidates = Object.values(data.cluster_details)
  .map((c) => ({ c, s: stats.get(String(c.Cluster)) }))
  .filter(({ s }) => s && s.playRate >= o.minShare)
  .sort((a, b) => a.s.avgPlace - b.s.avgPlace);
console.log(`共 ${Object.keys(data.cluster_details).length} 個陣容，${candidates.length} 個達到出現率門檻（${(o.minShare * 100).toFixed(2)}%），抓取詳細資料…`);
if (o.limit > 0) candidates = candidates.slice(0, o.limit);

const cellToPos = (cell) => {
  const h = Number(String(cell).replace('cell_', ''));
  if (!(h >= 1 && h <= 28)) return null;
  const row = Math.floor((h - 1) / 7);
  const col = (h - 1) % 7;
  return (3 - row) * 7 + col;
};

const comps = [];
let i = 0;
for (const { c, s } of candidates) {
  i++;
  const id = String(c.Cluster);
  let d = null;
  try {
    await sleep(o.delay);
    d = (await get('/tft-comps-api/comp_details', { comp: id, cluster_id: clusterId }, `comp_${id}.json`)).results;
  } catch (e) {
    console.log(`  [${i}/${candidates.length}] ${id} 詳細資料失敗（${e.message}），只用清單資料`);
  }

  const rawUnits = String(c.units_string ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const unitStats = new Map((d?.unit_stats ?? []).map((u) => [u.unit, u]));
  const builds = new Map();
  for (const b of c.builds ?? []) if (!builds.has(b.unit)) builds.set(b.unit, b.buildName ?? []);

  const units = [];
  const seen = new Set();
  for (const raw of rawUnits) {
    const uid = resolveUnit(raw);
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    const st = unitStats.get(raw);
    const best = st?.tiers?.filter((t) => t.tier >= 1 && t.tier <= 3).sort((a, b) => b.pcnt - a.pcnt)[0];
    const items = (builds.get(raw) ?? []).map(resolveItem).filter(Boolean);
    units.push({ raw, id: uid, star: best?.tier ?? 2, ...(items.length ? { items } : {}) });
  }

  if (units.length < new Set(rawUnits).size || (setNumber === 19 && units.length < 7)) {
    console.log(`  [${i}/${candidates.length}] ${id} 陣容不完整（${units.length} 位可辨識英雄），略過`);
    continue;
  }

  const posUnits = d?.positioning?.units ?? {};
  const buildOrder = [...builds.keys()];
  const order = [...units].sort((a, b) => {
    const ia = buildOrder.indexOf(a.raw);
    const ib = buildOrder.indexOf(b.raw);
    if (ia >= 0 || ib >= 0) return ia < 0 ? 1 : ib < 0 ? -1 : ia - ib;
    return (champById.get(b.id)?.cost ?? 0) - (champById.get(a.id)?.cost ?? 0);
  });
  const taken = new Set();
  for (const u of order) {
    for (const p of posUnits[u.raw]?.positions ?? []) {
      const pos = cellToPos(p.cell);
      if (pos != null && !taken.has(pos)) {
        taken.add(pos);
        u.pos = pos;
        break;
      }
    }
  }

  const flex = (d?.unit_stats ?? [])
    .filter((u) => u.pcnt >= 0.15 && !rawUnits.includes(u.unit))
    .sort((a, b) => b.pcnt - a.pcnt)
    .map((u) => resolveUnit(u.unit))
    .filter((x) => x && !seen.has(x))
    .slice(0, 4);

  const lv = (d?.levels ?? []).filter((l) => l.stage && l.round);
  const maxLv = Math.max(0, ...lv.map((l) => l.count));
  const levelling = lv.filter((l) => l.count >= maxLv * 0.25).map((l) => ({ level: l.level, stage: `${l.stage}-${l.round}` }));

  const early = Object.entries(d?.early_options ?? {})
    .map(([lvl, opts]) => {
      const top = [...opts].sort((a, b) => b.count - a.count)[0];
      const ids = String(top?.unit_list ?? '').split('&').map(resolveUnit).filter(Boolean);
      return { level: Number(lvl), units: [...new Set(ids)] };
    })
    .filter((e) => e.units.length && e.level <= 7)
    .sort((a, b) => a.level - b.level);

  const nameParts = (c.name ?? []).map((n) => (n.type === 'trait' ? traitName(n.name) : unitName(n.name))).filter(Boolean);
  const name = nameParts.length ? nameParts.join(' ') : units.slice(0, 2).map((u) => champById.get(u.id).name).join(' ');

  const augs = proAugments(d);
  comps.push({
    id: `metatft-${id}`,
    name,
    tier: tierOf(s.avgPlace),
    ...(STYLE[c.levelling] || c.levelling ? { style: STYLE[c.levelling] ?? c.levelling } : {}),
    source: 'metatft',
    link: 'https://www.metatft.com/comps',
    units: units.map(({ raw, ...u }) => u),
    ...(flex.length ? { flex } : {}),
    ...(levelling.length ? { levelling } : {}),
    ...(early.length ? { early } : {}),
    ...(augs.length ? { augments: augs, augmentsNote: 'MetaTFT 高手攻略' } : {}),
    stats: {
      avgPlace: Math.round(s.avgPlace * 1000) / 1000,
      top4: Math.round(s.top4 * 10000) / 10000,
      win: Math.round(s.win * 10000) / 10000,
      games: s.games,
      ...(s.playRate != null ? { playRate: Math.round(s.playRate * 100000) / 100000 } : {}),
    },
  });
  console.log(`  [${i}/${candidates.length}] ${tierOf(s.avgPlace)} ${name}　平均 ${s.avgPlace.toFixed(2)}　${s.games.toLocaleString()} 場${d ? '' : '（無詳細）'}`);
}

if (!comps.length) {
  console.error('沒有抓到任何陣容，保留原本的資料檔。');
  process.exit(1);
}

const out = {
  snapshotAt: new Date().toISOString().slice(0, 10),
  fetchedAt: new Date().toISOString(),
  setNumber: Number.isFinite(setNumber) ? setNumber : set.setNumber,
  sources: {
    metatft: {
      name: 'MetaTFT',
      url: 'https://www.metatft.com/comps',
      patch,
      rank: `${RANK_NAME[o.rank] ?? o.rank}+`,
      note: `最近 ${o.days} 天、共 ${totalBoards.toLocaleString()} 個盤面；評級依 MetaTFT 網頁門檻（平均名次 <4.25 S、<4.5 A、<4.75 B、<5 C）。站位為各英雄最常放的格子。`,
    },
  },
  comps,
};
const outPath = o.out ?? path.join(ROOT, 'public', 'data', 'community-comps.json');
fs.writeFileSync(outPath, JSON.stringify(out, null, 1));
console.log(`\n已寫入 ${path.relative(ROOT, outPath)}：${comps.length} 個陣容（${patch} 版）`);
if (unknown.size) {
  console.log(`對不到 set.json 的 ID（已略過）：${[...unknown].map(([k, n]) => `${k}×${n}`).join('、')}`);
}

if (!o.noUnits) {
  const statQuery = { queue: QUEUE, patch: 'current', days: String(o.days), rank: ranks.join(','), permit_filter_adjustment: 'true' };
  const placesStats = (p) => {
    const n = p.reduce((a, b) => a + b, 0);
    if (!n) return null;
    return {
      games: n,
      avgPlace: Math.round((p.reduce((s, c, i) => s + c * (i + 1), 0) / n) * 1000) / 1000,
      top4: Math.round(((p[0] + p[1] + p[2] + p[3]) / n) * 10000) / 10000,
      win: Math.round((p[0] / n) * 10000) / 10000,
    };
  };
  let overview = null;
  try {
    await sleep(o.delay);
    overview = await get('/tft-comps-api/unit_items_processed', {}, 'unit_items_processed.json');
  } catch (e) {
    console.log(`英雄總覽失敗（${e.message}）`);
  }
  const ids = set.champions.filter((c) => !c.variant).map((c) => c.id);
  const units = {};
  console.log(`\n抓取 ${ids.length} 名英雄的個別統計…`);
  let done = 0;
  for (const id of ids) {
    const ov = overview?.units?.[id];
    const entry = {};
    if (ov?.count) entry.pick = Math.round((ov.pick ?? 0) * 10000) / 10000;
    try {
      await sleep(o.delay);
      const d = await get('/tft-stat-api/unit_detail_overall', { ...statQuery, unit: id });
      await sleep(o.delay);
      const it = await get('/tft-stat-api/unit_detail_items', { ...statQuery, unit: id, num_items: '3' });
      const total = Array(8).fill(0);
      const byStar = new Map();
      for (const l of d.levels ?? []) {
        const star = Number(l.lvl_items?.[0]);
        const p = l.places ?? [];
        p.forEach((v, i) => (total[i] += v));
        const cur = byStar.get(star) ?? Array(8).fill(0);
        p.forEach((v, i) => (cur[i] += v));
        byStar.set(star, cur);
      }
      Object.assign(entry, placesStats(total) ?? {});
      entry.stars = [...byStar].sort((a, b) => a[0] - b[0]).map(([star, p]) => ({ star, ...placesStats(p) })).filter((x) => x.games);
      const posTotal = (d.position ?? []).reduce((a, b) => a + b.count, 0);
      entry.positions = (d.position ?? [])
        .map((x) => ({ pos: cellToPos(x.position), share: posTotal ? Math.round((x.count / posTotal) * 1000) / 1000 : 0 }))
        .filter((x) => x.pos != null && x.share >= 0.01);
      const avgAll = entry.avgPlace ?? 4.5;
      const itemGames = (it.item_games ?? []).reduce((a, b) => a + (b.count ?? 0), 0) || entry.games || 0;
      entry.items = (it.items ?? [])
        .filter((x) => /-1$/.test(String(x.itemName)) || !/-\d+$/.test(String(x.itemName)))
        .map((x) => ({ id: resolveItem(String(x.itemName).replace(/-\d+$/, '')), ...placesStats(x.places) }))
        .filter((x) => x.id && x.games >= 20)
        .sort((a, b) => b.games - a.games)
        .map((x) => ({
          ...x,
          share: itemGames ? Math.round((x.games / itemGames) * 10000) / 10000 : 0,
          delta: Math.round((x.avgPlace - avgAll) * 100) / 100,
        }));
      const buildGames = (it.builds ?? []).reduce((a, b) => a + (b.total ?? 0), 0);
      entry.builds = (it.builds ?? [])
        .map((b) => ({ items: String(b.buildNames).split('|').map(resolveItem), ...placesStats(b.places) }))
        .filter((b) => b.items.every(Boolean) && b.games && b.games >= Math.max(10, buildGames * 0.003))
        .map((b) => ({ ...b, share: buildGames ? Math.round((b.games / buildGames) * 10000) / 10000 : 0, delta: Math.round((b.avgPlace - avgAll) * 100) / 100 }))
        .sort((a, b) => a.avgPlace - b.avgPlace)
        .slice(0, 10);
    } catch (e) {
      console.log(`  ${id} 失敗（${e.message}）`);
    }
    if (Object.keys(entry).length) units[id] = entry;
    if (++done % 10 === 0) console.log(`  ${done}/${ids.length}`);
  }
  const unitsOut = o.unitsOut ?? path.join(ROOT, 'public', 'data', 'unit-stats.json');
  if (Object.keys(units).length) {
    fs.writeFileSync(
      unitsOut,
      JSON.stringify({ fetchedAt: new Date().toISOString(), setNumber: out.setNumber, patch, rank: out.sources.metatft.rank, days: o.days, units }),
    );
    console.log(`已寫入 ${path.relative(ROOT, unitsOut)}：${Object.keys(units).length} 名英雄`);
  } else {
    console.log('英雄統計全部失敗，保留原本的檔案。');
  }
}
