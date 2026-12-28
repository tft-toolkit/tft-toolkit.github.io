import { Fragment, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChampIcon } from '../components/Icons';
import { useGame } from '../data/SetDataContext';
import { compToBoard, encodeBoard } from '../lib/share';
import { coreUnits } from '../lib/comps';
import { useFilters } from '../lib/useFilters';
import { LADDER_TIERS, TW_PREFIX, rankText, tierLabel, useTwLadder, useTwPlayers, useTwStats, type LadderTier, type TwGame } from '../lib/tw';
import type { Comp } from '../types';

type Filter = 'all' | LadderTier;
const PAGE = 100;

export default function LadderPage() {
  const data = useGame();
  const ladder = useTwLadder();
  const tw = useTwStats();
  const [params, update] = useFilters();
  const q = params.get('q') ?? '';
  const shown = Math.max(PAGE, Number(params.get('limit')) || PAGE);
  const open = params.get('player');
  const compById = data.community?.byId;

  const ranked = useMemo(() => (ladder?.players ?? []).map((p, i) => ({ ...p, rank: i + 1 })), [ladder]);
  const tierCount = useMemo(() => {
    const m = new Map<LadderTier, number>();
    for (const p of ranked) m.set(p.t, (m.get(p.t) ?? 0) + 1);
    return m;
  }, [ranked]);
  const filters: Filter[] = ['all', ...LADDER_TIERS.filter((t) => tierCount.has(t))];
  const filter = filters.find((f) => f === params.get('tier')) ?? 'all';
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return ranked.filter((p) => (filter === 'all' || p.t === filter) && (!needle || `${p.n ?? ''}#${p.g ?? ''}`.toLowerCase().includes(needle)));
  }, [ranked, filter, q]);

  return (
    <div className="page ladder-page">
      <div className="page-head">
        <h1>台服排行榜</h1>
        <div className="seg">
          {filters.map((f) => (
            <button
              key={f}
              className={filter === f ? 'on' : ''}
              onClick={() => update({ tier: f === 'all' ? null : f, limit: null, player: null })}
            >
              {f === 'all' ? '全部' : tierLabel[f]}
              {f !== 'all' ? `（${tierCount.get(f)}）` : ''}
            </button>
          ))}
        </div>
      </div>

      {!ladder ? (
        <div className="banner">台服排行榜還沒準備好，每天更新一次。</div>
      ) : (
        <>
          <div className="banner">
            <span>
              資料來自 Riot 官方 API（台服積分模式），{new Date(ladder.fetchedAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })} 更新，每天一次。
              列出分數最高的前 {ranked.length} 名；目前菁英 {ladder.counts.C} 人、宗師 {ladder.counts.GM} 人、大師 {ladder.counts.M} 人。
              點玩家可以展開他最近 10 場積分對局；「常玩陣容」是從這些對局對到的陣容，點開可看台服統計，沒有台服樣本時改看全球資料。
            </span>
          </div>
          <div className="toolbar">
            <input
              className="search"
              type="search"
              placeholder="搜尋 Riot ID（名字#tag）"
              value={q}
              onChange={(e) => update({ q: e.target.value, limit: null, player: null })}
            />
            <span className="muted small">{rows.length} 位玩家</span>
          </div>
          <div className="ladder-table" role="table">
            <div className="ladder-row head" role="row">
              <span>名次</span>
              <span>段位</span>
              <span>玩家</span>
              <span className="num">分數</span>
              <span className="num">場數</span>
              <span>常玩陣容</span>
              <span />
            </div>
            {rows.slice(0, shown).map((p) => {
              const comp = p.c ? compById?.get(p.c) : undefined;
              const carry = comp && coreUnits(comp, data)[0];
              const champ = carry ? data.champ.get(carry.id) : undefined;
              return (
                <Fragment key={p.p}>
                <div className={`ladder-row t-${p.t} ${open === p.p ? 'open' : ''}`} role="row" onClick={() => update({ player: open === p.p ? null : p.p })}>
                  <span className="rank">{p.rank}</span>
                  <span>
                    <span className={`ladder-tier t-${p.t}`}>{rankText(p)}</span>
                  </span>
                  <span className="who">
                    {p.n ? (
                      <>
                        {p.n}
                        <span className="muted">#{p.g}</span>
                      </>
                    ) : (
                      <span className="muted">（還沒查到名字）</span>
                    )}
                  </span>
                  <span className="num lp">{p.lp.toLocaleString()}</span>
                  <span className="num muted">{(p.w + p.l).toLocaleString()}</span>
                  <span className="fav-comp">
                    {comp ? (
                      <Link to={`/?open=${encodeURIComponent(tw?.comps[comp.id] ? TW_PREFIX + comp.id : comp.id)}`} onClick={(e) => e.stopPropagation()}>
                        {champ && <ChampIcon c={champ} size={22} link={false} tip={false} />}
                        <span>{comp.name}</span>
                      </Link>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </span>
                  <span className="chev">{open === p.p ? '▴' : '▾'}</span>
                </div>
                {open === p.p && <PlayerGames puuid={p.p} />}
                </Fragment>
              );
            })}
          </div>
          {rows.length > shown && (
            <button className="ladder-more" onClick={() => update({ limit: String(shown + PAGE) })}>
              顯示更多（還有 {rows.length - shown} 位）
            </button>
          )}
        </>
      )}
    </div>
  );
}

