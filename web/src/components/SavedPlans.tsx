import { useEffect, useRef, useState } from 'react'
import { api, type Plan } from '../lib/api'
import { ShoppingPanel } from './ShoppingPanel'
const slotLabel=(slot:unknown)=>({breakfast:'早餐',lunch:'午餐',dinner:'晚餐'}[String(slot)]??String(slot))

export function SavedPlans({userId,onCopy}:{userId:string;onCopy:(plan:Plan)=>void}) {
  const [plans,setPlans]=useState<Plan[]>([])
  const [selected,setSelected]=useState<Plan|null>(null)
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
  useEffect(()=>{
    let active=true;setLoading(true);setError('')
    api.plans(userId).then(result=>{if(active)setPlans(result)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'已保存的计划暂时不可用')}).finally(()=>{if(active)setLoading(false)})
    return()=>{active=false}
  },[userId,attempt])
  async function open(plan:Plan) {
    if(opening)return
    setOpening(true);setReadError('');setSelected(null)
    try{const [saved,slots]=await Promise.all([api.plan(plan.plan_id),api.planActiveSlots(plan.plan_id)]);setSelected(saved);setActiveSlots(slots)}catch(e){setReadError(e instanceof Error?e.message:'这份计划暂时无法打开')}finally{setOpening(false)}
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
      setSelected(await api.planActivate(selected.plan_id,decisions))
      setActiveSlots(await api.planActiveSlots(selected.plan_id))
      setActivationConflicts([]);setPlans(await api.plans(userId))
    }catch(e){setReadError(e instanceof Error?e.message:'备选计划暂时无法激活')}finally{setOpening(false)}
  }
  return <section className="saved-plans" aria-label="已保存的计划">
    <h2 className="sr-only">计划列表与详情</h2>{!selected&&<p className="result-summary">不同日期分别保留，同一日期范围的新版本会替代旧版。最多展示 30 份。</p>}
    {loading&&<p className="busy-note" role="status">正在读取已保存的计划…</p>}
    {error&&<div className="error-state"><p className="error" role="alert">{error}</p><button onClick={()=>setAttempt(value=>value+1)}>重新读取计划</button></div>}
    {!loading&&!error&&!selected&&(plans.length?<div className="saved-plan-list">{plans.map(plan=><button disabled={opening} key={plan.plan_id} onClick={()=>open(plan)}><span><strong>{plan.start_date}{plan.days>1?` 起 · ${plan.days} 天`:''}</strong><span>{plan.items.map(item=>String(item.name)).join('、')}</span></span><span>{plan.alternative?'备选计划':plan.status==='confirmed'?'已保存':'旧版本'} ↗</span></button>)}</div>:<div className="empty-state"><h3>还没有保存的计划</h3><p>在“编辑安排”中填写一餐，预览并确认后就会出现在这里。</p></div>)}
    {opening&&<p className="busy-note" role="status">正在打开计划…</p>}{readError&&<p className="error" role="alert">{readError}</p>}
    {selected&&<section ref={detailsRef} tabIndex={-1} className="review-card" aria-label="已保存计划详情"><button className="primary-action secondary" onClick={()=>setSelected(null)}>返回计划列表</button><p className="eyebrow">{selected.alternative?'备选计划':selected.status==='confirmed'?'已保存':'旧版本 · 仅供查看'}</p><h2>{selected.start_date} 的安排</h2>
      <ul className="plan-summary">{selected.items.map(item=><li key={String(item.item_id)}><span>{String(item.meal_date)} · {slotLabel(item.meal_slot)}<br/>{String(item.name)}</span><strong>{String(item.quantity)}{String(item.unit)}</strong></li>)}</ul>
      {activeSlots.some(slot=>slot.effective_to==null&&slot.eligibility_status==='needs_recheck')&&<p role="status">饮食边界已变化，部分餐次需要重新核对；采购差额暂时保持未知。</p>}
      {selected.days===1&&<button className="primary-action" onClick={()=>onCopy(selected)}>以此为基础安排</button>}
      {selected.status==='confirmed'&&selected.alternative&&<><p>这是一份已保存但尚未生效的备选计划。</p><button className="primary-action" disabled={opening} onClick={()=>void activate()}>{opening?'正在处理…':'设为当前安排'}</button>{activationConflicts.length>0&&<section className="review-card" aria-label="备选计划逐餐激活选择"><h3>选择是否替换当前餐次</h3>{activationConflicts.map(conflict=><fieldset className="meal-row" key={conflict.item_id}><legend>{conflict.meal_date} · {slotLabel(conflict.meal_slot)}</legend><p>当前：{conflict.current_name}；备选：{selected.items.find(item=>item.item_id===conflict.item_id)?.name}</p><label><input type="radio" name={`saved-activation-${conflict.item_id}`} checked={slotDecisions[conflict.item_id]==='keep'} onChange={()=>setSlotDecisions(current=>({...current,[conflict.item_id]:'keep'}))}/> 保留当前安排</label><label><input type="radio" name={`saved-activation-${conflict.item_id}`} checked={slotDecisions[conflict.item_id]==='replace'} onChange={()=>setSlotDecisions(current=>({...current,[conflict.item_id]:'replace'}))}/> 替换为备选</label></fieldset>)}<button disabled={opening||activationConflicts.some(conflict=>!slotDecisions[conflict.item_id])} onClick={()=>void activate()}>按选择激活</button></section>}</>}
      {selected.status==='confirmed'&&!selected.alternative?<ShoppingPanel key={selected.plan_id} planId={selected.plan_id}/>:selected.status!=='confirmed'?<p className="field-help">这份旧计划的采购清单已失效，请选择当前版本生成。</p>:null}
    </section>}
  </section>
}
