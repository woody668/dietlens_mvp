import { useEffect, useRef, useState } from 'react'
import { Bell, Plus, Trash2, X } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { useSessionDraft } from '../lib/useSessionDraft'

type Item = { inventory_id: string; ingredient_id: string; name: string; quantity: number|null; unit: string; version:number; expires_on:string|null; quantity_band:string|null }
const emptyForm = { inventory_id: '', ingredient_id: '', name: '', quantity: '', unit: 'g', version:1, expires_on:'', quantityUnknown:false }
const units = ['g', 'kg', 'ml', 'l', '个', '份', '件', '包', '瓶']

function daysLeftOf(iso?: string | null): number | null {
  if (!iso) return null
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const target = new Date(`${iso}T00:00:00`).getTime()
  return Number.isFinite(target) ? Math.round((target - today) / 86_400_000) : null
}

function expiryMeta(days: number | null, quantity: number | null) {
  if (quantity == null) return { text: '数量待核实', color: 'var(--muted)', accent: '#9DA9A2', badgeBg: '#EEF1EC', badgeFg: 'var(--muted)', pct: 0, dashed: true, urgent: false }
  if (quantity === 0) return { text: '已用完', color: '#9B2A1F', accent: '#B8C2BC', badgeBg: '#EEF1EC', badgeFg: 'var(--muted)', pct: 0, dashed: true, urgent: false }
  if (days == null) return { text: '未标效期', color: 'var(--muted)', accent: '#62A882', badgeBg: 'var(--celadon)', badgeFg: 'var(--leaf-deep)', pct: 55, dashed: false, urgent: false }
  if (days < 0) return { text: `已过期 ${Math.abs(days)} 天`, color: '#9B2A1F', accent: '#D9493A', badgeBg: 'var(--tomato-soft)', badgeFg: '#9B2A1F', pct: 8, dashed: false, urgent: true }
  if (days === 0) return { text: '今天到期', color: '#9B2A1F', accent: '#D9493A', badgeBg: 'var(--tomato-soft)', badgeFg: '#9B2A1F', pct: 12, dashed: false, urgent: true }
  if (days === 1) return { text: '明天到期', color: '#9B2A1F', accent: '#D9493A', badgeBg: 'var(--tomato-soft)', badgeFg: '#9B2A1F', pct: 18, dashed: false, urgent: true }
  if (days <= 3) return { text: `还剩 ${days} 天`, color: '#8A5B08', accent: '#F2B23A', badgeBg: 'var(--yolk-soft)', badgeFg: '#8A5B08', pct: 38, dashed: false, urgent: false }
  if (days >= 30) return { text: `还剩约 ${Math.round(days / 30)} 个月`, color: 'var(--muted)', accent: '#2F8A5E', badgeBg: 'var(--celadon)', badgeFg: 'var(--leaf-deep)', pct: 92, dashed: false, urgent: false }
  return { text: `还剩 ${days} 天`, color: 'var(--muted)', accent: '#2F8A5E', badgeBg: 'var(--celadon)', badgeFg: 'var(--leaf-deep)', pct: Math.min(90, Math.max(30, Math.round((days / 14) * 100))), dashed: false, urgent: false }
}