const ago = (t: number) => {
  const h = Math.floor((Date.now() - t) / 3600_000);
  if (h < 1) return '不到 1 小時前';
  if (h < 24) return `${h} 小時前`;
  return `${Math.floor(h / 24)} 天前`;
};

function PlayerGames({ puuid }: { puuid: string }) {
  const data = useGame();
  const players = useTwPlayers();
  const tw = useTwStats();
  const navigate = useNavigate();
  const compById = data.community?.byId;
  const games = players?.players[puuid];

  if (!players) return <div className="ladder-games muted small">讀取對戰紀錄…</div>;
  if (!games?.length) return <div className="ladder-games muted small">還沒有抓到這位玩家最近的積分對局，每天會補抓。</div>;

  const openInBuilder = (g: TwGame) => {
    const ref = g.c ? compById?.get(g.c) : undefined;
    const comp = {
      units: g.u.map(([id, star, items]) => ({ id, star: star as 1 | 2 | 3, items: items ?? [], pos: ref?.units.find((x) => x.id === id)?.pos })),
    } as Comp;
    const board = compToBoard(comp, (id) => data.champ.get(id)?.stats.range ?? 1);
    navigate(`/builder?b=${encodeBoard(board)}`);
  };

  return (
    <div className="ladder-games">
      {games.map((g, i) => {
        const ref = g.c ? compById?.get(g.c) : undefined;
        const units = [...g.u].sort((a, b) => (data.champ.get(a[0])?.cost ?? 0) - (data.champ.get(b[0])?.cost ?? 0));
        return (
          <div key={i} className="lg-row">
            <span className={`lg-place p${g.pl}`}>#{g.pl}</span>
            <span className="lg-meta">
              <span className="lg-comp">
                {ref ? (
                  <Link to={`/?open=${encodeURIComponent(tw?.comps[ref.id] ? TW_PREFIX + ref.id : ref.id)}`}>{ref.name}</Link>
                ) : (
                  <span className="muted">其他陣容</span>
                )}
              </span>
              <span className="muted small">
                {ago(g.t)}・{g.lv} 級
              </span>
            </span>
            <span className="lg-units">
              {units.map(([id, star, items], j) => {
                const c = data.champ.get(id);
                return c ? <ChampIcon key={j} c={c} size={38} star={star} items={items} /> : null;
              })}
            </span>
            <button className="lg-use" onClick={() => openInBuilder(g)} title="在組隊模擬器打開這一場的陣容（站位依對到的陣容，其餘自動排）">
              用這套陣容
            </button>
          </div>
        );
      })}
    </div>
  );
}
