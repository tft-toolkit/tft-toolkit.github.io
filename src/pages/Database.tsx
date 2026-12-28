import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AUG_TIER_NAME, ChampIcon, Desc, ItemIcon, LockIcon, placeClass, unlockText } from '../components/Icons';
import { useFilters } from '../lib/useFilters';
import { useGame } from '../data/SetDataContext';
import { SET_RULES, styleClass } from '../lib/traits';
import type { Champion } from '../types';

const pct = (x: number) => `${Math.round(x * 100)}%`;

type Tab = 'champions' | 'traits' | 'augments';

export default function DatabasePage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'champions';
  const setTab = (t: Tab) => {
    if (t !== tab) setParams({ tab: t }, { replace: true });
  };
  return (
    <div className="page">
      <div className="page-head">
        <h1>角色資訊</h1>
        <div className="seg">
          <button className={tab === 'champions' ? 'on' : ''} onClick={() => setTab('champions')}>角色</button>
          <button className={tab === 'traits' ? 'on' : ''} onClick={() => setTab('traits')}>羈絆</button>
          <button className={tab === 'augments' ? 'on' : ''} onClick={() => setTab('augments')}>強化符文</button>
        </div>
      </div>
      {tab === 'champions' && <Champions />}
      {tab === 'traits' && <Traits />}
      {tab === 'augments' && <Augments />}
    </div>
  );
}

