import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'public', 'data');
const CACHE = path.join(process.env.TFT_CACHE_DIR ? path.resolve(process.env.TFT_CACHE_DIR) : path.join(ROOT, 'scripts', '.cache'), 'riot');
const PLATFORM = 'tw2';
const REGION = 'sea';
const ACCOUNT_REGION = 'asia';
const RANKED_QUEUE = 1100;

function parseArgs(argv) {
  const o = { minutes: 35, players: 300, ladder: 300, days: 2, keepDays: 3, minGames: 15, names: 800 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => Number(argv[++i]);
    if (a === '--minutes') o.minutes = v();
    else if (a === '--players') o.players = v();
    else if (a === '--ladder') o.ladder = v();
    else if (a === '--days') o.days = v();
    else if (a === '--keep-days') o.keepDays = v();
    else if (a === '--min-games') o.minGames = v();
    else if (a === '--names') o.names = v();
    else if (a === '--ladder-only') o.ladderOnly = true;
    else if (a === '--offline') o.offline = true;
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
  console.log(`用法：node scripts/riot.mjs [--minutes 35] [--players 250] [--days 2] [--keep-days 3] [--min-games 8] [--names 800]
  --minutes     抓對局最多花幾分鐘（預設 35）
  --players     抓分數最高的前幾名玩家的對局（預設 300）
  --ladder      排行榜列出前幾名（預設 300）
  --days        每位玩家抓最近幾天的對局（預設 2）
  --keep-days   統計用最近幾天的對局，含之前跑過留在快取的（預設 3）
  --min-games   陣容至少幾場才寫進結果（預設 15）
  --names       排行榜最多補查幾個玩家的 Riot ID（預設 800）
  --ladder-only 只更新排行榜
  --offline     不連 Riot，只用快取重新統計
需要環境變數 RIOT_API_KEY，或專案根目錄的 .env 寫 RIOT_API_KEY=...`);
  process.exit(0);
}

function loadKey() {
  if (process.env.RIOT_API_KEY) return process.env.RIOT_API_KEY.trim();
  try {
    const line = fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/).find((l) => /^\s*RIOT_API_KEY\s*=/.test(l));
    return line ? line.split('=').slice(1).join('=').trim().replace(/^['"]|['"]$/g, '') : '';
  } catch {
    return '';
  }
}

const KEY = loadKey();
if (!KEY && !o.offline) {
  console.log('沒有 RIOT_API_KEY，略過台服資料。');
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f, fb) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fb;
  }
};
const writeJson = (f, j) => fs.writeFileSync(f, JSON.stringify(j));

const limiters = new Map();
function limiter(host) {
  let l = limiters.get(host);
  if (!l) {
    l = { limits: [[20, 1], [100, 120]], stamps: [], queue: Promise.resolve() };
    limiters.set(host, l);
  }
  return l;
}
async function waitTurn(l) {
  for (;;) {
    const now = Date.now();
    let wait = 0;
    for (const [n, sec] of l.limits) {
      const inWin = l.stamps.filter((t) => t > now - sec * 1000);
      if (inWin.length >= n) wait = Math.max(wait, inWin[inWin.length - n] + sec * 1000 - now + 50);
    }
    if (wait <= 0) break;
    await sleep(wait);
  }
  const maxWin = Math.max(...l.limits.map(([, s]) => s)) * 1000;
  l.stamps = l.stamps.filter((t) => t > Date.now() - maxWin);
  l.stamps.push(Date.now());
}
function parseLimits(h) {
  const v = String(h ?? '').split(',').map((p) => p.split(':').map(Number)).filter(([n, s]) => n > 0 && s > 0);
  return v.length ? v.map(([n, s]) => [Math.max(1, Math.floor(n * 0.95)), s]) : null;
}

