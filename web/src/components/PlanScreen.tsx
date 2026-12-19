import { useEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Leaf, Plus, ShoppingCart, X } from 'lucide-react'
import { api, type Plan } from '../lib/api'
import { MEAL_COLORS } from '../lib/mealColors'
import { useSessionDraft } from '../lib/useSessionDraft'
import { SavedPlans } from './SavedPlans'
import { ShoppingPanel } from './ShoppingPanel'

const slots = [{ key: 'breakfast', label: '早餐' }, { key: 'lunch', label: '午餐' }, { key: 'dinner', label: '晚餐' }]
const slotMap: Record<string, 'breakfast' | 'lunch' | 'dinner'> = {
  breakfast: 'breakfast', '早餐': 'breakfast',
  lunch: 'lunch', '午餐': 'lunch',
  dinner: 'dinner', '晚餐': 'dinner',
}
const weekLabels = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

function localDate(offsetDays = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function getWeekDates(weekOffset = 0): string[] {
  const now = new Date()
  const mondayOffset = (now.getDay() + 6) % 7
  return Array.from({ length: 7 }, (_, i) => localDate(i - mondayOffset + weekOffset * 7))
}

function weekOffsetForDate(iso: string): number {
  const target = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(target.getTime())) return 0
  const today = new Date(`${localDate()}T00:00:00`)
  const thisMonday = new Date(today)
  thisMonday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const targetMonday = new Date(target)
  targetMonday.setDate(target.getDate() - ((target.getDay() + 6) % 7))
  return Math.round((targetMonday.getTime() - thisMonday.getTime()) / (7 * 86400000))
}

function weekTitle(weekOffset: number): string {
  if (weekOffset === 0) return '这周吃什么'
  if (weekOffset === 1) return '下周吃什么'
  if (weekOffset === -1) return '上周吃什么'
  return weekOffset > 0 ? `${weekOffset} 周后吃什么` : `${Math.abs(weekOffset)} 周前吃什么`
}

function weekBadge(weekOffset: number): string {
  if (weekOffset === 0) return '本周'
  if (weekOffset === 1) return '下周'
  if (weekOffset === -1) return '上周'
  return weekOffset > 0 ? `+${weekOffset} 周` : `${weekOffset} 周`
}

