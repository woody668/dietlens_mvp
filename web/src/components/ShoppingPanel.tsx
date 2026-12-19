import { useState } from 'react'
import { api, type ShoppingItem, type ShoppingList } from '../lib/api'

type StockPrompt = {
  item: ShoppingItem
  quantity: string
  expiresOn: string
}

export function ShoppingPanel({ planId, userId, onInventoryChanged }: { planId: string; userId: string; onInventoryChanged?: () => void }) {
  const [list, setList] = useState<ShoppingList | null>(null)
  const [items, setItems] = useState<ShoppingItem[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stockPrompt, setStockPrompt] = useState<StockPrompt | null>(null)
  const [stocking, setStocking] = useState(false)
  const [stockedMap, setStockedMap] = useState<Record<string, { quantity: number; unit: string }>>({})

  function defaultStockQty(item: ShoppingItem): string {
    if (item.needed != null && item.needed > 0) return String(item.needed)
    const target = Math.max(item.quantity + (item.adjustment || 0), 1)
    return String(target)
  }

  function openStockPrompt(item: ShoppingItem) {
    setError('')
    setStockPrompt({ item, quantity: defaultStockQty(item), expiresOn: '' })
  }

  async function updateItem(item: ShoppingItem, changes: Record<string, unknown>) {
    if (!list) return
    setBusy(true); setError('')
    try {
      await api.shoppingItemUpdate(list.list_id, item.item_id, changes)
      const refreshed = await api.shoppingDiff(list.list_id)
      setItems(refreshed)
      if (changes.purchase_status === 'done') {
        const latest = refreshed.find(entry => entry.item_id === item.item_id) ?? item
        openStockPrompt(latest)
      } else if (changes.purchase_status && changes.purchase_status !== 'done' && stockPrompt?.item.item_id === item.item_id) {
        setStockPrompt(null)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '清单状态暂时无法保存')
    } finally {
      setBusy(false)
    }
  }

  async function confirmStockIn() {
    if (!stockPrompt || !list || stocking) return
    const qty = Number(stockPrompt.quantity)
    if (!stockPrompt.quantity.trim() || !Number.isFinite(qty) || qty <= 0) {
      setError('入库数量需要是大于 0 的数字')
      return
    }
    setStocking(true); setError('')
    try {
      const target = stockPrompt.item
      await api.inventoryUpsert({
        inventory_id: `web-${userId}-${crypto.randomUUID()}`,
        user_id: userId,
        ingredient_id: target.ingredient_id,
        name: target.name,
        quantity: qty,
        quantity_band: null,
        unit: target.unit,
        expires_on: stockPrompt.expiresOn || null,
        version: 1,
      })
      const refreshed = await api.shoppingDiff(list.list_id)
      setItems(refreshed)
      setStockedMap(prev => ({ ...prev, [target.item_id]: { quantity: qty, unit: target.unit } }))
      setStockPrompt(null)
      onInventoryChanged?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : '暂时无法写入家里库存，请稍后重试')
    } finally {
      setStocking(false)
    }
  }

  async function generate() {
    if (busy) return
    setBusy(true); setError(''); setItems(null); setStockPrompt(null)
    try {
      const next = await api.shoppingList(planId)
      setList(next)
      setItems(await api.shoppingDiff(next.list_id))
    } catch (e) {
      setError(e instanceof Error ? e.message : '采购清单暂时不可用')
    } finally {
      setBusy(false)
    }
  }

  return <section className="shopping-panel" aria-label="采购与库存核对">
    <button className="primary-action secondary" disabled={busy || stocking} onClick={generate}>{busy ? '正在核对库存…' : list ? '重新核对库存' : '生成采购清单'}</button>
    {error && <p className="error" role="alert">{error}</p>}
    {items && <div className="shopping-results"><h3>采购清单</h3><p>对照菜单和家里现有食材先算缺口；勾完「已购买」后可选择顺手加入家里库存，未确认不会自动改动库存。</p>
      <div className="workbench">{items.map(item => {
        const known = item.needed != null
        const covered = known && item.needed === 0
        const totalNeed = Math.max(0, item.quantity + (item.adjustment || 0))
        const pct = covered ? 100 : known && totalNeed > 0 ? Math.max(6, Math.round(((totalNeed - (item.needed ?? 0)) / totalNeed) * 100)) : 0
        const isPrompting = stockPrompt?.item.item_id === item.item_id
        const stocked = stockedMap[item.item_id]
        return <div className="shopping-row" key={item.item_id}>
          <div>
            <strong>{item.name}</strong>
            <p>系统建议 {item.quantity}{item.unit}{item.adjustment ? ` · 手动调整 ${item.adjustment > 0 ? '+' : ''}${item.adjustment}${item.unit}` : ''}</p>
            <div className="shopping-controls">
              <label>自己微调数量<input key={`${item.item_id}:${item.adjustment}`} aria-label={`调整${item.name}采购数量`} type="number" step="any" defaultValue={item.adjustment} onBlur={event => { const value = Number(event.target.value); if (Number.isFinite(value) && value !== item.adjustment) void updateItem(item, { adjustment: value }) }} /></label>
            </div>
          </div>
          <div>
            <span className={`tag ${!known ? 'gray' : covered ? 'ok' : 'plan'}`}>{!known ? '库存情况未知' : covered ? '家里够' : `还需 ${item.needed}${item.unit}`}</span>
            <div className="shopping-controls">
              <label>采购<select disabled={busy || stocking} value={item.purchase_status} onChange={event => void updateItem(item, { purchase_status: event.target.value })}><option value="todo">待采购</option><option value="in_progress">采购中</option><option value="done">已购买</option></select></label>
              <label>准备<select disabled={busy || stocking} value={item.preparation_status} onChange={event => void updateItem(item, { preparation_status: event.target.value })}><option value="todo">未准备</option><option value="in_progress">准备中</option><option value="done">已准备</option></select></label>
            </div>
            {item.purchase_status === 'done' && !isPrompting && (
              <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {stocked ? (
                  <>
                    <span className="tag ok">已入库 {stocked.quantity}{stocked.unit}</span>
                    <button type="button" className="plain-btn" style={{ minHeight: 30, fontSize: 12.5 }} onClick={() => openStockPrompt(item)}>再记一笔</button>
                  </>
                ) : (
                  <button type="button" className="secondary" style={{ minHeight: 32, padding: '0 12px', fontSize: 13 }} onClick={() => openStockPrompt(item)}>顺手加入家里库存</button>
                )}
              </div>
            )}
          </div>
          <div className="shopping-bar"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: covered ? '#2F8A5E' : known ? '#F2B23A' : '#CBD6CE' }} /></div>
          {isPrompting && stockPrompt && (
            <div className="shopping-stock-card" role="region" aria-label={`确认将${item.name}加入库存`}>
              <div className="shopping-stock-head">
                <strong>买好了「{item.name}」，顺手放进家里库存？</strong>
                <span>将记为一笔新购入食材，不影响家里原有的旧批次</span>
              </div>
              <div className="shopping-stock-fields">
                <label>
                  买回来的数量（{item.unit}）
                  <input
                    aria-label={`${item.name}入库数量`}
                    type="number"
                    step="any"
                    min="0.01"
                    value={stockPrompt.quantity}
                    onChange={e => setStockPrompt(prev => prev ? { ...prev, quantity: e.target.value } : null)}
                  />
                </label>
                <label>
                  到期日期（可选）
                  <input
                    aria-label={`${item.name}到期日期`}
                    type="date"
                    value={stockPrompt.expiresOn}
                    onChange={e => setStockPrompt(prev => prev ? { ...prev, expiresOn: e.target.value } : null)}
                  />
                </label>
                <div className="shopping-stock-actions">
                  <button type="button" className="primary-action" disabled={stocking} onClick={() => void confirmStockIn()}>{stocking ? '正在入库…' : '确认加入库存'}</button>
                  <button type="button" className="secondary" disabled={stocking} onClick={() => setStockPrompt(null)}>暂不入库</button>
                </div>
              </div>
            </div>
          )}
        </div>
      })}</div>
      {items.length > 0 && items.every(item => item.needed === 0) && <p className="notice">当前可核实库存已覆盖这份计划，暂时无需采购。</p>}
    </div>}
  </section>
}