function Champions() {
  const data = useGame();
  const [filters, update] = useFilters();
  const q = filters.get('q') ?? '';
  const needle = q.trim().toLowerCase();
  const costs = [...new Set(data.champions.map((c) => c.cost))].sort((a, b) => a - b);
  const cost = costs.find((v) => String(v) === filters.get('cost'));
  const trait = data.trait.get(filters.get('trait') ?? '')?.id ?? '';
  const lockedCount = data.champions.filter((c) => c.unlock).length;
  const lockedOnly = lockedCount > 0 && filters.get('locked') === '1';
  const list = data.champions.filter(
    (c) =>
      (!lockedOnly || !!c.unlock) &&
      (!cost || c.cost === cost) &&
      (!trait || c.traits.includes(trait)) &&
      (!needle || [c.name, c.ability.name, c.ability.desc].some((s) => s.toLowerCase().includes(needle))),
  );
  return (
    <>
      <div className="toolbar">
        <input className="search" type="search" placeholder="搜尋英雄或技能" value={q} onChange={(e) => update({ q: e.target.value })} />
        <div className="chips">
          {costs.map((c) => (
            <button key={c} className={`chip cost-chip-${c} ${cost === c ? 'on' : ''}`} onClick={() => update({ cost: cost === c ? '' : String(c) })}>{c} 費</button>
          ))}
        </div>
        <select aria-label="羈絆" value={trait} onChange={(e) => update({ trait: e.target.value })}>
          <option value="">全部羈絆</option>
          {data.traits.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        {lockedCount > 0 && (
          <button className={`chip ${lockedOnly ? 'on' : ''}`} onClick={() => update({ locked: lockedOnly ? '' : '1' })} title="只看需要解鎖才會出現在商店的英雄">
            <LockIcon size={11} /> 需解鎖（{lockedCount}）
          </button>
        )}
      </div>
      {list.length === 0 && (
        <div className="empty">
          沒有符合條件的英雄。 <button onClick={() => update({ q: null, cost: null, trait: null, locked: null })}>清除篩選</button>
        </div>
      )}
      <div className="card-grid wide">
        {list.map((c) => (
          <div key={c.id} className="info-card">
            <div className="info-card-head">
              <ChampIcon c={c} size={56} tip={false} />
              <div>
                <Link className="champ-link" to={`/champion/${encodeURIComponent(c.id)}`}><b>{c.name}</b></Link> <span className={`cost-text-${c.cost}`}>{c.cost} 費</span>
                <div className="tip-traits">
                  {c.traits.map((t) => data.trait.get(t)).filter(Boolean).map((t) => (
                    <span key={t!.id} className="mini-trait"><img src={t!.icon} alt="" />{t!.name}</span>
                  ))}
                </div>
              </div>
            </div>
            {c.unlock && (
              <div className="tip-unlock">
                <LockIcon size={12} />
                <span><b>解鎖條件：</b>{unlockText(c)}</span>
              </div>
            )}
            {c.ability.name ? (
              <>
                <div className="tip-sub">{c.ability.name} <span className="muted">· 魔力 {c.stats.initialMana}/{c.stats.mana}</span></div>
                <Desc text={c.ability.desc} />
              </>
            ) : (
              <p className="muted small">尚無技能資料</p>
            )}
            {c.stats.hp > 0 && (
              <div className="stat-row">
                <span>生命 {c.stats.hp}</span><span>物攻 {c.stats.ad}</span><span>攻速 {c.stats.as}</span>
                <span>護甲 {c.stats.armor}</span><span>魔防 {c.stats.mr}</span><span>射程 {c.stats.range}</span>
              </div>
            )}
            <ChampMeta c={c} />
          </div>
        ))}
      </div>
      {list.some((c) => c.ability.desc.includes('?')) && (
        <p className="muted small">技能說明中的「?」代表原始資料缺少的數值。</p>
      )}
    </>
  );
}

const MIN_BUILD_GAMES = 200;

function ChampMeta({ c }: { c: Champion }) {
  const data = useGame();
  const ms = data.unitStats?.units[c.id];
  const isCompleted = (id: string) => data.item.get(id)?.category === 'completed';

  const best = useMemo(() => {
    const all = (ms?.builds ?? []).filter((b) => b.items.every((id) => data.item.has(id)));
    const top = Math.max(0, ...all.map((b) => b.games));
    const min = top >= MIN_BUILD_GAMES ? MIN_BUILD_GAMES : Math.max(20, Math.round(top * 0.3));
    const bs = all.filter((b) => b.games >= min);
    const normal = bs.filter((b) => b.items.every(isCompleted));
    const pool = normal.length ? normal : bs;
    const pick = [...pool].sort((a, b) => a.avgPlace - b.avgPlace)[0];
    return pick ? { ...pick, low: min < MIN_BUILD_GAMES } : null;
  }, [ms, data]);
  const common = (ms?.items ?? []).filter((i) => isCompleted(i.id)).sort((a, b) => b.games - a.games).slice(0, 5);

  const games = ms?.games;
  const avg = ms?.avgPlace;
  const top4 = ms?.top4;
  if (!games || avg == null) return null;

  return (
    <div className="champ-meta">
      <div className="champ-meta-line">
        MetaTFT {games.toLocaleString()} 場 · 平均 <b className={placeClass(avg)}>{avg.toFixed(2)}</b>
        {top4 != null && <> · 前四 {pct(top4)}</>}
      </div>
      {best && (
        <div className="cm-row">
          <span className="cm-label">最佳三件裝</span>
          <span className="cm-build">
            {best.items.map((id, i) => (
              <ItemIcon key={i} it={data.item.get(id)!} size={30} />
            ))}
          </span>
          <span className="cm-num">
            <b className={placeClass(best.avgPlace)}>{best.avgPlace.toFixed(2)}</b>
            <small title={best.low ? '這個英雄比較少人玩，參考就好' : undefined}>
              {best.games.toLocaleString()} 場{best.low ? '・樣本少' : ''}
            </small>
          </span>
        </div>
      )}
      {common.length > 0 && (
        <div className="cm-row">
          <span className="cm-label">常出裝前 5</span>
          <span className="cm-items">
            {common.map((i, k) => (
              <span key={i.id} className="cm-item" title={`第 ${k + 1} 常用：${i.games.toLocaleString()} 場，平均第 ${i.avgPlace.toFixed(2)} 名`}>
                <ItemIcon it={data.item.get(i.id)!} size={26} />
                <small className={placeClass(i.avgPlace)}>{i.avgPlace.toFixed(2)}</small>
              </span>
            ))}
          </span>
        </div>
      )}
    </div>
  );
}

function Traits() {
  const data = useGame();
  const [filters, update] = useFilters();
  const q = filters.get('q') ?? '';
  const needle = q.trim().toLowerCase();
  const list = data.traits.filter((t) => !needle || t.name.toLowerCase().includes(needle) || t.desc.toLowerCase().includes(needle));
  return (
    <>
      <div className="toolbar">
        <input className="search" type="search" placeholder="搜尋羈絆" value={q} onChange={(e) => update({ q: e.target.value })} />
      </div>
      {list.length === 0 && (
        <div className="empty">
          沒有符合條件的羈絆。 <button onClick={() => update({ q: null })}>清除篩選</button>
        </div>
      )}
      <div className="card-grid wide">
        {list.map((t) => {
          const members = data.champions.filter((c) => c.traits.includes(t.id) && !c.variant);
          const starBased = SET_RULES.starCountTraits.includes(t.id);
          return (
            <div key={t.id} className="info-card">
              <div className="info-card-head">
                <span className={`hex ${styleClass(t.breakpoints.at(-1)?.style ?? 0)}`}><img src={t.icon} alt="" /></span>
                <div>
                  <b>{t.name}</b>
                  <div className="bp-row">
                    {t.breakpoints.map((bp, i) => <span key={i} className={`bp ${styleClass(bp.style)}`}>{bp.min}</span>)}
                  </div>
                </div>
              </div>
              {starBased && <p className="small hl-text">以英雄總星等計算</p>}
              {t.desc ? <Desc text={t.desc} /> : <p className="muted small">尚無羈絆說明</p>}
              <div className="row-wrap">
                {members.map((c) => <ChampIcon key={c.id} c={c} size={36} />)}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Augments() {
  const data = useGame();
  const [filters, update] = useFilters();
  const q = filters.get('q') ?? '';
  const tier = Number(filters.get('tier')) || null;
  const traitOnly = filters.get('related') === '1';
  const list = useMemo(
    () =>
      data.augments
        .filter(
          (a) =>
            (tier == null || a.tier === tier) &&
            (!traitOnly || a.traits.length > 0) &&
            (!q || a.name.includes(q) || a.desc.includes(q) || a.traits.some((t) => data.trait.get(t)?.name.includes(q))),
        )
        .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name, 'zh-Hant')),
    [data, q, tier, traitOnly],
  );
  return (
    <>
      <div className="toolbar">
        <input className="search" placeholder="搜尋符文名稱、說明或羈絆" value={q} onChange={(e) => update({ q: e.target.value })} />
        <div className="chips">
          <button className={`chip ${tier == null ? 'on' : ''}`} onClick={() => update({ tier: null })}>全部</button>
          {[1, 2, 3].map((t) => (
            <button key={t} className={`chip aug-chip-${t} ${tier === t ? 'on' : ''}`} onClick={() => update({ tier: String(t) })}>{AUG_TIER_NAME[t]}</button>
          ))}
          <button className={`chip ${traitOnly ? 'on' : ''}`} onClick={() => update({ related: traitOnly ? null : '1' })}>羈絆符文</button>
        </div>
        <span className="muted small">共 {list.length} 個</span>
      </div>
      <div className="card-grid">
        {list.map((a) => (
          <div key={a.id} className="info-card">
            <div className="info-card-head">
              <img src={a.icon} alt="" className={`aug-icon aug-tier-${a.tier}`} />
              <div>
                <b>{a.name}</b>
                <div className={`small aug-tier-text-${a.tier}`}>
                  {AUG_TIER_NAME[a.tier]}
                  {a.traits.map((t) => data.trait.get(t)?.name).filter(Boolean).map((n) => ` · ${n}`)}
                </div>
              </div>
            </div>
            <p className="desc small">{a.desc || '（無說明）'}</p>
          </div>
        ))}
      </div>
      <p className="muted small">
        符文等級由圖示檔名推測，可能有少數誤判。
      </p>
    </>
  );
}
