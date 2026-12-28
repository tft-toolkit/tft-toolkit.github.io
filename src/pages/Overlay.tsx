import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ChampIcon, ItemIcon, TraitBadge } from '../components/Icons';
import { useGame } from '../data/SetDataContext';
import { desktop, useOverlayState } from '../lib/desktop';
import { BOARD_COLS, BOARD_ROWS } from '../lib/share';
import { byTier, compAugments, recommendAugments, useAllComps, useAugmentStats, useLockedComp } from '../lib/overlay';
import { copyText, encodeTeamCode } from '../lib/teamcode';
import { coreUnits, searchComps } from '../lib/comps';
import { computeTraits } from '../lib/traits';
import type { Comp, Item } from '../types';
import './Overlay.css';

export default function OverlayPage() {
  const data = useGame();
  const st = useOverlayState();
  const loc = useLocation();
  const comps = useAllComps(data);
  const [comp, setComp] = useLockedComp(comps);
  const [picking, setPicking] = useState(false);
  const [showCfg, setShowCfg] = useState(false);
  const H = (st?.layout ?? (new URLSearchParams(loc.search).get('layout') === 'v' ? 'v' : 'h')) === 'h';

  useEffect(() => {
    document.documentElement.classList.add('overlay-mode');
    document.title = '聯盟戰棋小工具：遊戲內';
    return () => document.documentElement.classList.remove('overlay-mode');
  }, []);

  const ov = desktop?.overlay;
  const keys = st?.keys ?? { toggle: 'Ctrl+Alt+Q', through: 'Ctrl+Alt+W' };
  const showComp = comp && !picking;
  const pick = (c: Comp) => {
    setComp(c);
    setPicking(false);
  };

  const cfg = (
    <div className="ov-cfg">
      <div className="ov-cfg-row">
        <span>版面</span>
        <span className="ov-seg">
          <button className={H ? 'on' : ''} onClick={() => ov?.layout('h')}>▭ 橫向細條</button>
          <button className={!H ? 'on' : ''} onClick={() => ov?.layout('v')}>▯ 直向</button>
        </span>
      </div>
      <label className="ov-cfg-row">
        <span>透明度</span>
        <input
          type="range"
          min={30}
          max={100}
          value={Math.round((st?.opacity ?? 0.92) * 100)}
          onChange={(e) => ov?.opacity(Number(e.target.value) / 100)}
        />
        <span>{Math.round((st?.opacity ?? 0.92) * 100)}%</span>
      </label>
      <div className="ov-keys">
        <span><kbd>{keys.toggle}</kbd> 叫出／隱藏{st && !st.keysOk.toggle && <b className="bad">（被其他程式佔用）</b>}</span>
        <span><kbd>{keys.through}</kbd> 滑鼠穿透{st && !st.keysOk.through && <b className="bad">（被其他程式佔用）</b>}</span>
      </div>
      <p>遊戲請用「無邊框視窗」模式，全螢幕模式蓋不上去。拖曳標題列移動，拉邊角調大小；橫向、直向各自記住位置。</p>
      <button className="ov-link" onClick={() => desktop?.focusMain?.('#/')}>開啟主視窗</button>
    </div>
  );

  const expanded = !H || (st?.expanded ?? new URLSearchParams(loc.search).get('expanded') === '1');
  const openDown = () => {
    if (H && !expanded) ov?.expand(true);
  };
  const changeComp = () => {
    setPicking(true);
    openDown();
  };

  return (
    <div className={`ov-root ${H ? 'h' : 'v'} ${expanded ? 'open' : 'closed'} ${st?.clickThrough ? 'through' : ''}`}>
      <header className="ov-head">
        <span className="ov-title" title="拖曳移動">🎮{H ? '' : ' 遊戲內'}</span>
        {H && showComp && !showCfg && <BarComp comp={comp} onClick={() => ov?.expand()} />}
        {H && (!showComp || showCfg) && (
          <span className="ovb-comp muted">
            {showCfg ? '設定' : (
              <button className="ov-mini" onClick={changeComp}>選一個陣容</button>
            )}
          </span>
        )}
        {H && st?.clickThrough && <span className="ov-through-tag">穿透中 · {keys.through}</span>}
        <span className="ov-btns">
          {showComp && <CopyCodeButton comp={comp} />}
          {H && (
            <button className="ov-expand" title={expanded ? '收合成細條' : '往下展開：站位、出裝、推薦強化'} onClick={() => ov?.expand()}>
              {expanded ? '▲' : '▼'}
            </button>
          )}
          <button title={`滑鼠穿透：開了以後點擊會直接點到遊戲（${keys.through} 切換）`} className={st?.clickThrough ? 'on' : ''} onClick={() => ov?.clickThrough()}>
            🖱
          </button>
          <button
            title="設定"
            className={showCfg ? 'on' : ''}
            onClick={() => {
              setShowCfg(!showCfg);
              if (!showCfg) openDown();
            }}
          >
            ⚙
          </button>
          <button title={`隱藏（${keys.toggle} 再叫出來）`} onClick={() => ov?.show(false)}>
            ✕
          </button>
        </span>
      </header>

      {!H && st?.clickThrough && (
        <div className="ov-through">滑鼠穿透中：按 <kbd>{keys.through}</kbd> 解除</div>
      )}
      {!H && showCfg && cfg}

      {expanded && (
        <main className="ov-body">
          {H && showCfg ? (
            cfg
          ) : showComp ? (
            H ? <CompX comp={comp} onChange={changeComp} /> : <CompView comp={comp} onChange={() => setPicking(true)} />
          ) : (
            <CompPicker comps={comps} current={comp} onPick={pick} onCancel={comp ? () => setPicking(false) : undefined} />
          )}
        </main>
      )}
    </div>
  );
}

