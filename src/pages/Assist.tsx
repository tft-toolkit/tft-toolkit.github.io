import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChampIcon, ItemIcon, placeClass } from '../components/Icons';
import { useGame } from '../data/SetDataContext';
import { DEMO_COMPS } from '../data/demoComps';
import { emblemValue, planItems, scoreComps, type Hand } from '../lib/assist';
import { useMyComps } from '../lib/storage';
import type { Comp } from '../types';

const STORE = 'tft-toolkit:assist';
const EMPTY: Hand = { units: [], components: {}, completed: [], emblems: [] };

function load(): Hand {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') };
  } catch {
    return EMPTY;
  }
}

export default function AssistPage() {
  const data = useGame();
  const navigate = useNavigate();
  const { comps: myComps } = useMyComps();
  const [hand, setHand] = useState<Hand>(load);
  const [picker, setPicker] = useState<'unit' | 'item' | 'emblem' | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);

  useEffect(() => localStorage.setItem(STORE, JSON.stringify(hand)), [hand]);

  const components = data.items.filter((i) => i.category === 'component');
  const completedList = data.items.filter((i) => i.category === 'completed' && i.from);
  const emblemList = data.items
    .filter((i) => i.category === 'emblem' && i.trait && data.trait.get(i.trait))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
  const emblems = hand.emblems ?? [];
  const pool = data.champions.filter((c) => !c.variant && c.cost <= 5).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));

  const comps = useMemo(() => {
    const seen = new Set<string>();
    const all: Comp[] = [...(data.community?.comps ?? []), ...myComps];
    const list = all.filter((c) => !seen.has(c.id) && seen.add(c.id));
    return list.length ? list : DEMO_COMPS;
  }, [data, myComps]);

  const empty = !hand.units.length && !hand.completed.length && !emblems.length && !Object.values(hand.components).some((n) => n > 0);
  const fits = useMemo(() => (empty ? [] : scoreComps(data, comps, hand).slice(0, 6)), [data, comps, hand, empty]);
  const chosen = fits.find((f) => f.comp.id === pick) ?? fits[0];
  const plan = useMemo(() => (chosen ? planItems(data, chosen.comp, hand) : null), [data, chosen, hand]);

  const toggleUnit = (id: string) =>
    setHand((h) => ({ ...h, units: h.units.includes(id) ? h.units.filter((x) => x !== id) : [...h.units, id] }));
  const addComp = (id: string, d: number) =>
    setHand((h) => {
      const n = Math.max(0, Math.min(9, (h.components[id] ?? 0) + d));
      return { ...h, components: { ...h.components, [id]: n } };
    });
  const addEmblem = (id: string) => setHand((h) => ({ ...h, emblems: [...(h.emblems ?? []), id].slice(0, 9) }));
  const dropEmblem = (i: number) => setHand((h) => ({ ...h, emblems: (h.emblems ?? []).filter((_, k) => k !== i) }));
  const lessEmblem = (id: string) =>
    setHand((h) => {
      const list = h.emblems ?? [];
      const i = list.lastIndexOf(id);
      return i < 0 ? h : { ...h, emblems: list.filter((_, k) => k !== i) };
    });
  const traitName = (id: string) => data.trait.get(id)?.name ?? '';
  const toggleDone = (id: string) =>
    setHand((h) => ({ ...h, completed: h.completed.includes(id) ? h.completed.filter((x) => x !== id) : [...h.completed, id] }));

  const champ = (id: string) => data.champ.get(id);
  const item = (id: string) => data.item.get(id);
  const qq = q.trim().toLowerCase();

  return (
    <div className="page assist-page">
      <div className="page-head">
        <h1>對局助手</h1>
        <span className="muted small">輸入手上的英雄、轉職徽章和散件，推薦最順的陣容，並排好散件要合什麼、徽章給誰。</span>
      </div>

      <div className="assist-layout">
        <aside className="assist-hand">
          <section className="panel">
            <div className="assist-h">
              <h3>我的英雄（{hand.units.length}）</h3>
              <button className="small-btn" onClick={() => setPicker(picker === 'unit' ? null : 'unit')}>
                {picker === 'unit' ? '完成' : '＋ 選英雄'}
              </button>
            </div>
            <div className="assist-picked">
              {hand.units.map((id) => {
                const c = champ(id);
                return c ? (
                  <span key={id} className="picked-unit" title="點擊移除" onClick={() => toggleUnit(id)}>
                    <ChampIcon c={c} size={40} link={false} tip={false} />
                    <i>✕</i>
                  </span>
                ) : null;
              })}
              {!hand.units.length && <span className="muted small">場上和備戰區的英雄都可以加。</span>}
            </div>
            {picker === 'unit' && (
              <div className="assist-picker">
                <input className="search" placeholder="搜尋英雄或羈絆" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
                <div className="assist-pool">
                  {pool
                    .filter(
                      (c) =>
                        !qq ||
                        c.name.toLowerCase().includes(qq) ||
                        c.traits.some((t) => data.trait.get(t)?.name.toLowerCase().includes(qq)),
                    )
                    .map((c) => (
                      <span key={c.id} className={hand.units.includes(c.id) ? 'on' : ''} onClick={() => toggleUnit(c.id)}>
                        <ChampIcon c={c} size={38} link={false} />
                      </span>
                    ))}
                </div>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="assist-h">
              <h3>轉職徽章（{emblems.length}）</h3>
              {picker === 'emblem' && <span className="muted small">左鍵 +1、右鍵 −1</span>}
              <button className="small-btn" onClick={() => setPicker(picker === 'emblem' ? null : 'emblem')}>
                {picker === 'emblem' ? '完成' : '＋ 選徽章'}
              </button>
            </div>
            <div className="assist-picked">
              {emblems.map((id, i) => {
                const it = item(id);
                return it ? (
                  <span key={i} className="picked-unit" title="點擊移除" onClick={() => dropEmblem(i)}>
                    <ItemIcon it={it} size={34} />
                    <i>✕</i>
                  </span>
                ) : null;
              })}
              {!emblems.length && <span className="muted small">開局城邦給的轉職、鏟子合出來的徽章都可以加，同一種可以加多個。</span>}
            </div>
            {picker === 'emblem' && (
              <div className="assist-pool emblems">
                {emblemList.map((it) => {
                  const n = emblems.filter((x) => x === it.id).length;
                  return (
                    <span
                      key={it.id}
                      className={n ? 'on' : ''}
                      onClick={() => addEmblem(it.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        lessEmblem(it.id);
                      }}
                    >
                      <ItemIcon it={it} size={32} />
                      <small>{traitName(it.trait!)}</small>
                      {n > 1 && <b className="owned-n">{n}</b>}
                    </span>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="assist-h">
              <h3>散件</h3>
              <span className="muted small">左鍵 +1、右鍵 −1</span>
            </div>
            <div className="owned-row">
              {components.map((c) => {
                const n = hand.components[c.id] ?? 0;
                return (
                  <div
                    key={c.id}
                    className={`owned-cell ${n ? 'has' : ''}`}
                    onClick={() => addComp(c.id, 1)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      addComp(c.id, -1);
                    }}
                  >
                    <ItemIcon it={c} size={40} />
                    {n > 0 && <span className="owned-n">{n}</span>}
                  </div>
                );
              })}
            </div>
            <div className="assist-h">
              <h3>已合好的裝備（{hand.completed.length}）</h3>
              <button className="small-btn" onClick={() => setPicker(picker === 'item' ? null : 'item')}>
                {picker === 'item' ? '完成' : '＋ 選裝備'}
              </button>
            </div>
            <div className="assist-picked">
              {hand.completed.map((id, i) => {
                const it = item(id);
                return it ? (
                  <span key={i} className="picked-unit" title="點擊移除" onClick={() => toggleDone(id)}>
                    <ItemIcon it={it} size={34} />
                    <i>✕</i>
                  </span>
                ) : null;
              })}
            </div>
            {picker === 'item' && (
              <div className="assist-pool items">
                {completedList.map((it) => (
                  <span key={it.id} className={hand.completed.includes(it.id) ? 'on' : ''} onClick={() => toggleDone(it.id)}>
                    <ItemIcon it={it} size={32} />
                  </span>
                ))}
              </div>
            )}
            <button className="danger assist-clear" onClick={() => setHand(EMPTY)} disabled={empty}>
              全部清空（下一場）
            </button>
          </section>
        </aside>

        <div className="assist-main">
          {empty ? (
            <div className="panel empty">先在左邊加入手上的英雄、轉職徽章或散件，就會列出最順的陣容。</div>
          ) : (
            <>
              <section className="assist-fits">
                {fits.map((f, i) => (
                  <div key={f.comp.id} className={`fit-card ${chosen?.comp.id === f.comp.id ? 'on' : ''}`} onClick={() => setPick(f.comp.id)}>
                    <div className="fit-head">
                      <span className="fit-rank">#{i + 1}</span>
                      <span className={`tier-letter small tier-${f.comp.tier}`}>{f.comp.tier}</span>
                      <b className="fit-name">{f.comp.name}</b>
                      {f.comp.stats && <span className={`small ${placeClass(f.comp.stats.avgPlace)}`}>平均 {f.comp.stats.avgPlace.toFixed(2)}</span>}
                      <span className="fit-score">{f.score.toFixed(0)}</span>
                    </div>
                    <div className="fit-bar">
                      <i style={{ width: `${Math.min(100, f.score)}%` }} />
                    </div>
                    <div className="fit-units">
                      {f.comp.units.map((u, k) => {
                        const c = champ(u.id);
                        return c ? <ChampIcon key={k} c={c} size={32} star={u.star} dim={!hand.units.includes(u.id)} tip={false} link={false} /> : null;
                      })}
                    </div>
                    {f.emblems.length > 0 && (
                      <div className="fit-emblems small">
                        {f.emblems.map((u, k) => {
                          const it = item(u.emblem);
                          const v = emblemValue(u);
                          const cls = v >= 0.9 ? 'good' : v >= 0.5 ? 'mid' : 'off';
                          return it ? (
                            <span key={k} className={`fit-emblem ${cls}`}>
                              <ItemIcon it={it} size={18} />
                              {traitName(u.trait)}
                              {u.listed ? ' 推薦裝' : u.unit ? ` ${u.from}→${u.to}${u.level ? ' ↑' : ''}` : ' 用不到'}
                            </span>
                          ) : null;
                        })}
                      </div>
                    )}
                    <div className="fit-meta small">
                      <span>英雄 {f.have.length}/{f.comp.units.length}</span>
                      <span>裝備 {f.craftable.length} 件合得出來</span>
                      {f.emblems.length > 0 && <span>徽章 {f.emblems.filter((u) => emblemValue(u) >= 0.5).length}/{f.emblems.length} 用得上</span>}
                      {f.missing.length > 0 && (
                        <span className="muted">
                          先找：{f.missing.slice(0, 3).map((id) => champ(id)?.name).filter(Boolean).join('、')}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </section>

              {chosen && plan && (
                <section className="panel assist-plan">
                  <div className="assist-h">
                    <h3>散件分配：{chosen.comp.name}</h3>
                    <div className="row-wrap">
                      <button className="small-btn" onClick={() => navigate(`/?open=${encodeURIComponent(chosen.comp.id)}`)}>
                        在陣容排行開啟
                      </button>
                    </div>
                  </div>
                  {chosen.emblems.some((u) => !u.listed) && (
                    <>
                      <h4>徽章給誰</h4>
                      <ul className="plan-emblems">
                        {chosen.emblems
                          .filter((u) => !u.listed)
                          .map((u, i) => {
                            const it = item(u.emblem);
                            const c = u.unit ? champ(u.unit) : null;
                            return it ? (
                              <li key={i}>
                                <ItemIcon it={it} size={30} />
                                <b>{it.name}</b>
                                <span className="op">→</span>
                                {c ? (
                                  <>
                                    <ChampIcon c={c} size={30} tip={false} />
                                    <span>{c.name}</span>
                                    <span className={`small ${emblemValue(u) >= 0.9 ? 'place-good' : emblemValue(u) >= 0.5 ? '' : 'muted'}`}>
                                      {traitName(u.trait)} {u.from} → {u.to}
                                      {u.level
                                        ? u.core
                                          ? '（主羈絆升到下一階）'
                                          : '（多開一個小羈絆）'
                                        : u.core
                                          ? u.next
                                            ? `（離 ${u.next} 還差 ${u.next - u.to} 隻）`
                                            : '（已經滿階）'
                                          : '（這套沒玩這個羈絆，效果不大）'}
                                    </span>
                                  </>
                                ) : (
                                  <span className="muted small">陣容裡每隻都已經有這個羈絆，用不到</span>
                                )}
                              </li>
                            ) : null;
                          })}
                      </ul>
                    </>
                  )}
                  {plan.steps.length === 0 && plan.later.length === 0 && <div className="muted">這個陣容沒有指定主力裝備。</div>}
                  {plan.steps.length > 0 && (
                    <ol className="plan-steps">
                      {plan.steps.map((s, i) => {
                        const it = item(s.item);
                        const c = champ(s.unit);
                        return it ? (
                          <li key={i}>
                            <span className="plan-no">{i + 1}</span>
                            {s.from ? (
                              <>
                                <ItemIcon it={item(s.from[0])!} size={24} />
                                <span className="op">＋</span>
                                <ItemIcon it={item(s.from[1])!} size={24} />
                                <span className="op">＝</span>
                              </>
                            ) : (
                              <span className="tag">已合好</span>
                            )}
                            <ItemIcon it={it} size={32} />
                            <b>{it.name}</b>
                            <span className="op">→</span>
                            {c && <ChampIcon c={c} size={30} tip={false} />}
                            <span>{c?.name}</span>
                          </li>
                        ) : null;
                      })}
                    </ol>
                  )}
                  {plan.later.length > 0 && (
                    <>
                      <h4>還缺散件</h4>
                      <div className="plan-later">
                        {plan.later.map((l, i) => {
                          const it = item(l.item);
                          return it ? (
                            <div key={i} className="later">
                              <ItemIcon it={it} size={28} />
                              <span className="small">
                                {it.name}（{champ(l.unit)?.name}）差
                              </span>
                              {l.need.map((n, k) => (item(n) ? <ItemIcon key={k} it={item(n)!} size={22} /> : null))}
                            </div>
                          ) : null;
                        })}
                      </div>
                    </>
                  )}
                  {plan.alt.length > 0 && (
                    <>
                      <h4>剩下的散件還能合（主力常帶的替代裝）</h4>
                      <div className="plan-later">
                        {plan.alt.map((a, i) => {
                          const it = item(a.item);
                          return it ? (
                            <div key={i} className="later">
                              <ItemIcon it={item(a.from[0])!} size={22} />
                              <ItemIcon it={item(a.from[1])!} size={22} />
                              <span className="op">＝</span>
                              <ItemIcon it={it} size={28} />
                              <span className="small">
                                {it.name} → {champ(a.unit)?.name}
                              </span>
                            </div>
                          ) : null;
                        })}
                      </div>
                    </>
                  )}
                  {plan.leftover.length > 0 && (
                    <div className="muted small plan-left">
                      剩下：
                      {plan.leftover.map((l) => (
                        <span key={l.id}>
                          {item(l.id)?.name}×{l.n}
                        </span>
                      ))}
                      （可以留著等下一件，或先合給前排坦）
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
