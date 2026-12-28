import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AugmentIcon, ChampIcon, ChampTip, ItemTip, TraitBadge, TraitTip } from '../components/Icons';
import { Tooltip } from '../components/Tooltip';
import { styleClass } from '../lib/traits';
import { useGame } from '../data/SetDataContext';
import { DEMO_COMPS } from '../data/demoComps';
import { BOARD_COLS, BOARD_ROWS, compToBoard, encodeBoard } from '../lib/share';
import { useFavorites, useMyComps } from '../lib/storage';
import { copyText, encodeTeamCode } from '../lib/teamcode';
import { buildGuide, relatedAugments, type GuidePart } from '../lib/guide';
import { computeTraits } from '../lib/traits';
import { desktop, shareUrl } from '../lib/desktop';
import { compAugments, useAugmentStats, useLockedComp } from '../lib/overlay';
import { trendOf, useHistory, type HistFile } from '../lib/history';
import { coreUnits, searchComps } from '../lib/comps';
import { useFilters } from '../lib/useFilters';
import { hasScrollPosition } from '../lib/scroll';
import { TW_PREFIX, twGroups, useTwStats } from '../lib/tw';
import type { Comp, Tier } from '../types';

const TIERS: Tier[] = ['S', 'A', 'B', 'C', 'D', 'X'];

type Source = 'metatft' | 'tw' | 'opgg' | 'demo' | 'custom' | 'fav';
type Sort = 'tier' | 'avgPlace' | 'playRate' | 'top4';

const pct = (v?: number) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);