export function InventoryScreen({ userId, onPlan, onChanged }: { userId: string; onPlan?: () => void; onChanged?: () => void }) {
  const [items, setItems] = useState<Item[]>([])
  const [filter, setFilter] = useState<'in_stock' | 'urgent' | 'regular' | 'used_up'>('in_stock')
  const [form, setForm] = useSessionDraft(`${userId}:inventory-input`, emptyForm)
  const [formOpen, setFormOpen] = useState(Boolean(form.inventory_id || form.name))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [savedMsg, setSavedMsg] = useState('')
  const [conflict, setConflict] = useState(false)
  const [latest, setLatest] = useState<Item | null>(null)
  const [checking, setChecking] = useState(false)
  const [activeNeeds, setActiveNeeds] = useState<Array<Record<string, any>>>([])
  const quantityRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    let active = true
    setLoading(true); setLoadError('')
    api.inventory(userId).then(result => { if (active) setItems(result as Item[]) })
      .catch(e => { if (active) setLoadError(e instanceof Error ? e.message : '库存暂时不可用') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [userId, attempt])
  useEffect(() => { api.activePlanSummary(userId).then(setActiveNeeds).catch(() => setActiveNeeds([])) }, [userId, attempt])

  function edit(item: Item) {
    setForm({ ...item, quantity: item.quantity == null ? '' : String(item.quantity), expires_on: item.expires_on ?? '', quantityUnknown: item.quantity == null })
    setFormOpen(true); setConfirmDelete(false); setError(''); setSavedMsg(''); setConflict(false); setLatest(null)
    requestAnimationFrame(() => { formRef.current?.scrollIntoView({ block: 'nearest' }); quantityRef.current?.focus() })
  }

  function openNew() {
    setForm(emptyForm); setFormOpen(true); setConfirmDelete(false); setError(''); setSavedMsg(''); setConflict(false); setLatest(null)
  }

  async function save() {
    if (saving || loading || loadError || conflict) return
    setError(''); setSavedMsg('')
    const name = form.name.trim(), quantity = Number(form.quantity)
    if (!name) { setError('请填写食材名称'); return }
    if (!form.quantityUnknown && (!form.quantity.trim() || !Number.isFinite(quantity) || quantity < 0)) { setError('数量必须是大于或等于 0 的数字，或选择“数量未知”'); quantityRef.current?.focus(); return }
    setSaving(true)
    try {
      const item = await api.inventoryUpsert({ inventory_id: form.inventory_id || `web-${userId}-${crypto.randomUUID()}`, user_id: userId, ingredient_id: form.ingredient_id || name, name, quantity: form.quantityUnknown ? null : quantity, quantity_band: form.quantityUnknown ? 'unknown' : null, unit: form.unit, expires_on: form.expires_on || null, version: form.version ?? 1 }) as Item
      setItems(current => [...current.filter(existing => existing.inventory_id !== item.inventory_id), item])
      setForm(emptyForm); setFormOpen(false); setConfirmDelete(false); setSavedMsg('库存已更新，右侧计划库存参考已同步刷新。')
      api.activePlanSummary(userId).then(setActiveNeeds).catch(() => {})
      onChanged?.()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'version_conflict') { setConflict(true); setError('这项食材已在别处更新。请先读取最新余量，再决定保留哪一个数量。') }
      else setError(e instanceof Error ? e.message : '库存保存失败')
    } finally { setSaving(false) }
  }

  async function removeItem() {
    if (saving || !form.inventory_id) return
    setError(''); setSavedMsg(''); setSaving(true)
    try {
      await api.inventoryDelete(userId, form.inventory_id, form.version ?? 1)
      setItems(current => current.filter(existing => existing.inventory_id !== form.inventory_id))
      setForm(emptyForm); setFormOpen(false); setConfirmDelete(false)
      setSavedMsg('已移出这项食材，采购清单参考和临期提醒已同步刷新。')
      api.activePlanSummary(userId).then(setActiveNeeds).catch(() => {})
      onChanged?.()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'version_conflict') { setConflict(true); setConfirmDelete(false); setError('这项食材刚在别处被更新过，请先读取最新余量再操作。') }
      else setError(e instanceof Error ? e.message : '暂时无法删除这项食材')
    } finally { setSaving(false) }
  }

  async function checkLatest() {
    if (checking) return
    setChecking(true); setLatest(null)
    try {
      const result = await api.inventory(userId) as Item[]; setItems(result)
      const item = result.find(item => item.inventory_id === form.inventory_id)
      if (!item) throw new Error('这条记录已被移除，请取消调整后重新添加。')
      setLatest(item)
    } catch (e) { setError(e instanceof Error ? e.message : '无法读取最新余量，请重试') } finally { setChecking(false) }
  }

  const enriched = items
    .map(item => ({ ...item, days: daysLeftOf(item.expires_on) }))
    .sort((a, b) => (a.days ?? 999) - (b.days ?? 999))
  const inStockCount = enriched.filter(i => i.quantity !== 0).length
  const urgentCount = enriched.filter(i => i.days != null && i.days <= 3 && i.quantity !== 0).length
  const usedUpCount = enriched.filter(i => i.quantity === 0).length
  const unknownCount = enriched.filter(i => i.quantity == null || i.quantity === 0).length
  const visibleItems = enriched.filter(item => {
    if (filter === 'used_up') return item.quantity === 0
    if (filter === 'urgent') return (item.days != null && item.days <= 3 && item.quantity !== 0) || item.quantity == null
    if (filter === 'regular') return item.quantity !== 0 && !(item.days != null && item.days <= 3) && item.quantity != null
    return item.quantity !== 0
  })

  return <div className="workspace"><section className="workspace-main">
    <div className="ws-topbar" style={{ marginBottom: 18 }}>
      <div>
        <p className="ws-sub">家庭食材批次与保质期鲜度 · 点击任意卡片可调整</p>
        <h1>食材库存</h1>
      </div>
      <button type="button" className="primary-action" onClick={() => formOpen && !form.inventory_id ? setFormOpen(false) : openNew()}>
        {formOpen && !form.inventory_id ? <><X size={18}/>收起表单</> : <><Plus size={18}/>添加食材</>}
      </button>
    </div>

    {/* 顶部状态摘要胶囊 + 筛选标签 */}
    <div className="inv-toolbar">
      <div className="inv-kpis">
        <div className="inv-kpi"><small>在库批次</small><b>{inStockCount} 样</b></div>
        <div className={`inv-kpi ${urgentCount > 0 ? 'urgent' : ''}`}>
          <small>{urgentCount > 0 && <i className="dot" style={{ width: 7, height: 7, background: '#D9493A' }}/>}3 天内临期</small>
          <b>{urgentCount} 样</b>
        </div>
        <div className="inv-kpi muted"><small>余量待核实 / 已用完</small><b>{unknownCount} 样</b></div>
      </div>
      <div className="inv-filters" role="group" aria-label="筛选食材">
        {([
          ['in_stock', '在库食材'],
          ['urgent', '临期优先'],
          ['regular', '常备'],
          ['used_up', usedUpCount ? `已用完（${usedUpCount}）` : '已用完'],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" className={filter === key ? 'active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>
        ))}
      </div>
    </div>

    {formOpen && <form ref={formRef} className="inventory-form" onSubmit={e => { e.preventDefault(); void save() }}>
      {form.inventory_id && <p className="inventory-edit-note">正在调整：{items.find(item => item.inventory_id === form.inventory_id)?.name ?? form.name}</p>}
      <label className="inventory-name">食材名称<input disabled={saving || Boolean(form.inventory_id)} aria-label="食材名称" value={form.name} onChange={e => { setSavedMsg(''); setForm({ ...form, name: e.target.value }) }} placeholder="例如：燕麦、鸡蛋" /></label>
      <label className="inventory-unknown"><input type="checkbox" disabled={saving} checked={form.quantityUnknown ?? false} onChange={e => setForm({ ...form, quantityUnknown: e.target.checked, quantity: e.target.checked ? '' : form.quantity })} /> 不确定数量</label>
      <label>数量<input ref={quantityRef} disabled={saving || Boolean(form.quantityUnknown)} aria-label="库存数量" inputMode="decimal" value={form.quantity} onChange={e => { setSavedMsg(''); setForm({ ...form, quantity: e.target.value }) }} placeholder="例如：500" /></label>
      <label>单位<select disabled={saving || Boolean(form.inventory_id)} aria-label="库存单位" value={form.unit} onChange={e => { setSavedMsg(''); setForm({ ...form, unit: e.target.value }) }}>{[...new Set([...units, form.unit])].map(unit => <option key={unit}>{unit}</option>)}</select></label>
      <label>到期日（选填）<input type="date" disabled={saving} value={form.expires_on ?? ''} onChange={e => setForm({ ...form, expires_on: e.target.value })} /></label>
      <div className="between" style={{ gridColumn: '1/-1', flexWrap: 'wrap', gap: 10 }}>
        <div className="row">
          <button type="submit" className="primary-action" disabled={saving || loading || conflict || checking || Boolean(loadError) || (!form.quantityUnknown && !form.quantity.trim()) || !form.name.trim()}>{saving ? '正在保存…' : form.inventory_id ? '保存调整' : '添加食材'}</button>
          <button className="secondary" type="button" disabled={saving || checking} onClick={() => { setForm(emptyForm); setFormOpen(false); setConfirmDelete(false); setError(''); setSavedMsg(''); setConflict(false); setLatest(null) }}>取消</button>
        </div>
        {form.inventory_id && !confirmDelete && (
          <button type="button" className="danger-action" disabled={saving || checking} onClick={() => setConfirmDelete(true)}><Trash2 size={16}/>删除这项食材</button>
        )}
      </div>
      {form.inventory_id && confirmDelete && (
        <div className="notice" style={{ gridColumn: '1/-1', margin: '4px 0 0' }}>
          <p style={{ color: '#6E4B0A', marginBottom: 8 }}>确认从库存移出「{form.name}」？之后需要可以随时重新添加。</p>
          <div className="row">
            <button type="button" className="danger-action" disabled={saving} onClick={() => void removeItem()}>{saving ? '正在删除…' : '确认删除'}</button>
            <button type="button" className="secondary" disabled={saving} onClick={() => setConfirmDelete(false)}>先留着</button>
          </div>
        </div>
      )}
    </form>}

    {error && <p className="error" role="alert">{error}</p>}
    {savedMsg && <p className="notice" role="status">{savedMsg}</p>}
    {conflict && <section className="review-card" style={{ marginBottom: 18 }} aria-label="库存版本核对">{latest ? <><h2>核对这次调整</h2><p>最新记录：{latest.name} · {latest.quantity ?? '未知'}{latest.unit}</p><p>你的填写：{form.quantityUnknown ? '数量未知' : `${form.quantity}${form.unit}`}</p><div className="button-row"><button disabled={checking} onClick={() => edit(latest)}>改用最新余量</button><button className="secondary" disabled={checking} onClick={() => { setForm({ ...latest, quantity: form.quantity, expires_on: form.expires_on ?? '', quantityUnknown: form.quantityUnknown }); setConflict(false); setLatest(null); setError('') }}>保留我的数量</button></div><p className="field-help">保留填写后，还需要点击“保存调整”才会写入。</p></> : <button disabled={checking} onClick={checkLatest}>{checking ? '正在读取最新余量…' : '读取最新余量'}</button>}</section>}

    {loading && <p className="busy-note" role="status"><span className="spinner"/>正在读取手边食材…</p>}
    {loadError && <div className="panel"><p className="error" role="alert">{loadError}</p><button onClick={() => setAttempt(value => value + 1)}>重新读取清单</button></div>}

    {!loading && !loadError && (
      <div className="inv-board">
        {/* 左侧：3 列紧凑食材鲜度卡片网格 */}
        <div>
          {visibleItems.length > 0 ? (
            <div className="inv-grid">
              {visibleItems.map(item => {
                const meta = expiryMeta(item.days, item.quantity)
                return <button
                  type="button"
                  className="inv-card"
                  style={{ '--card-accent': meta.accent } as React.CSSProperties}
                  key={item.inventory_id}
                  disabled={saving}
                  onClick={() => edit(item)}
                  aria-label={`调整${item.name}`}
                >
                  <div className="inv-card-top">
                    <div className="inv-badge" style={{ background: meta.badgeBg, color: meta.badgeFg }}>
                      {item.name.slice(0, 1)}
                    </div>
                    {item.quantity == null && <span className="tag gray">? 不确定</span>}
                    {item.quantity === 0 && <span className="tag bad">已用完</span>}
                  </div>
                  <h3>{item.name}</h3>
                  <div className="inv-card-qty">
                    {item.quantity == null ? '?' : item.quantity}
                    <small>{item.quantity == null ? '数量未知' : item.unit}</small>
                  </div>
                  {meta.dashed
                    ? <div className="inv-life dashed" />
                    : <div className="inv-life"><i style={{ width: `${meta.pct}%`, background: meta.accent }} /></div>}
                  <div className="inv-card-foot" style={{ color: meta.color }}>
                    <span>{meta.text}</span>
                    {meta.urgent && <Bell size={14} />}
                  </div>
                </button>
              })}
            </div>
          ) : (
            <div className="panel" style={{ padding: '32px 28px' }}>
              <h2>{items.length ? '该筛选下暂无食材' : '还没添加家里的食材'}</h2>
              <p className="sub" style={{ marginTop: 6 }}>
                {items.length ? '可以切换上方「全部」查看所有批次。' : '录入家里已有的食材与到期日后，生成采购清单会自动扣除库存，并在首页提醒临期食材。'}
              </p>
              {!items.length && <div className="button-row"><button type="button" className="primary-action" onClick={openNew}><Plus size={18}/>添加第一样食材</button></div>}
            </div>
          )}
        </div>

        {/* 右侧：当前计划的库存参考固定边栏 */}
        <aside className="panel">
          <h2>当前计划的库存参考</h2>
          <p className="sub">对照接下来的菜单帮你算缺口，不会自动改动家里库存</p>
          {activeNeeds.length > 0 ? (
            <div className="inv-ref-list">
              {activeNeeds.map(item => {
                const known = item.needed != null
                const covered = known && Number(item.needed) === 0
                const pct = covered ? 100 : known && item.quantity ? Math.max(8, Math.round(((Number(item.quantity) - Number(item.needed)) / Number(item.quantity)) * 100)) : 0
                return <div className="inv-ref-item" key={`${item.ingredient_id}-${item.unit}`}>
                  <div className="inv-ref-head">
                    <strong>{String(item.name)}{covered ? ' · 家里够' : known ? ` · 还差 ${item.needed}${item.unit}` : ' · 未知'}</strong>
                    <span className={`tag ${!known ? 'gray' : covered ? 'ok' : 'plan'}`}>
                      {!known ? '待核实' : covered ? '充足' : '需采购'}
                    </span>
                  </div>
                  <div className="inv-life" style={{ marginTop: 0 }}>
                    <i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: covered ? '#2F8A5E' : known ? '#F2B23A' : '#CBD6CE' }} />
                  </div>
                </div>
              })}
            </div>
          ) : (
            <p className="sub" style={{ padding: '18px 0' }}>暂无未来生效计划的食材缺口。</p>
          )}
          {onPlan && <button type="button" className="secondary" style={{ width: '100%', marginTop: 16 }} onClick={onPlan}>去饮食计划查看清单</button>}
        </aside>
      </div>
    )}
  </section></div>
}
