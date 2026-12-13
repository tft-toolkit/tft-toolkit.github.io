import { useEffect, useMemo, useState, type DragEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChampIcon, ItemIcon, placeClass, TraitBadge } from '../components/Icons';
import { useGame } from '../data/SetDataContext';
import { autoPlacePos, BOARD_COLS, BOARD_ROWS, boardToUnits, decodeBoard, emptyBoard, encodeBoard, type Board } from '../lib/share';
import { shareUrl } from '../lib/desktop';
import { useMyComps } from '../lib/storage';
import { copyText, decodeTeamCode, encodeTeamCode } from '../lib/teamcode';
import { computeTraits, teamSize, unitTraits } from '../lib/traits';
import type { CompUnit, ItemCategory, Tier } from '../types';

const ITEM_TABS: { key: ItemCategory; label: string }[] = [
  { key: 'completed', label: '成裝' },
  { key: 'emblem', label: '徽章' },
  { key: 'artifact', label: '神器' },
  { key: 'radiant', label: '光明' },
  { key: 'special', label: '特殊' },
  { key: 'component', label: '散件' },
];

const DT_CHAMP = 'application/x-tft-champ';
const DT_ITEM = 'application/x-tft-item';
const DT_POS = 'application/x-tft-pos';

export default function BuilderPage() {
  const data = useGame();
  const [params, setParams] = useSearchParams();
  const fromId = params.get('from');
  const { comps: myComps, upsert } = useMyComps();
  const [board, setBoard] = useState<Board>(() => {
    const code = params.get('b');
    return code ? decodeBoard(code) : emptyBoard();
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [costFilter, setCostFilter] = useState<number | null>(null);
  const [traitFilter, setTraitFilter] = useState('');
  const [itemTab, setItemTab] = useState<ItemCategory>('completed');
  const [toast, setToast] = useState('');
  const [saving, setSaving] = useState(false);
  const [pasting, setPasting] = useState(false);

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (board.some(Boolean)) next.set('b', encodeBoard(board));
    else next.delete('b');
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [board]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2000);
    return () => clearTimeout(t);
  }, [toast]);

  const units = useMemo(() => boardToUnits(board), [board]);
  const traits = useMemo(() => computeTraits(units, data), [units, data]);
  const size = teamSize(units);
  const totalCost = units.reduce((s, u) => {
    const c = data.champ.get(u.id)?.cost ?? 0;
    return s + c * Math.pow(3, (u.star ?? 1) - 1);
  }, 0);

  const update = (fn: (b: Board) => void) =>
    setBoard((prev) => {
      const next = prev.slice();
      fn(next);
      return next;
    });

  const placeChamp = (id: string, pos?: number) => {
    const range = data.champ.get(id)?.stats.range ?? 1;
    const p = pos ?? autoPlacePos(board, range);
    if (p < 0) return setToast('棋盤已滿');
    update((b) => {
      b[p] = { id, star: 1, items: [] };
    });
    setSelected(p);
  };

  const addItem = (pos: number, itemId: string) => {
    const u = board[pos];
    if (!u) return;
    const it = data.item.get(itemId);
    if (!it) return;
    const items = u.items ?? [];
    if (items.length >= 3) return setToast('每隻英雄最多 3 件裝備');
    if (it.category === 'emblem' && it.trait && unitTraits(u, data).includes(it.trait)) {
      return setToast('該英雄已有此羈絆');
    }
    if (it.unique && items.includes(itemId)) return setToast('此裝備每隻英雄限帶 1 件');
    update((b) => {
      b[pos] = { ...u, items: [...items, itemId] };
    });
  };

  const removeItem = (pos: number, idx: number) =>
    update((b) => {
      const u = b[pos];
      if (u) b[pos] = { ...u, items: (u.items ?? []).filter((_, i) => i !== idx) };
    });

  const setStar = (pos: number, star: 1 | 2 | 3) =>
    update((b) => {
      const u = b[pos];
      if (u) b[pos] = { ...u, star };
    });

  const removeUnit = (pos: number) => {
    update((b) => {
      b[pos] = null;
    });
    if (selected === pos) setSelected(null);
  };

  const onHexDrop = (pos: number, e: DragEvent) => {
    e.preventDefault();
    const champ = e.dataTransfer.getData(DT_CHAMP);
    const item = e.dataTransfer.getData(DT_ITEM);
    const from = e.dataTransfer.getData(DT_POS);
    if (champ) placeChamp(champ, pos);
    else if (item) addItem(pos, item);
    else if (from !== '') {
      const f = Number(from);
      if (f === pos) return;
      update((b) => {
        [b[f], b[pos]] = [b[pos], b[f]];
      });
      setSelected(pos);
    }
  };

  const onPoolDrop = (e: DragEvent) => {
    const from = e.dataTransfer.getData(DT_POS);
    if (from !== '') {
      e.preventDefault();
      removeUnit(Number(from));
    }
  };

  const pool = useMemo(() => {
    const needle = q.trim();
    return data.champions.filter((c) => {
      if (costFilter && c.cost !== costFilter) return false;
      if (traitFilter && !c.traits.includes(traitFilter)) return false;
      if (needle && !c.name.includes(needle) && !c.traits.some((t) => data.trait.get(t)?.name.includes(needle))) return false;
      return true;
    });
  }, [data, q, costFilter, traitFilter]);

  const onBoard = new Set(units.map((u) => u.id));
  const sel = selected != null ? board[selected] : null;
  const selChamp = sel ? data.champ.get(sel.id) : null;

  const copyLink = async () => {
    setToast((await copyText(shareUrl(location.hash.slice(1) || '/builder'))) ? '已複製分享連結' : '複製失敗');
  };
  const copyTeamCode = async () => {
    setToast((await copyText(encodeTeamCode(units, data))) ? '已複製陣容碼：到遊戲的隊伍規劃器按「貼上」' : '複製失敗');
  };
  const importTeamCode = (ids: string[]) => {
    const next = emptyBoard();
    for (const id of ids) {
      const p = autoPlacePos(next, data.champ.get(id)?.stats.range ?? 1);
      if (p >= 0) next[p] = { id, star: 1, items: [] };
    }
    setBoard(next);
    setSelected(null);
  };

  const editing = fromId ? myComps.find((c) => c.id === fromId) : undefined;

  return (
    <div className="page builder">
      <div className="page-head">
        <h1>組隊模擬器</h1>
        <div className="builder-actions">
          <span className="pill">人口 {size}</span>
          <span className="pill">總花費 {totalCost} 金</span>
          <button onClick={() => setPasting(true)} title="貼上遊戲隊伍規劃器複製出來的陣容碼">貼上陣容碼</button>
          <button onClick={copyTeamCode} disabled={!units.length} title="到遊戲的隊伍規劃器按「貼上」即可匯入">複製陣容碼</button>
          <button onClick={copyLink} disabled={!units.length}>複製分享連結</button>
          <button className="primary" onClick={() => setSaving(true)} disabled={!units.length}>
            {editing ? '更新我的陣容' : '存成我的陣容'}
          </button>
          <button className="danger" onClick={() => (setBoard(emptyBoard()), setSelected(null))} disabled={!units.length}>
            清空
          </button>
        </div>
      </div>

      <div className="builder-grid">
        <aside className="panel traits-panel">
          <h3>羈絆</h3>
          {traits.length === 0 && <div className="muted small">把英雄放上棋盤後會顯示羈絆。</div>}
          {traits.map((t) => (
            <TraitBadge key={t.trait.id} state={t} />
          ))}
        </aside>

        <main className="builder-center">
          <div className="board" onClick={() => setSelected(null)}>
            {Array.from({ length: BOARD_ROWS }, (_, r) => (
              <div key={r} className={`hex-row ${r % 2 ? 'odd' : ''}`}>
                {Array.from({ length: BOARD_COLS }, (_, c) => {
                  const pos = r * BOARD_COLS + c;
                  const u = board[pos];
                  const ch = u ? data.champ.get(u.id) : null;
                  return (
                    <div
                      key={c}
                      className={`hex-cell ${ch ? `filled cost-${ch.cost}` : ''} ${selected === pos ? 'selected' : ''}`}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => onHexDrop(pos, e)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (u) setSelected(pos);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        if (u) removeUnit(pos);
                      }}
                      draggable={!!u}
                      onDragStart={(e) => e.dataTransfer.setData(DT_POS, String(pos))}
                      title={ch ? `${ch.name}（右鍵移除）` : ''}
                    >
                      <div className="hex-inner">{ch && <img src={ch.icon} alt={ch.name} draggable={false} />}</div>
                      {u && (u.star ?? 1) > 1 && <div className={`hex-stars stars-${u.star}`}>{'★'.repeat(u.star!)}</div>}
                      {u && (u.items?.length ?? 0) > 0 && (
                        <div className="hex-items">
                          {u.items!.map((id, i) => {
                            const it = data.item.get(id);
                            return it ? <img key={i} src={it.icon} alt={it.name} draggable={false} /> : null;
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            <div className="board-hint">↑ 前排　·　拖曳英雄/裝備到格子，格子之間可拖曳交換，右鍵移除</div>
          </div>

          {sel && selChamp && selected != null && (
            <UnitEditor
              unit={sel}
              onStar={(s) => setStar(selected, s)}
              onRemoveItem={(i) => removeItem(selected, i)}
              onAddItem={(id) => addItem(selected, id)}
              onRemove={() => removeUnit(selected)}
            />
          )}

          <div className="panel pool" onDragOver={(e) => e.preventDefault()} onDrop={onPoolDrop}>
            <div className="pool-filters">
              <input className="search" placeholder="搜尋英雄或羈絆" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="chips">
                {[...new Set(data.champions.map((c) => c.cost))].sort().map((c) => (
                  <button key={c} className={`chip cost-chip-${c} ${costFilter === c ? 'on' : ''}`} onClick={() => setCostFilter(costFilter === c ? null : c)}>
                    {c} 費
                  </button>
                ))}
              </div>
              <select value={traitFilter} onChange={(e) => setTraitFilter(e.target.value)}>
                <option value="">全部羈絆</option>
                {data.traits.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
            <div className="pool-grid">
              {pool.map((c) => (
                <ChampIcon
                  key={c.id}
                  c={c}
                  size={52}
                  showName
                  dim={onBoard.has(c.id)}
                  onClick={() => placeChamp(c.id)}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(DT_CHAMP, c.id)}
                />
              ))}
            </div>
          </div>
        </main>

        <aside className="panel items-panel">
          <h3>裝備</h3>
          <div className="seg small">
            {ITEM_TABS.map((t) => (
              <button key={t.key} className={itemTab === t.key ? 'on' : ''} onClick={() => setItemTab(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="muted small">{selected != null && sel ? `點擊裝備加到「${selChamp?.name}」` : '先選取棋盤上的英雄，或直接拖曳裝備'}</div>
          <div className="item-grid">
            {data.items
              .filter((i) => i.category === itemTab)
              .map((it) => (
                <ItemIcon
                  key={it.id}
                  it={it}
                  size={38}
                  onClick={() => selected != null && addItem(selected, it.id)}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData(DT_ITEM, it.id)}
                />
              ))}
          </div>
        </aside>
      </div>

      {saving && (
        <SaveDialog
          initial={editing ? { name: editing.name, tier: editing.tier, style: editing.style ?? '', notes: editing.notes ?? '' } : undefined}
          onCancel={() => setSaving(false)}
          onSave={(v) => {
            upsert({
              id: editing?.id ?? `custom-${Date.now().toString(36)}`,
              name: v.name,
              tier: v.tier,
              style: v.style || undefined,
              notes: v.notes || undefined,
              units,
              source: 'custom',
            });
            setSaving(false);
            setToast(editing ? '已更新' : '已存到「陣容排行 → 我的陣容」');
          }}
        />
      )}
      {pasting && (
        <PasteDialog
          onCancel={() => setPasting(false)}
          onImport={(ids, unknown) => {
            importTeamCode(ids);
            setPasting(false);
            setToast(`已匯入 ${ids.length} 名英雄${unknown ? `（${unknown} 個編號不認得，已略過）` : ''}`);
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function PasteDialog({ onCancel, onImport }: { onCancel: () => void; onImport: (ids: string[], unknown: number) => void }) {
  const data = useGame();
  const [text, setText] = useState('');
  const parsed = text.trim() ? decodeTeamCode(text, data) : null;
  const error = !text.trim()
    ? ''
    : !parsed
      ? '格式不對：陣容碼長得像 02 開頭、TFTSet 結尾的一串英數字。'
      : parsed.set != null && parsed.set !== data.setNumber
        ? `這是第 ${parsed.set} 季的陣容碼，英雄可能對不上。`
        : !parsed.ids.length
          ? '沒有認得的英雄。'
          : '';
  return (
    <div className="modal-bg" onClick={onCancel}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (parsed?.ids.length) onImport(parsed.ids, parsed.unknown);
        }}
      >
        <h3>貼上陣容碼</h3>
        <p className="muted small">在遊戲的隊伍規劃器按「複製」，再貼到這裡。陣容碼只記錄英雄，不含站位、星級與裝備，匯入後會依射程自動擺位。</p>
        <label>
          陣容碼
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={`02…TFTSet${data.setNumber}`} />
        </label>
        {error && <div className="form-error">{error}</div>}
        {parsed && parsed.ids.length > 0 && (
          <div className="paste-preview">
            {parsed.ids.map((id, i) => {
              const c = data.champ.get(id);
              return c ? <ChampIcon key={i} c={c} size={36} link={false} /> : null;
            })}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>取消</button>
          <button type="submit" className="primary" disabled={!parsed?.ids.length}>匯入（會取代目前棋盤）</button>
        </div>
      </form>
    </div>
  );
}

function UnitEditor({
  unit, onStar, onRemoveItem, onAddItem, onRemove,
}: {
  unit: CompUnit;
  onStar: (s: 1 | 2 | 3) => void;
  onRemoveItem: (i: number) => void;
  onAddItem: (id: string) => void;
  onRemove: () => void;
}) {
  const data = useGame();
  const c = data.champ.get(unit.id)!;
  const popular = (data.unitStats?.units[unit.id]?.items ?? [])
    .filter((s) => data.item.has(s.id))
    .slice(0, 6);
  return (
    <div className="panel unit-editor">
      <span title="點擊看詳細資料"><ChampIcon c={c} size={48} /></span>
      <div className="ue-name">
        <b>{c.name}</b>
        <span className={`cost-text-${c.cost}`}> {c.cost} 費</span>
      </div>
      <div className="seg small">
        {([1, 2, 3] as const).map((s) => (
          <button key={s} className={(unit.star ?? 1) === s ? 'on' : ''} onClick={() => onStar(s)}>
            {'★'.repeat(s)}
          </button>
        ))}
      </div>
      <div className="ue-items">
        {[0, 1, 2].map((i) => {
          const it = unit.items?.[i] ? data.item.get(unit.items[i]) : null;
          return it ? (
            <span key={i} title="點擊移除">
              <ItemIcon it={it} size={36} onClick={() => onRemoveItem(i)} />
            </span>
          ) : (
            <span key={i} className="item-slot" />
          );
        })}
      </div>
      <button className="danger" onClick={onRemove}>移除</button>
      {popular.length > 0 && (
        <div className="ue-popular">
          <span className="muted small">熱門裝備（點擊加入）</span>
          {popular.map((s) => (
            <span key={s.id} className="ue-pop-item" title={`${s.games} 場，平均第 ${s.avgPlace.toFixed(2)} 名`}>
              <ItemIcon it={data.item.get(s.id)!} size={30} onClick={() => onAddItem(s.id)} />
              <small className={placeClass(s.avgPlace)}>{s.avgPlace.toFixed(2)}</small>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

interface SaveValues { name: string; tier: Tier; style: string; notes: string }

function SaveDialog({ initial, onCancel, onSave }: { initial?: SaveValues; onCancel: () => void; onSave: (v: SaveValues) => void }) {
  const [v, setV] = useState<SaveValues>(initial ?? { name: '', tier: 'A', style: '', notes: '' });
  return (
    <div className="modal-bg" onClick={onCancel}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (v.name.trim()) onSave({ ...v, name: v.name.trim() });
        }}
      >
        <h3>{initial ? '更新陣容' : '存成我的陣容'}</h3>
        <label>名稱<input autoFocus required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="例如：盛放繁花 艾希" /></label>
        <label>
          評級
          <select value={v.tier} onChange={(e) => setV({ ...v, tier: e.target.value as Tier })}>
            {(['S', 'A', 'B', 'C', 'X'] as Tier[]).map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>打法<input value={v.style} onChange={(e) => setV({ ...v, style: e.target.value })} placeholder="例如：速 8、7 級搜牌、1 費重搜" /></label>
        <label>說明<textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></label>
        <div className="modal-actions">
          <button type="button" onClick={onCancel}>取消</button>
          <button type="submit" className="primary">儲存</button>
        </div>
      </form>
    </div>
  );
}
