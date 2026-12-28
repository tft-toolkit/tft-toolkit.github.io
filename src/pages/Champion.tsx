import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChampIcon, Desc, ItemIcon, LockIcon, placeClass, TraitTip, unlockText } from '../components/Icons';
import { Tooltip } from '../components/Tooltip';
import { useGame } from '../data/SetDataContext';
import { BOARD_COLS, BOARD_ROWS } from '../lib/share';
import type { Comp, ItemCategory, UnitDetailStats } from '../types';

const pct = (v?: number, d = 1) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`;
const STAR = ['', '★', '★★', '★★★', '★★★★'];

export default function ChampionPage() {
  const { id = '' } = useParams();
  const data = useGame();
  const navigate = useNavigate();
  const c = data.champ.get(decodeURIComponent(id));
  const st = c ? data.unitStats?.units[c.id] : undefined;

  const comps = useMemo(() => {
    if (!c) return [] as Comp[];
    const groups = data.community?.groups ?? [];
    return groups
      .flatMap((group) => group.find((comp) => comp.units.some((unit) => unit.id === c.id)) ?? [])
      .sort((a, b) => (a.stats?.avgPlace ?? 9) - (b.stats?.avgPlace ?? 9))
      .slice(0, 8);
  }, [c, data]);

  if (!c) {
    return (
      <div className="page">
        <p className="empty">找不到這名英雄。</p>
        <Link to="/db">回資料查詢</Link>
      </div>
    );
  }

  const traits = c.traits.map((t) => data.trait.get(t)).filter((t): t is NonNullable<typeof t> => !!t);
  const posMax = Math.max(0, ...(st?.positions ?? []).map((p) => p.share));
  const posShare = new Map((st?.positions ?? []).map((p) => [p.pos, p.share]));
  const topPos = st?.positions?.length ? [...st.positions].sort((a, b) => b.share - a.share)[0].pos : null;
  const rowName = topPos == null ? '' : ['前排', '第二排', '第三排', '後排'][Math.floor(topPos / BOARD_COLS)];

  return (
    <div className="page champ-page">
      <div className="page-head">
        <button className="back-btn" onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/db', { replace: true }))}>
          ‹ 返回
        </button>
        <h1>{c.name}</h1>
      </div>

      <div className="champ-layout">
        <div className="champ-side">
          <section className={`panel champ-card cost-${c.cost}`}>
            <div className="champ-hero" style={c.splash ? { backgroundImage: `url(${c.splash})` } : undefined}>
              <div className="champ-hero-text">
                <b>{c.name}</b>
                <span className={`cost-text-${c.cost}`}>{c.cost} 費{c.cost > 5 ? '（解鎖）' : ''}</span>
                <div className="champ-hero-traits">
                  {traits.map((t) => (
                    <Tooltip key={t.id} content={<TraitTip t={t} />}>
                      <span className="mini-trait">
                        <img src={t.icon} alt="" />
                        {t.name}
                      </span>
                    </Tooltip>
                  ))}
                </div>
              </div>
            </div>

            {c.unlock && (
              <div className="tip-unlock big">
                <LockIcon size={14} />
                <div>
                  <b>需要解鎖</b>
                  <div>{unlockText(c)}</div>
                </div>
              </div>
            )}

            {c.ability.name ? (
              <div className="champ-ability">
                <div className="tip-sub">
                  {c.ability.name}
                  <span className="muted"> · 魔力 {c.stats.initialMana}/{c.stats.mana}</span>
                </div>
                <Desc text={c.ability.desc} />
              </div>
            ) : (
              <p className="muted small">尚無技能資料</p>
            )}
            {c.stats.hp > 0 && (
              <div className="stat-grid">
                <span>生命<b>{c.stats.hp}</b></span>
                <span>物攻<b>{c.stats.ad}</b></span>
                <span>攻速<b>{c.stats.as}</b></span>
                <span>護甲<b>{c.stats.armor}</b></span>
                <span>魔防<b>{c.stats.mr}</b></span>
                <span>射程<b>{c.stats.range}</b></span>
              </div>
            )}
          </section>

          {st?.avgPlace != null && (
            <section className="panel">
              <h3>{c.name} 數據</h3>
              <div className="big-stats">
                <div>
                  <b className={placeClass(st.avgPlace)}>{st.avgPlace.toFixed(2)}</b>
                  <span className="muted">平均名次</span>
                </div>
                <div>
                  <b>{pct(st.top4)}</b>
                  <span className="muted">前四率</span>
                </div>
                <div>
                  <b>{pct(st.win)}</b>
                  <span className="muted">吃雞率</span>
                </div>
                <div>
                  <b>{st.pick != null ? st.pick.toFixed(2) : '—'}</b>
                  <span className="muted">每場出場</span>
                </div>
              </div>
              {st.stars && st.stars.length > 0 && (
                <table className="stat-table">
                  <thead>
                    <tr><th>星級</th><th>平均名次</th><th>前四</th><th>場次</th></tr>
                  </thead>
                  <tbody>
                    {st.stars.map((s) => (
                      <tr key={s.star}>
                        <td className="star-cell">{STAR[s.star] ?? s.star}</td>
                        <td className={placeClass(s.avgPlace)}>{s.avgPlace.toFixed(2)}</td>
                        <td>{pct(s.top4)}</td>
                        <td className="muted">{s.games.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}

          {st?.positions && st.positions.length > 0 && (
            <section className="panel">
              <h3>站位</h3>
              <div className="muted small">{c.name} 最常放在{rowName}（顏色越亮越常見）。</div>
              <div className="board mini heat">
                {Array.from({ length: BOARD_ROWS }, (_, r) => (
                  <div key={r} className={`hex-row ${r % 2 ? 'odd' : ''}`}>
                    {Array.from({ length: BOARD_COLS }, (_, col) => {
                      const pos = r * BOARD_COLS + col;
                      const share = posShare.get(pos) ?? 0;
                      const top = pos === topPos;
                      return (
                        <div key={col} className={`hex-cell ${top ? `filled cost-${c.cost}` : ''}`} title={share ? `${(share * 100).toFixed(1)}%` : ''}>
                          <div className="hex-inner" style={!top && share ? { background: `rgba(255, 196, 70, ${0.15 + 0.75 * (share / posMax)})` } : undefined}>
                            {top && <img src={c.icon} alt={c.name} />}
                          </div>
                          {share >= 0.03 && <div className="heat-pct">{Math.round(share * 100)}%</div>}
                        </div>
                      );
                    })}
                  </div>
                ))}
                <div className="board-hint">↑ 前排（靠近對手）</div>
              </div>
            </section>
          )}
        </div>

        <div className="champ-main">
          {!st && (
            <div className="banner">
              暫無這名英雄的統計資料，請等下一次資料更新後再查看推薦出裝與熱門道具。
            </div>
          )}

          {st?.builds && st.builds.length > 0 && (
            <section className="panel">
              <h3>推薦出裝</h3>
              <div className="muted small">三件套組合，依平均名次排序；名次變動為與 {c.name} 平均的差（負數較好）。</div>
              <table className="stat-table builds">
                <thead>
                  <tr><th>出裝</th><th>平均名次</th><th>名次變動</th><th>前四</th><th>出場率</th></tr>
                </thead>
                <tbody>
                  {st.builds.map((b, i) => (
                    <tr key={i}>
                      <td>
                        <span className="build-items">
                          {b.items.map((id, j) => {
                            const it = data.item.get(id);
                            return it ? <ItemIcon key={j} it={it} size={32} /> : null;
                          })}
                        </span>
                      </td>
                      <td className={placeClass(b.avgPlace)}>{b.avgPlace.toFixed(2)}</td>
                      <td className={b.delta <= 0 ? 'place-good' : 'place-bad'}>{signed(b.delta)}</td>
                      <td>{pct(b.top4)}</td>
                      <td className="muted">{pct(b.share)}<small> · {b.games.toLocaleString()}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {st?.items && st.items.length > 0 && <ItemRanking items={st.items} name={c.name} />}

          {comps.length > 0 && (
            <section className="panel">
              <h3>包含 {c.name} 的陣容</h3>
              <div className="champ-comps">
                {comps.map((comp) => (
                  <button key={comp.id} className="champ-comp" onClick={() => navigate(`/?open=${encodeURIComponent(comp.id)}`)}>
                    <span className={`tier-letter small tier-${comp.tier}`}>{comp.tier}</span>
                    <span className="champ-comp-name">
                      {comp.name}
                      {comp.style && <span className="tag">{comp.style}</span>}
                    </span>
                    <span className="champ-comp-units">
                      {comp.units.map((u, i) => {
                        const ch = data.champ.get(u.id);
                        return ch ? <ChampIcon key={i} c={ch} size={26} tip={false} link={false} /> : null;
                      })}
                    </span>
                    {comp.stats && <b className={placeClass(comp.stats.avgPlace)}>{comp.stats.avgPlace.toFixed(2)}</b>}
                  </button>
                ))}
              </div>
            </section>
          )}

          {data.unitStats && st && (
            <p className="muted small">
              統計來自 MetaTFT（{data.unitStats.patch} 版、{data.unitStats.rank}、最近 {data.unitStats.days} 天），
              {new Date(data.unitStats.fetchedAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })} 擷取。
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

type ItemRow = NonNullable<UnitDetailStats['items']>[number];
type RankTab = ItemCategory | 'all';
const RANK_TABS: { key: RankTab; label: string }[] = [
  { key: 'completed', label: '成裝' },
  { key: 'artifact', label: '神器' },
  { key: 'radiant', label: '光明裝備' },
  { key: 'emblem', label: '徽章' },
  { key: 'special', label: '特殊道具' },
  { key: 'component', label: '散件' },
  { key: 'all', label: '全部' },
];
const LOW_SAMPLE = 100;

function ItemRanking({ items, name }: { items: ItemRow[]; name: string }) {
  const data = useGame();
  const [tab, setTab] = useState<RankTab>('completed');
  const [sort, setSort] = useState<'games' | 'avg'>('games');
  const rows = items
    .map((x) => ({ ...x, it: data.item.get(x.id) }))
    .filter((x): x is typeof x & { it: NonNullable<typeof x.it> } => !!x.it);
  const count = (k: RankTab) => (k === 'all' ? rows.length : rows.filter((x) => x.it.category === k).length);
  const tabs = RANK_TABS.filter((t) => count(t.key) > 0);
  const cur = tabs.some((t) => t.key === tab) ? tab : tabs[0]?.key ?? 'all';
  const list = rows
    .filter((x) => cur === 'all' || x.it.category === cur)
    .sort((a, b) =>
      sort === 'games'
        ? b.games - a.games
        : 
          Number(a.games < LOW_SAMPLE) - Number(b.games < LOW_SAMPLE) || a.avgPlace - b.avgPlace,
    );
  return (
    <section className="panel">
      <div className="rank-head">
        <h3>熱門道具</h3>
        <div className="seg small">
          <button className={sort === 'games' ? 'on' : ''} onClick={() => setSort('games')}>依出場</button>
          <button className={sort === 'avg' ? 'on' : ''} onClick={() => setSort('avg')}>依平均名次</button>
        </div>
      </div>
      <div className="seg small rank-tabs">
        {tabs.map((t) => (
          <button key={t.key} className={cur === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>
            {t.label}（{count(t.key)}）
          </button>
        ))}
      </div>
      <table className="stat-table">
        <thead>
          <tr><th>#</th><th>道具</th><th>平均名次</th><th>名次變動</th><th>前四</th><th>帶的比例</th></tr>
        </thead>
        <tbody>
          {list.map((x, i) => (
            <tr key={x.id} className={x.games < LOW_SAMPLE ? 'low-sample' : ''}>
              <td className="muted">{i + 1}</td>
              <td>
                <span className="item-cell">
                  <ItemIcon it={x.it} size={28} />
                  {x.it.name}
                </span>
              </td>
              <td className={placeClass(x.avgPlace)}>{x.avgPlace.toFixed(2)}</td>
              <td className={x.delta <= 0 ? 'place-good' : 'place-bad'}>{signed(x.delta)}</td>
              <td>{pct(x.top4)}</td>
              <td className="muted">
                {x.share != null ? pct(x.share, 2) : '—'}
                <small> · {x.games.toLocaleString()} 場</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="muted small">
        「帶的比例」是 {name} 出場時帶這件裝備的比例；名次變動是與 {name} 平均名次的差（負數較好）。少於 {LOW_SAMPLE} 場的樣本以淡色顯示，參考就好。
      </div>
    </section>
  );
}