export default function CompsPage() {
  const data = useGame();
  const { comps: myComps, remove, replaceAll } = useMyComps();
  const community = data.community;
  const communityCount = (s: string) => community?.comps.filter((c) => c.source === s).length ?? 0;
  const { favs, isFav, toggle: toggleFav } = useFavorites();
  const [params, changeFilters] = useFilters();
  const { key } = useLocation();
  const open = params.get('open');
  const tw = useTwStats();
  const hist = useHistory();
  const twList = useMemo(() => twGroups(community, tw), [community, tw]);
  const resolveSource = (): Source => {
    const src = params.get('src');
    if (src === 'fav' || src === 'custom' || src === 'demo' || src === 'tw' || src === 'opgg' || src === 'metatft') return src;
    if (open?.startsWith(TW_PREFIX)) return 'tw';
    if (open) {
      const hit = community?.byId.get(open);
      if (hit) return hit.source === 'opgg' ? 'opgg' : 'metatft';
      if (myComps.some((c) => c.id === open)) return 'custom';
      if (DEMO_COMPS.some((c) => c.id === open)) return 'demo';
      if (favs.some((c) => c.id === open)) return 'fav';
    }
    return communityCount('metatft') ? 'metatft' : communityCount('opgg') ? 'opgg' : 'demo';
  };
  const source = resolveSource();
  const q = params.get('q') ?? '';
  const style = params.get('style') ?? '';
  const requestedSort = params.get('sort');
  const sort: Sort = requestedSort === 'playRate' || requestedSort === 'top4' || requestedSort === 'avgPlace' ? requestedSort : 'tier';
  const broad = params.get('all') === '1';
  const update = (changes: Record<string, string | null>) => changeFilters({ src: source, ...changes });
  const pickSource = (src: Source) => update({ src, open: null, style: null, all: null });
  const resetFilters = () => update({ q: null, style: null, open: null, all: null });
  const [toast, setToast] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const copyCode = async (c: Comp) => {
    const code = encodeTeamCode(c.units, data);
    setToast((await copyText(code)) ? '已複製陣容碼：到遊戲的隊伍規劃器按「貼上」' : '請手動複製陣容碼');
  };
  const copyShare = async (c: Comp) => {
    const board = compToBoard(c, (id) => data.champ.get(id)?.stats.range ?? 1);
    const url = shareUrl(`/builder?b=${encodeBoard(board)}`);
    setToast((await copyText(url)) ? '已複製分享連結' : '複製失敗');
  };

  const lineups = useMemo(() => {
    if (source === 'tw') return twList;
    if (source === 'metatft' || source === 'opgg') return community?.groups.filter(([c]) => c.source === source) ?? [];
    const list = source === 'demo' ? DEMO_COMPS : source === 'fav' ? favs : myComps;
    return list.map((c) => [c]);
  }, [source, twList, community, favs, myComps]);
  const srcInfo = source === 'metatft' || source === 'opgg' ? community?.sources[source] : undefined;
  const styles = useMemo(() => [...new Set(lineups.flat().map((c) => c.style).filter(Boolean))] as string[], [lineups]);
  const { results, trait, threshold, extra, hasMain } = useMemo(() => {
    const eligible = style ? lineups.map((g) => g.filter((c) => c.style === style)).filter((g) => g.length) : lineups;
    return searchComps(eligible, q, data, broad);
  }, [lineups, style, q, data, broad]);
  const sorted = useMemo(() => {
    const rows = results.map((options) => ({ comp: options.find((c) => c.id === open) ?? options[0], options }));
    return rows.sort(({ options: [a] }, { options: [b] }) => {
      if (sort === 'playRate') return (b.stats?.games ?? b.stats?.playRate ?? 0) - (a.stats?.games ?? a.stats?.playRate ?? 0);
      if (sort === 'top4') return (b.stats?.top4 ?? 0) - (a.stats?.top4 ?? 0);
      if (sort === 'tier' && (source === 'fav' || source === 'custom' || source === 'demo')) return 0;
      return (a.stats?.avgPlace ?? 9) - (b.stats?.avgPlace ?? 9);
    });
  }, [results, open, sort, source]);
  const missing = !!open && !sorted.some(({ comp }) => comp.id === open);
  useEffect(() => {
    if (!open || missing || hasScrollPosition(key)) return;
    const row = document.getElementById(`comp-${open}`);
    row?.scrollIntoView({ block: 'start' });
  }, [open, missing, key, hist]);

  const navigate = useNavigate();
  const openInBuilder = (c: Comp) => {
    const board = compToBoard(c, (id) => data.champ.get(id)?.stats.range ?? 1);
    navigate(`/builder?b=${encodeBoard(board)}&from=${encodeURIComponent(c.id)}`);
  };

  const exportMine = () => {
    const blob = new Blob([JSON.stringify(myComps, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'my-comps.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importMine = async (f: File) => {
    try {
      const arr = JSON.parse(await f.text());
      if (!Array.isArray(arr)) throw new Error('格式錯誤');
      const merged = [...arr.map((c: Comp) => ({ ...c, source: 'custom' as const })), ...myComps];
      const seen = new Set<string>();
      replaceAll(merged.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true))));
    } catch (e) {
      alert(`匯入失敗：${e}`);
    }
  };

  const groups = sort === 'tier' ? TIERS.map((t) => [t, sorted.filter(({ options }) => options[0].tier === t)] as const) : [['', sorted] as const];

  return (
    <div className="page">
      <div className="page-head">
        <h1>{source === 'fav' ? '★ 我的最愛' : source === 'custom' ? '我的陣容' : '陣容排行'}</h1>
        <div className="seg">
          {communityCount('metatft') > 0 && (
            <button className={source === 'metatft' ? 'on' : ''} onClick={() => pickSource('metatft')}>
              MetaTFT
            </button>
          )}
          {(twList.length > 0 || source === 'tw') && (
            <button className={source === 'tw' ? 'on' : ''} onClick={() => pickSource('tw')} title={`Riot 官方資料：台服${tw?.rank ?? '高分段'}玩家的對局`}>
              台服{tw?.rank ?? '高分段'}
            </button>
          )}
          {communityCount('opgg') > 0 && (
            <button className={source === 'opgg' ? 'on' : ''} onClick={() => pickSource('opgg')}>
              OP.GG
            </button>
          )}
          <button className={source === 'demo' ? 'on' : ''} onClick={() => pickSource('demo')}>示範陣容</button>
        </div>
      </div>

      {srcInfo && community && (
        <div className="banner">
          <span>
            資料來自{' '}
            <a href={srcInfo.url} target="_blank" rel="noreferrer">
              {srcInfo.name}
            </a>
            （{srcInfo.patch} 版{srcInfo.rank ? `，${srcInfo.rank}` : ''}），
            {community.fetchedAt ? new Date(community.fetchedAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' }) : community.snapshotAt} 擷取。{srcInfo.note}
          </span>
        </div>
      )}
      {source === 'tw' && (
        <div className="banner">
          {tw ? (
            <span>
              資料來自 Riot 官方 API：台服分數最高的{tw.rank}玩家最近 {tw.days} 天的 {tw.matches.toLocaleString()} 場積分對局（{tw.patch} 版），
              {new Date(tw.fetchedAt).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' })} 更新。陣容分類沿用 MetaTFT 的陣容，
              共 {tw.matched.toLocaleString()} / {tw.boards.toLocaleString()} 個盤面對得上；出裝是這些陣容拿到前四的玩家最常做的裝備{tw.hasAugments ? '，海克斯是他們最常選的' : ''}。
              樣本比全球少，場次少的陣容數字會跳動比較大。
            </span>
          ) : (
            <span>台服資料還沒準備好，每天更新一次。</span>
          )}
        </div>
      )}
      {source === 'demo' && (
        <div className="banner warn">
          以下為依羈絆手動編排的<b>示範陣容</b>，評級<b>不是</b>實際勝率統計。要看真實主流陣容請切到 MetaTFT，或自己整理後存成「我的陣容」。
        </div>
      )}
      {source === 'fav' && (
        <div className="banner">
          按陣容右側的 ☆ 加入最愛。最愛存的是當時的陣容內容，之後每日資料更新也不會消失；統計數字是加入當下的數值。
        </div>
      )}
      {source === 'custom' && (
        <div className="banner">
          在「組隊模擬器」排好陣容後按「存成我的陣容」。資料存在這個瀏覽器，可匯出／匯入 JSON 分享給朋友。
          <span className="banner-actions">
            <button onClick={exportMine} disabled={!myComps.length}>匯出</button>
            <button onClick={() => fileRef.current?.click()}>匯入</button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importMine(e.target.files[0])} />
          </span>
        </div>
      )}

      <div className="toolbar">
        <input className="search" placeholder="搜尋英雄、羈絆或陣容名稱" type="search" aria-label="搜尋陣容" value={q} onChange={(e) => update({ q: e.target.value, open: null, all: null })} />
        <div className="chips">
          <button className={!style ? 'chip on' : 'chip'} onClick={() => update({ style: null, open: null })}>全部打法</button>
          {styles.map((s) => (
            <button key={s} className={style === s ? 'chip on' : 'chip'} onClick={() => update({ style: s === style ? null : s, open: null })}>{s}</button>
          ))}
        </div>
        <label className="sort">
          排序
          <select value={sort} onChange={(e) => update({ sort: e.target.value, open: null })}>
            <option value="tier">評級</option>
            <option value="avgPlace">平均名次</option>
            <option value="top4">前四率</option>
            <option value="playRate">熱門度</option>
          </select>
        </label>
      </div>

      {(q || style) && (
        <div className="comp-filter-status">
          <span role="status">
            {trait && threshold > 0 && (broad ? `已啟動「${trait.name}」的陣容` : `${hasMain ? '主羈絆' : '最高啟動階級'} · ${threshold} ${trait.name}`)}
            {trait && threshold > 0 ? ' · ' : ''}{sorted.length} 套
          </span>
          {trait && extra > 0 && (
            <button className="chip" onClick={() => update({ all: broad ? null : '1', open: null })}>
              {broad ? (hasMain ? '只看主羈絆' : '只看最高階級') : '也看其他階級與副羈絆'}
            </button>
          )}
          <button className="link-btn" onClick={resetFilters}>清除篩選</button>
        </div>
      )}
      {missing && (source !== 'tw' || tw) && (
        <div className="banner warn">
          這套陣容已下榜、配置不完整，或不符合目前篩選。
          <button className="small-btn" onClick={resetFilters}>返回完整列表</button>
        </div>
      )}
      {sorted.length === 0 && (source !== 'tw' || tw) && (
        <div className="empty">{q || style ? '沒有符合條件的陣容。' : source === 'fav' ? '還沒收藏陣容，點陣容旁的 ☆ 就能加入。' : source === 'custom' ? '還沒有自訂陣容。' : '目前沒有可顯示的完整陣容。'}</div>
      )}

      {groups.map(([tier, comps]) =>
        comps.length === 0 ? null : (
          <section key={tier || 'all'} className="tier-group">
            {comps.map(({ comp: c, options }) => (
              <CompRow
                key={options[0].id}
                hist={hist}
                comp={c}
                open={open === c.id}
                options={options}
                onToggle={() => update({ open: open === c.id ? null : c.id })}
                onSwitch={(id) => update({ open: id })}
                onOpenBuilder={() => openInBuilder(c)}
                onDelete={c.source === 'custom' ? () => confirm(`刪除「${c.name}」？`) && remove(c.id) : undefined}
                fav={isFav(c.id)}
                onFav={() => {
                  setToast(isFav(c.id) ? `已從最愛移除「${c.name}」` : `已加入最愛「${c.name}」`);
                  toggleFav(c);
                }}
                onCopyCode={() => copyCode(c)}
                onCopyShare={() => copyShare(c)}
              />
            ))}
          </section>
        ),
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

const CodeIcon = () => (
  <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
    <path fill="currentColor" d="M5 2h7a2 2 0 0 1 2 2v7h-1.5V4a.5.5 0 0 0-.5-.5H5V2Zm-2 3h7a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm.5 1.5v7h6v-7h-6Z" />
  </svg>
);

function OverlayLockButton({ comp }: { comp: Comp }) {
  const [locked, setLocked] = useLockedComp();
  if (!desktop?.overlay) return null;
  const on = locked?.id === comp.id;
  return (
    <button
      className={on ? 'lock-on' : ''}
      title="遊戲內小視窗會顯示這個陣容的主力、出裝和散件（Ctrl+Alt+Q 叫出／隱藏）"
      onClick={() => {
        setLocked(comp);
        desktop?.overlay?.show(true);
      }}
    >
      {on ? '📌 已鎖定到遊戲內' : '📌 鎖定到遊戲內'}
    </button>
  );
}

function CompRow({
  comp, hist, options, onSwitch, open, onToggle, onOpenBuilder, onDelete, fav, onFav, onCopyCode, onCopyShare,
}: {
  comp: Comp;
  hist: HistFile | null;
  options: Comp[];
  onSwitch: (id: string) => void;
  open: boolean;
  onToggle: () => void;
  onOpenBuilder: () => void;
  onDelete?: () => void;
  fav: boolean;
  onFav: () => void;
  onCopyCode: () => void;
  onCopyShare: () => void;
}) {
  const data = useGame();
  const traits = useMemo(() => computeTraits(comp.units, data).filter((t) => t.active), [comp, data]);
  const units = useMemo(
    () => [...comp.units].sort((a, b) => (data.champ.get(a.id)?.cost ?? 0) - (data.champ.get(b.id)?.cost ?? 0)),
    [comp, data],
  );
  const carries = coreUnits(comp, data);
  const today = String(data.community?.fetchedAt ?? data.community?.snapshotAt ?? '').slice(0, 10);
  const trend = useMemo(() => trendOf(comp, hist, today), [comp, hist, today]);

  return (
    <div className={`comp-row ${open ? 'open' : ''}`} id={`comp-${comp.id}`}>
      <div className="comp-main" onClick={onToggle}>
        <div className={`tier-letter tier-${comp.tier}`}>{comp.tier}</div>
        <div className="comp-info">
          <div className="comp-title">
            <button className="comp-name" aria-expanded={open} onClick={(e) => { e.stopPropagation(); onToggle(); }}>{comp.name}</button>
            {options.length > 1 && <span className="tag comp-variants">{options.length} 種配置</span>}
            {comp.style && <span className="tag">{comp.style}</span>}
            {comp.source === 'demo' && <span className="tag demo">示範</span>}
            {trend?.isNew && <span className="trend new" title={`${trend.since} 的排行沒有這個陣容`}>新上榜</span>}
            {trend?.delta != null && Math.abs(trend.delta) >= 0.03 && (
              <span className={`trend ${trend.delta < 0 ? 'up' : 'down'}`} title={`跟 ${trend.since} 比，平均名次 ${trend.delta > 0 ? '+' : ''}${trend.delta.toFixed(2)}`}>
                {trend.delta < 0 ? '▲' : '▼'} {Math.abs(trend.delta).toFixed(2)}
              </span>
            )}
            {trend?.prevTier && trend.prevTier !== comp.tier && (
              <span className="trend tier" title={`${trend.since} 是 ${trend.prevTier} 級`}>
                {trend.prevTier}→{comp.tier}
              </span>
            )}
          </div>
          <div className="comp-traits">
            {traits.map((t) => (
              <TraitBadge key={t.trait.id} state={t} compact />
            ))}
          </div>
        </div>
        <div className="comp-units">
          {units.map((u, i) => {
            const c = data.champ.get(u.id);
            return c ? <ChampIcon key={i} c={c} size={46} star={u.star} items={u.items} /> : null;
          })}
        </div>
        {comp.stats ? (
          <div className="comp-stats">
            <div><span className="muted">平均名次</span><b>{comp.stats.avgPlace.toFixed(2)}</b></div>
            <div><span className="muted">前四</span><b>{pct(comp.stats.top4)}</b></div>
            <div><span className="muted">吃雞</span><b>{pct(comp.stats.win)}</b></div>
            {comp.stats.games != null ? (
              <div><span className="muted">場次</span><b>{comp.stats.games.toLocaleString()}</b></div>
            ) : (
              <div><span className="muted">出現率</span><b>{pct(comp.stats.playRate)}</b></div>
            )}
          </div>
        ) : (
          <div className="comp-stats empty-stats muted">無統計</div>
        )}
        <div className="row-tools" onClick={(e) => e.stopPropagation()}>
          <button className={`icon-btn ${fav ? 'on' : ''}`} title={fav ? '從最愛移除' : '加入最愛'} onClick={onFav}>
            {fav ? '★' : '☆'}
          </button>
          <button className="icon-btn" title="複製陣容碼（貼到遊戲的隊伍規劃器）" onClick={onCopyCode}>
            <CodeIcon />
          </button>
        </div>
        <div className="chev">{open ? '▴' : '▾'}</div>
      </div>
      {open && (
        <div className="comp-detail">
          {options.length > 1 && (
            <div className="comp-options">
              <div className="small muted">相近配置 · 各自顯示出裝、站位與統計</div>
              <div className="chips">
                {options.map((c) => (
                  <button key={c.id} className={c.id === comp.id ? 'chip on' : 'chip'} aria-pressed={c.id === comp.id} onClick={() => onSwitch(c.id)}>
                    {c.name} · {c.style} · {c.stats?.games?.toLocaleString()} 場
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="detail-cols">
            <div>
              <h4>核心裝備</h4>
              {carries.length === 0 && <div className="muted">未指定</div>}
              {carries.map((u, i) => {
                const c = data.champ.get(u.id);
                if (!c) return null;
                return (
                  <div key={i} className="carry-line">
                    <ChampIcon c={c} size={40} star={u.star} />
                    <span className="carry-name">{c.name}</span>
                    {u.items!.map((id, j) => {
                      const it = data.item.get(id);
                      return it ? <span key={j} className="carry-item"><img src={it.icon} alt="" />{it.name}</span> : null;
                    })}
                  </div>
                );
              })}
            </div>
            <div>
              <h4>羈絆</h4>
              <div className="trait-list">
                {computeTraits(comp.units, data).map((t) => (
                  <TraitBadge key={t.trait.id} state={t} />
                ))}
              </div>
            </div>
          </div>
          {trend && trend.series.length >= 2 && <TrendChart series={trend.series} />}
          <CompBoard comp={comp} />
          <CompGuide comp={comp} />
          {comp.partial && (
            <p className="muted small">來源總表只列出陣容名稱，這裡僅顯示名稱中的核心英雄；完整配置請到來源網站查看。</p>
          )}
          {comp.notes && !/^升級節奏：/.test(comp.notes) && (
            <>
              <h4>備註</h4>
              <p className="desc">{comp.notes}</p>
            </>
          )}
          <div className="detail-actions">
            <button className="primary" onClick={onOpenBuilder}>在組隊模擬器開啟</button>
            <button onClick={onCopyCode} title="到遊戲的隊伍規劃器按「貼上」即可匯入">複製陣容碼</button>
            <button onClick={onCopyShare}>複製分享連結</button>
            <button onClick={onFav}>{fav ? '★ 已加入最愛' : '☆ 加入最愛'}</button>
            <OverlayLockButton comp={comp} />
            {comp.link && (
              <a className="btn-link" href={comp.link} target="_blank" rel="noreferrer">
                在來源網站查看 ↗
              </a>
            )}
            {onDelete && <button className="danger" onClick={onDelete}>刪除</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function CompGuide({ comp }: { comp: Comp }) {
  const data = useGame();
  const guide = useMemo(() => buildGuide(comp, data), [comp, data]);
  const stats = useAugmentStats();
  const listed = useMemo(() => compAugments(data, comp, stats), [data, comp, stats]);
  const related = useMemo(() => {
    const ids = new Set(listed.map((a) => a.id));
    return relatedAugments(comp, data).filter((p) => !ids.has(p.augment.id));
  }, [comp, data, listed]);
  const listedNote = stats?.compAugments?.[comp.id]?.length ? 'MetaTFT 高手攻略' : (comp.augmentsNote ?? '來源推薦');
  return (
    <div className="guide">
      {guide.length > 0 && (
        <div>
          <h4>運營思路</h4>
          <dl className="guide-list">
            {guide.map((g, i) => (
              <div key={i}>
                <dt>
                  {g.champ && data.champ.get(g.champ) && <ChampIcon c={data.champ.get(g.champ)!} size={24} />}
                  <span>{g.label}</span>
                </dt>
                <dd>{g.parts ? <GuideParts parts={g.parts} /> : g.text}</dd>
              </div>
            ))}
          </dl>
          <p className="muted small">依陣容內容自動整理（打法建議為一般原則），實際請視盤面調整。</p>
        </div>
      )}
      <div>
        <h4>推薦海克斯</h4>
        {listed.length > 0 && (
          <>
            <div className="small muted">{listedNote}</div>
            <div className="aug-picks">
              {listed.map((a) => (
                <span key={a.id} className="aug-pick" title={a.desc}>
                  <AugmentIcon a={a} size={34} />
                  <span>
                    {a.name}
                    {a.id.endsWith('_HeroAugment') && <small className="muted">英雄專屬海克斯</small>}
                  </span>
                </span>
              ))}
            </div>
          </>
        )}
        {related.length > 0 && listed.length > 0 && (
          <details className="aug-more">
            <summary className="small muted">其他和羈絆、英雄名稱有關的海克斯（{related.length}）</summary>
            <div className="aug-picks">
              {related.map((p) => (
                <span key={p.augment.id} className="aug-pick" title={p.augment.desc}>
                  <AugmentIcon a={p.augment} size={28} />
                  <span>
                    {p.augment.name}
                    <small className="muted">{p.reasons.join('、')}</small>
                  </span>
                </span>
              ))}
            </div>
          </details>
        )}
        {related.length > 0 && listed.length === 0 ? (
          <>
            <div className="small muted">這個陣容沒有高手攻略的推薦，以下是和羈絆、英雄名稱有關的海克斯，僅供參考</div>
            <div className="aug-picks">
              {related.map((p) => (
                <span key={p.augment.id} className="aug-pick" title={p.augment.desc}>
                  <AugmentIcon a={p.augment} size={34} />
                  <span>
                    {p.augment.name}
                    <small className="muted">{p.reasons.join('、')}</small>
                  </span>
                </span>
              ))}
            </div>
          </>
        ) : (
          listed.length === 0 && <div className="muted small">沒有找到和這個陣容直接相關的海克斯。</div>
        )}
      </div>
    </div>
  );
}

function CompBoard({ comp }: { comp: Comp }) {
  const data = useGame();
  const navigate = useNavigate();
  const cells = useMemo(() => {
    const arr: (Comp['units'][number] | null)[] = Array(BOARD_ROWS * BOARD_COLS).fill(null);
    for (const u of comp.units) if (u.pos != null && u.pos >= 0 && u.pos < arr.length && !arr[u.pos]) arr[u.pos] = u;
    return arr;
  }, [comp]);
  const placed = cells.filter(Boolean).length;
  if (!placed) return null;
  const missing = comp.units.length - placed;
  return (
    <div className="comp-board-wrap">
      <h4>站位</h4>
      <div className="board mini">
        {Array.from({ length: BOARD_ROWS }, (_, r) => (
          <div key={r} className={`hex-row ${r % 2 ? 'odd' : ''}`}>
            {Array.from({ length: BOARD_COLS }, (_, c) => {
              const u = cells[r * BOARD_COLS + c];
              const ch = u ? data.champ.get(u.id) : null;
              return (
                <div
                  key={c}
                  className={`hex-cell ${ch ? `filled cost-${ch.cost} link` : ''}`}
                  title={ch ? `${ch.name}（點擊看詳細資料）` : ''}
                  onClick={ch ? () => navigate(`/champion/${encodeURIComponent(ch.id)}`) : undefined}
                >
                  <div className="hex-inner">{ch && <img src={ch.icon} alt={ch.name} />}</div>
                  {u && (u.star ?? 1) > 1 && <div className={`hex-stars stars-${u.star}`}>{'★'.repeat(u.star!)}</div>}
                  {u && (u.items?.length ?? 0) > 0 && (
                    <div className="hex-items">
                      {u.items!.map((id, i) => {
                        const it = data.item.get(id);
                        return it ? <img key={i} src={it.icon} alt={it.name} /> : null;
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
        <div className="board-hint">↑ 前排（靠近對手）{missing > 0 ? `　·　另有 ${missing} 名英雄沒有位置資料` : ''}</div>
      </div>
    </div>
  );
}

function GuideParts({ parts }: { parts: GuidePart[] }) {
  const data = useGame();
  const navigate = useNavigate();
  return (
    <span className="g-parts">
      {parts.map((p, i) => {
        if (p.t === 'text') return <span key={i} className="g-text">{p.v}</span>;
        if (p.t === 'br') return <span key={i} className="g-br" />;
        if (p.t === 'trait') {
          const t = data.trait.get(p.id);
          if (!t) return null;
          return (
            <Tooltip key={i} content={<TraitTip t={t} count={p.n} />}>
              <span className="g-chip">
                <span className={`hex g-hex ${styleClass(p.style)}`}><img src={t.icon} alt="" /></span>
                {t.name} {p.n}
              </span>
            </Tooltip>
          );
        }
        if (p.t === 'item') {
          const it = data.item.get(p.id);
          if (!it) return null;
          return (
            <Tooltip key={i} content={<ItemTip it={it} />}>
              <span className="g-chip"><img className="g-item" src={it.icon} alt="" />{it.name}</span>
            </Tooltip>
          );
        }
        const c = data.champ.get(p.id);
        if (!c) return null;
        return (
          <Tooltip key={i} content={<ChampTip c={c} />}>
            <span className={`g-chip cost-${c.cost} link`} onClick={() => navigate(`/champion/${encodeURIComponent(c.id)}`)}>
              <img className="g-champ" src={c.icon} alt="" />
              {c.name}
              {p.star && p.star > 1 && <span className="g-star">{'★'.repeat(p.star)}</span>}
            </span>
          </Tooltip>
        );
      })}
    </span>
  );
}

function TrendChart({ series }: { series: { date: string; a: number }[] }) {
  const first = series[0];
  const last = series[series.length - 1];
  const delta = Math.round((last.a - first.a) * 100) / 100;
  const W = 300;
  const H = 64;
  const pad = 8;
  const lo = Math.min(...series.map((s) => s.a));
  const hi = Math.max(...series.map((s) => s.a));
  const mid = (lo + hi) / 2;
  const span = Math.max(hi - lo, 0.4);
  const x = (i: number) => pad + (i / (series.length - 1)) * (W - pad * 2);
  const y = (a: number) => H / 2 + ((a - mid) / span) * (H - pad * 2);
  const verdict = Math.abs(delta) < 0.03 ? '持平' : delta < 0 ? `變強 ${Math.abs(delta).toFixed(2)}` : `變弱 ${delta.toFixed(2)}`;
  const tone = Math.abs(delta) < 0.03 ? 'flat' : delta < 0 ? 'up' : 'down';
  return (
    <div className="trend-chart">
      <div className="trend-head">
        <h4>平均名次走勢</h4>
        <span className="small muted">
          {first.date.slice(5)} 平均 {first.a.toFixed(2)} 名 → {last.date.slice(5)} 平均 {last.a.toFixed(2)} 名
        </span>
        <span className={`trend-verdict ${tone}`}>{verdict}</span>
      </div>
      {series.length >= 3 && (
        <svg className="trend-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="平均名次走勢，越往上名次越好">
          <line x1={pad} x2={W - pad} y1={H / 2} y2={H / 2} className="trend-grid" />
          <polyline points={series.map((s, i) => `${x(i)},${y(s.a)}`).join(' ')} className="trend-line" />
          {series.map((s, i) => (
            <circle key={s.date} cx={x(i)} cy={y(s.a)} r={i === series.length - 1 ? 3.5 : 2.5} className="trend-dot">
              <title>{`${s.date}：平均 ${s.a.toFixed(2)} 名`}</title>
            </circle>
          ))}
        </svg>
      )}
      {series.length >= 3 && <div className="small muted">每點是一次每日更新，越往上名次越好；滑鼠停在點上看數字。</div>}
    </div>
  );
}
