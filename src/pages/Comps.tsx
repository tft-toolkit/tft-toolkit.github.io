import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
import { desktop } from '../lib/desktop';
import { compAugments, useAugmentStats, useLockedComp } from '../lib/overlay';
import { trendOf, useHistory } from '../lib/history';
import { TW_PREFIX, twComps, useTwStats } from '../lib/tw';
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
  const [params, setParams] = useSearchParams();
  const openParam = params.get('open');
  const tw = useTwStats();
  const twList = useMemo(() => twComps(community, tw), [community, tw]);
  const initialSource = (): Source => {
    const srcParam = params.get('src');
    if (srcParam === 'fav' || srcParam === 'custom') return srcParam;
    if (srcParam === 'tw' || openParam?.startsWith(TW_PREFIX)) return 'tw';
    if (openParam) {
      const hit = community?.comps.find((c) => c.id === openParam);
      if (hit) return hit.source === 'opgg' ? 'opgg' : 'metatft';
      if (favs.some((c) => c.id === openParam)) return 'fav';
    }
    return community ? 'metatft' : 'demo';
  };
  const [source, setSource] = useState<Source>(initialSource);
  const mineParam = params.get('src');
  useEffect(() => {
    if (mineParam === 'fav' || mineParam === 'custom') setSource(mineParam);
    else setSource((s) => (s === 'fav' || s === 'custom' ? (community ? 'metatft' : 'demo') : s));
  }, [mineParam]);
  const pickSource = (s: Source) => {
    setSource(s);
    if (params.get('src')) {
      const next = new URLSearchParams(params);
      next.delete('src');
      setParams(next, { replace: true });
    }
  };
  const [q, setQ] = useState('');
  const [style, setStyle] = useState('');
  const [sort, setSort] = useState<Sort>('tier');
  const [open, setOpen] = useState<string | null>(openParam);
  const [toast, setToast] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!openParam) return;
    const t = setTimeout(() => document.getElementById(`comp-${openParam}`)?.scrollIntoView({ block: 'start' }), 250);
    const next = new URLSearchParams(params);
    next.delete('open');
    if (next.get('src') === 'tw') next.delete('src');
    setParams(next, { replace: true });
    return () => clearTimeout(t);
  }, []);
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
    const url = `${location.origin}${location.pathname}#/builder?b=${encodeBoard(board)}`;
    setToast((await copyText(url)) ? '已複製分享連結' : '複製失敗');
  };

  const list: Comp[] =
    source === 'tw'
      ? twList
      : source === 'metatft' || source === 'opgg'
      ? community?.comps.filter((c) => c.source === source) ?? []
      : source === 'demo'
        ? DEMO_COMPS
        : source === 'fav'
          ? favs
          : myComps;
  const srcInfo = source === 'metatft' || source === 'opgg' ? community?.sources[source] : undefined;
  const styles = useMemo(() => [...new Set(list.map((c) => c.style).filter(Boolean))] as string[], [list]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list.filter((c) => {
      if (style && c.style !== style) return false;
      if (!needle) return true;
      if (c.name.toLowerCase().includes(needle)) return true;
      return c.units.some((u) => {
        const ch = data.champ.get(u.id);
        return ch && (ch.name.includes(needle) || ch.traits.some((t) => data.trait.get(t)?.name.includes(needle)));
      });
    });
  }, [list, q, style, data]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    const s = (c: Comp) => c.stats;
    if (sort === 'avgPlace') arr.sort((a, b) => (s(a)?.avgPlace ?? 9) - (s(b)?.avgPlace ?? 9));
    if (sort === 'playRate') arr.sort((a, b) => (s(b)?.games ?? s(b)?.playRate ?? 0) - (s(a)?.games ?? s(a)?.playRate ?? 0));
    if (sort === 'top4') arr.sort((a, b) => (s(b)?.top4 ?? 0) - (s(a)?.top4 ?? 0));
    return arr;
  }, [filtered, sort]);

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

  const groups = sort === 'tier' ? TIERS.map((t) => [t, sorted.filter((c) => c.tier === t)] as const) : [['', sorted] as const];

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
        <input className="search" placeholder="搜尋英雄、羈絆或陣容名稱" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips">
          <button className={!style ? 'chip on' : 'chip'} onClick={() => setStyle('')}>全部打法</button>
          {styles.map((s) => (
            <button key={s} className={style === s ? 'chip on' : 'chip'} onClick={() => setStyle(s)}>{s}</button>
          ))}
        </div>
        <label className="sort">
          排序
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="tier">評級</option>
            <option value="avgPlace">平均名次</option>
            <option value="top4">前四率</option>
            <option value="playRate">熱門度</option>
          </select>
        </label>
      </div>

      {sorted.length === 0 && <div className="empty">沒有符合條件的陣容。</div>}

      {groups.map(([tier, comps]) =>
        comps.length === 0 ? null : (
          <section key={tier || 'all'} className="tier-group">
            {comps.map((c) => (
              <CompRow
                key={c.id}
                comp={c}
                open={open === c.id}
                onToggle={() => setOpen(open === c.id ? null : c.id)}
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
  comp, open, onToggle, onOpenBuilder, onDelete, fav, onFav, onCopyCode, onCopyShare,
}: {
  comp: Comp;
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
  const carries = comp.units.filter((u) => (u.items?.length ?? 0) > 0);
  const hist = useHistory();
  const today = String(data.community?.fetchedAt ?? data.community?.snapshotAt ?? '').slice(0, 10);
  const trend = useMemo(() => trendOf(comp, hist, today), [comp, hist, today]);

  return (
    <div className={`comp-row ${open ? 'open' : ''}`} id={`comp-${comp.id}`}>
      <div className="comp-main" onClick={onToggle}>
        <div className={`tier-letter tier-${comp.tier}`}>{comp.tier}</div>
        <div className="comp-info">
          <div className="comp-title">
            <span>{comp.name}</span>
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
