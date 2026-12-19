import { useEffect, useState } from 'react'
import { Bell, CalendarDays, ChartNoAxesColumn, Refrigerator, Soup } from 'lucide-react'
import { api, type MealChoice, type MealRecord, type Profile, type Task } from '../lib/api'
import { MEAL_COLORS, splitDayMeals } from '../lib/mealColors'
import { dimensionLabel } from '../lib/microActionCopy'

type Props = {
  userId: string
  profile: Profile | null
  visible: boolean
  pending: MealChoice[]
  todayPlanItems: Array<Record<string, any>>
  busy: boolean
  revision: number
  onConfirmChoice: (item: MealChoice) => void
  onDismissChoice: (item: MealChoice) => void
  onOpenChoice: (item: MealChoice) => void
  onOpenTask: (task: Task) => void
  onPlan: () => void
  onInventory: () => void
  onWorkbench: () => void
  onJournal: () => void
  onSetupConsent: () => void
  onQuickChoose: () => void
  onStartMicroAction?: () => void
}

const slotMap: Record<string, 'breakfast' | 'lunch' | 'dinner'> = {
  breakfast: 'breakfast', '早餐': 'breakfast',
  lunch: 'lunch', '午餐': 'lunch',
  dinner: 'dinner', '晚餐': 'dinner',
}

function localDateStr(offsetDays = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function daysUntil(isoDate: string): number {
  const today = new Date(`${localDateStr()}T00:00:00`)
  const target = new Date(`${isoDate}T00:00:00`)
  return Math.round((target.getTime() - today.getTime()) / 86_400_000)
}

function clip(text: string, max = 7): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}

type SlotState = { status: 'recorded' | 'unplanned' | 'excess' | 'pending' | 'empty'; title: string; subtitle: string }

