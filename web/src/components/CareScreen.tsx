import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowUpRight, ArrowLeft, Camera, ChevronDown, ChevronLeft, ChevronRight, ListPlus, Pencil, RotateCcw, Shield, Sparkles } from 'lucide-react'
import { api, type Task, type Profile, type MealPriority, type CompanionTurn, type Opportunity, type TaskEvent, type MealChoice } from '../lib/api'
import { useSessionDraft } from '../lib/useSessionDraft'
import { choices } from '../lib/preferences'
import { BARRIER_OPTIONS, REASON_LABELS, dimensionLabel, feedbackTakeaway, type BarrierKey } from '../lib/microActionCopy'
import { TableArt } from './TableArt'
import { TodayOverview } from './TodayOverview'

type Props = {
  onJournal: () => void
  userId: string; profile: Profile | null; visible: boolean
  startMicroSignal?: number
  onProfile:(value:Profile,message:string)=>void; onInventory: () => void; onRecord: () => void; onWorkbench: () => void; onPlan: () => void; onFood: () => void; onStart: () => void; onSetup: () => void; onSetupConsent: () => void
}
type Intent = { entities?: {meal?:string; options?:string[]}; manual?:boolean }
const today = () => {
  const d = new Date()
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-')
}
const defaultMealByHour = () => {
  const h = new Date().getHours()
  return h < 10 ? '早餐' : h < 15 ? '午餐' : '晚餐'
}
const slots: Record<string,string> = {breakfast:'早餐',lunch:'午餐',dinner:'晚餐'}
const mealDate = (date:string) => date === today() ? '今天' : date
const quick = ['午餐帮我选，顺带一个小改变', '下午嘴馋想喝甜的，给个小办法', '今晚赶时间，怎么省事吃']
const priorities = [['convenience','省点事'], ['taste','合口味'], ['undecided','都行']] as const
const feedbackLabels: Record<'complete'|'partial'|'not_done'|'unknown', string> = { complete:'做到了', partial:'做了一点', not_done:'这次没做', unknown:'暂不确定' }
const eventNames: Record<string,string> = {
  'task.created':'开始这顿', 'candidates.generated':'查看办法', 'action.decision_saved':'作出决定',
  'candidate.switched':'换了一个办法', 'action.feedback_saved':'提交结果', 'action.feedback_corrected':'修改结果', 'action.reminder_sent':'设置提醒',
}
const intentLabels: Record<string,string> = {
  clarify:'补充说明', discuss:'继续讨论', switch:'更换选项', chat:'闲聊或问答',
  decided:'已作出选择', record:'补记实际用餐', feedback:'反馈先前建议',
  choose:'比较并选择', coach:'寻求小改变', review:'查看饮食回顾', plan:'安排饮食计划',
}
const intentRuleExplanations: Record<string,string> = {
  schema_candidate: '依据本轮结构化意图候选继续处理，并结合当前草稿与业务状态核对。',
  explicit_comparison: '原话同时包含明确比较表达和至少两个来自原话的选项。',
  missing_intent_evidence: '这句话缺少完成该操作所需的关键表达，因此先请你澄清。',
  negated_completed_meal: '原话表达尚未进食，系统不会把它当作已完成用餐。',
  explicit_no_record: '你明确表示不需要记录，系统会尊重这个选择。',
  unsupported_candidate: '候选意图不在支持范围内，因此请求进一步澄清。',
}

