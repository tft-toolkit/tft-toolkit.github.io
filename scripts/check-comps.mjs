import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
try {
  const { buildCatalog, searchComps, coreUnits } = await server.ssrLoadModule('/src/lib/comps.ts');
  const { twGroups } = await server.ssrLoadModule('/src/lib/tw.ts');
  const trait = { id: 'slayer', name: '殺戮者', breakpoints: [2, 4, 6].map((min) => ({ min, style: 1 })) };
  const champions = Array.from({ length: 18 }, (_, i) => ({
    id: String(i), name: ['阿姆姆', '維爾戈', '犽凝', '姬亞娜'][i] ?? '英雄' + i, traits: i >= 1 && i <= 6 ? ['slayer'] : [],
  }));
  const data = {
    setNumber: 19, champions, traits: [trait], champ: new Map(champions.map((c) => [c.id, c])),
    trait: new Map([[trait.id, trait]]), item: new Map(),
  };
  const row = (id, name, ids, games = 20) => ({
    id, name, source: 'metatft', stats: { games, avgPlace: 4.3 },
    units: ids.map((key) => ({ id: String(key), items: key < 3 ? ['item'] : [] })),
  });
  const main = row('main', '殺戮者 維爾戈', [0, 1, 2, 3, 4, 5, 6], 100);
  const same = row('same', '殺戮者 犽凝', [6, 5, 4, 3, 2, 1, 0]);
  const flex = row('flex', '殺戮者 阿姆姆', [7, 1, 2, 3, 4, 5, 6]);
  const secondary = row('side', '重裝戰士 阿姆姆', [0, 1, 2, 10, 11, 12, 13]);
  const lower = row('lower', '殺戮者 犽凝', [1, 2, 3, 4, 8, 9, 10]);
  const short = row('short', '叛徒 葛雷夫', [0, 1, 2, 3, 4, 5]);
  const invalid = row('invalid', '缺角', [0, 1, 2, 3, 4, 5, 99]);
  const file = { setNumber: 19, comps: [same, secondary, short, lower, flex, invalid, main] };
  const catalog = buildCatalog(file, data);
  assert.equal(catalog.comps.length, 3);
  assert.equal(catalog.byId.size, 5);
  const focused = searchComps(catalog.groups, ' 殺戮者 ', data);
  assert.equal(focused.threshold, 6);
  assert.equal(focused.results.length, 1);
  assert.equal(focused.results[0][0], main);
  assert.equal(focused.results[0].length, 3);
  assert.equal(searchComps(catalog.groups, '殺戮者', data, true).results.length, 3);
  assert.equal(searchComps(catalog.groups, '姬雅娜', data).results.length, 2);
  assert.equal(searchComps(catalog.groups, '犽凝', data).results.find((g) => g.includes(main))[0], same);
  assert.equal(searchComps([[secondary]], '殺戮者', data).hasMain, false);
  assert.equal(catalog.groups.find((g) => g.includes(main))[0], main);
  assert.equal(coreUnits(main, data)[0].id, '1');
  assert.equal(main.stats.games, 100);
  const local = { games: 37, avgPlace: 4.8, augs: [], items: {} };
  const tw = twGroups(catalog, { setNumber: 19, comps: { same: local, short: local } });
  assert.equal(tw.length, 1);
  assert.equal(tw[0][0].id, 'tw-same');
  assert.equal(tw[0][0].stats.games, local.games);
  assert.equal(tw[0][0].tier, 'C');
  assert.equal(searchComps([[short]], '葛雷夫', data).results.length, 1);

  const read = (dir, file) => JSON.parse(readFileSync(join(dir, file + '.json'), 'utf8'));
  const set = read('public/data', 'set');
  const raw = read(process.argv[2] ?? 'public/data', 'community-comps');
  const checked = buildCatalog(raw, set);
  assert.ok(checked.comps.length);
  const rosters = checked.comps.map((c) => c.source + ':' + c.units.map((u) => u.id).sort().join(','));
  assert.equal(new Set(rosters).size, rosters.length);
  assert.equal(checked.groups.flat().length, checked.byId.size);
  console.log(`${raw.sources.metatft?.patch} · 來源 ${raw.comps.length} 套，保留 ${checked.byId.size} 種配置，排行顯示 ${checked.comps.length} 套`);
  for (const group of checked.groups.filter((g) => g.length > 1)) console.log(group.map((c) => c.name).join(' / '));
} finally {
  await server.close();
}
