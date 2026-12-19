import { useEffect, useRef, useState } from 'react'
import { api, type Plan } from '../lib/api'
import { MEAL_COLORS } from '../lib/mealColors'
import { ShoppingPanel } from './ShoppingPanel'
const slotLabel=(slot:unknown)=>({breakfast:'早餐',lunch:'午餐',dinner:'晚餐'}[String(slot)]??String(slot))

export function SavedPlans({userId,onCopy,onChanged}:{userId:string;onCopy:(plan:Plan)=>void;onChanged?:()=>void}) {
  const [plans,setPlans]=useState<Plan[]>([])
  const [activeCounts,setActiveCounts]=useState<Record<string,number>>({})
  const [tab,setTab]=useState<'current'|'history'>('current')
  const [selected,setSelected]=useState<Plan|null>(null)
  const [confirmAction,setConfirmAction]=useState<'archive'|'delete'|null>(null)
  const [activeSlots,setActiveSlots]=useState<Array<Record<string,any>>>([])
  const detailsRef=useRef<HTMLElement>(null)
  useEffect(()=>{if(selected){detailsRef.current?.scrollIntoView({block:'nearest'});detailsRef.current?.focus()}},[selected])
  const [loading,setLoading]=useState(true)
  const [opening,setOpening]=useState(false)
  const [error,setError]=useState('')
  const [readError,setReadError]=useState('')
  const [attempt,setAttempt]=useState(0)
  const [activationConflicts,setActivationConflicts]=useState<Array<{item_id:string;meal_date:string;meal_slot:string;current_name:string}>>([])
  const [slotDecisions,setSlotDecisions]=useState<Record<string,'replace'|'keep'>>({})
  async function loadActiveCounts(list:Plan[]) {
    const confirmed=list.filter(plan=>plan.status==='confirmed'&&!plan.alternative)
    const entries=await Promise.all(confirmed.map(async plan=>{
      try {
        const slots=await api.planActiveSlots(plan.plan_id)
        return [plan.plan_id, slots.filter(slot=>slot.effective_to==null).length] as const
      } catch {
        return [plan.plan_id, plan.items.length] as const
      }
    }))
    return Object.fromEntries(entries)
  }
  useEffect(()=>{
    let active=true;setLoading(true);setError('')
    api.plans(userId).then(async result=>{
      const counts=await loadActiveCounts(result)
      if(active){setPlans(result);setActiveCounts(counts)}
    }).catch(e=>{if(active)setError(e instanceof Error?e.message:'已保存的计划暂时不可用')}).finally(()=>{if(active)setLoading(false)})
    return()=>{active=false}
  },[userId,attempt])
  function statusBadge(plan:Plan) {
    if(plan.archive_state==='archived')return '已取消'
    if(plan.alternative)return '备选计划'
    if(plan.status!=='confirmed')return '旧版本'
    const count=activeCounts[plan.plan_id]
    if(count===0)return '已被替换'
    if(count!=null && count<plan.items.length)return `部分生效（${count}/${plan.items.length}）`
    return '生效中'
  }
  function isHistoryPlan(plan:Plan) {
    const b=statusBadge(plan)
    return b==='已被替换'||b==='旧版本'||b==='已取消'
  }
  async function open(plan:Plan) {
    if(opening)return
    setOpening(true);setReadError('');setSelected(null);setConfirmAction(null)
    try{const [saved,slots]=await Promise.all([api.plan(plan.plan_id),api.planActiveSlots(plan.plan_id)]);setSelected(saved);setActiveSlots(slots)}catch(e){setReadError(e instanceof Error?e.message:'这份计划暂时无法打开')}finally{setOpening(false)}
  }
  async function archiveSelected() {
    if(!selected||opening)return
    setOpening(true);setReadError('')
    try {
      await api.planArchive(selected.plan_id)
      const updatedPlans=await api.plans(userId)
      const counts=await loadActiveCounts(updatedPlans)
      setPlans(updatedPlans);setActiveCounts(counts);setSelected(null);setConfirmAction(null)
      onChanged?.()
    }catch(e){setReadError(e instanceof Error?e.message:'暂时无法取消这份菜单')}finally{setOpening(false)}
  }
  async function deleteSelected() {
    if(!selected||opening)return
    setOpening(true);setReadError('')
    try {
      await api.planDelete(selected.plan_id)
      const updatedPlans=await api.plans(userId)
      const counts=await loadActiveCounts(updatedPlans)
      setPlans(updatedPlans);setActiveCounts(counts);setSelected(null);setConfirmAction(null)
      onChanged?.()
    }catch(e){setReadError(e instanceof Error?e.message:'暂时无法删除这条记录')}finally{setOpening(false)}
  }
  async function activate() {
    if(!selected||opening)return
    setOpening(true);setReadError('')
    try {
      if(!activationConflicts.length) {
        const found=await api.planConflicts(selected.plan_id)
        if(found.length){setActivationConflicts(found);setSlotDecisions({});return}
      }
      if(activationConflicts.some(conflict=>!slotDecisions[conflict.item_id]))return
      const decisions=Object.fromEntries(activationConflicts.map(conflict=>[conflict.item_id,slotDecisions[conflict.item_id]]))
      const activated=await api.planActivate(selected.plan_id,decisions)
      const [slots,updatedPlans]=await Promise.all([api.planActiveSlots(selected.plan_id),api.plans(userId)])
      const counts=await loadActiveCounts(updatedPlans)
      setSelected(activated);setActiveSlots(slots);setActivationConflicts([]);setPlans(updatedPlans);setActiveCounts(counts)
    }catch(e){setReadError(e instanceof Error?e.message:'备选计划暂时无法激活')}finally{setOpening(false)}
  }
  const activeItemIds=new Set(activeSlots.filter(slot=>slot.effective_to==null).map(slot=>String(slot.plan_item_id)))
  const selectedReplaced=Boolean(selected && selected.status==='confirmed' && !selected.alternative && activeItemIds.size===0)
  const selectedIsHistory=Boolean(selected && (selected.archive_state==='archived' || selected.status!=='confirmed' || selectedReplaced))
  const currentPlans=plans.filter(p=>!isHistoryPlan(p))
  const historyPlans=plans.filter(p=>isHistoryPlan(p))
  const visiblePlans=tab==='current'?currentPlans:historyPlans
  return <section className="saved-plans" aria-label="已保存的计划">
    <h2 className="sr-only">计划列表与详情</h2>
    {loading&&<p className="busy-note" role="status">正在读取已保存的计划…</p>}
    {error&&<div className="error-state"><p className="error" role="alert">{error}</p><button onClick={()=>setAttempt(value=>value+1)}>重新读取计划</button></div>}
    {!loading&&!error&&!selected&&<>
      <div className="between" style={{ marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div className="inv-filters" role="tablist" aria-label="筛选菜单状态">
          <button type="button" role="tab" aria-selected={tab==='current'} className={tab==='current'?'active':''} onClick={()=>setTab('current')}>正在用 / 备选（{currentPlans.length}）</button>
          <button type="button" role="tab" aria-selected={tab==='history'} className={tab==='history'?'active':''} onClick={()=>setTab('history')}>历史菜单（{historyPlans.length}）</button>
        </div>
        <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{tab==='current'?'只显示当前生效与备选菜单':'已替换或已取消的旧菜单都收在这里，可随时查阅或复用'}</span>
      </div>
      {visiblePlans.length?<div className="saved-plan-grid">{visiblePlans.map(plan=>{
      const badge=statusBadge(plan)
      const activeCount=activeCounts[plan.plan_id]??plan.items.length
      const inactive=isHistoryPlan(plan)
      const tagCls=inactive?'gray':badge==='备选计划'?'pending-plan':'ok'
      const accent=inactive?'#CBD5E1':badge==='备选计划'?'#74A88D':MEAL_COLORS.planned.solid
      return <button className="saved-plan-card" style={{ '--card-accent': accent } as React.CSSProperties} disabled={opening} key={plan.plan_id} onClick={()=>open(plan)}>
        <div className="saved-plan-card-head">
          <strong>{plan.start_date}{plan.days>1?` · ${plan.days} 天`:''}</strong>
          <span className={`tag ${tagCls}`}>{badge==='生效中'?`${activeCount} 餐生效`:badge}</span>
        </div>
        <div className="saved-plan-card-items">{plan.items.map(item=>String(item.name)).join('、')}</div>
        <span className="saved-plan-card-foot">{inactive?'查看历史记录或复用 ↗':'查看详情与采购清单 ↗'}</span>
      </button>
    })}</div>:<div className="panel" style={{ padding: '28px' }}><h3>{tab==='current'?'当前没有正在用的菜单':'还没有历史菜单'}</h3><p className="sub">{tab==='current'?'点击右上角「新建计划」，预览并确认后就会出现在这里。':'被替换或取消的旧菜单会自动收进这里，不再占主视图位置。'}</p></div>}
    </>}
    {opening&&<p className="busy-note" role="status">正在处理…</p>}{readError&&<p className="error" role="alert">{readError}</p>}
    {selected&&<section ref={detailsRef} tabIndex={-1} className="review-card" aria-label="已保存计划详情"><button className="primary-action secondary" onClick={()=>{setSelected(null);setConfirmAction(null)}}>返回计划列表</button><p className="eyebrow">{selected.archive_state==='archived'?'已取消 · 历史菜单':selected.alternative?'备选计划':selected.status!=='confirmed'?'旧版本 · 历史菜单':selectedReplaced?'已被替换 · 历史菜单':activeItemIds.size<selected.items.length?`部分生效（${activeItemIds.size}/${selected.items.length}）`:'生效中'}</p><h2>{selected.start_date} 的安排</h2>
      <ul className="plan-summary">{selected.items.map(item=>{
        const inactive=selected.archive_state==='archived'||(selected.status==='confirmed'&&!selected.alternative&&!activeItemIds.has(String(item.item_id)))
        return <li key={String(item.item_id)}><span>{String(item.meal_date)} · {slotLabel(item.meal_slot)}{inactive?(selected.archive_state==='archived'?' · 已取消':' · 已替换'):''}<br/>{String(item.name)}</span><strong>{String(item.quantity)}{String(item.unit)}</strong></li>
      })}</ul>
      {activeSlots.some(slot=>slot.effective_to==null&&slot.eligibility_status==='needs_recheck')&&<p role="status">忌口或过敏信息有变化，请重新核对这几餐。</p>}
      <div className="button-row">
        {selected.days===1&&<button className="primary-action" onClick={()=>onCopy(selected)}>{selectedIsHistory?'复用这份菜单':'复制这份菜单'}</button>}
        {!selectedIsHistory&&<button type="button" className="danger-action" disabled={opening} onClick={()=>setConfirmAction('archive')}>取消这份菜单</button>}
        {selectedIsHistory&&<button type="button" className="danger-action" disabled={opening} onClick={()=>setConfirmAction('delete')}>删除这条记录</button>}
      </div>
      {confirmAction==='archive'&&<div className="notice" style={{ marginTop: 12 }}>
        <p style={{ color: '#6E4B0A', marginBottom: 8 }}>确认取消 {selected.start_date} 这份菜单？取消后采购清单会同步更新，这份菜单会收进「历史菜单」。</p>
        <div className="row">
          <button type="button" className="danger-action" disabled={opening} onClick={()=>void archiveSelected()}>确认取消菜单</button>
          <button type="button" className="secondary" disabled={opening} onClick={()=>setConfirmAction(null)}>先留着</button>
        </div>
      </div>}
      {confirmAction==='delete'&&<div className="notice" style={{ marginTop: 12 }}>
        <p style={{ color: '#6E4B0A', marginBottom: 8 }}>确认从历史列表删除 {selected.start_date} 这条菜单记录？</p>
        <div className="row">
          <button type="button" className="danger-action" disabled={opening} onClick={()=>void deleteSelected()}>确认删除</button>
          <button type="button" className="secondary" disabled={opening} onClick={()=>setConfirmAction(null)}>保留记录</button>
        </div>
      </div>}
      {selected.status==='confirmed'&&selected.alternative&&<><p style={{ marginTop: 12 }}>这是一份已保存但尚未生效的备选计划。</p><button className="primary-action" disabled={opening} onClick={()=>void activate()}>{opening?'正在处理…':'设为当前安排'}</button>{activationConflicts.length>0&&<section className="review-card" aria-label="备选计划逐餐激活选择"><h3>选择是否替换当前餐次</h3>{activationConflicts.map(conflict=><fieldset className="meal-row" key={conflict.item_id}><legend>{conflict.meal_date} · {slotLabel(conflict.meal_slot)}</legend><p>当前：{conflict.current_name}；备选：{selected.items.find(item=>item.item_id===conflict.item_id)?.name}</p><label><input type="radio" name={`saved-activation-${conflict.item_id}`} checked={slotDecisions[conflict.item_id]==='keep'} onChange={()=>setSlotDecisions(current=>({...current,[conflict.item_id]:'keep'}))}/> 保留当前安排</label><label><input type="radio" name={`saved-activation-${conflict.item_id}`} checked={slotDecisions[conflict.item_id]==='replace'} onChange={()=>setSlotDecisions(current=>({...current,[conflict.item_id]:'replace'}))}/> 替换为备选</label></fieldset>)}<button disabled={opening||activationConflicts.some(conflict=>!slotDecisions[conflict.item_id])} onClick={()=>void activate()}>按选择激活</button></section>}</>}
      {selectedIsHistory ? <p className="notice">这份菜单当前未生效，已归档在历史记录中；需要时可点击上方「复用这份菜单」重新安排。</p> : selected.status==='confirmed'&&!selected.alternative ? <>{activeItemIds.size<selected.items.length&&<p className="field-help">这份菜单里目前有 {activeItemIds.size} / {selected.items.length} 顿还在用，采购清单只算还在用的这几顿。</p>}<ShoppingPanel key={selected.plan_id} planId={selected.plan_id} userId={userId} onInventoryChanged={onChanged}/></> : null}
    </section>}
  </section>
}