let calls = 0;
async function riot(host, pathname, params = {}) {
  const l = limiter(host);
  const run = async () => {
    const url = `https://${host}.api.riotgames.com${pathname}${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ''}`;
    for (let attempt = 1; ; attempt++) {
      await waitTurn(l);
      calls++;
      let r;
      try {
        r = await fetch(url, { headers: { 'X-Riot-Token': KEY, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
      } catch (e) {
        if (attempt >= 4) throw e;
        await sleep(3000 * attempt);
        continue;
      }
      const lim = parseLimits(r.headers.get('x-app-rate-limit'));
      if (lim) l.limits = lim;
      if (r.status === 429 || r.status >= 500) {
        if (attempt >= 6) throw new Error(`HTTP ${r.status}：${pathname}`);
        const ra = Number(r.headers.get('retry-after')) || 5 * attempt;
        console.log(`  ${host} HTTP ${r.status}，${ra} 秒後重試…`);
        await sleep(ra * 1000 + 200);
        continue;
      }
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error(`HTTP ${r.status}：API Key 無效、過期或沒有這個 API 的權限`), { fatal: true });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}：${pathname}`);
      return r.json();
    }
  };
  const p = l.queue.then(run, run);
  l.queue = p.catch(() => {});
  return p;
}

const set = read(path.join(DATA, 'set.json'), null);
if (!set) throw new Error('找不到 public/data/set.json，請先執行 npm run data');
let aliases = {};
try {
  aliases = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'overrides', `set${set.setNumber}.json`), 'utf8')).aliases ?? {};
} catch {
}
const champIds = new Set(set.champions.map((c) => c.id));
const itemIds = new Set(set.items.map((i) => i.id));
const augIds = new Set((set.augments ?? []).map((a) => a.id));
const unknown = new Map();
const miss = (kind, id) => unknown.set(`${kind}:${id}`, (unknown.get(`${kind}:${id}`) ?? 0) + 1);
const resolver = (ids, kind, base) => (id) => {
  if (ids.has(id)) return id;
  if (ids.has(aliases[id])) return aliases[id];
  const b = base?.(id);
  if (b && ids.has(b)) return b;
  miss(kind, id);
  return null;
};
const resolveUnit = resolver(champIds, '英雄', (id) => id.match(/^(\w+?\d+)_\w+$/)?.[1]);
const resolveItem = resolver(itemIds, '裝備');
const resolveAug = resolver(augIds, '海克斯');

fs.mkdirSync(CACHE, { recursive: true });
const MATCH_FILE = path.join(CACHE, 'matches.json');
const cache = read(MATCH_FILE, { setNumber: set.setNumber, matches: {} });
if (cache.setNumber !== set.setNumber) cache.matches = {};
cache.setNumber = set.setNumber;
const cutoff = Date.now() - o.keepDays * 86400_000;
for (const [id, m] of Object.entries(cache.matches)) if (m.t < cutoff) delete cache.matches[id];

const prevLadder = read(path.join(DATA, 'tw-ladder.json'), { players: [] });
const names = new Map(prevLadder.players.filter((p) => p.p && p.n).map((p) => [p.p, { n: p.n, g: p.g }]));
for (const m of Object.values(cache.matches)) for (const p of m.p ?? []) if (p.id && p.n) names.set(p.id, { n: p.n, g: p.g });

const community = read(path.join(DATA, 'community-comps.json'), { comps: [] });
const curPatch = String(Object.values(community.sources ?? {})[0]?.patch ?? '');
const patchOf = (v) => String(v ?? '').match(/Releases\/(\d+\.\d+)/)?.[1] ?? String(v ?? '').match(/(\d+\.\d+)/)?.[1] ?? curPatch;
for (const m of Object.values(cache.matches)) if (!m.skip && !m.v) m.v = curPatch;

function compact(match) {
  const info = match?.info;
  if (!info) return null;
  const queue = info.queueId ?? info.queue_id;
  if (queue !== RANKED_QUEUE) return { skip: true, t: info.game_datetime ?? Date.now() };
  if (info.tft_set_number && info.tft_set_number !== set.setNumber) return { skip: true, t: info.game_datetime ?? Date.now() };
  return {
    t: info.game_datetime ?? info.gameCreation ?? Date.now(),
    v: patchOf(info.game_version),
    p: info.participants.map((p) => ({
      id: p.puuid,
      n: p.riotIdGameName || undefined,
      g: p.riotIdTagline || undefined,
      pl: p.placement,
      lv: p.level,
      u: (p.units ?? []).map((u) => [u.character_id, u.tier, u.itemNames ?? u.items ?? []]),
      a: Array.isArray(p.augments) ? p.augments : undefined,
    })),
  };
}

const deadline = Date.now() + o.minutes * 60_000;
const TIERS = [
  ['C', 'CHALLENGER', '菁英'],
  ['GM', 'GRANDMASTER', '宗師'],
  ['M', 'MASTER', '大師'],
  ['D', 'DIAMOND', '鑽石'],
  ['E', 'EMERALD', '翡翠'],
  ['P', 'PLATINUM', '白金'],
  ['G', 'GOLD', '黃金'],
];
const APEX = new Set(['C', 'GM', 'M']);
const DIVS = ['I', 'II', 'III', 'IV'];
const tierIdx = (t) => TIERS.findIndex(([c]) => c === t);
const entry = (t, e) => (e.puuid ? { p: e.puuid, t, d: APEX.has(t) ? 0 : DIVS.indexOf(e.rank) + 1, lp: e.leaguePoints, w: e.wins, l: e.losses } : null);
const counts = {};
const all = [];

if (!o.offline) {
  console.log(`台服（${PLATFORM}）排行榜…`);
  const need = Math.max(o.players, o.ladder);
  for (const [t, name] of TIERS) {
    if (all.length >= need) break;
    if (APEX.has(t)) {
      const j = await riot(PLATFORM, `/tft/league/v1/${name.toLowerCase()}`, { queue: 'RANKED_TFT' });
      const list = (j?.entries ?? []).map((e) => entry(t, e)).filter(Boolean);
      counts[t] = list.length;
      all.push(...list);
      console.log(`  ${name}：${list.length} 人`);
      continue;
    }
    for (const div of DIVS) {
      if (all.length >= need) break;
      let n = 0;
      for (let page = 1; page <= 20; page++) {
        const j = await riot(PLATFORM, `/tft/league/v1/entries/${name}/${div}`, { queue: 'RANKED_TFT', page: String(page) });
        const list = (j ?? []).map((e) => entry(t, e)).filter(Boolean);
        all.push(...list);
        n += list.length;
        if (list.length < 200) break;
      }
      counts[`${t}${div}`] = n;
      console.log(`  ${name} ${div}：${n} 人`);
    }
  }
}

const top = all.sort((a, b) => tierIdx(a.t) - tierIdx(b.t) || a.d - b.d || b.lp - a.lp);
const shown = top.slice(0, o.ladder);
const crawled = top.slice(0, o.players);
const lowest = crawled.length ? TIERS[Math.max(...crawled.map((e) => tierIdx(e.t)))] : null;
const rankLabel = lowest ? (lowest[0] === 'C' ? '菁英' : `${lowest[2]}+`) : (prevLadder.statsRank ?? '高分段');

async function fillNames() {
  const need = shown.filter((e) => !names.has(e.p)).slice(0, o.names);
  if (!need.length) return 0;
  console.log(`  補查 ${need.length} 位玩家的 Riot ID…`);
  let n = 0;
  for (const e of need) {
    if (Date.now() > deadline + 10 * 60_000) break;
    if (names.has(e.p)) continue;
    try {
      const a = await riot(ACCOUNT_REGION, `/riot/account/v1/accounts/by-puuid/${e.p}`);
      if (a?.gameName) {
        names.set(e.p, { n: a.gameName, g: a.tagLine });
        n++;
      }
    } catch (err) {
      if (err.fatal) throw err;
    }
  }
  return n;
}

async function crawl() {
  if (o.ladderOnly) return { fetched: 0 };
  const players = crawled;
  const since = Math.floor((Date.now() - o.days * 86400_000) / 1000);
  const ids = new Set();
  console.log(`抓前 ${players.length} 名玩家最近 ${o.days} 天的對局…`);
  for (const e of players) {
    if (Date.now() > deadline) break;
    try {
      const list = await riot(REGION, `/tft/match/v1/matches/by-puuid/${e.p}/ids`, { start: '0', count: '20', startTime: String(since) });
      for (const id of list ?? []) if (!cache.matches[id]) ids.add(id);
    } catch (err) {
      if (err.fatal) throw err;
    }
  }
  console.log(`  有 ${ids.size} 場新對局，快取裡已有 ${Object.keys(cache.matches).length} 場`);
  let fetched = 0;
  for (const id of ids) {
    if (Date.now() > deadline) {
      console.log(`  時間到，先抓到這裡（還剩 ${ids.size - fetched} 場）`);
      break;
    }
    try {
      const c = compact(await riot(REGION, `/tft/match/v1/matches/${id}`));
      if (c) cache.matches[id] = c;
      fetched++;
      if (fetched % 200 === 0) {
        writeJson(MATCH_FILE, cache);
        console.log(`  已抓 ${fetched} 場`);
      }
    } catch (err) {
      if (err.fatal) throw err;
    }
  }
  writeJson(MATCH_FILE, cache);
  return { fetched };
}

let fetched = 0;
let named = 0;
if (!o.offline) {
  const [c, n] = await Promise.all([crawl(), fillNames()]);
  fetched = c.fetched;
  named = n;
  for (const m of Object.values(cache.matches)) for (const p of m.p ?? []) if (p.id && p.n && !names.has(p.id)) names.set(p.id, { n: p.n, g: p.g });
}

const ranked = Object.values(cache.matches).filter((m) => !m.skip && m.p?.length);
const patchCount = new Map();
for (const m of ranked) if (m.v) patchCount.set(m.v, (patchCount.get(m.v) ?? 0) + 1);
const lastSeen = new Map();
for (const m of ranked) if (m.v) lastSeen.set(m.v, Math.max(lastSeen.get(m.v) ?? 0, m.t));
const patches = [...patchCount.entries()].sort((a, b) => lastSeen.get(b[0]) - lastSeen.get(a[0]));
const patch = patches.find(([, n]) => n >= 100)?.[0] ?? patches[0]?.[0] ?? '';
const games = ranked.filter((m) => !patch || m.v === patch);

const refs = community.comps
  .filter((c) => c.source === 'metatft' && !c.partial && c.units.every((u) => champIds.has(u.id)) &&
    new Set(c.units.map((u) => u.id)).size === c.units.length)
  .sort((a, b) => (b.stats?.games ?? 0) - (a.stats?.games ?? 0))
  .map((c) => {
    const core = c.units.map((u) => u.id);
    const carries = c.units.filter((u) => u.items?.length).map((u) => u.id);
    return { id: c.id, core, carries };
  })
  .filter((r) => r.core.length >= (set.setNumber === 19 ? 7 : 4));

function classify(units) {
  const have = new Set(units);
  let best = null;
  for (const r of refs) {
    const hit = r.core.filter((u) => have.has(u)).length;
    if (hit < Math.max(4, Math.ceil(r.core.length * 0.6))) continue;
    if (r.carries.length && !r.carries.some((u) => have.has(u))) continue;
    const score = hit / r.core.length + hit * 0.001;
    if (!best || score > best.score) best = { id: r.id, score };
  }
  return best?.id ?? null;
}

const agg = new Map();
const byPlayer = new Map();
let boards = 0;
let matched = 0;
for (const m of games) {
  for (const p of m.p) {
    boards++;
    const units = p.u.map(([id, star, items]) => [resolveUnit(id), star, (items ?? []).map(resolveItem).filter(Boolean)]).filter(([id]) => id);
    const compId = classify(units.map(([id]) => id));
    if (!compId) continue;
    matched++;
    let a = agg.get(compId);
    if (!a) agg.set(compId, (a = { n: 0, place: 0, top4: 0, win: 0, items: new Map(), augs: new Map(), top4n: 0 }));
    a.n++;
    a.place += p.pl;
    if (p.pl <= 4) a.top4++;
    if (p.pl === 1) a.win++;
    if (p.pl <= 4) {
      a.top4n++;
      for (const [id, , items] of units) {
        if (!items.length) continue;
        let u = a.items.get(id);
        if (!u) a.items.set(id, (u = { n: 0, c: new Map() }));
        u.n++;
        for (const it of items) u.c.set(it, (u.c.get(it) ?? 0) + 1);
      }
      for (const raw of p.a ?? []) {
        const id = resolveAug(raw);
        if (id) a.augs.set(id, (a.augs.get(id) ?? 0) + 1);
      }
    }
    if (p.id) {
      let pc = byPlayer.get(p.id);
      if (!pc) byPlayer.set(p.id, (pc = new Map()));
      pc.set(compId, (pc.get(compId) ?? 0) + 1);
    }
  }
}

const topN = (map, n, min = 1) => [...map.entries()].filter(([, c]) => c >= min).sort((a, b) => b[1] - a[1]).slice(0, n);
const r3 = (x) => Math.round(x * 1000) / 1000;
const comps = {};
for (const [id, a] of agg) {
  if (a.n < o.minGames) continue;
  const items = {};
  for (const [u, s] of a.items) {
    if (s.n < Math.max(3, a.top4n * 0.25)) continue;
    items[u] = { n: s.n, top: topN(s.c, 5, 2) };
  }
  comps[id] = {
    games: a.n,
    avgPlace: Math.round((a.place / a.n) * 100) / 100,
    top4: r3(a.top4 / a.n),
    win: r3(a.win / a.n),
    playRate: r3(a.n / Math.max(1, boards)),
    items,
    augs: topN(a.augs, 6, 2),
  };
}

const now = new Date().toISOString();
const stats = {
  fetchedAt: now,
  setNumber: set.setNumber,
  platform: 'TW',
  rank: rankLabel,
  patch,
  days: o.keepDays,
  matches: games.length,
  boards,
  matched,
  hasAugments: games.some((m) => m.p.some((p) => p.a?.length)),
  comps,
};

if (games.length) {
  writeJson(path.join(DATA, 'tw-stats.json'), stats);
  console.log(`已寫入 tw-stats.json：${patch} 版 ${games.length} 場、${boards} 個盤面，${matched} 個對到 MetaTFT 陣容，${Object.keys(comps).length} 個陣容達 ${o.minGames} 場`);
} else {
  console.log('沒有可統計的對局，保留舊的 tw-stats.json');
}

if (shown.length) {
  const favComp = (puuid) => {
    const m = byPlayer.get(puuid);
    if (!m) return undefined;
    const [best] = topN(m, 1, 2);
    return best && comps[best[0]] ? best[0] : undefined;
  };
  const out = {
    fetchedAt: now,
    platform: 'TW',
    counts: { C: counts.C ?? 0, GM: counts.GM ?? 0, M: counts.M ?? 0 },
    statsRank: rankLabel,
    players: shown.map((e) => ({ p: e.p, ...(names.get(e.p) ?? {}), t: e.t, d: e.d || undefined, lp: e.lp, w: e.w, l: e.l, c: favComp(e.p) })),
  };
  writeJson(path.join(DATA, 'tw-ladder.json'), out);
  const noName = out.players.filter((p) => !p.n).length;
  console.log(`已寫入 tw-ladder.json：前 ${out.players.length} 名，最低到 ${TIERS[tierIdx(shown[shown.length - 1].t)][2]}（新查到 ${named} 個 Riot ID，還有 ${noName} 人沒有名字）`);
}

const ladderPlayers = shown.length ? shown : prevLadder.players;
const want = new Set(ladderPlayers.map((e) => e.p));
const history = new Map();
for (const m of ranked) {
  for (const p of m.p) {
    if (!want.has(p.id)) continue;
    let list = history.get(p.id);
    if (!list) history.set(p.id, (list = []));
    list.push([m, p]);
  }
}
const recent = {};
for (const [id, list] of history) {
  recent[id] = list
    .sort((a, b) => b[0].t - a[0].t)
    .slice(0, 10)
    .map(([m, p]) => {
      const units = p.u.map(([u, star, items]) => [resolveUnit(u), star, (items ?? []).map(resolveItem).filter(Boolean)]).filter(([u]) => u);
      const c = classify(units.map(([u]) => u));
      return { t: m.t, pl: p.pl, lv: p.lv, ...(c ? { c } : {}), u: units.map(([u, star, items]) => (items.length ? [u, star, items] : [u, star])) };
    });
}
if (Object.keys(recent).length) {
  writeJson(path.join(DATA, 'tw-players.json'), { fetchedAt: now, players: recent });
  const n = Object.values(recent).reduce((s, l) => s + l.length, 0);
  console.log(`已寫入 tw-players.json：${Object.keys(recent).length} 位玩家、共 ${n} 場最近對局`);
}

console.log(`本次呼叫 Riot API ${calls} 次，新抓 ${fetched} 場對局`);
if (unknown.size) {
  const list = [...unknown.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${k}×${n}`);
  console.log(`⚠️ 對不到 set.json 的 ID（前 15 個）：${list.join('、')}`);
}