function MiniBoard({ comp, big }: { comp: Comp; big?: boolean }) {
  const data = useGame();
  const { cells, auto } = useMemo(() => {
    const arr: (Comp['units'][number] | null)[] = Array(BOARD_ROWS * BOARD_COLS).fill(null);
    for (const u of comp.units) if (u.pos != null && u.pos >= 0 && u.pos < arr.length && !arr[u.pos]) arr[u.pos] = u;
    if (arr.some(Boolean)) return { cells: arr, auto: false };
    const CENTER = [3, 2, 4, 1, 5, 0, 6];
    const put = (u: Comp['units'][number], rows: number[], order: number[]) => {
      for (const r of rows)
        for (const c of order) {
          const i = r * BOARD_COLS + c;
          if (!arr[i]) {
            arr[i] = u;
            return;
          }
        }
    };
    const units = comp.units.filter((u) => data.champ.has(u.id));
    const ranged = (u: Comp['units'][number]) => (data.champ.get(u.id)!.stats?.range ?? 1) >= 3;
    const carries = units.filter((u) => ranged(u) && u.items?.length).sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
    for (const u of carries) put(u, [3, 2], [6, 0, ...CENTER]);
    for (const u of units.filter((u) => ranged(u) && !u.items?.length)) put(u, [3, 2], CENTER);
    for (const u of units.filter((u) => !ranged(u))) put(u, [0, 1], CENTER);
    return { cells: arr, auto: true };
  }, [comp, data]);
  if (!cells.some(Boolean)) return null;
  return (
    <div className={`board ov-board ${big ? 'big' : ''} ${auto ? 'auto' : ''}`} title={auto ? '這個陣容沒有站位資料：依近戰／遠程自動排的參考位置，上面是前排' : '站位：上面是前排（靠近對手）'}>
      {Array.from({ length: BOARD_ROWS }, (_, r) => (
        <div key={r} className={`hex-row ${r % 2 ? 'odd' : ''}`}>
          {Array.from({ length: BOARD_COLS }, (_, c) => {
            const u = cells[r * BOARD_COLS + c];
            const ch = u ? data.champ.get(u.id) : null;
            return (
              <div key={c} className={`hex-cell ${ch ? `filled cost-${ch.cost}` : ''}`} title={ch ? ch.name : ''}>
                <div className="hex-inner">{ch && <img src={ch.icon} alt={ch.name} />}</div>
                {u && big && (u.star ?? 1) > 1 && <div className={`hex-stars stars-${u.star}`}>{'★'.repeat(u.star!)}</div>}
                {u && (u.items?.length ?? 0) > 0 &&
                  (big ? (
                    <div className="hex-items">
                      {u.items!.map((id, i) => {
                        const it = data.item.get(id);
                        return it ? <img key={i} src={it.icon} alt={it.name} /> : null;
                      })}
                    </div>
                  ) : (
                    <i className="ov-board-dot" />
                  ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function CompPicker({ comps, current, onPick, onCancel }: { comps: Comp[]; current: Comp | null; onPick: (c: Comp) => void; onCancel?: () => void }) {
  const data = useGame();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const groups = comps.map((c) => data.community?.groups.find(([main]) => main === c) ?? [c]);
    return searchComps(groups, q, data).results.map(([c]) => c).sort(byTier);
  }, [comps, q, data]);

  return (
    <div className="ov-picker">
      <div className="ov-pick-head">
        <input placeholder="搜尋陣容、羈絆或英雄…" value={q} onChange={(e) => setQ(e.target.value)} />
        {onCancel && <button onClick={onCancel}>取消</button>}
      </div>
      <p className="ov-hint">賽前先選好要玩的陣容，點一個鎖定。想依手上散件找陣容，請在主視窗的「對局助手」查。</p>
      <div className="ov-pick-list">
        {list.map((c) => {
          const geared = coreUnits(c, data);
            const carries = (geared.length ? geared : c.units).slice(0, 3);
          return (
            <button key={c.id} className={`ov-pick-row ${current?.id === c.id ? 'cur' : ''}`} onClick={() => onPick(c)}>
              <span className={`tier-badge tier-${c.tier}`}>{c.tier}</span>
              <span className="ov-pick-name">{c.name}</span>
              <span className="ov-pick-icons">
                {carries.map((u) => {
                  const ch = data.champ.get(u.id);
                  return ch ? <img key={u.id} src={ch.icon} alt={ch.name} className={`cost-b-${ch.cost}`} /> : null;
                })}
              </span>
              {c.stats && <span className="ov-pick-avg">{c.stats.avgPlace.toFixed(2)}</span>}
            </button>
          );
        })}
        {!list.length && <div className="ov-empty">找不到符合的陣容</div>}
      </div>
    </div>
  );
}

function Recipe({ it }: { it: Item }) {
  const { item } = useGame();
  if (!it.from) return null;
  return (
    <span className="ov-recipe">
      {it.from.map((f, i) => {
        const x = item.get(f);
        return x ? <img key={i} src={x.icon} alt={x.name} title={x.name} /> : null;
      })}
    </span>
  );
}

function CompView({ comp, onChange }: { comp: Comp; onChange: () => void }) {
  const data = useGame();
  const units = comp.units.filter((u) => data.champ.has(u.id));
  const carries = coreUnits(comp, data).filter((u) => data.champ.has(u.id));
  const others = units.filter((u) => !u.items?.length).sort((a, b) => data.champ.get(a.id)!.cost - data.champ.get(b.id)!.cost);
  const traits = useMemo(() => computeTraits(comp.units, data).filter((t) => t.active), [comp, data]);
  const flex = (comp.flex ?? []).map((id) => data.champ.get(id)).filter((c) => !!c);

  return (
    <div className="ov-comp">
      <div className="ov-comp-head">
        <span className={`tier-badge tier-${comp.tier}`}>{comp.tier}</span>
        <div className="ov-comp-name">
          <b>{comp.name}</b>
          {comp.stats && (
            <small>
              平均 {comp.stats.avgPlace.toFixed(2)}
              {comp.stats.top4 != null && ` · 前四 ${Math.round(comp.stats.top4 * 100)}%`}
              {comp.style && ` · ${comp.style}`}
            </small>
          )}
        </div>
        <button className="ov-mini" onClick={onChange}>換</button>
      </div>

      {comp.levelling?.length ? (
        <div className="ov-level">
          {comp.levelling.map((l) => (
            <span key={`${l.level}-${l.stage}`}>
              <b>{l.level}</b> 級 {l.stage}
            </span>
          ))}
        </div>
      ) : null}

      <div className="ov-traits">
        {traits.map((t) => (
          <TraitBadge key={t.trait.id} state={t} compact />
        ))}
      </div>

      <h5>站位（上面是前排{comp.units.some((u) => u.pos != null) ? '' : '；自動排的參考位置'}）</h5>
      <MiniBoard comp={comp} />

      <h5>主力與裝備</h5>
      {carries.map((u) => {
        const ch = data.champ.get(u.id)!;
        return (
          <div key={u.id} className="ov-unit">
            <ChampIcon c={ch} size={36} star={u.star} tip={false} link={false} />
            <span className="ov-unit-name">{ch.name}</span>
            <span className="ov-unit-items">
              {(u.items ?? []).map((id, i) => {
                const it = data.item.get(id);
                return it ? (
                  <span key={i} className="ov-item">
                    <ItemIcon it={it} size={26} />
                    <Recipe it={it} />
                  </span>
                ) : null;
              })}
            </span>
          </div>
        );
      })}
      {!carries.length && <div className="ov-empty">這個陣容沒有出裝資料</div>}

      {others.length > 0 && (
        <>
          <h5>其他英雄</h5>
          <div className="ov-others">
            {others.map((u) => (
              <ChampIcon key={u.id} c={data.champ.get(u.id)!} size={30} star={u.star} tip={false} link={false} />
            ))}
          </div>
        </>
      )}
      {flex.length > 0 && (
        <>
          <h5>彈性位</h5>
          <div className="ov-others">
            {flex.map((c) => (
              <ChampIcon key={c!.id} c={c!} size={26} tip={false} link={false} dim />
            ))}
          </div>
        </>
      )}
      <AugRecs comp={comp} />
    </div>
  );
}

function CopyCodeButton({ comp }: { comp: Comp }) {
  const data = useGame();
  const [done, setDone] = useState<'' | 'ok' | 'fail'>('');
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(''), 1600);
    return () => clearTimeout(t);
  }, [done]);
  const copy = async () => setDone((await copyText(encodeTeamCode(comp.units, data))) ? 'ok' : 'fail');
  return (
    <button
      className={`ov-copy ${done}`}
      title={done === 'ok' ? '已複製陣容碼' : done === 'fail' ? '複製失敗，請到主視窗的陣容排行複製' : '複製陣容碼：到遊戲的隊伍規劃器按「貼上」'}
      onClick={copy}
    >
      {done === 'ok' ? '✓' : done === 'fail' ? '✕' : '📋'}
    </button>
  );
}

function BarComp({ comp, onClick }: { comp: Comp; onClick: () => void }) {
  const data = useGame();
  const units = comp.units
    .filter((u) => data.champ.has(u.id))
    .sort((a, b) => data.champ.get(a.id)!.cost - data.champ.get(b.id)!.cost || (b.items?.length ?? 0) - (a.items?.length ?? 0));
  return (
    <span className="ovb-comp">
      <span className={`tier-badge tier-${comp.tier}`}>{comp.tier}</span>
      <b className="ovb-name" title={comp.name}>{comp.name}</b>
      <span className="ovb-units" onClick={onClick} title="點一下展開看站位、出裝、推薦強化">
        {units.map((u, i) => {
          const ch = data.champ.get(u.id)!;
          const items = (u.items ?? []).map((id) => data.item.get(id)).filter((it): it is Item => !!it);
          return (
            <span key={`${u.id}-${i}`} className={`ovb-col ${items.length ? 'carry' : ''}`} title={items.length ? `${ch.name}：${items.map((it) => it.name).join('、')}` : ch.name}>
              <span className={`ovb-u cost-b-${ch.cost}`}>
                <img src={ch.icon} alt={ch.name} />
                {u.star === 3 && <i>3★</i>}
              </span>
              {items.length > 0 && (
                <span className="ovb-items">
                  {items.map((it, k) => <img key={k} src={it.icon} alt={it.name} />)}
                </span>
              )}
            </span>
          );
        })}
      </span>
    </span>
  );
}

function UnitsRow({ comp }: { comp: Comp }) {
  const data = useGame();
  const units = comp.units
    .filter((u) => data.champ.has(u.id))
    .sort((a, b) => data.champ.get(a.id)!.cost - data.champ.get(b.id)!.cost || (b.items?.length ?? 0) - (a.items?.length ?? 0));
  return (
    <div className="ovh-units">
      {units.map((u, i) => {
        const ch = data.champ.get(u.id)!;
        const items = (u.items ?? []).map((id) => data.item.get(id)).filter((x) => !!x);
        return (
          <div key={`${u.id}-${i}`} className={`ovh-unit ${items.length ? 'carry' : ''}`}>
            <ChampIcon c={ch} size={40} star={u.star} tip={false} link={false} />
            <span className="ovh-name">{ch.name}</span>
            {items.length > 0 && (
              <span className="ovh-items">
                {items.map((it, k) => (
                  <span key={k} className="ovh-item" title={it!.name}>
                    <img src={it!.icon} alt={it!.name} />
                    <Recipe it={it!} />
                  </span>
                ))}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CompX({ comp, onChange }: { comp: Comp; onChange: () => void }) {
  const data = useGame();
  const traits = useMemo(() => computeTraits(comp.units, data).filter((t) => t.active), [comp, data]);
  const flex = (comp.flex ?? []).map((id) => data.champ.get(id)).filter((c) => !!c);
  return (
    <div className="ovx">
      <div className="ovx-top">
        <MiniBoard comp={comp} big />
        <div className="ovx-info">
          <div className="ovx-stats">
            {comp.stats && (
              <span>
                平均 <b>{comp.stats.avgPlace.toFixed(2)}</b>
                {comp.stats.top4 != null && <> · 前四 {Math.round(comp.stats.top4 * 100)}%</>}
                {comp.stats.win != null && <> · 吃雞 {Math.round(comp.stats.win * 100)}%</>}
              </span>
            )}
            {comp.style && <span className="ovx-style">{comp.style}</span>}
            <button className="ov-mini" onClick={onChange}>換陣容</button>
          </div>
          {comp.levelling?.length ? (
            <div className="ov-level">
              {comp.levelling.map((l) => (
                <span key={`${l.level}-${l.stage}`}>
                  <b>{l.level}</b> 級 {l.stage}
                </span>
              ))}
            </div>
          ) : null}
          <div className="ovh-traits">
            {traits.map((t) => (
              <TraitBadge key={t.trait.id} state={t} compact />
            ))}
          </div>
          {flex.length > 0 && (
            <div className="ovh-mini-row">
              <small>彈性</small>
              {flex.map((c) => (
                <img key={c!.id} src={c!.icon} alt={c!.name} title={c!.name} className={`cost-b-${c!.cost}`} />
              ))}
            </div>
          )}
        </div>
      </div>
      <UnitsRow comp={comp} />
      <AugRecs comp={comp} />
    </div>
  );
}

const AUG_TIER_LABEL: Record<1 | 2 | 3, string> = { 1: '白銀', 2: '黃金', 3: '稜彩' };
const WHY_LABEL = { trait: '羈絆相關', meta: '強勢通用' };
const plain = (s: string) => s.replace(/<[^>]+>/g, '').replace(/@[^@]*@/g, '?').replace(/\s+/g, ' ').trim();

function AugRecs({ comp }: { comp: Comp }) {
  const data = useGame();
  const stats = useAugmentStats();
  const rec = useMemo(() => recommendAugments(data, comp, stats), [data, comp, stats]);
  const picks = useMemo(() => compAugments(data, comp, stats), [data, comp, stats]);
  return (
    <div className="ov-augrec">
      <h5>
        推薦強化 <small className="ov-src">依鎖定的陣容・資料：MetaTFT</small>
      </h5>
      {picks.length > 0 && (
        <div className="ov-aug-picks">
          <span className="ov-aug-h">高手攻略</span>
          {picks.map((a) => (
            <div key={a.id} className="ov-aug" title={`${a.name}
${plain(a.desc)}`}>
              <img src={a.icon} alt="" />
              <span className="ov-aug-name">{a.name}</span>
            </div>
          ))}
        </div>
      )}
      {picks.length > 0 && <div className="ov-aug-sub">其他和羈絆相關、或整體評級高的強化</div>}
      <div className="ov-aug-cols">
        {([1, 2, 3] as const).map((t) => (
          <div key={t} className={`ov-aug-col t${t}`}>
            <div className="ov-aug-h">{AUG_TIER_LABEL[t]}</div>
            {rec[t].map((r) => (
              <div key={r.aug.id} className="ov-aug" title={`${r.aug.name}（${WHY_LABEL[r.why]}${r.metaTier ? `・評級 ${r.metaTier}` : ''}）\n${plain(r.aug.desc)}`}>
                <img src={r.aug.icon} alt="" />
                <span className="ov-aug-name">{r.aug.name}</span>
                <i className={`why ${r.why}`}>{r.why === 'trait' ? '羈絆' : r.metaTier}</i>
              </div>
            ))}
            {!rec[t].length && <div className="ov-empty">沒有資料</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