function formatDayHeading(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  const wd = weekLabels[(d.getDay() + 6) % 7]
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日，${wd}`
}

type DayMealEntry = {
  item_id: string
  plan_id: string
  meal_slot: 'breakfast' | 'lunch' | 'dinner'
  name: string
  ingredient: string
  quantity: number
  unit: string
  active: boolean
  needsRecheck: boolean
  reasonLabel?: string
}

export function PlanScreen({ userId, onInventoryChanged }: { userId: string; onInventoryChanged?: () => void }) {
  const todayStr = localDate()
  const [weekOffset, setWeekOffset] = useState(0)
  const weekDates = getWeekDates(weekOffset)
  const [selectedDay, setSelectedDay] = useState(todayStr)
  const [startDate, setStartDate] = useSessionDraft(`${userId}:plan-date`, todayStr)
  const [meals, setMeals] = useSessionDraft(`${userId}:plan-meals`, slots.map(slot => ({ ...slot, name: '', ingredient: '', quantity: '', unit: '份' })))
  const [draft, setDraft] = useSessionDraft<Plan | null>(`${userId}:plan-preview`, null)
  const [view, setView] = useState<'week'|'saved'>('week')
  const [editorOpen, setEditorOpen] = useState(Boolean(draft))
  const [copyCandidate, setCopyCandidate] = useState<Plan|null>(null)
  const copyPromptRef = useRef<HTMLElement>(null)
  useEffect(() => { if (copyCandidate) { copyPromptRef.current?.scrollIntoView({block:'nearest'}); copyPromptRef.current?.focus() } }, [copyCandidate])
  const [expanded, setExpanded] = useState(() => meals.filter(meal => meal.name || meal.key === 'lunch').map(meal => meal.key))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [checkingDraft, setCheckingDraft] = useState(Boolean(draft))
  const [draftError, setDraftError] = useState('')
  const [draftAttempt, setDraftAttempt] = useState(0)
  const [conflicts, setConflicts] = useState<Array<{item_id:string;meal_date:string;meal_slot:string;current_name:string}>>([])
  const [slotDecisions, setSlotDecisions] = useState<Record<string,'replace'|'keep'>>({})
  const [activeSlots, setActiveSlots] = useState<Array<Record<string,any>>>([])
  const currentSlots = activeSlots.filter(slot => slot.effective_to == null)
  const [alternative, setAlternative] = useState(false)

  // Real week data from confirmed/archived plans + active-plan-summary
  const [dayEntriesByDate, setDayEntriesByDate] = useState<Record<string, DayMealEntry[]>>({})
  const [activeNeeds, setActiveNeeds] = useState<Array<Record<string, any>>>([])
  const [dataRev, setDataRev] = useState(0)
  const [copiedShop, setCopiedShop] = useState(false)
  const [removingSlot, setRemovingSlot] = useState<DayMealEntry | null>(null)

  useEffect(() => {
    let active = true
    Promise.all([api.plans(userId), api.activePlanSummary(userId)]).then(async ([plans, needs]) => {
      const relevant = plans.filter(p => (p.status === 'confirmed' || p.archive_state === 'archived') && !p.alternative)
      const slotLists = await Promise.all(relevant.map(p => api.planActiveSlots(p.plan_id).catch(() => [])))
      if (!active) return
      const map: Record<string, DayMealEntry[]> = {}
      relevant.forEach((plan, idx) => {
        const refMap = new Map<string, Record<string, any>>()
        for (const r of slotLists[idx]) {
          refMap.set(String(r.plan_item_id), r)
        }
        for (const item of plan.items) {
          const d = String(item.meal_date)
          const canonical = slotMap[String(item.meal_slot)] ?? 'lunch'
          const ref = refMap.get(String(item.item_id))
          const isActive = plan.status === 'confirmed' && Boolean(ref && ref.effective_to == null)
          const entry: DayMealEntry = {
            item_id: String(item.item_id),
            plan_id: plan.plan_id,
            meal_slot: canonical,
            name: String(item.name),
            ingredient: String(item.ingredient_name || item.ingredient_id || ''),
            quantity: Number(item.quantity ?? 1),
            unit: String(item.unit ?? '份'),
            active: isActive,
            needsRecheck: Boolean(ref && ref.eligibility_status === 'needs_recheck'),
            reasonLabel: plan.archive_state === 'archived' ? '已取消' : '已替换',
          }
          map[d] = [...(map[d] ?? []), entry]
        }
      })
      setDayEntriesByDate(map)
      setActiveNeeds(needs)
    }).catch(() => {})
    return () => { active = false }
  }, [userId, dataRev])

  useEffect(() => {
    if (!draft) return
    let active = true
    setCheckingDraft(true); setDraftError(''); setEditorOpen(true)
    api.plan(draft.plan_id).then(async plan => {
      if (!active) return
      setDraft(plan)
      if (plan.status === 'confirmed') setActiveSlots(await api.planActiveSlots(plan.plan_id))
    })
      .catch(e => { if (active) setDraftError(e instanceof Error ? e.message : '无法恢复计划，请重试') })
      .finally(() => { if (active) setCheckingDraft(false) })
    return () => { active = false }
  }, [userId, draftAttempt])

  function invalidate() {
    if (draft) setNotice(draft.status === 'confirmed' ? '原计划已保存。修改后需重新预览；替换单餐时会保留版本来源。' : '内容已修改，请重新预览后确认。')
    setDraft(null); setError(''); setConflicts([]); setSlotDecisions({})
  }
  function update(index: number, field: string, value: string) {
    invalidate()
    setMeals(current => current.map((meal, i) => i === index ? { ...meal, [field]: value } : meal))
  }
  async function run(action: () => Promise<void>) {
    if (busy || checkingDraft || draftError) return
    setBusy(true); setError('')
    try { await action() } catch (e) { setError(e instanceof Error ? e.message : '计划暂时无法保存') } finally { setBusy(false) }
  }
  const preview = () => run(async () => {
    const selected = meals.filter(meal => meal.name.trim())
    if (!startDate) throw new Error('请先选择计划日期')
    if (!selected.length) throw new Error('先填写一餐即可，其他餐次可以留空')
    if (selected.some(meal => !meal.quantity.trim() || !Number.isFinite(Number(meal.quantity)) || Number(meal.quantity) <= 0)) throw new Error('请填写大于 0 的有效数量')
    const items = selected.map(meal => ({ item_id: `web-${startDate}-${meal.key}`, meal_date: startDate, meal_slot: meal.key, name: meal.name.trim(), ingredient_id: meal.ingredient.trim() || meal.name.trim(), ingredient_name: meal.ingredient.trim() || meal.name.trim(), quantity: Number(meal.quantity), unit: meal.unit, servings: 1 }))
    const next = await api.planPreview({ user_id: userId, start_date: startDate, days: 1, servings: 1, items, alternative })
    setDraft(next); setNotice(''); setConflicts([]); setSlotDecisions({})
  })
  const confirm = () => run(async () => {
    if (!draft) return
    if (draft.alternative) {
      setDraft(await api.planConfirm(draft.plan_id))
      setNotice('备选计划已保存，当前安排保持不变。')
      setDataRev(n => n + 1)
      return
    }
    if (!conflicts.length) {
      const found = await api.planConflicts(draft.plan_id)
      if (found.length) { setConflicts(found); setSlotDecisions({}); return }
    }
    if (conflicts.some(conflict => !slotDecisions[conflict.item_id])) throw new Error('请先为每个冲突餐次作出选择。')
    const decisions = Object.fromEntries(conflicts.map(conflict => [conflict.item_id, slotDecisions[conflict.item_id]]))
    const saved = await api.planConfirm(draft.plan_id, decisions)
    setDraft(saved); setActiveSlots(await api.planActiveSlots(saved.plan_id)); setConflicts([])
    setNotice('计划已保存并同步到周历视图。')
    setWeekOffset(weekOffsetForDate(saved.start_date))
    setSelectedDay(saved.start_date)
    setDataRev(n => n + 1)
  })
  const cancel = () => run(async () => { if (draft) { await api.planCancel(draft.plan_id); setDraft(null); setNotice('预览已取消，填写的内容仍然保留。') } })

  function openEditorForSlot(dayIso: string, slotKey?: string) {
    setStartDate(dayIso)
    if (slotKey && !expanded.includes(slotKey)) setExpanded(prev => [...prev, slotKey])
    setDraft(null); setConflicts([]); setSlotDecisions({}); setError('')
    setView('week'); setEditorOpen(true)
  }

  function copy(plan: Plan) {
    setStartDate(plan.start_date)
    const next = slots.map(slot => {
      const item = plan.items.find(item => item.meal_slot === slot.key || item.meal_slot === slot.label)
      return {...slot, name:item?String(item.name):'', ingredient:item?String(item.ingredient_name || item.ingredient_id):'', quantity:item?String(item.quantity):'', unit:item?String(item.unit):'份'}
    })
    setMeals(next); setExpanded(next.filter(meal=>meal.name||meal.key==='lunch').map(meal=>meal.key))
    setDraft(null); setCopyCandidate(null); setView('week'); setEditorOpen(true); setError(''); setNotice('已复制这份菜单，修改日期或菜品后即可预览保存。')
  }

  async function copyShoppingSummary() {
    if (!activeNeeds.length) return
    const lines = activeNeeds.map(item => {
      const status = item.needed == null ? '库存未知' : Number(item.needed) === 0 ? '家里够' : `还需 ${item.needed}${item.unit}`
      return `- ${item.name}：${status}`
    })
    try {
      await navigator.clipboard.writeText(`DietLens 采购清单参考\n${lines.join('\n')}`)
      setCopiedShop(true)
      window.setTimeout(() => setCopiedShop(false), 2400)
    } catch { /* ignore */ }
  }

  const removeSlotConfirm = () => run(async () => {
    if (!removingSlot) return
    await api.planRemoveSlot(removingSlot.plan_id, removingSlot.item_id)
    setRemovingSlot(null)
    setNotice('已取消这顿安排，采购清单已同步更新，原记录已收进当天历史变更。')
    setDataRev(n => n + 1)
  })

  function shiftWeek(delta: number) {
    const nextOffset = weekOffset + delta
    const nextDates = getWeekDates(nextOffset)
    setWeekOffset(nextOffset)
    if (nextOffset === 0) {
      setSelectedDay(todayStr)
      return
    }
    const firstActive = nextDates.find(d => (dayEntriesByDate[d] ?? []).some(e => e.active))
    setSelectedDay(firstActive ?? nextDates[0])
  }

  function jumpToThisWeek() {
    setWeekOffset(0)
    setSelectedDay(todayStr)
  }

  const selectedEntries = dayEntriesByDate[selectedDay] ?? []
  const activeSelectedEntries = selectedEntries.filter(e => e.active)
  const historySelectedEntries = selectedEntries.filter(e => !e.active)
  const activeCountSelected = activeSelectedEntries.length
  const missingCount = activeNeeds.filter(item => item.needed == null || Number(item.needed) > 0).length
  const rangeLabel = `${weekDates[0].slice(5).replace('-', ' 月 ')} 日至 ${weekDates[6].slice(5).replace('-', ' 月 ')} 日`

  return <div className="workspace"><section className="workspace-main">
    <div className="ws-topbar">
      <div><p className="ws-sub">{rangeLabel}</p><h1>{weekTitle(weekOffset)}</h1></div>
      <div className="ws-topbar-actions">
        <div className="seg" role="group" aria-label="计划视图">
          <button type="button" aria-pressed={view==='week'} onClick={()=>setView('week')}>周历视图</button>
          <button type="button" aria-pressed={view==='saved'} onClick={()=>setView('saved')}>全部已保存</button>
        </div>
        <button type="button" className="primary-action" onClick={() => {
          if (view === 'saved') { openEditorForSlot(selectedDay); return }
          if (!editorOpen && !draft && !meals.some(m => m.name.trim())) setStartDate(selectedDay)
          setEditorOpen(v => !v)
        }}>
          {editorOpen && view === 'week' ? <><X size={18}/>收起编辑</> : <><Plus size={18}/>新建计划</>}
        </button>
      </div>
    </div>

    {copyCandidate && <section ref={copyPromptRef} tabIndex={-1} className="review-card" style={{ marginBottom: 18 }}>
      <h2>用这份菜单替换刚才正在填的内容？</h2>
      <p className="sub">刚才还没保存的内容会被替换，已经保存好的菜单不会受影响。</p>
      <div className="button-row">
        <button className="primary-action" onClick={()=>copy(copyCandidate)}>使用这份菜单</button>
        <button className="secondary" onClick={()=>setCopyCandidate(null)}>继续填刚才的</button>
      </div>
    </section>}

    {view === 'saved' ? (
      <SavedPlans userId={userId} onChanged={() => { setDataRev(n => n + 1); onInventoryChanged?.() }} onCopy={plan => { if (meals.some(meal => meal.name.trim())) setCopyCandidate(plan); else copy(plan) }} />
    ) : <>
      {/* 跨周切换条：上周 / 本周 / 下周 */}
      <div className="week-nav-bar" aria-label="切换周次">
        <button type="button" className="week-nav-btn" onClick={() => shiftWeek(-1)}>
          <ChevronLeft size={16}/>上一周
        </button>
        <div className="week-nav-center">
          <span className={`tag ${weekOffset === 0 ? 'ok' : 'plan'}`}>{weekBadge(weekOffset)}</span>
          <strong>{rangeLabel}</strong>
          {weekOffset !== 0 && (
            <button type="button" className="week-today-btn" onClick={jumpToThisWeek}>回到本周</button>
          )}
        </div>
        <button type="button" className="week-nav-btn" onClick={() => shiftWeek(1)}>
          下一周<ChevronRight size={16}/>
        </button>
      </div>

      {/* 7 天周历条（只反映当前生效餐次） */}
      <div className="weekstrip" role="tablist" aria-label="当周日期">
        {weekDates.map((d, idx) => {
          const entries = dayEntriesByDate[d] ?? []
          const isSel = d === selectedDay
          const isToday = d === todayStr
          const dayNum = Number(d.slice(8))
          const slotDots = (['breakfast', 'lunch', 'dinner'] as const).map(sk => {
            const active = entries.find(e => e.meal_slot === sk && e.active)
            if (active) return isSel ? '#fff' : MEAL_COLORS.planned.solid
            return isSel ? 'rgba(255,255,255,.32)' : '#DCE3DC'
          })
          return <button key={d} type="button" role="tab" aria-selected={isSel} className={`wday ${isSel ? 'sel' : ''}`} onClick={() => setSelectedDay(d)}>
            <small>{isToday ? '今天' : weekLabels[idx]}</small>
            <b>{dayNum}</b>
            <div className="pips">{slotDots.map((c, i) => <i key={i} style={{ background: c }} />)}</div>
          </button>
        })}
      </div>

      {/* 编辑器 / 预览确认卡片（按需展开） */}
      {editorOpen && <>
        {!draft && <div className="plan-form">
          <label htmlFor="plan-date">计划日期</label>
          <input id="plan-date" type="date" disabled={busy || checkingDraft || Boolean(draftError)} value={startDate} onChange={e => { invalidate(); setStartDate(e.target.value) }} />
          <label className="inventory-unknown"><input type="checkbox" checked={alternative} disabled={busy || checkingDraft || Boolean(draftError)} onChange={event=>setAlternative(event.target.checked)}/> 仅存为备选计划</label>
          <div className="meal-sections">{meals.map((meal, i) => <section className="meal-section" key={meal.key}>
            <button className="meal-toggle" type="button" aria-expanded={expanded.includes(meal.key)} aria-controls={`plan-${meal.key}`} disabled={busy || checkingDraft || Boolean(draftError)} onClick={() => setExpanded(current => current.includes(meal.key) ? current.filter(key => key !== meal.key) : [...current, meal.key])}>
              <span>{meal.label}</span><span>{meal.name.trim() || (expanded.includes(meal.key) ? '收起' : '添加')}<span aria-hidden="true">{expanded.includes(meal.key) ? ' −' : ' ＋'}</span></span>
            </button>
            <fieldset className="meal-row" id={`plan-${meal.key}`} hidden={!expanded.includes(meal.key)} disabled={busy || checkingDraft || Boolean(draftError)}><legend className="sr-only">{meal.label}</legend>
              <label className="meal-name">餐食<input aria-label={`${meal.label}名称`} value={meal.name} onChange={e => update(i, 'name', e.target.value)} placeholder="例如：番茄鸡蛋面" /></label>
              <label className="meal-ingredient">主要食材<input aria-label={`${meal.label}食材`} value={meal.ingredient} onChange={e => update(i, 'ingredient', e.target.value)} placeholder="可选，用于采购清单" /></label>
              <label>数量<input aria-label={`${meal.label}数量`} inputMode="decimal" value={meal.quantity} onChange={e => update(i, 'quantity', e.target.value)} placeholder="例如：1" /></label>
              <label>单位<select aria-label={`${meal.label}单位`} value={meal.unit} onChange={e => update(i, 'unit', e.target.value)}>{['份', '个', 'g', 'kg', 'ml', 'l', '件', '包', '瓶'].map(unit => <option key={unit}>{unit}</option>)}</select></label>
            </fieldset>
          </section>)}</div>
          <div className="row" style={{ gridColumn: '1/-1' }}>
            <button type="button" className="primary-action" onClick={preview} disabled={busy || checkingDraft || Boolean(draftError)}>{busy ? '正在处理…' : '预览计划'}</button>
            <button type="button" className="secondary" onClick={() => setEditorOpen(false)}>取消</button>
          </div>
        </div>}

        {checkingDraft && <p className="busy-note" role="status"><span className="spinner"/>正在恢复计划预览…</p>}
        {draftError && <div className="panel" style={{ marginBottom: 18 }}><p className="error" role="alert">{draftError}</p><div className="button-row"><button onClick={()=>setDraftAttempt(v=>v+1)}>重新读取</button><button className="secondary" onClick={()=>{setDraft(null);setDraftError('')}}>重新预览</button></div></div>}

        {draft && !draftError && <section className="review-card" style={{ marginBottom: 20 }}>
          <p className="eyebrow">{draft.status === 'confirmed' ? (draft.alternative ? '已存为备选计划' : '计划已生效') : '计划预览 · 确认后才会写入'}</p>
          <h2>{draft.start_date} 的餐食安排</h2>
          <ul className="plan-summary">
            {draft.items.map(item => <li key={String(item.item_id)}><span>{String(item.meal_date)} · {slots.find(s=>s.key===item.meal_slot)?.label ?? String(item.meal_slot)} · <strong>{String(item.name)}</strong></span><strong>{String(item.quantity)}{String(item.unit)}</strong></li>)}
          </ul>
          {conflicts.length > 0 && <div style={{ margin: '12px 0', padding: '14px 16px', borderRadius: 16, background: 'var(--yolk-soft)' }}>
            <strong style={{ display: 'block', marginBottom: 8 }}>检测到以下餐次已有生效安排，请逐餐选择：</strong>
            {conflicts.map(c => <fieldset key={c.item_id} style={{ margin: '10px 0' }}>
              <legend>{c.meal_date} · {slots.find(s=>s.key===c.meal_slot)?.label ?? c.meal_slot}（当前：{c.current_name}）</legend>
              <div className="row" style={{ marginTop: 6 }}>
                <label><input type="radio" name={`c-${c.item_id}`} checked={slotDecisions[c.item_id]==='keep'} onChange={()=>setSlotDecisions(s=>({...s,[c.item_id]:'keep'}))}/>保留当前</label>
                <label><input type="radio" name={`c-${c.item_id}`} checked={slotDecisions[c.item_id]==='replace'} onChange={()=>setSlotDecisions(s=>({...s,[c.item_id]:'replace'}))}/>替换为新安排</label>
              </div>
            </fieldset>)}
          </div>}
          {draft.status !== 'confirmed' ? (
            <div className="button-row">
              <button type="button" className="primary-action" disabled={busy || (conflicts.length > 0 && conflicts.some(c => !slotDecisions[c.item_id]))} onClick={confirm}>{busy ? '正在保存…' : draft.alternative ? '确认存为备选' : '确认并生效'}</button>
              <button type="button" className="secondary" disabled={busy} onClick={cancel}>取消预览</button>
            </div>
          ) : <>
            {currentSlots.length > 0 && !draft.alternative && <ShoppingPanel key={draft.plan_id} planId={draft.plan_id} userId={userId} onInventoryChanged={() => { setDataRev(n => n + 1); onInventoryChanged?.() }} />}
            <div className="button-row">
              <button type="button" className="secondary" onClick={() => { setDraft(null); setEditorOpen(false) }}>完成并返回周历视图</button>
            </div>
          </>}
        </section>}
      </>}

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {removingSlot && <section className="review-card" style={{ marginBottom: 18 }} aria-label="确认取消这顿安排">
        <h3 style={{ marginBottom: 6 }}>取消 {selectedDay} {slots.find(s => s.key === removingSlot.meal_slot)?.label}的「{removingSlot.name}」？</h3>
        <p className="sub">取消后会从采购清单移除，这条记录会收进当天历史变更，方便以后查阅。</p>
        <div className="button-row">
          <button type="button" className="danger-action" disabled={busy} onClick={removeSlotConfirm}>{busy ? '正在取消…' : '确认取消这顿'}</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setRemovingSlot(null)}>先留着</button>
        </div>
      </section>}

      {/* 左右双栏：左当日生效三餐（历史变更收在折叠区） + 右采购清单 */}
      <div className="plan-layout">
        <div className="panel">
          <div className="between" style={{ marginBottom: 6 }}>
            <h2>{formatDayHeading(selectedDay)}</h2>
            <span className={`tag ${activeCountSelected ? 'ok' : 'gray'}`}>
              {activeCountSelected ? `${activeCountSelected} 顿生效中` : '尚未安排'}
            </span>
          </div>

          {slots.map(slot => {
            const activeMatch = activeSelectedEntries.find(e => e.meal_slot === slot.key)
            if (!activeMatch) {
              return <div className="plan-meal-row" key={slot.key}>
                <div className="plan-slot">
                  <div className="bowl" style={{ background: '#F3F6F2', border: '2px dashed #C9D8CC', color: '#9AB0A1' }}><Plus size={20}/></div>
                  {slot.label}
                </div>
                <div>
                  <h3 style={{ color: 'var(--muted)', fontWeight: 600 }}>还没安排</h3>
                  <p>点击右侧添加这顿的餐食计划</p>
                </div>
                <button type="button" className="secondary" style={{ minHeight: 38, padding: '0 14px', fontSize: 14 }} onClick={() => openEditorForSlot(selectedDay, slot.key)}>添加</button>
              </div>
            }
            return (
              <div className="plan-meal-row" key={`${activeMatch.plan_id}-${activeMatch.item_id}`}>
                <div className="plan-slot">
                  <div className="bowl" style={{
                    background: slot.key === 'breakfast' ? 'var(--yolk-soft)' : 'var(--celadon)',
                    color: slot.key === 'breakfast' ? '#B37A0E' : 'var(--leaf)',
                  }}><Leaf size={20}/></div>
                  {slot.label}
                </div>
                <div>
                  <h3>{activeMatch.name}</h3>
                  <p>{`${activeMatch.ingredient || activeMatch.name} · ${activeMatch.quantity}${activeMatch.unit}`}</p>
                </div>
                <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <span className={`tag ${activeMatch.needsRecheck ? 'bad' : 'ok'}`}>
                    {activeMatch.needsRecheck ? '需重新核对' : '生效中'}
                  </span>
                  <button type="button" className="plain-btn" style={{ minHeight: 34, fontSize: 13, color: '#9B2A1F' }} disabled={busy} onClick={() => setRemovingSlot(activeMatch)}>取消</button>
                </div>
              </div>
            )
          })}

          {historySelectedEntries.length > 0 && (
            <details className="plan-history-fold">
              <summary>查看当天历史变更（{historySelectedEntries.length} 条）</summary>
              <div className="plan-history-list">
                {historySelectedEntries.map(entry => (
                  <div className="plan-history-row" key={`hist-${entry.plan_id}-${entry.item_id}`}>
                    <span className="tag gray">{slots.find(s => s.key === entry.meal_slot)?.label}</span>
                    <strong>{entry.name}</strong>
                    <em>{entry.ingredient || entry.name} · {entry.quantity}{entry.unit}</em>
                    <span className="tag gray">{entry.reasonLabel || '已替换'}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        <aside className="panel">
          <div className="between">
            <h2><ShoppingCart size={20}/>采购清单</h2>
            <span className={`tag ${missingCount ? 'plan' : 'ok'}`}>{missingCount ? `缺 ${missingCount} 样` : '库存够'}</span>
          </div>
          <p className="sub">对照接下来的菜单和家里现有食材算出缺口，不会自动改库存</p>
          {activeNeeds.length > 0 ? <>
            <div style={{ marginTop: 10 }}>
              {activeNeeds.map(item => {
                const known = item.needed != null
                const covered = known && Number(item.needed) === 0
                const pct = covered ? 100 : known && item.quantity ? Math.max(8, Math.round(((Number(item.quantity) - Number(item.needed)) / Number(item.quantity)) * 100)) : 0
                return <div className="shop-item" key={`${item.ingredient_id}-${item.unit}`}>
                  <strong>{String(item.name)}</strong>
                  <span style={covered ? { color: 'var(--leaf)', fontWeight: 650 } : undefined}>
                    {!known ? '库存未知' : covered ? '家里够' : `还需 ${item.needed}${item.unit}`}
                  </span>
                  <div className="bar"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: covered ? '#2F8A5E' : known ? '#F2B23A' : '#CBD6CE' }} /></div>
                </div>
              })}
            </div>
            <button type="button" className="primary-action" style={{ width: '100%', marginTop: 16 }} onClick={() => void copyShoppingSummary()}>
              {copiedShop ? <><Check size={17}/>已复制采购清单</> : '复制采购清单'}
            </button>
            <button type="button" className="plain-btn" style={{ width: '100%', marginTop: 6 }} onClick={() => setView('saved')}>
              按单份菜单勾选已买并顺手入库 →
            </button>
          </> : <p className="sub" style={{ padding: '20px 0' }}>接下来还没有排好的菜单，新建并确认菜单后会自动汇总需要买的食材。</p>}
        </aside>
      </div>
    </>}
  </section></div>
}