export function CareScreen({userId, profile, visible, startMicroSignal = 0, onProfile, onInventory, onWorkbench, onPlan, onFood, onSetup, onSetupConsent, onRecord, onJournal, onStart}: Props) {
  const [todayPage, setTodayPage] = useState<0 | 1>(0)
  const [overviewRev, setOverviewRev] = useState(0)
  const touchStartX = useRef<number | null>(null)
  const [message, setMessage] = useSessionDraft(`${userId}:meal-message`, '')
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const [messages, setMessages] = useSessionDraft<Array<{ role: 'user' | 'assistant'; text: string }>>(`${userId}:meal-messages`, [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry,setRetry] = useState(false)
  const [task, setTask] = useSessionDraft<Task | null>(`${userId}:meal-task`, null)
  const [intent, setIntent] = useSessionDraft<Intent | null>(`${userId}:meal-intent`, null)
  const [meal, setMeal] = useSessionDraft(`${userId}:meal-slot`, '')
  const [options, setOptions] = useSessionDraft(`${userId}:meal-options`, '')
  const [feedbackNote, setFeedbackNote] = useSessionDraft(`${userId}:meal-feedback-note`, '')
  const [feedbackPerformedAt, setFeedbackPerformedAt] = useSessionDraft(`${userId}:action-performed-at`, today())
  const [correctionOpen, setCorrectionOpen] = useState(false)
  const [taskEvents, setTaskEvents] = useState<TaskEvent[]>([])
  const [resumeTask, setResumeTask] = useState<Task | null>(null)
  const [activeMicroTask, setActiveMicroTask] = useState<Task | null>(null)
  const [todayPlanItems, setTodayPlanItems] = useState<Array<Record<string,any>>>([])
  const [priority, setPriority] = useSessionDraft<MealPriority>(userId + ':meal-priority', 'undecided')
  const [flavor, setFlavor] = useSessionDraft(userId + ':meal-flavor', '')
  const [budget, setBudget] = useSessionDraft(userId + ':meal-budget', '')
  const [trackCoaching, setTrackCoaching] = useSessionDraft<boolean>(userId + ':meal-coaching', true)
  const [pickedExec, setPickedExec] = useState<'complete'|'partial'|'not_done'|'unknown'|null>(null)
  const [showBoth, setShowBoth] = useState(false)
  const [showAlt, setShowAlt] = useState(false)
  const [readAttempt, setReadAttempt] = useState(0)
  const mealOptions = options.split(/[、，,；;]/).map(v=>v.trim()).filter(Boolean)
  const hasAllergiesInfo = profile?.confirmed_fields?.includes('allergies')
  const askFirst = profile?.guidance_style === 'ask_first'
  const selected = task?.candidates?.find(c => c.action_id === task.selected_action_id)
  const last = selected?.feedback_history?.at(-1)
  const completed = Boolean(task && ['feedback','review','done'].includes(task.state))
  const [turn,setTurn] = useSessionDraft<CompanionTurn|null>(userId+':current-turn', null)
  const [reason,setReason] = useState('')
  const [feedbackOpen,setFeedbackOpen] = useState(false)
  const [recordName,setRecordName] = useState('')
  const [recordDate,setRecordDate] = useState(today())
  const [recordMeal,setRecordMeal] = useState('')
  const quickLogAttempt = useRef<{name:string;meal:string;date:string;draft:Awaited<ReturnType<typeof api.quickLogPreview>>}|null>(null)
  const [receipt,setReceipt] = useSessionDraft(userId+':meal-receipt','')
  const [pending,setPending] = useState<MealChoice[]>([])
  const [pendingError,setPendingError] = useState(false)
  const [pendingAttempt,setPendingAttempt] = useState(0)
  const [editingChoice,setEditingChoice] = useState(false)
  const [opportunity,setOpportunity] = useState<Opportunity|null>(null)
  const isChoice = task?.context?.coaching === false || task?.task_type === 'meal_choice'
  const choice = task ? task.meal_choice : turn?.choice
  const initial = !intent && !turn && !receipt && (!task || task.state==='created')
  const thread = !intent && !initial
  const timeline = useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if (!visible || !initial || !opportunity?.id || message || busy) return
    const id = opportunity.id
    const timer = window.setTimeout(()=>{void api.acknowledge(userId,id,'shown').catch(()=>{})},1200)
    return ()=>window.clearTimeout(timer)
  },[userId,visible,initial,opportunity?.id,Boolean(message),busy])
  useEffect(()=>{
    if(!visible || !initial || message || busy) return
    let active=true
    const refresh=()=>{
      if(document.hidden)return
      api.opportunity(userId).then(value=>{ if(active)setOpportunity(value) }).catch(()=>{if(active)setOpportunity(null)})
    }
    refresh()
    const timer=window.setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[userId,visible,initial,Boolean(message),busy,profile?.version])
  useEffect(()=>{
    if (!timeline.current || !thread) return
    timeline.current.scrollTop=timeline.current.scrollHeight
  },[thread, messages.length, turn, receipt, feedbackOpen, task?.state, editingChoice])
  useEffect(()=>{
    if (!visible || !initial) return
    let active=true
    const refresh=()=>{
      if (document.hidden) return
      api.pendingMeals(userId).then(items=>{if(active){setPending(items);setPendingError(false)}}).catch(()=>{if(active)setPendingError(true)})
    }
    refresh()
    const timer=window.setInterval(refresh,60000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{active=false;window.clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[userId,visible,initial,pendingAttempt])
  useEffect(()=>{
    if (!visible || !initial) return
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName
      if (tag && ['INPUT','TEXTAREA','SELECT'].includes(tag)) return
      if (e.key === 'ArrowRight' && todayPage === 0) { e.preventDefault(); setTodayPage(1) }
      else if (e.key === 'ArrowLeft' && todayPage === 1) { e.preventDefault(); setTodayPage(0) }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [visible, initial, todayPage])
  useEffect(()=>{
    setEditingChoice(false)
    if (turn?.kind!=='record' && !choice) return
    const d=new Date()
    if(turn?.yesterday)d.setDate(d.getDate()-1)
    setRecordName(turn?.food || choice?.name || '')
    setRecordDate(choice?.date ?? [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'))
    const slot=turn?.meal || choice?.meal || ''
    const hour=new Date(choice?.at ?? Date.now()).getHours()
    setRecordMeal(slots[slot] ?? (Object.values(slots).includes(slot)?slot:hour<10?'早餐':hour<15?'午餐':'晚餐'))
  },[turn,choice?.task_id])

  useEffect(() => {
    if (task) { setResumeTask(null); return }
    let active = true
    api.recentTasks(userId).then(items => {
      if (!active) return
      const pending = items.find(item => item.task_type === 'micro_action' && item.state==='awaiting_confirmation')
      const adopted = items.find(item => item.task_type === 'micro_action' && item.state==='adopted' && item.selected_action_id)
      setResumeTask(pending ?? null)
      setActiveMicroTask(adopted ?? null)
    }).catch(() => { if (active) { setResumeTask(null); setActiveMicroTask(null) } })
    return () => { active = false }
  }, [userId, task?.task_id, overviewRev, visible])
  const lastSignalRef = useRef(startMicroSignal)
  useEffect(() => {
    if (startMicroSignal && startMicroSignal !== lastSignalRef.current) {
      lastSignalRef.current = startMicroSignal
      setTodayPage(0)
      launchSituational()
    }
  }, [startMicroSignal])
  useEffect(() => {
    if (!visible) return
    let active = true
    api.plans(userId).then(async plans => {
      const current = plans.filter(plan => plan.status === 'confirmed' && !plan.alternative)
      const references = await Promise.all(current.map(plan => api.planActiveSlots(plan.plan_id)))
      if (!active) return
      const items = current.flatMap((plan, index) => references[index].filter(ref => ref.meal_date === today() && ref.effective_to == null).flatMap(ref => {
        const item = plan.items.find(entry => entry.item_id === ref.plan_item_id)
        return item ? [{...item, plan_id: plan.plan_id, eligibility_status: ref.eligibility_status}] : []
      }))
      setTodayPlanItems(items)
    }).catch(() => { if (active) setTodayPlanItems([]) })
    return () => { active = false }
  }, [userId, visible, profile?.version])
  useEffect(() => {
    if (!task || !['feedback', 'review', 'done'].includes(task.state)) return
    const selected = task.candidates?.find(candidate => candidate.action_id === task.selected_action_id)
    const latest = selected?.feedback_history?.at(-1)
    if (!latest) return
    if(!turn?.note)setFeedbackNote(latest.note ?? '')
    if (latest.performed_at) setFeedbackPerformedAt(latest.performed_at)
  }, [task?.task_id, task?.version, task?.state])
  useEffect(() => {
    if (!task?.task_id || !completed) { setTaskEvents([]); return }
    let active = true
    api.taskEvents(task.task_id).then(events => { if (active) setTaskEvents(events) }).catch(() => { if (active) setTaskEvents([]) })
    return () => { active = false }
  }, [task?.task_id, task?.version])
  useEffect(() => {
    if (!task?.task_id) return
    let active = true
    setBusy(true); setError('')
    api.task(task.task_id).then(current => {
      if (!active) return
      setTask(current)
      if (current.state !== 'created' && current.state !== 'awaiting_confirmation') setIntent(null)
    }).catch(e => {
      if (!active) return
      if (e instanceof Error && e.message === 'task_not_found') {
        setTask(null); setIntent(null); setMessages([]); setTurn(null)
      } else setError('读取失败，请重试。')
    }).finally(()=>{if (active) setBusy(false)})
    return ()=>{ active = false }
  },[userId, readAttempt])

  async function run(action: () => Promise<Task>) {
    if (busy) return
    setBusy(true); setError('')
    try {
      const current = await action()
      setTask(current); setCorrectionOpen(false); setFeedbackOpen(false); setShowBoth(false); setShowAlt(false); setPickedExec(null)
      setOverviewRev(n => n + 1)
    } catch (e) { setError(e instanceof Error ? e.message : '没能保存，请再试一次。') }
    finally { setBusy(false) }
  }
  function home() {
    quickLogAttempt.current=null
    setTurn(null);setReason('');setReceipt('');setFeedbackOpen(false);setOpportunity(null);setShowAlt(false);setPickedExec(null)
    setTask(null); setIntent(null); setMessages([]); setMeal(''); setOptions(''); setMessage('')
    setFeedbackNote(''); setFeedbackPerformedAt(today()); setPriority('undecided'); setBudget('');setFlavor(''); setTrackCoaching(true)
    setCorrectionOpen(false); setError('');setRetry(false)
    setOverviewRev(n => n + 1)
  }
  async function send(text = message.trim(), command = false) {
    if (busy || !text) return
    onStart()
    setError(''); setBusy(true);setRetry(false)
    try {
      const context = choice ? {choice_id:choice.task_id,meal:choice.meal} : task?.selected_action_id ? undefined : turn?.draft
      const conversation = receipt ? [...messages,{role:'assistant' as const,text:receipt}] : messages
      const next = await api.turn(userId,text,context,
        command ? [] : conversation.slice(-6),command)
      const previous = conversation.slice(-10)
      setMessages([...previous,{role:'user',text},{role:'assistant',text:next.reply}])
      quickLogAttempt.current=null
      setTurn(next);setTask(next.task??null);setIntent(null);setMessage('')
      setFeedbackOpen(next.kind==='feedback');setCorrectionOpen(next.kind==='feedback' && next.task?.state!=='adopted')
      setReason(next.reason==='unknown'?'':next.reason??'');setFeedbackNote(next.note??'');setFeedbackPerformedAt(today());setShowBoth(false)
      setReceipt('')
    } catch (e) {
      if(!command){setMessage(text);setRetry(true)}
      setError(e instanceof Error?e.message:'这次没收到回复，可以再发一次。')
    }
    finally {setBusy(false)}
  }
  async function saveRecord(){
    if(!recordName.trim()||!recordMeal||!recordDate||busy)return
    setBusy(true);setError('')
    try {
      if (choice) {
        await api.resolveMeal(choice,{meal_date:recordDate,meal:recordMeal,name:recordName.trim()})
        setPending(items=>items.filter(row=>row.task_id!==choice.task_id))
      } else {
        const name=recordName.trim()
        let attempt=quickLogAttempt.current
        if(!attempt || attempt.name!==name || attempt.meal!==recordMeal || attempt.date!==recordDate) {
          const draft=await api.quickLogPreview({user_id:userId,meal_date:recordDate,meal_slot:recordMeal,name})
          attempt={name,meal:recordMeal,date:recordDate,draft}
          quickLogAttempt.current=attempt
        }
        const {draft}=attempt
        await api.quickLogConfirm(draft.task.task_id,draft.record,'turn-'+draft.task.task_id)
      }
      quickLogAttempt.current=null
      setOverviewRev(n => n + 1)
      setReceipt('记好了，'+recordMeal+'吃了'+recordName.trim()+'。');setTurn(null);setTask(null)
    }catch(e){setError((e instanceof Error?e.message:'没能记下这顿饭，请再试一次。') + (quickLogAttempt.current?' 可以直接重试；若要修改内容，请先查看用餐记录。':''))}
    finally{setBusy(false)}
  }
  async function skipRecord() {
    if(busy)return
    setBusy(true);setError('')
    try {
      if (choice) {
        await api.resolveMeal(choice)
        setPending(items=>items.filter(row=>row.task_id!==choice.task_id))
      }
      quickLogAttempt.current=null
      setOverviewRev(n => n + 1)
      setTurn(null);setTask(null);setReceipt('这次不记。')
    } catch(e){setError(e instanceof Error?e.message:'请再试一次。')}
    finally{setBusy(false)}
  }
  function launchSituational(targetMeal = defaultMealByHour(), targetBarrier: BarrierKey | '' = '', reuseTask?: Task | null) {
    onStart()
    setRetry(false)
    if (!hasAllergiesInfo) { onSetup(); return }
    void run(async () => {
      const current = reuseTask && reuseTask.state === 'awaiting_confirmation' && reuseTask.version < 6
        ? reuseTask
        : await api.createTask({ user_id: userId })
      const result = await api.confirmContext(
        current, targetMeal, [], 'undecided', undefined, undefined,
        true, undefined, targetBarrier || undefined,
      )
      setTurn(null); setMessages([]); setIntent(null); setMessage('')
      setFeedbackNote(''); setFeedbackPerformedAt(today())
      return result
    })
  }
  function manual() {
    onStart()
    setRetry(false)
    if (!meal.trim()) setMeal(defaultMealByHour())
    void run(async () => {
      const created = await api.createTask({ user_id: userId })
      setIntent({ manual: true }); setTurn(null)
      return created
    })
  }
  async function respond(item:Opportunity, outcome:string) {
    if(!item.id||busy)return
    setError('');setBusy(true)
    try{
      const task = outcome==='open' && item.task_id ? await api.task(item.task_id) : null
      await api.acknowledge(userId,item.id,outcome)
      setOpportunity(null)
      if(task){setTask(task);setFeedbackOpen(true)}
      if(outcome==='open' && item.kind==='inventory')onInventory()
      if(outcome==='open' && item.kind==='preference')onProfile(await api.profile(userId),'记下了，以后会少推荐这道菜。')
      if(outcome==='open' && item.kind==='compact')onProfile(await api.profile(userId),'以后先给你看一道。')
    }catch{setError('提醒暂时无法处理，请重试。')}
    finally{setBusy(false)}
  }
  function editMeal(current: Task) {
    const context = current.context
    setMeal(String(context?.meal ?? defaultMealByHour()))
    const opts = Array.isArray(context?.options) ? context.options : []
    setOptions(opts.join('、'))
    setFlavor(String(context?.flavor ?? ''));setBudget(String(context?.budget ?? '')); setPriority((context?.priority as MealPriority) || 'undecided')
    setTrackCoaching(context?.coaching !== false)
    setIntent({}); setError('')
  }
  function compare() {
    if (!task || !meal.trim() || !mealOptions.length || busy) return
    if (!hasAllergiesInfo) {onSetup(); return}
    if (mealOptions.length > 20) {setError('一次最多比较 20 道菜。');return}
    void run(async()=>{
      const current = task.state === 'stopped' ? await api.createTask({user_id:userId}) : task
      const result = await api.confirmContext(
        current, meal.trim(), mealOptions, priority,
        budget ? Number(budget) : undefined, flavor || undefined,
        trackCoaching,
      )
      setTurn(null); setMessages([])
      setIntent(null); setMessage(''); setFeedbackNote(''); setFeedbackPerformedAt(today())
      return result
    })
  }
  const single = profile?.guidance_style === 'one_recommendation' && !showBoth
  const quoted = /[¥￥元]/.test(options)
  const stale = task?.context?.profile_version !== profile?.version
  const revise = () => {
    if (task?.state === 'awaiting_confirmation') { setIntent(null); return }
    setIntent(null); setMessages([]); setError(''); setTask(null)
    requestAnimationFrame(()=>composerRef.current?.focus())
  }
  async function quickConfirmChoice(item: MealChoice) {
    if (busy) return
    setBusy(true); setError('')
    try {
      await api.resolveMeal(item, { meal_date: item.date, meal: item.meal || '午餐', name: item.name })
      setPending(items => items.filter(row => row.task_id !== item.task_id))
      setOverviewRev(n => n + 1)
    } catch (e) { setError(e instanceof Error ? e.message : '没能记下这顿饭，请再试一次。') }
    finally { setBusy(false) }
  }
  async function quickDismissChoice(item: MealChoice) {
    if (busy) return
    setBusy(true); setError('')
    try {
      await api.resolveMeal(item)
      setPending(items => items.filter(row => row.task_id !== item.task_id))
      setOverviewRev(n => n + 1)
    } catch (e) { setError(e instanceof Error ? e.message : '请再试一次。') }
    finally { setBusy(false) }
  }
  const composer = <form className="meal-input" onSubmit={e=>{e.preventDefault();void send()}}>
    <textarea ref={composerRef} rows={thread?1:2} maxLength={4000} value={message} onChange={e=>{
      setMessage(e.target.value)
      if(retry){setError('');setRetry(false)}
    }}
      readOnly={busy} onKeyDown={e=>{
        if(e.key!=='Enter'||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey)return
        e.preventDefault()
        if(!e.nativeEvent.isComposing && e.keyCode!==229 && !e.repeat)void send()
      }} placeholder={thread?'接着聊，或者换个话题…':'选不出午饭、想试个小改变，或是刚吃了顿好吃的？'} aria-label="说说这顿饭"/>
    <div>
      {!thread && <div className="meal-input-tools">
        <button type="button" className="micro-entry-btn" disabled={busy} onClick={()=>launchSituational()}><Sparkles size={15}/>试个小改变</button>
        <button type="button" className="plain-btn" disabled={busy} onClick={manual}><ListPlus size={18}/>手动选餐</button>
        <button type="button" className="plain-btn" disabled={busy} onClick={onFood}><Camera size={17}/>拍照识别</button>
      </div>}
      <button type="submit" className="send-btn" aria-label="发送消息" disabled={!message.trim() || busy}><ArrowUp size={21}/></button>
    </div>
  </form>
  const summaryParts = [
    ...todayPlanItems.map(item => `${slots[item.meal_slot] ?? item.meal_slot}：${item.name}${item.eligibility_status==='needs_recheck'?'（待核对）':''}`),
    ...pending.filter(p => p.date === today()).map(p => `${slots[p.meal] ?? (p.meal || '这顿')}：${p.name}（待确认）`),
  ]
  if (initial) {
    return <div className="today-pager" data-page={String(todayPage)}>
      <div className="today-stage-frame">
        <button type="button" className="pager-arrow prev" aria-label="上一页：今日对话" disabled={todayPage === 0} onClick={() => setTodayPage(0)}>
          <span className="circle"><ChevronLeft size={20} /></span>
          <span className="label">对话</span>
        </button>

        <div className="today-viewport"
          onTouchStart={e => { touchStartX.current = e.touches[0].clientX }}
          onTouchEnd={e => {
            if (touchStartX.current === null) return
            const dx = e.changedTouches[0].clientX - touchStartX.current
            touchStartX.current = null
            if (dx < -50 && todayPage === 0) setTodayPage(1)
            else if (dx > 50 && todayPage === 1) setTodayPage(0)
          }}>
          <div className="today-track">
            <div className="today-slide" data-slide="0">
              <section className="today-start">
                <TableArt/>
                <h1>今天吃得怎么样？</h1>
                {composer}
                <div className="meal-examples">
                  {quick.map(text=><button key={text} type="button" disabled={busy} onClick={()=>{setMessage(text);composerRef.current?.focus()}}>
                    {text}<ArrowUpRight size={15}/>
                  </button>)}
                </div>
                {error && <p className="error" role="alert" style={{ maxWidth: 660, width: '100%' }}>{error}{retry && <> <button type="button" className="plain-btn" onClick={() => void send()}>重试</button> <button type="button" className="plain-btn" onClick={manual}>手动选餐</button></>}</p>}
                {pendingError && <div className="notice" role="status">待补记餐食暂时无法读取。 <button type="button" className="plain-btn" disabled={busy} onClick={()=>setPendingAttempt(n=>n+1)}>重新读取</button></div>}
                {opportunity?.id && !message && <div className="opportunity">
                  <span>{opportunity.text}</span>
                  <button type="button" disabled={busy} onClick={()=>respond(opportunity,'open')}>{opportunity.kind==='inventory'?'看库存':opportunity.kind==='feedback'?'说说这顿':'记住偏好'}</button>
                  <button type="button" className="plain-btn" disabled={busy} onClick={()=>respond(opportunity,'dismiss')}>先不了</button>
                </div>}
                {activeMicroTask && (() => {
                  const act = activeMicroTask.candidates?.find(c => c.action_id === activeMicroTask.selected_action_id)
                  if (!act) return null
                  const updatedMs = activeMicroTask.updated_at ? new Date(activeMicroTask.updated_at).getTime() : Date.now()
                  const hoursLeft = Math.max(0, Math.ceil(24 - Math.max(0, (Date.now() - updatedMs) / 3_600_000)))
                  const offset = Math.round(150.8 * (1 - Math.min(24, hoursLeft) / 24))
                  return <div className="active-micro-banner" role="region" aria-label="正在试的小改变">
                    <svg width="46" height="46" viewBox="0 0 58 58" aria-hidden="true" style={{ flex: 'none' }}>
                      <circle cx="29" cy="29" r="24" fill="none" stroke="#E2D8F5" strokeWidth="5.5" />
                      <circle cx="29" cy="29" r="24" fill="none" stroke="#7C5CBA" strokeWidth="5.5" strokeLinecap="round"
                        strokeDasharray="150.8" strokeDashoffset={offset} transform="rotate(-90 29 29)" />
                      <text x="29" y="34" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="#5B3D96" className="num">
                        {hoursLeft > 0 ? `${hoursLeft}h` : '可补'}
                      </text>
                    </svg>
                    <div className="amb-body">
                      <div className="amb-top">
                        <span className="tag unplanned">{dimensionLabel(act.dimension)}</span>
                        <span className="amb-sub">正在试的小改变</span>
                      </div>
                      <strong>{act.cue ? `${act.cue} → ` : ''}{act.behavior.replace(/^选择/, '选')}</strong>
                      <span className="amb-sub">只是先试试，做完再回来点一下就好</span>
                    </div>
                    <button type="button" className="primary-action" onClick={() => { onStart(); setTask(activeMicroTask); setFeedbackOpen(true) }}>说说结果</button>
                  </div>
                })()}
                {resumeTask && !opportunity?.id && !activeMicroTask && <button type="button" className="plain-btn resume" disabled={busy} onClick={()=>void run(()=>api.task(resumeTask.task_id))}>
                  <RotateCcw size={15}/>继续上次的{String(resumeTask.context?.meal ?? '小改变')}<ChevronRight size={16}/>
                </button>}
                <button type="button" className="meal-summary-pill" onClick={() => setTodayPage(1)} aria-label="翻到今日概览">
                  {summaryParts.length > 0
                    ? summaryParts.slice(0, 3).map((part, idx) => <span key={part}>{idx > 0 && <span className="sep"> · </span>}{part}</span>)
                    : <span>查看今日餐盘、待办、本周进度与冰箱临期</span>}
                  <ChevronRight size={16}/>
                </button>
              </section>
            </div>

            <div className="today-slide" data-slide="1">
              <TodayOverview
                userId={userId}
                profile={profile}
                visible={visible}
                pending={pending}
                todayPlanItems={todayPlanItems}
                busy={busy}
                revision={overviewRev}
                onConfirmChoice={item => void quickConfirmChoice(item)}
                onDismissChoice={item => void quickDismissChoice(item)}
                onOpenChoice={item => { onStart(); void run(() => api.task(item.task_id)) }}
                onOpenTask={t => { onStart(); setTask(t); setFeedbackOpen(true) }}
                onPlan={onPlan}
                onInventory={onInventory}
                onWorkbench={onWorkbench}
                onJournal={onJournal}
                onSetupConsent={onSetupConsent}
                onQuickChoose={() => { setTodayPage(0); requestAnimationFrame(() => composerRef.current?.focus()) }}
                onStartMicroAction={() => { setTodayPage(0); launchSituational() }}
              />
            </div>
          </div>
        </div>

        <button type="button" className="pager-arrow next" aria-label="下一页：今日概览" disabled={todayPage === 1} onClick={() => setTodayPage(1)}>
          <span className="circle"><ChevronRight size={20} /></span>
          <span className="label">概览</span>
        </button>
      </div>

      <div className="pager-footer" role="tablist" aria-label="今日饮食分页">
        <button type="button" className="pager-mobile-btn" aria-label="上一页：今日对话" disabled={todayPage === 0} onClick={() => setTodayPage(0)}><ChevronLeft size={18} /></button>
        <div className="pager-tabs">
          <button type="button" role="tab" aria-selected={todayPage === 0} className={`pager-tab ${todayPage === 0 ? 'active' : ''}`} onClick={() => setTodayPage(0)}><i className="pip" />今日对话</button>
          <button type="button" role="tab" aria-selected={todayPage === 1} className={`pager-tab ${todayPage === 1 ? 'active' : ''}`} onClick={() => setTodayPage(1)}><i className="pip" />今日概览</button>
        </div>
        <button type="button" className="pager-mobile-btn" aria-label="下一页：今日概览" disabled={todayPage === 1} onClick={() => setTodayPage(1)}><ChevronRight size={18} /></button>
      </div>
    </div>
  }
  return <section className={thread?'workspace':'today-flow'}>
    {!initial && <div className="ws-topbar" style={{ marginBottom: 16 }}>
      <div>
        <button type="button" className="plain-btn" style={{ paddingLeft: 0, minHeight: 34 }} disabled={busy} onClick={intent ? revise : home}><ArrowLeft size={17}/>{intent ? '返回' : '返回今日饮食'}</button>
        <h1 style={{ fontSize: 28, marginTop: 2 }}>{intent ? '手动选这顿吃什么' : (!isChoice ? '这顿试个小改变' : task?.context?.meal ? `选一顿${String(task.context.meal)}` : '今日饮食对话')}</h1>
      </div>
      {!intent && <button type="button" className="secondary" disabled={busy} onClick={()=>task && Array.isArray(task.context?.options) && task.context.options.length > 0 ? editMeal(task) : manual()}><ListPlus size={17}/>{task && Array.isArray(task.context?.options) && task.context.options.length > 0 ? '修改菜名和选项' : '有菜名？去手动选餐'}</button>}
    </div>}
    {intent && task && <form className="meal-form" onSubmit={e=>{e.preventDefault();compare()}}>
      <div style={{ marginBottom: 18 }}>
        <span style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--ink)' }}>哪一顿</span>
        <div className="meal-slot-pills" role="group" aria-label="选择餐次">
          {Object.values(slots).map(item => (
            <button type="button" key={item} aria-pressed={meal === item} onClick={() => setMeal(item)}>{item}</button>
          ))}
        </div>
      </div>

      <label style={{ marginBottom: 14 }}>有哪些菜可选
        <input value={options} required placeholder="例如：鸡肉饭 22元、番茄面 18元" onChange={e=>setOptions(e.target.value)}/>
      </label>

      <details className="meal-extra" open={askFirst || quoted || Boolean(budget) || undefined}>
        <summary>{askFirst ? '今天想吃什么口味？' : quoted ? '这顿有预算吗？' : '加个口味、赶不赶时间或预算（可选）'}</summary>
        <fieldset className="choice-set"><legend className="sr-only">这顿想吃的口味</legend><div>
          {Object.entries(choices.flavor_preferences).filter(([key])=>key!=='open_to_anything').map(([key,title])=>
            <button type="button" key={key} aria-pressed={flavor===key} onClick={()=>setFlavor(flavor===key?'':key)}>{title}</button>)}
        </div></fieldset>
        <div className="extra-row">
          <fieldset className="choice-set"><legend>优先考虑</legend><div>{priorities.map(([key,label])=>
            <button type="button" key={key} aria-pressed={priority===key} onClick={()=>setPriority(key)}>{label}</button>)}</div></fieldset>
          <label>这餐预算（元）<input type="number" step="0.01" min="0" placeholder="不限" value={budget} onChange={e=>setBudget(e.target.value)}/></label>
        </div>
        {budget && <p>可在菜名后标价，如「鸡肉饭 20 元」。未标价的菜会单独提示。</p>}
      </details>

      <div className="meal-coaching-switch">
        <div>
          <strong>挑好后顺手附一个低门槛小改变</strong>
          <span>{trackCoaching ? '开启：选好菜会顺带推一小步，做完可以回来点一下' : '关闭：只帮你从这几道菜里挑一个，不跟踪结果'}</span>
        </div>
        <button type="button" role="switch" aria-checked={trackCoaching} className={`switch ${trackCoaching ? '' : 'off'}`} aria-label="挑好后顺手附一个小改变" onClick={() => setTrackCoaching(v => !v)} />
      </div>

      {!hasAllergiesInfo && <p className="notice">挑餐之前，想先确认一下你有没有食物过敏。</p>}
      <button className="primary-action" disabled={busy || !meal.trim() || !mealOptions.length}>
        {!hasAllergiesInfo ? '先填过敏情况' : trackCoaching ? '帮我挑餐并配个小改变' : '帮我挑一个'}
      </button>
    </form>}
    {thread && <div className="chat-wrap">
      <div className="chat-main-col">
      <div ref={timeline} className="thread">
      {messages.map((item,i)=><p className={'turn-'+item.role} key={i}>{item.text}</p>)}
      {turn?.intent_resolution && <details className="intent-explanation">
        <summary>为什么这样理解</summary>
        <p>本轮理解为「{intentLabels[turn.intent_resolution.intent] ?? turn.intent_resolution.intent}」。{intentRuleExplanations[turn.intent_resolution.rule] ?? '系统结合本轮原话和当前业务状态处理。'}</p>
        <small>该判断用于选择交互流程，本身不会保存用餐记录或修改偏好。</small>
      </details>}
      {turn?.kind==='allergies' && <div className="button-row">{hasAllergiesInfo?
        <button className="primary-action" disabled={busy} onClick={()=>send('继续选这顿',true)}>继续选这顿</button>:
        <button className="primary-action" disabled={busy} onClick={onSetup}>填写过敏情况</button>}</div>}
      {turn?.choices && <div className="button-row">{turn.choices.map(choice=><button key={choice} disabled={busy} onClick={()=>send(choice,choice!=='你来推荐')}>{choice}</button>)}</div>}
      {turn?.kind==='plan' && <button onClick={onPlan}>安排饮食</button>}
      {turn?.kind==='review' && <button onClick={onWorkbench}>看回顾</button>}
      {choice && !editingChoice && turn?.kind!=='record' && <section className="choice-note">
        <div className="choice-line">
          <div><p>{mealDate(choice.date)}选了</p><h2>{choice.name}</h2></div>
          <select aria-label="哪一餐" disabled={busy} value={recordMeal} onChange={e=>setRecordMeal(e.target.value)}>
            {Object.values(slots).map(k=><option key={k}>{k}</option>)}
          </select>
        </div>
        <div className="button-row">
          <button className="primary-action" disabled={busy || !recordMeal} onClick={saveRecord}>吃过了，记下这顿</button>
          <button disabled={busy} onClick={()=>setEditingChoice(true)}>吃了别的</button>
          <button className="plain-btn" disabled={busy} onClick={skipRecord}>这次不记</button>
        </div>
      </section>}
      {(turn?.kind==='record' || (choice && editingChoice)) && <div className="log-draft">
        <label>吃了什么<input disabled={busy} value={recordName} maxLength={500} onChange={e=>setRecordName(e.target.value)}/></label>
        <div className="button-row"><input type="date" aria-label="日期" disabled={busy} value={recordDate} onChange={e=>setRecordDate(e.target.value)}/>
          <select aria-label="哪一餐" disabled={busy} value={recordMeal} onChange={e=>setRecordMeal(e.target.value)}><option value="">哪一餐</option>
            {Object.values(slots).map(k=><option key={k}>{k}</option>)}</select>
          <button className="primary-action" disabled={busy||!recordMeal||!recordName.trim()||!recordDate} onClick={saveRecord}>记下这顿</button>
          {choice && editingChoice && <button className="plain-btn" disabled={busy} onClick={()=>{
            setRecordName(choice.name);setRecordDate(choice.date);setEditingChoice(false)
          }}>返回</button>}
          <button className="plain-btn" onClick={skipRecord} disabled={busy}>{choice?'这次不记':'只聊聊'}</button>
        </div>
      </div>}
      {receipt && <div className="button-row"><span role="status">{receipt}</span>
        {receipt!=='这次不记。' && <button className="plain-btn" onClick={onJournal}>查看用餐记录 <ChevronRight size={16}/></button>}
      </div>}
    {!intent && task?.state === 'awaiting_confirmation' && <section>
      {stale ? <p className="notice">偏好已更新，请重新生成这顿建议。</p> : !isChoice && task.candidates?.length ? (() => {
        const primary = task.candidates[0]
        const alt = task.candidates[1]
        const switches = Number(task.linked_objects?.switches ?? 0)
        const isSituational = !Array.isArray(task.context?.options) || task.context.options.length === 0
        const currentMeal = String(task.context?.meal ?? defaultMealByHour())
        const currentBarrier = (task.context?.barrier as BarrierKey | undefined) || ''
        return <>
          {isSituational && (
            <div className="situational-bar" role="region" aria-label="按餐次和当下难处切换建议">
              <div className="situational-row">
                <small>哪一顿</small>
                {Object.values(slots).map(slotName => (
                  <button key={slotName} type="button" disabled={busy} aria-pressed={currentMeal === slotName}
                    onClick={() => launchSituational(slotName, currentBarrier, task)}>{slotName}</button>
                ))}
              </div>
              <div className="situational-row is-barriers">
                <small>难处</small>
                <button type="button" disabled={busy} aria-pressed={currentBarrier === ''}
                  onClick={() => launchSituational(currentMeal, '', task)}>默认推荐</button>
                {BARRIER_OPTIONS.map(item => (
                  <button key={item.key} type="button" disabled={busy} aria-pressed={currentBarrier === item.key}
                    onClick={() => launchSituational(currentMeal, item.key, task)}>{item.label}</button>
                ))}
              </div>
            </div>
          )}
          <article className="proposal-card" aria-label="推荐的小改变">
            <div className="proposal-top">
              <div className="proposal-badges">
                <span className="tag ok">{dimensionLabel(primary.dimension)}</span>
                {primary.effort && <span className="tag plan">{primary.effort}</span>}
              </div>
              <span className="proposal-step-note">为你挑的第 {switches + 1} 个办法</span>
            </div>
            <div className="proposal-field">
              <small>什么时候做</small>
              <span className="proposal-cue">{primary.cue || `${String(task.context?.meal ?? '这顿')}吃饭的时候`}</span>
            </div>
            <div className="proposal-field">
              <small>就做这一小步</small>
              <h2 className="proposal-behavior">{primary.behavior.replace(/^选择/, '选')}</h2>
            </div>
            {primary.rationale && <div className="proposal-why">
              <strong>为什么推这个</strong>
              <p>{primary.rationale}</p>
            </div>}
            <div className="proposal-actions">
              <button type="button" className="primary-action" disabled={busy} onClick={()=>void run(()=>api.confirm(task.task_id, 0, task.version, 'adopt'))}>试试这个</button>
              <button type="button" className="secondary" disabled={busy || switches >= 2} title={switches >= 2 ? '这顿最多换 2 次' : '换另一个办法（当前这个 7 天内先不重复推）'} onClick={()=>void run(()=>api.switchCandidate(task.task_id, 0, task.version))}>
                {switches >= 2 ? '已换过 2 次' : '换一个'}
              </button>
              <button type="button" className="plain-btn" disabled={busy} onClick={()=>void run(()=>api.confirm(task.task_id, 0, task.version, 'skip'))}>这次先跳过</button>
            </div>
            <p className="proposal-reassure">点「试试这个」只是打算试试，不算已经做到；跳过不算失败，换掉的 7 天内先不重复推。</p>
          </article>

          {alt && <div className="proposal-alt-wrap">
            <button type="button" className="plain-btn" onClick={() => setShowAlt(v => !v)} aria-expanded={showAlt}>
              想看看另一个办法？{showAlt ? '收起备选' : `展开备选（${dimensionLabel(alt.dimension)}）`}<ChevronDown size={15} style={{ transform: showAlt ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}/>
            </button>
            {showAlt && <article className="proposal-alt-card">
              <div className="proposal-badges">
                <span className="tag unplanned">{dimensionLabel(alt.dimension)}</span>
                {alt.effort && <span className="tag gray">{alt.effort}</span>}
              </div>
              <p style={{ fontSize: 13.5, color: 'var(--leaf-deep)', fontWeight: 600 }}>什么时候做：{alt.cue}</p>
              <h3 style={{ margin: 0, fontSize: 18 }}>{alt.behavior.replace(/^选择/, '选')}</h3>
              {alt.rationale && <p style={{ fontSize: 14 }}>{alt.rationale}</p>}
              <div className="row">
                <button type="button" className="secondary" disabled={busy} onClick={()=>void run(()=>api.confirm(task.task_id, 1, task.version, 'adopt'))}>试试这个备选</button>
              </div>
            </article>}
          </div>}
          {Boolean(profile?.allergies?.length || profile?.hard_avoids?.length) && <p className="field-help">这里已按菜名避开过敏和忌口，点单时配料仍建议问一下商家。</p>}
        </>
      })() : <>
        {!turn && <h1>这顿吃什么？</h1>}
        <button disabled={busy} className="plain-btn" onClick={()=>editMeal(task)}><Pencil size={15}/>修改餐次和选项</button>
        <div className="offers-grid">
          {task.candidates?.slice(0,single ? 1 : 2).map((candidate,i)=><article className={`offer-card ${i===0?'best':''}`} key={candidate.action_id}>
            <div className="offer-art" style={{ background: i===0 ? 'linear-gradient(135deg,#FCE6D2,#F9D2B0)' : 'linear-gradient(135deg,#FBF0D3,#F4DDA2)' }}>
              {i===0 && <span className="tag ok">更推荐</span>}
              <svg width="112" height="82" viewBox="0 0 136 98" aria-hidden="true">
                <ellipse cx="68" cy="44" rx="54" ry="12" fill={i===0?'#DD503A':'#FAF4E4'} stroke={i===0?'none':'#E8DCBE'} strokeWidth="1.5"/>
                <path d="M14 44h108c0 25-24 44-54 44S14 69 14 44z" fill="#fff" stroke="#E5D5C5" strokeWidth="2.5"/>
                <circle cx="48" cy="39" r="7" fill={i===0?'#924227':'#4E9E63'}/>
                <circle cx="80" cy="38" r="7.5" fill={i===0?'#4E9E63':'#C98332'}/>
              </svg>
            </div>
            <div className="offer-body">
              <h3>{candidate.behavior.replace(/^选择/,'')}</h3>
              {(!i || candidate.rationale !== task.candidates?.[0].rationale) && candidate.rationale && <p className="why">{candidate.rationale}</p>}
              <button className={i===0 ? 'primary-action' : 'secondary'} disabled={busy} onClick={()=>void run(()=>api.confirm(task.task_id,i,task.version))}>
                {i===0 ? '就吃这个' : '选这个'}
              </button>
            </div>
          </article>)}
        </div>
        {single && (task.candidates?.length ?? 0)>1 && <button className="plain-btn" onClick={()=>setShowBoth(true)}>看看另一个选择</button>}
        {Boolean(profile?.allergies?.length || profile?.hard_avoids?.length) && <p className="field-help">这里只能核对菜名，配料还要问一下商家。</p>}
      </>}
    </section>}
    {task && !choice && isChoice && completed && <section>
      <p>{task.linked_objects?.meal_outcome==='record'?'这顿已记过。':task.linked_objects?.meal_outcome==='dismiss'?'这次不记。':'这次选餐已结束。'}</p>
      <button className="plain-btn" onClick={onJournal}>查看用餐记录 <ChevronRight size={16}/></button>
    </section>}
    {!intent && task && !isChoice && (task.state==='adopted' || completed) && (() => {
      const skipped = task.state === 'done' && !last && (selected as any)?.decision === 'skip'
      if (skipped) {
        return <section className="feedback-card" style={{ borderColor: 'var(--line)' }}>
          <div className="feedback-card-head">
            <h2 style={{ margin: 0 }}>这次先跳过了</h2>
            <span className="tag gray">已跳过</span>
          </div>
          <p>跳过不算失败。刚刚那个小办法 7 天内先不会重复推给你，有需要随时可以换个更轻松的试试。</p>
          <div className="row">
            <button type="button" className="primary-action" onClick={() => launchSituational()}>试个别的办法</button>
            <button type="button" className="secondary" onClick={home}>返回今日饮食</button>
          </div>
        </section>
      }
      const showingForm = (feedbackOpen && !completed) || correctionOpen
      return <section className="feedback-card" aria-label="小改变反馈">
        <div className="feedback-card-head">
          <h2 style={{ margin: 0 }}>
            {completed && !correctionOpen ? '结果已经记好了' : showingForm ? '这次试得怎么样？' : '先记下打算试试'}
          </h2>
          <span className={`tag ${completed ? (last?.execution === 'complete' ? 'ok' : last?.execution === 'not_done' ? 'excess' : 'plan') : 'unplanned'}`}>
            {completed && last ? feedbackLabels[last.execution] : '只是打算试试 · 还不算做到'}
          </span>
        </div>

        {selected && <div className="feedback-action-box">
          <small>{dimensionLabel(selected.dimension)}{selected.cue ? ` · ${selected.cue}` : ''}</small>
          <strong>{selected.behavior.replace(/^选择/, '选')}</strong>
        </div>}

        {!completed && !showingForm && <>
          <p style={{ fontSize: 14.5 }}>不用着急打卡，等这顿吃完、顺手回来点一下就好；忘了填也不会算作失败。</p>
          <div className="row">
            <button type="button" className="primary-action" onClick={() => setFeedbackOpen(true)}>现在就说说结果</button>
            <button type="button" className="secondary" onClick={home}>先去忙，待会再来</button>
          </div>
        </>}

        {completed && last && !correctionOpen && <>
          <div className="feedback-takeaway">{feedbackTakeaway(last.execution, last.reason)}</div>
          <p style={{ fontSize: 14 }}>
            日期：{last.performed_at || '未填日期'} · 结果：{feedbackLabels[last.execution]}
            {last.reason && REASON_LABELS[last.reason] ? ` · 情况：${REASON_LABELS[last.reason]}` : ''}
            {last.note ? ` · 备注：${last.note}` : ''}
          </p>
          <details className="trace"><summary>查看过程记录</summary>
            {taskEvents.filter(item=>eventNames[item.event_type]).map((item,i)=><p key={i}>
              {eventNames[item.event_type]}　{new Date(item.timestamp).toLocaleString('zh-CN')}
            </p>)}
          </details>
        </>}

        {showingForm && <>
          <div>
            <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)', marginBottom: 10 }}>1. 点一下最贴近真实情况的选项</p>
            <div className="feedback-choices" role="group" aria-label="完成情况">
              {(['complete', 'partial', 'not_done'] as const).map(key => (
                <button key={key} type="button" className="feedback-choice-btn" aria-pressed={pickedExec === key} disabled={busy}
                  onClick={() => setPickedExec(key)}>{feedbackLabels[key]}</button>
              ))}
              <button type="button" className="feedback-choice-btn" disabled={busy}
                onClick={() => { if (correctionOpen) setPickedExec('unknown'); else home() }}>
                {correctionOpen ? '暂不确定' : '先不填'}
              </button>
            </div>
          </div>

          {pickedExec && <>
            {(pickedExec === 'partial' || pickedExec === 'not_done') && <div>
              <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>2. 当时遇到什么情况了吗？（选了以后，下次帮你换更省事的）</p>
              <div className="reason-pills">
                {Object.entries(REASON_LABELS).map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={reason === k} onClick={() => setReason(cur => cur === k ? '' : k)}>{label}</button>
                ))}
              </div>
            </div>}
            <div className="meal-fields feedback-fields" style={{ margin: 0 }}>
              <label>哪天做的<input type="date" value={feedbackPerformedAt} onChange={e=>setFeedbackPerformedAt(e.target.value)}/></label>
              <label>顺手记一句（选填）<input value={feedbackNote} maxLength={1000} placeholder="比如排队太久，或者其实还挺顺手" onChange={e=>setFeedbackNote(e.target.value)}/></label>
            </div>
            <div className="row">
              <button type="button" className="primary-action" disabled={busy || !feedbackPerformedAt} onClick={() => void run(() => correctionOpen
                ? api.correctFeedback(task.task_id, pickedExec, feedbackNote.trim(), feedbackPerformedAt, 'ui-' + Date.now(), task.version, reason || undefined)
                : api.feedback(task.task_id, pickedExec, feedbackNote.trim(), feedbackPerformedAt, reason || undefined))}>
                {correctionOpen ? '保存修改后的结果' : '记下这个结果'}
              </button>
              <button type="button" className="secondary" disabled={busy} onClick={() => { setPickedExec(null); if (correctionOpen) setCorrectionOpen(false) }}>取消</button>
            </div>
          </>}
        </>}

        <div className="button-row" style={{ marginTop: 4 }}>
          {completed && <button className="plain-btn" disabled={busy} onClick={()=>{
            setCorrectionOpen(!correctionOpen);setPickedExec(last?.execution ?? null);setReason(last?.reason??'');setFeedbackNote(last?.note ?? '');setFeedbackPerformedAt(last?.performed_at ?? today())
          }}>{correctionOpen?'取消修改':'改一下结果'}</button>}
          {completed && <button className="plain-btn" onClick={onWorkbench}>去饮食回顾看看</button>}
          {completed && <button className="plain-btn" onClick={onRecord}>顺手记下这顿吃了什么</button>}
        </div>
      </section>
    })()}
    {!intent && task && ['stopped','cancelled','context','candidates'].includes(task.state) && <section>
      <h1>{task.stopped_reason === 'over_budget' ? '这几样都超预算了' : task.stopped_reason === 'no_safe_candidate' ?
        '这几样都含有你要避开的食物' : task.stopped_reason === 'no_match' ? '这几样都赶不上，或超出了预算' :
        task.stopped_reason === 'allergies_unconfirmed' ? '先确认过敏情况' : '这次选餐已结束'}</h1>
      {task.state === 'stopped' && <button className="primary-action" onClick={()=>editMeal(task)}>修改这餐</button>}
    </section>}
    </div>
    {composer}
    </div>
    <aside className="panel" aria-label="我是怎么帮你想的">
      <h2><Shield size={19}/>我是怎么帮你想的</h2>
      <div className="checks">
        <div className="check-row">
          <span className="check-ic" style={{ background: 'var(--celadon)', color: 'var(--leaf)' }}><Shield size={17}/></span>
          <div>
            <strong>过敏和忌口已避开</strong>
            <span>{profile?.allergies?.length || profile?.hard_avoids?.length ? `已按你的清单避开：${[...(profile.allergies ?? []), ...(profile.hard_avoids ?? [])].join('、')}（点单时配料仍建议确认一下）` : '当前档案没有声明过敏原'}</span>
          </div>
        </div>
        <div className="check-row">
          <span className="check-ic" style={{ background: 'var(--yolk-soft)', color: '#9A6A0B' }}><Sparkles size={17}/></span>
          <div>
            <strong>照着你的情况挑的</strong>
            <span>
              {task?.context?.barrier
                ? (BARRIER_OPTIONS.find(b => b.key === task.context?.barrier)?.hint ?? '优先挑了当下最容易做到的一小步')
                : task?.context?.budget != null
                  ? `预算 ${String(task.context.budget)} 元以内，优先挑不用额外花钱的小办法`
                  : '每次只挑一个最容易迈出的小改变，不堆一堆要求'}
            </span>
          </div>
        </div>
        <div className="check-row">
          <span className="check-ic" style={{ background: 'var(--unplanned-soft)', color: 'var(--unplanned)' }}><Sparkles size={17}/></span>
          <div>
            <strong>这次不用记账</strong>
            <span>不管选不选、做没做，都不会强迫你记录整顿热量或写完整饮食日记。</span>
          </div>
        </div>
        {turn?.trace?.map((line, idx) => (
          <div className="check-row" key={idx}>
            <span className="check-ic" style={{ background: '#EEF2EC', color: 'var(--muted)' }}><Sparkles size={16}/></span>
            <div><strong>补充说明</strong><span>{line}</span></div>
          </div>
        ))}
      </div>
    </aside>
    </div>}
    {busy && <p className="busy-note" role="status">稍等一下…</p>}
    {error && <div className={retry?'button-row notice':'error-state'}><span role="status">{error}</span>
      {retry ? <><button disabled={busy} onClick={()=>send()}>重试</button>
        <button disabled={busy} onClick={manual}>手动选餐</button></> :
        task && <button disabled={busy} onClick={()=>setReadAttempt(n=>n+1)}>重新读取</button>}</div>}
  </section>
}