export function TodayOverview({
  userId, profile, visible, pending, todayPlanItems, busy, revision,
  onConfirmChoice, onDismissChoice, onOpenChoice, onOpenTask,
  onPlan, onInventory, onWorkbench, onJournal, onSetupConsent, onQuickChoose, onStartMicroAction,
}: Props) {
  const [records, setRecords] = useState<MealRecord[]>([])
  const [activeActionTask, setActiveActionTask] = useState<Task | null>(null)
  const [inventory, setInventory] = useState<Array<Record<string, any>>>([])
  const [planNeeds, setPlanNeeds] = useState<Array<Record<string, any>>>([])
  const [weekReview, setWeekReview] = useState<Record<string, any> | null>(null)
  const [reviewConsentNeeded, setReviewConsentNeeded] = useState(false)

  useEffect(() => {
    if (!visible) return
    let active = true
    const todayStr = localDateStr()

    api.mealRecords(userId).then(items => {
      if (active) setRecords(items.filter(r => r.status !== 'deleted'))
    }).catch(() => { if (active) setRecords([]) })

    api.recentTasks(userId).then(tasks => {
      if (!active) return
      const adopted = tasks.find(t => t.task_type === 'micro_action' && t.state === 'adopted' && t.selected_action_id)
      setActiveActionTask(adopted ?? null)
    }).catch(() => { if (active) setActiveActionTask(null) })

    api.inventory(userId).then(items => {
      if (active) setInventory(items)
    }).catch(() => { if (active) setInventory([]) })

    api.activePlanSummary(userId).then(items => {
      if (active) setPlanNeeds(items)
    }).catch(() => { if (active) setPlanNeeds([]) })

    if (profile?.consents?.review_history) {
      setReviewConsentNeeded(false)
      api.workbenchReview(userId, 'week').then(data => {
        if (active) setWeekReview(data)
      }).catch(() => { if (active) setWeekReview(null) })
    } else {
      setWeekReview(null)
      setReviewConsentNeeded(true)
    }

    // Touch todayStr so TS keeps reference tidy
    void todayStr
    return () => { active = false }
  }, [userId, visible, profile?.version, profile?.consents?.review_history, revision])

  const todayStr = localDateStr()
  const todayRecords = records.filter(r => r.meal_date === todayStr)

  const todayPlanCount = todayPlanItems.length
  const todayExceeded = todayPlanCount > 0 && todayRecords.length > todayPlanCount

  function resolveSlot(key: 'breakfast' | 'lunch' | 'dinner'): SlotState {
    const rec = todayRecords.find(r => slotMap[r.meal_slot] === key)
    const planned = todayPlanItems.find(item => slotMap[String(item.meal_slot)] === key)
    if (rec) {
      const inPlan = Boolean(rec.plan_id) || Boolean(planned)
      if (inPlan) return { status: 'recorded', title: clip(rec.name), subtitle: '已按计划记录' }
      return {
        status: todayExceeded ? 'excess' : 'unplanned',
        title: clip(rec.name),
        subtitle: todayExceeded ? '超出计划已记录' : '非计划已记录',
      }
    }
    const choice = pending.find(p => p.date === todayStr && slotMap[p.meal] === key)
    if (choice) return { status: 'pending', title: clip(choice.name), subtitle: '选好了，待确认' }
    if (planned) {
      return {
        status: 'pending',
        title: clip(String(planned.name ?? '')),
        subtitle: planned.eligibility_status === 'needs_recheck' ? '计划待核对' : '今日计划',
      }
    }
    return { status: 'empty', title: '还没想好', subtitle: '点我选一下' }
  }

  const breakfast = resolveSlot('breakfast')
  const lunch = resolveSlot('lunch')
  const dinner = resolveSlot('dinner')
  const recordedCount = [breakfast, lunch, dinner].filter(s => s.status === 'recorded' || s.status === 'unplanned' || s.status === 'excess').length

  function sectorFill(status: SlotState['status']) {
    if (status === 'recorded') return { bg: MEAL_COLORS.planned.solid, t1: '#fff', t2: '#E1F2E7', t3: '#CFE9D9' }
    if (status === 'unplanned') return { bg: MEAL_COLORS.unplanned.solid, t1: '#fff', t2: '#F1ECFA', t3: '#E2D8F5' }
    if (status === 'excess') return { bg: MEAL_COLORS.excess.solid, t1: '#fff', t2: '#FDECE8', t3: '#FAD6CE' }
    if (status === 'pending') return { bg: '#E3F0E6', t1: '#134A33', t2: '#2B5B44', t3: '#4A735E' }
    return { bg: '#F3F6F2', t1: '#3E5A4D', t2: '#6C8076', t3: '#1E6B4A' }
  }

  const bfColor = sectorFill(breakfast.status)
  const lnColor = sectorFill(lunch.status)
  const dnColor = sectorFill(dinner.status)

  function handleSectorClick(key: 'breakfast' | 'lunch' | 'dinner', st: SlotState) {
    if (st.status === 'recorded' || st.status === 'unplanned' || st.status === 'excess') { onJournal(); return }
    const choice = pending.find(p => p.date === todayStr && slotMap[p.meal] === key)
    if (choice) { onOpenChoice(choice); return }
    const planned = todayPlanItems.find(item => slotMap[String(item.meal_slot)] === key)
    if (planned) { onPlan(); return }
    onQuickChoose()
  }

  // Active micro-action feedback countdown
  const selectedAction = activeActionTask?.candidates?.find(c => c.action_id === activeActionTask.selected_action_id)
  const pendingTotal = pending.length + (selectedAction ? 1 : 0)
  const updatedMs = activeActionTask?.updated_at ? new Date(activeActionTask.updated_at).getTime() : Date.now()
  const hoursElapsed = Math.max(0, (Date.now() - updatedMs) / 3_600_000)
  const hoursLeft = Math.max(0, Math.ceil(24 - hoursElapsed))
  const ringOffset = Math.round(150.8 * (1 - Math.min(24, hoursLeft) / 24))

  // Expiring inventory within 3 days (non-empty)
  const expiringItems: Array<Record<string, any> & { days: number }> = inventory
    .filter(item => item.expires_on && item.quantity !== 0)
    .map(item => ({ ...item, days: daysUntil(String(item.expires_on)) }))
    .filter(item => item.days <= 3)
    .sort((a, b) => a.days - b.days)
    .slice(0, 3)

  // Weekly 7-day bars from real weekReview timeline (Monday -> Sunday)
  const weekDays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
  const nowDay = new Date()
  const mondayOffset = (nowDay.getDay() + 6) % 7
  const weekDates = Array.from({ length: 7 }, (_, idx) => localDateStr(idx - mondayOffset))
  const timelineList: Array<Record<string, any>> = Array.isArray(weekReview?.timeline) ? weekReview.timeline : []
  const weekRecordedTotal = Number(weekReview?.actual?.recorded_meals ?? 0)
  const weekPlannedTotal = Number(weekReview?.plan?.planned_meals ?? 0)

  return (
    <div className="overview-page">
      <div className="overview-head">
        <div>
          <h2>今日概览</h2>
          <p>三餐餐盘、待补记与小目标、本周进度与食材备餐</p>
        </div>
      </div>

      <div className="overview-bento">
        {/* 第 1 列：今天的餐盘（全高视觉锚点） */}
        <article className="ov-card plate-card">
          <div className="ov-card-head">
            <h3>今天的餐盘</h3>
            <span className={`tag ${recordedCount === 3 ? 'ok' : 'plan'}`}>
              {recordedCount === 3 ? '三餐已记齐' : `还差 ${3 - recordedCount} 顿`}
            </span>
          </div>
          <svg className="plate-svg" viewBox="0 0 360 360" role="img" aria-label="今天的早午晚三餐状态">
            <circle cx="180" cy="180" r="174" fill="#fff" stroke="#D5E3D8" strokeWidth="2" />
            <circle cx="180" cy="180" r="166" fill="none" stroke="#EEF4EF" strokeWidth="6" />
            <g className="sector" onClick={() => handleSectorClick('breakfast', breakfast)}>
              <path d="M180 180 L180 22 A158 158 0 0 1 316.8 259 Z" fill={bfColor.bg} stroke="#fff" strokeWidth="6" />
              {breakfast.status === 'empty' && <path d="M180 180 L180 22 A158 158 0 0 1 316.8 259 Z" fill="none" stroke="#B7CBBF" strokeWidth="2" strokeDasharray="6 6" />}
              <text x="268" y="116" textAnchor="middle" fill={bfColor.t1} fontSize="16" fontWeight="700">早餐</text>
              <text x="268" y="140" textAnchor="middle" fill={bfColor.t2} fontSize="14">{breakfast.title}</text>
              <text x="268" y="160" textAnchor="middle" fill={bfColor.t3} fontSize="12.5" fontWeight={breakfast.status === 'empty' ? '700' : '500'}>{breakfast.subtitle}</text>
            </g>
            <g className="sector" onClick={() => handleSectorClick('lunch', lunch)}>
              <path d="M180 180 L316.8 259 A158 158 0 0 1 43.2 259 Z" fill={lnColor.bg} stroke="#fff" strokeWidth="6" />
              {lunch.status === 'empty' && <path d="M180 180 L316.8 259 A158 158 0 0 1 43.2 259 Z" fill="none" stroke="#B7CBBF" strokeWidth="2" strokeDasharray="6 6" />}
              <text x="180" y="279" textAnchor="middle" fill={lnColor.t1} fontSize="16" fontWeight="700">午餐</text>
              <text x="180" y="302" textAnchor="middle" fill={lnColor.t2} fontSize="14">{lunch.title}</text>
              <text x="180" y="322" textAnchor="middle" fill={lnColor.t3} fontSize="12.5" fontWeight={lunch.status === 'empty' ? '700' : '500'}>{lunch.subtitle}</text>
            </g>
            <g className="sector" onClick={() => handleSectorClick('dinner', dinner)}>
              <path d="M180 180 L43.2 259 A158 158 0 0 1 180 22 Z" fill={dnColor.bg} stroke="#fff" strokeWidth="6" />
              {dinner.status === 'empty' && <path d="M180 180 L43.2 259 A158 158 0 0 1 180 22 Z" fill="none" stroke="#B7CBBF" strokeWidth="2" strokeDasharray="6 6" />}
              <text x="92" y="120" textAnchor="middle" fill={dnColor.t1} fontSize="16" fontWeight="700">晚餐</text>
              <text x="92" y="143" textAnchor="middle" fill={dnColor.t2} fontSize="14">{dinner.title}</text>
              <text x="92" y="166" textAnchor="middle" fill={dnColor.t3} fontSize="12.5" fontWeight={dinner.status === 'empty' ? '700' : '500'}>{dinner.subtitle}</text>
            </g>
            <circle cx="180" cy="180" r="58" fill="#fff" stroke="#E4ECE5" strokeWidth="2" />
            <text x="180" y="178" textAnchor="middle" fontSize="34" fontWeight="700" fill="#16302A" className="num">{recordedCount}/3</text>
            <text x="180" y="200" textAnchor="middle" fontSize="13.5" fill="#5A6E65">已记录</text>
          </svg>
          <div className="plate-legend" style={{ gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
            <span><i className="dot" style={{ background: MEAL_COLORS.planned.solid }} />计划内</span>
            <span><i className="dot" style={{ background: MEAL_COLORS.unplanned.solid }} />非计划</span>
            <span><i className="dot" style={{ background: MEAL_COLORS.excess.solid }} />超出</span>
            <span><i className="dot" style={{ background: '#E3F0E6', outline: `1.5px solid ${MEAL_COLORS.pending.border}` }} />计划未记</span>
            <span><i className="dot" style={{ background: '#DCE3DC', outline: '1.5px dashed #9FB5A6' }} />未定</span>
          </div>
        </article>

        {/* 第 2 列：今日小改变与待办（紧凑上卡） + 本周进度（下卡） */}
        <div className="overview-col">
          <article className="ov-card ov-pending-card is-compact">
            <div className="ov-card-head">
              <h3><Bell size={18} />今日小改变与待办</h3>
              <span className={`tag ${pendingTotal ? 'unplanned' : 'ok'}`}>
                {pendingTotal ? `${pendingTotal} 件` : '轻松状态'}
              </span>
            </div>

            {selectedAction && activeActionTask && (
              <div className="ov-micro-box">
                <svg width="44" height="44" viewBox="0 0 58 58" aria-hidden="true" style={{ flex: 'none' }}>
                  <circle cx="29" cy="29" r="24" fill="none" stroke="#D9CCEB" strokeWidth="6" />
                  <circle cx="29" cy="29" r="24" fill="none" stroke="#7C5CBA" strokeWidth="6" strokeLinecap="round"
                    strokeDasharray="150.8" strokeDashoffset={ringOffset} transform="rotate(-90 29 29)" />
                  <text x="29" y="34" textAnchor="middle" fontSize="14" fontWeight="700" fill="#5B3D96" className="num">
                    {hoursLeft > 0 ? `${hoursLeft}h` : '可补'}
                  </text>
                </svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong>{dimensionLabel(selectedAction.dimension)}：{selectedAction.behavior.replace(/^选择/, '选')}</strong>
                  <span>{hoursLeft > 0 ? `还剩约 ${hoursLeft} 小时填结果 · 做完再点就好` : '随时可回来补填结果'}</span>
                </div>
                <button type="button" onClick={() => onOpenTask(activeActionTask)}>说说结果</button>
              </div>
            )}

            {pending.length > 0 ? (
              <div className="ov-pending-list">
                {pending.slice(0, 2).map(item => (
                  <div className="ov-pending-item" key={item.task_id}>
                    <div className="ov-pending-top">
                      <div className="ov-bowl-badge"><Soup size={18} /></div>
                      <div>
                        <strong>{item.meal || '这顿'}选了 {item.name}</strong>
                        <span>{item.date === todayStr ? '今天' : item.date} 选定 · 确认后记入记录</span>
                      </div>
                    </div>
                    <div className="ov-pending-actions">
                      <button type="button" className="primary-action" disabled={busy} onClick={() => onConfirmChoice(item)}>吃过了，记下</button>
                      <button type="button" className="secondary" disabled={busy} onClick={() => onOpenChoice(item)}>吃了别的</button>
                      <button type="button" className="plain-btn" disabled={busy} onClick={() => onDismissChoice(item)}>不记</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : !selectedAction ? (
              <div className="row" style={{ marginTop: 10, justifyContent: 'space-between' }}>
                <span className="ov-status-pill" style={{ marginTop: 0 }}>暂无待办 · 可随时试个小改变</span>
                {onStartMicroAction && (
                  <button type="button" className="micro-entry-btn" onClick={onStartMicroAction}>试个小改变</button>
                )}
              </div>
            ) : null}
          </article>

          <article className="ov-card ov-week-card">
            <div>
              <div className="ov-card-head">
                <h3><ChartNoAxesColumn size={18} />本周进度</h3>
                <button type="button" className="btn-link" onClick={onWorkbench}>完整回顾</button>
              </div>
              {reviewConsentNeeded ? (
                <div className="ov-empty-box" style={{ marginTop: 12 }}>
                  <p style={{ marginBottom: 8 }}>尚未开启“汇总用餐记录”授权。</p>
                  <button type="button" className="secondary" style={{ minHeight: 36, fontSize: 13.5 }} onClick={onSetupConsent}>去设置开启</button>
                </div>
              ) : (
                <>
                  <div className="ov-week-stat">
                    <span className="big">{weekRecordedTotal}</span>
                    <span>顿已记录 · 计划 {weekPlannedTotal} 顿</span>
                  </div>
                  <div className="ov-bars" aria-label="本周每日餐次记录">
                    {weekDates.map((d, idx) => {
                      const dayEntries = timelineList.filter(item => item.date === d)
                      let planCount = 0
                      let inPlanRec = 0
                      let totalActual = 0
                      for (const item of dayEntries) {
                        const hasP = Array.isArray(item.planned) && item.planned.length > 0
                        const recLen = Array.isArray(item.recorded) ? item.recorded.length : 0
                        if (hasP) planCount += 1
                        totalActual += recLen
                        if (hasP && recLen > 0) inPlanRec += 1
                      }
                      const { inPlanUnits, unplannedUnits, excessUnits } = splitDayMeals(planCount, inPlanRec, totalActual)
                      const inPlanBars = Math.min(3, inPlanUnits)
                      const unplannedBars = Math.min(3 - inPlanBars, unplannedUnits)
                      const excessBars = Math.min(3 - inPlanBars - unplannedBars, excessUnits)
                      const planOnlyBars = Math.min(3 - inPlanBars - unplannedBars - excessBars, Math.max(0, planCount - inPlanUnits - unplannedUnits))
                      const isToday = d === todayStr
                      return (
                        <div className={`ov-bar-day ${isToday ? 'today' : ''}`} key={d} title={`${d} · 计划 ${planCount} 餐 / 计划内 ${inPlanUnits} / 非计划 ${unplannedUnits} / 超出 ${excessUnits}`}>
                          <div className="stack">
                            {Array.from({ length: inPlanBars }).map((_, i) => (
                              <i key={`r-${i}`} style={{ background: MEAL_COLORS.planned.solid }} />
                            ))}
                            {Array.from({ length: unplannedBars }).map((_, i) => (
                              <i key={`u-${i}`} style={{ background: MEAL_COLORS.unplanned.solid }} />
                            ))}
                            {Array.from({ length: excessBars }).map((_, i) => (
                              <i key={`e-${i}`} style={{ background: MEAL_COLORS.excess.solid }} />
                            ))}
                            {Array.from({ length: planOnlyBars }).map((_, i) => (
                              <i key={`p-${i}`} style={{ background: MEAL_COLORS.planned.soft, boxShadow: `inset 0 0 0 1.5px ${MEAL_COLORS.pending.border}` }} />
                            ))}
                            {inPlanBars === 0 && unplannedBars === 0 && excessBars === 0 && planOnlyBars === 0 && <i style={{ background: '#E9EEE8' }} />}
                          </div>
                          <span>{isToday ? '今天' : weekDays[idx]}</span>
                        </div>
                      )
                    })}
                  </div>
                  <div className="month-legend" style={{ marginTop: 10, justifyContent: 'center', gap: 7, fontSize: 11 }} aria-label="餐次状态颜色说明">
                    <span><i className="capsule-swatch" style={{ width: 10, height: 5.5, background: '#FFFFFF', borderColor: MEAL_COLORS.pending.border }}/>计划未记</span>
                    <span><i className="capsule-swatch" style={{ width: 10, height: 5.5, background: MEAL_COLORS.planned.solid }}/>计划内</span>
                    <span><i className="capsule-swatch" style={{ width: 10, height: 5.5, background: MEAL_COLORS.unplanned.solid }}/>非计划</span>
                    <span><i className="capsule-swatch" style={{ width: 10, height: 5.5, background: MEAL_COLORS.excess.solid }}/>超出</span>
                  </div>
                </>
              )}
            </div>
          </article>
        </div>

        {/* 第 3 列：生效计划与缺口（上卡） + 冰箱临期提醒（下卡） */}
        <div className="overview-col">
          <article className="ov-card">
            <div className="ov-card-head">
              <h3><CalendarDays size={18} />生效计划与缺口</h3>
              <button type="button" className="btn-link" onClick={onPlan}>去计划</button>
            </div>
            {planNeeds.length > 0 ? (
              <div className="ov-ing-list">
                {planNeeds.slice(0, 4).map(item => {
                  const known = item.needed != null
                  const covered = known && Number(item.needed) === 0
                  const pct = covered ? 100 : known && item.quantity ? Math.max(8, Math.round(((Number(item.quantity) - Number(item.needed)) / Number(item.quantity)) * 100)) : 0
                  return (
                    <div className="ov-ing-row" key={`${item.ingredient_id}-${item.unit}`}>
                      <span className="name" title={String(item.name)}>{String(item.name)}</span>
                      <div className="bar">
                        <i style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: covered ? '#2F8A5E' : '#F2B23A' }} />
                      </div>
                      <em>{!known ? '库存未知' : covered ? '家里够' : `还差 ${item.needed}${item.unit}`}</em>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="ov-empty-box">暂无未来生效计划，可在「饮食计划」安排明天餐食。</div>
            )}
          </article>

          <article className="ov-card is-compact">
            <div className="ov-card-head">
              <h3><Refrigerator size={18} />冰箱临期提醒</h3>
              <button type="button" className="btn-link" onClick={onInventory}>全部</button>
            </div>
            {expiringItems.length > 0 ? (
              <div className="ov-fridge-list">
                {expiringItems.map(item => {
                  const urgent = item.days <= 1
                  return (
                    <button type="button" className="ov-fridge-item" key={String(item.inventory_id)} onClick={onInventory}>
                      <div className="ov-days" style={{ background: urgent ? 'var(--tomato-soft)' : 'var(--yolk-soft)', color: urgent ? '#9B2A1F' : '#7A5208' }}>
                        <b>{item.days <= 0 ? '今' : item.days}</b>
                        <small>{item.days < 0 ? '过期' : item.days === 0 ? '到期' : '天'}</small>
                      </div>
                      <div>
                        <strong>{String(item.name)} {item.quantity != null ? `${item.quantity}${item.unit}` : '（余量未知）'}</strong>
                        <span>有效期至 {String(item.expires_on)}</span>
                      </div>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="ov-empty-box">未来 3 天内暂无临期食材，手边食材状态良好。</div>
            )}
          </article>
        </div>
      </div>
    </div>
  )
}
