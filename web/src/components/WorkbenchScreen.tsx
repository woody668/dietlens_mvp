import { useEffect, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, NotebookPen } from 'lucide-react'
import { api } from '../lib/api'
import { MEAL_COLORS, dayCellColor, planTierColor, splitDayMeals } from '../lib/mealColors'
import { useSessionDraft, writeSessionDraft } from '../lib/useSessionDraft'
import { MealJournal } from './MealJournal'

const ratio = (value: any, pendingWindow = false) =>
  value?.value == null ? (pendingWindow ? '等待反馈' : '暂无反馈') : `${Math.round(value.value * 100)}%`
const slotLabel = (slot: unknown) =>
  ({ breakfast: '早餐', brunch: '早午餐', lunch: '午餐', afternoon_tea: '下午茶', dinner: '晚餐', supper: '夜宵' }[String(slot).toLowerCase()] ?? String(slot))
const weekDayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

function localDateStr(offsetDays = 0): string {
  const d = new Date()
  d.setDate(d.getDate() + offsetDays)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function monthKeyOf(isoDate: string): string {
  return isoDate.slice(0, 7) // YYYY-MM
}

function shiftMonthAnchor(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number)
  const d = new Date(y, (m - 1) + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

function narrative(data: any) {
  const planned = Number(data.plan?.planned_meals ?? 0)
  const recorded = Number(data.actual?.recorded_meals ?? 0)
  const adopted = Number(data.actions?.adopted ?? 0)
  const completedCount = Number(data.north_star?.value ?? 0)
  const parts = [
    planned && `安排了 ${planned} 餐`,
    recorded && `记录了 ${recorded} 餐`,
    adopted && `试了 ${adopted} 个建议`,
    completedCount && `完成了 ${completedCount} 个`,
  ].filter(Boolean)
  return parts.length ? parts.join('，') + '。' : '这个月还没有安排计划或记录餐食。'
}

export function WorkbenchScreen({
  userId, onEditConsent, onStartAction, initialRecording = false,
}: {
  userId: string; onEditConsent: () => void; onStartAction?: () => void; initialRecording?: boolean
}) {
  const todayStr = localDateStr()
  const currentMonthKey = monthKeyOf(todayStr)
  const [period, setPeriod] = useSessionDraft(`${userId}:review-period`, 'week')
  const [view, setView] = useSessionDraft<'overview' | 'journal'>(`${userId}:review-view`, initialRecording ? 'journal' : 'overview')
  const [monthAnchor, setMonthAnchor] = useState(`${currentMonthKey}-01`)
  const [data, setData] = useState<Record<string, any> | null>(null)
  const [error, setError] = useState('')
  const [consentRequired, setConsentRequired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [copied, setCopied] = useState(false)
  const [hoveredDay, setHoveredDay] = useState<string | null>(null)

  useEffect(() => { if (initialRecording) setView('journal') }, [initialRecording])
  useEffect(() => { setHoveredDay(null) }, [period, monthAnchor])

  useEffect(() => {
    if (view !== 'overview') return
    let active = true; setLoading(true); setError(''); setData(null); setConsentRequired(false)
    const anchor = period === 'month' ? monthAnchor : undefined
    api.workbenchReview(userId, period, anchor).then(result => { if (active) setData(result) }).catch(e => {
      if (!active) return
      if (e instanceof Error && e.message === 'review_consent_required') setConsentRequired(true)
      else setError(e instanceof Error ? e.message : '回顾暂时不可用')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [userId, period, monthAnchor, attempt, view])

  const empty = data && (data.plan?.planned_meals ?? 0) === 0 && (data.actual?.recorded_meals ?? 0) === 0 && (data.actions?.adopted ?? 0) === 0
  const pendingFeedbackWindow = Boolean(data && !data.actions?.feedback_coverage?.denominator && ((data.actions?.adopted ?? 0) > 0 || (data.north_star?.value ?? 0) > 0))
  const yesterdayStr = localDateStr(-1)

  function recordPlanned(item: any, timeline: any) {
    const slot = ({ 早餐: 'breakfast', 午餐: 'lunch', 晚餐: 'dinner' } as Record<string, string>)[String(timeline.slot)] ?? String(timeline.slot)
    writeSessionDraft(`${userId}:actual-meal-draft`, {
      fields: {
        meal_date: String(timeline.date), meal_slot: slot, name: String(item.name ?? ''),
        quantity: item.quantity == null ? '' : String(item.quantity), unit: String(item.unit ?? '份'),
        plan_id: String(item.plan_id ?? ''), plan_item_id: String(item.item_id ?? ''),
      },
      editing: null, preview: null, open: true,
    })
    setView('journal')
  }

  async function copyReview() {
    if (!data) return
    const text = [`DietLens · ${data.period?.start ?? ''} — ${data.period?.end ?? ''}`, narrative(data), ...(data.next_steps ?? []).map((item: string) => `下一步：${item}`)].join('\n')
    try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 2400) } catch { /* ignore */ }
  }

  // Group timeline entries by date (distinguishing in-plan recorded vs unplanned/excess)
  const timelineList: Array<Record<string, any>> = Array.isArray(data?.timeline) ? data.timeline : []
  const byDate = new Map<string, { plan: number; rec: number; inPlanRec: number; extraRec: number }>()
  const rowsByDate = new Map<string, Array<Record<string, any>>>()
  for (const row of timelineList) {
    const d = String(row.date)
    const cur = byDate.get(d) ?? { plan: 0, rec: 0, inPlanRec: 0, extraRec: 0 }
    const hasP = Array.isArray(row.planned) && row.planned.length > 0
    const recLen = Array.isArray(row.recorded) ? row.recorded.length : 0
    const hasR = recLen > 0
    if (hasP) cur.plan += 1
    if (hasR) cur.rec += 1
    if (hasP && hasR) {
      cur.inPlanRec += 1
      if (recLen > 1) cur.extraRec += recLen - 1
    } else if (!hasP && hasR) {
      cur.extraRec += recLen
    }
    byDate.set(d, cur)
    rowsByDate.set(d, [...(rowsByDate.get(d) ?? []), row])
  }

  // Bar chart days for "今天" and "本周"
  const chartDays: Array<{ date: string; label: string; weekday: string; isToday: boolean; plan: number; rec: number; inPlanRec: number; extraRec: number }> = (() => {
    if (period === 'day') {
      const target = data?.period?.start ?? todayStr
      const d = new Date(`${target}T00:00:00`)
      const wd = weekDayNames[(d.getDay() + 6) % 7]
      const val = byDate.get(target) ?? { plan: 0, rec: 0, inPlanRec: 0, extraRec: 0 }
      return [{ date: target, label: target === todayStr ? '今天' : target.slice(5), weekday: wd, isToday: target === todayStr, ...val }]
    }
    if (period === 'week' && data?.period?.start) {
      const startD = new Date(`${data.period.start}T00:00:00`)
      return Array.from({ length: 7 }, (_, i) => {
        const cur = new Date(startD); cur.setDate(startD.getDate() + i)
        const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`
        const val = byDate.get(iso) ?? { plan: 0, rec: 0, inPlanRec: 0, extraRec: 0 }
        return { date: iso, label: iso === todayStr ? '今天' : weekDayNames[i], weekday: weekDayNames[i], isToday: iso === todayStr, ...val }
      })
    }
    return []
  })()

  // Long-term monthly calendar bounds & cells
  const viewingMonthKey = monthKeyOf(data?.period?.start ?? monthAnchor)
  const earliestMonthKey = monthKeyOf(data?.period?.earliest_date ?? todayStr)
  const minMonthKey = earliestMonthKey <= currentMonthKey ? earliestMonthKey : currentMonthKey
  const canPrevMonth = viewingMonthKey > minMonthKey
  const canNextMonth = viewingMonthKey < currentMonthKey

  const monthMeta = (() => {
    if (period !== 'month') return null
    const baseIso = data?.period?.start ?? monthAnchor
    const startD = new Date(`${baseIso}T00:00:00`)
    const year = startD.getFullYear()
    const month = startD.getMonth()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const leadingBlanks = (new Date(year, month, 1).getDay() + 6) % 7
    const cells = Array.from({ length: daysInMonth }, (_, idx) => {
      const dayNum = idx + 1
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
      const col = (leadingBlanks + idx) % 7
      const rowIdx = Math.floor((leadingBlanks + idx) / 7)
      const val = byDate.get(iso) ?? { plan: 0, rec: 0, inPlanRec: 0, extraRec: 0 }
      const entries = rowsByDate.get(iso) ?? []
      return {
        iso, dayNum, col, rowIdx,
        weekday: weekDayNames[col],
        isToday: iso === todayStr,
        plan: val.plan,
        rec: val.rec,
        inPlanRec: val.inPlanRec,
        extraRec: val.extraRec,
        entries,
      }
    })
    return { label: `${year} 年 ${month + 1} 月`, leadingBlanks, cells }
  })()

  const periodTitle = period === 'day'
    ? '今天吃得怎么样'
    : period === 'month'
      ? `长期饮食回顾${monthMeta ? ` · ${monthMeta.label}` : ''}`
      : '这周吃得怎么样'

  const starVal = Number(data?.north_star?.value ?? 0)
  const adoptedVal = Number(data?.actions?.adopted ?? 0)
  const ringOffset = Math.round(389.6 * (1 - Math.min(1, starVal / Math.max(1, adoptedVal))))
  const matchedCount = timelineList.filter(t => t.status === 'matched').length

  return <div className="workspace"><section className="workspace-main">
    <div className="ws-topbar">
      <div>
        <p className="ws-sub">{view === 'journal' ? '独立记录实际吃的每一顿，支持修改与删除' : (data?.period ? `${data.period.start} 至 ${data.period.end}` : '饮食回顾与周期统计')}</p>
        <h1>{view === 'journal' ? '用餐记录' : periodTitle}</h1>
      </div>
      <div className="ws-topbar-actions">
        {view === 'overview' && <div className="seg" role="group" aria-label="回顾时间范围">
          {([['day', '今天'], ['week', '本周'], ['month', '长期']] as const).map(([key, label]) => (
            <button key={key} type="button" className={period === key ? 'on' : ''} aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>
          ))}
        </div>}
        <button key={view} type="button" className={view === 'journal' ? 'secondary' : 'primary-action'} onClick={() => setView(view === 'journal' ? 'overview' : 'journal')}>
          {view === 'journal' ? '返回饮食回顾' : <><NotebookPen size={17}/>用餐记录 / 补记</>}
        </button>
      </div>
    </div>

    {view === 'journal' ? (
      <MealJournal userId={userId} initiallyOpen={initialRecording} onChanged={() => setAttempt(v => v + 1)} />
    ) : <>
      {loading && <p className="busy-note" role="status"><span className="spinner"/>正在读取这段时间的记录…</p>}
      {consentRequired && <div className="panel" style={{ padding: '32px 28px' }}>
        <h2>要看看这段时间吃了什么吗？</h2>
        <p className="sub" style={{ marginTop: 6 }}>开启「汇总用餐记录，生成饮食回顾」授权后，即可对照计划、实际用餐与微行动反馈。</p>
        <div className="button-row" style={{ marginTop: 18 }}>
          <button className="primary-action" onClick={onEditConsent}>开启饮食回顾</button>
          <button className="secondary" onClick={() => setView('journal')}>直接看用餐记录</button>
        </div>
      </div>}
      {error && <div className="panel"><p className="error" role="alert">{error}</p><button onClick={() => setAttempt(v => v + 1)}>重新读取回顾</button></div>}

      {/* 今天/本周空数据时显示空态；长期模式始终保留月历与左右切月箭头 */}
      {data && empty && period !== 'month' && <div className="panel" style={{ padding: '32px 28px' }}>
        <h2>这段时间还没有记录</h2>
        <p className="sub" style={{ marginTop: 6 }}>记下实际吃过的一顿饭，或在「今日饮食」尝试一个微行动，这里就会呈现你的饮食节奏。</p>
        <div className="button-row"><button className="primary-action" onClick={() => setView('journal')}>记录已吃的一餐</button></div>
      </div>}

      {data && (!empty || period === 'month') && <>
        {/* 紫甘蓝北极星大圆环 + 计划和实际（今天/本周为可点击柱状图，长期为可翻月月历矩阵） */}
        <div className="review-top">
          <div className="panel star-panel">
            <svg width="144" height="144" viewBox="0 0 150 150" aria-hidden="true">
              <circle cx="75" cy="75" r="62" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="13" />
              <circle cx="75" cy="75" r="62" fill="none" stroke="#F2B23A" strokeWidth="13" strokeLinecap="round"
                strokeDasharray="389.6" strokeDashoffset={ringOffset} transform="rotate(-90 75 75)" />
              <text x="75" y="88" textAnchor="middle" fill="#fff" fontSize="42" fontWeight="700" className="num">{starVal}</text>
            </svg>
            <h2>个小目标做到了</h2>
            <p>本期试了 {adoptedVal} 个 · 反馈覆盖 {ratio(data.actions?.feedback_coverage, pendingFeedbackWindow)}</p>
          </div>

          <div className="panel">
            {period === 'month' && monthMeta ? <>
              <div className="between" style={{ flexWrap: 'wrap', gap: 10 }}>
                <div className="month-header-meta">
                  <h2>计划和实际</h2>
                  <div className="month-nav" aria-label="切换月份">
                    <button
                      type="button"
                      aria-label="上一个月"
                      title={canPrevMonth ? '查看上一个月' : '已到达最早月份'}
                      disabled={!canPrevMonth || loading}
                      onClick={() => setMonthAnchor(shiftMonthAnchor(viewingMonthKey, -1))}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span className="month-label">{monthMeta.label}</span>
                    <button
                      type="button"
                      aria-label="下一个月"
                      title={canNextMonth ? '查看下一个月' : '已是当前月份'}
                      disabled={!canNextMonth || loading}
                      onClick={() => setMonthAnchor(shiftMonthAnchor(viewingMonthKey, 1))}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
                <div className="month-legend" aria-label="计划餐数与实际颜色说明">
                  <span style={{ color: MEAL_COLORS.plan1.border }}><i className="swatch" style={{ background: MEAL_COLORS.plan1.fill }}/>1 餐</span>
                  <span style={{ color: MEAL_COLORS.plan2.border }}><i className="swatch" style={{ background: MEAL_COLORS.plan2.fill }}/>2 餐</span>
                  <span style={{ color: MEAL_COLORS.plan3.border }}><i className="swatch" style={{ background: MEAL_COLORS.plan3.fill }}/>3 餐</span>
                  <span style={{ color: MEAL_COLORS.unplanned.border }}><i className="swatch" style={{ background: MEAL_COLORS.unplanned.fill }}/>非计划</span>
                  <span style={{ color: MEAL_COLORS.excess.border }}><i className="swatch" style={{ background: MEAL_COLORS.excess.fill }}/>超出</span>
                </div>
              </div>

              <div className="month-weekdays" aria-hidden="true">
                {weekDayNames.map(wd => <span key={wd}>{wd}</span>)}
              </div>

              <div className="month-grid" role="grid" aria-label={`${monthMeta.label} 计划与实际月历`}>
                {Array.from({ length: monthMeta.leadingBlanks }).map((_, i) => (
                  <div className="month-spacer" key={`sp-${i}`} aria-hidden="true" />
                ))}
                {monthMeta.cells.map(cell => {
                  const hasPlan = cell.plan > 0
                  const totalActual = cell.inPlanRec + cell.extraRec
                  const hasRec = totalActual > 0
                  const isEmpty = !hasPlan && !hasRec
                  const palette = dayCellColor(cell.plan, hasRec)
                  const denom = hasPlan ? Math.max(cell.plan, totalActual) : Math.max(3, totalActual)
                  const { inPlanUnits, unplannedUnits, excessUnits } = splitDayMeals(cell.plan, cell.inPlanRec, totalActual)
                  const inPlanPct = denom > 0 && inPlanUnits > 0 ? Math.min(100, Math.round((inPlanUnits / denom) * 100)) : 0
                  const unplannedPct = denom > 0 && unplannedUnits > 0 ? Math.min(100 - inPlanPct, Math.round((unplannedUnits / denom) * 100)) : 0
                  const excessPct = denom > 0 && excessUnits > 0 ? Math.min(100 - inPlanPct - unplannedPct, Math.round((excessUnits / denom) * 100)) : 0
                  const isHovered = hoveredDay === cell.iso
                  const alignCls = cell.col <= 1 ? 'align-left' : cell.col >= 5 ? 'align-right' : ''
                  const posCls = cell.rowIdx <= 1 ? 'place-below' : ''
                  const detailParts = [
                    inPlanUnits > 0 ? `计划内 ${inPlanUnits}` : '',
                    unplannedUnits > 0 ? `非计划 ${unplannedUnits}` : '',
                    excessUnits > 0 ? `超出 ${excessUnits}` : '',
                  ].filter(Boolean)

                  return <div className="month-cell-wrap" key={cell.iso}
                    onMouseEnter={() => setHoveredDay(cell.iso)}
                    onMouseLeave={() => setHoveredDay(cur => cur === cell.iso ? null : cur)}>
                    <button
                      type="button"
                      className={`month-cell ${isEmpty ? 'is-empty' : ''} ${cell.isToday ? 'is-today' : ''}`}
                      style={isEmpty ? undefined : { borderColor: palette.border, background: '#FFFFFF' }}
                      aria-label={`${cell.iso} ${cell.weekday}，计划 ${cell.plan} 餐，实际记录 ${totalActual} 餐（计划内 ${inPlanUnits}，非计划 ${unplannedUnits}，超出 ${excessUnits}）`}
                      onFocus={() => setHoveredDay(cell.iso)}
                      onBlur={() => setHoveredDay(cur => cur === cell.iso ? null : cur)}
                    >
                      {(inPlanPct > 0 || unplannedPct > 0 || excessPct > 0) && <span className="fill-stack" aria-hidden="true">
                        {inPlanPct > 0 && <span className="fill-seg" style={{ height: `${inPlanPct}%`, background: palette.fill }} />}
                        {unplannedPct > 0 && <span className={`fill-seg ${inPlanPct > 0 ? 'is-extra' : ''}`} style={{ height: `${unplannedPct}%`, background: MEAL_COLORS.unplanned.fill }} />}
                        {excessPct > 0 && <span className={`fill-seg ${inPlanPct > 0 || unplannedPct > 0 ? 'is-extra' : ''}`} style={{ height: `${excessPct}%`, background: MEAL_COLORS.excess.fill }} />}
                      </span>}
                      {cell.isToday && <span className="today-dot" aria-hidden="true" />}
                      <span className="day-num">{cell.dayNum}</span>
                    </button>

                    {isHovered && <div className={`month-tooltip ${alignCls} ${posCls}`} role="tooltip">
                      <div className="month-tooltip-head">
                        <span>{cell.iso} · {cell.weekday}</span>
                        {cell.isToday && <span style={{ color: '#F2B23A', fontSize: 11.5 }}>今天</span>}
                      </div>
                      <div className="month-tooltip-stat">
                        {hasPlan
                          ? `计划 ${cell.plan} 餐 · 实际 ${totalActual} 餐${(unplannedUnits > 0 || excessUnits > 0) ? `（${detailParts.join(' + ')}）` : `（${Math.round((inPlanUnits / cell.plan) * 100)}%）`}`
                          : hasRec
                            ? `无计划 · 非计划记录 ${unplannedUnits} 餐`
                            : '当日暂无计划与用餐记录'}
                      </div>
                      {cell.entries.length > 0 && <div className="month-tooltip-list">
                        {cell.entries.map((entry: any) => {
                          const pNames = (entry.planned ?? []).map((p: any) => p.name).join('、')
                          const rNames = (entry.recorded ?? []).map((r: any) => `${r.name}${r.quantity == null ? '（未知量）' : ''}`).join('、')
                          return <div key={`${cell.iso}-${entry.slot}`}>
                            <em>{slotLabel(entry.slot)}</em>
                            <span>
                              {pNames && rNames ? `计划：${pNames} / 实际：${rNames}`
                                : rNames ? `实际：${rNames}`
                                : `计划：${pNames}（未记）`}
                            </span>
                          </div>
                        })}
                      </div>}
                    </div>}
                  </div>
                })}
              </div>
            </> : <>
              <div className="between" style={{ flexWrap: 'wrap', gap: 10 }}>
                <h2>计划和实际</h2>
                <div className="month-legend" aria-label="计划与实际颜色说明">
                  <span style={{ color: MEAL_COLORS.plan1.border }}><i className="swatch" style={{ background: MEAL_COLORS.plan1.fill }}/>1 餐</span>
                  <span style={{ color: MEAL_COLORS.plan2.border }}><i className="swatch" style={{ background: MEAL_COLORS.plan2.fill }}/>2 餐</span>
                  <span style={{ color: MEAL_COLORS.plan3.border }}><i className="swatch" style={{ background: MEAL_COLORS.plan3.fill }}/>3 餐</span>
                  <span style={{ color: MEAL_COLORS.unplanned.border }}><i className="swatch" style={{ background: MEAL_COLORS.unplanned.fill }}/>非计划</span>
                  <span style={{ color: MEAL_COLORS.excess.border }}><i className="swatch" style={{ background: MEAL_COLORS.excess.fill }}/>超出</span>
                  <span className="hint">· 左框计划 / 右柱实际</span>
                </div>
              </div>
              {chartDays.length > 0 ? <div className="chart-box">
                <div className="chart-guides"><span>3 顿</span><span>2 顿</span><span>1 顿</span><span>0</span></div>
                <div className="rev-chart" style={{ gridTemplateColumns: `repeat(${chartDays.length}, 1fr)` }}>
                  {chartDays.map((day, idx) => {
                    const isHovered = hoveredDay === day.date
                    const entries = rowsByDate.get(day.date) ?? []
                    const hasPlan = day.plan > 0
                    const totalActual = day.inPlanRec + day.extraRec
                    const hasRec = totalActual > 0
                    const tier = planTierColor(day.plan)
                    const { inPlanUnits, unplannedUnits, excessUnits } = splitDayMeals(day.plan, day.inPlanRec, totalActual)
                    const planH = day.plan > 0 ? Math.max(10, Math.min(100, Math.round((day.plan / 3) * 100))) : 4
                    const recH = totalActual > 0 ? Math.max(10, Math.min(100, Math.round((totalActual / 3) * 100))) : 4
                    const inPlanShare = totalActual > 0 ? Math.round((inPlanUnits / totalActual) * 100) : 0
                    const unplannedShare = totalActual > 0 ? Math.round((unplannedUnits / totalActual) * 100) : 0
                    const excessShare = totalActual > 0 ? Math.max(0, 100 - inPlanShare - unplannedShare) : 0
                    const detailParts = [
                      inPlanUnits > 0 ? `计划内 ${inPlanUnits}` : '',
                      unplannedUnits > 0 ? `非计划 ${unplannedUnits}` : '',
                      excessUnits > 0 ? `超出 ${excessUnits}` : '',
                    ].filter(Boolean)
                    const alignCls = chartDays.length > 1
                      ? (idx <= 1 ? 'align-left' : idx >= chartDays.length - 2 ? 'align-right' : '')
                      : ''
                    return <div className="col-wrap" key={day.date}
                      onMouseEnter={() => setHoveredDay(day.date)}
                      onMouseLeave={() => setHoveredDay(cur => cur === day.date ? null : cur)}>
                      <button
                        type="button"
                        className="col-btn"
                        aria-label={`${day.date} ${day.weekday}，计划 ${day.plan} 餐，实际记录 ${totalActual} 餐（计划内 ${inPlanUnits}，非计划 ${unplannedUnits}，超出 ${excessUnits}）`}
                        onFocus={() => setHoveredDay(day.date)}
                        onBlur={() => setHoveredDay(cur => cur === day.date ? null : cur)}
                      >
                        <span
                          className="bar-slot is-plan"
                          style={{
                            height: `${planH}%`,
                            background: tier ? tier.soft : '#EFECE4',
                            borderColor: tier ? tier.border : 'transparent',
                          }}
                        />
                        <span
                          className="bar-slot"
                          style={{
                            height: `${recH}%`,
                            background: hasRec ? 'transparent' : '#E5ECE6',
                          }}
                        >
                          {inPlanShare > 0 && tier && <span className="bar-seg" style={{ height: `${inPlanShare}%`, background: tier.border }} />}
                          {unplannedShare > 0 && <span className={`bar-seg ${inPlanShare > 0 ? 'is-extra' : ''}`} style={{ height: `${unplannedShare}%`, background: MEAL_COLORS.unplanned.border }} />}
                          {excessShare > 0 && <span className={`bar-seg ${inPlanShare > 0 || unplannedShare > 0 ? 'is-extra' : ''}`} style={{ height: `${excessShare}%`, background: MEAL_COLORS.excess.border }} />}
                        </span>
                      </button>

                      {isHovered && <div className={`month-tooltip ${alignCls}`} role="tooltip">
                        <div className="month-tooltip-head">
                          <span>{day.date} · {day.weekday}</span>
                          {day.isToday && <span style={{ color: '#F2B23A', fontSize: 11.5 }}>今天</span>}
                        </div>
                        <div className="month-tooltip-stat">
                          {hasPlan
                            ? `计划 ${day.plan} 餐 · 实际 ${totalActual} 餐${(unplannedUnits > 0 || excessUnits > 0) ? `（${detailParts.join(' + ')}）` : `（${Math.round((inPlanUnits / day.plan) * 100)}%）`}`
                            : hasRec
                              ? `无计划 · 非计划记录 ${unplannedUnits} 餐`
                              : '当日暂无计划与用餐记录'}
                        </div>
                        {entries.length > 0 && <div className="month-tooltip-list">
                          {entries.map((entry: any) => {
                            const pNames = (entry.planned ?? []).map((p: any) => p.name).join('、')
                            const rNames = (entry.recorded ?? []).map((r: any) => `${r.name}${r.quantity == null ? '（未知量）' : ''}`).join('、')
                            return <div key={`${day.date}-${entry.slot}`}>
                              <em>{slotLabel(entry.slot)}</em>
                              <span>
                                {pNames && rNames ? `计划：${pNames} / 实际：${rNames}`
                                  : rNames ? `实际：${rNames}`
                                  : `计划：${pNames}（未记）`}
                              </span>
                            </div>
                          })}
                        </div>}
                      </div>}
                    </div>
                  })}
                </div>
                <div className="rev-chart-x" style={{ gridTemplateColumns: `repeat(${chartDays.length}, 1fr)` }}>
                  {chartDays.map(day => (
                    <span key={day.date} style={day.isToday || hoveredDay === day.date ? { color: 'var(--leaf)', fontWeight: 700 } : undefined}>
                      {day.label}
                    </span>
                  ))}
                </div>
              </div> : <p className="sub" style={{ padding: '24px 0' }}>暂无按日可对照的餐次数据。</p>}
            </>}
          </div>
        </div>

        {/* 3 列核心数字统计 */}
        <div className="stats-3">
          <div className="stat-card"><b style={{ color: MEAL_COLORS.plan3.border }}>{data.actual?.recorded_meals ?? 0}</b><span>顿已记录（本期计划 {data.plan?.planned_meals ?? 0} 顿）</span></div>
          <div className="stat-card"><b style={{ color: MEAL_COLORS.plan2.border }}>{matchedCount}</b><span>顿与计划直接对上</span></div>
          <div className="stat-card"><b style={{ color: MEAL_COLORS.unplanned.border }}>{ratio(data.actions?.completion_among_feedback, pendingFeedbackWindow)}</b><span>已反馈建议中完成比例</span></div>
        </div>

        {/* 一句话小结 + 近期变化 */}
        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="between">
            <div>
              <h2>这段时间</h2>
              <p style={{ marginTop: 4, color: 'var(--ink)' }}>{narrative(data)}</p>
            </div>
            <button type="button" className="secondary" style={{ minHeight: 38, padding: '0 14px', fontSize: 14 }} onClick={() => void copyReview()}>
              {copied ? <><Check size={15}/>已复制</> : <><Copy size={15}/>复制小结</>}
            </button>
          </div>
          {data.insights?.length > 0 && <div className="insight-grid">
            {data.insights.map((item: any) => {
              const retry = item.kind === 'barrier' || item.kind === 'preference'
              return <article className="insight-card" key={item.kind}>
                <p className="eyebrow">{item.evidence}</p>
                <h3>{item.title}</h3>
                <p style={{ fontSize: 14 }}>{item.body}</p>
                <button type="button" className="secondary" onClick={() => retry ? onStartAction?.() : setView('journal')}>
                  {retry ? '再选一餐 ↗' : '查看用餐记录 ↗'}
                </button>
              </article>
            })}
          </div>}
          {!!data.unknowns?.length && <details style={{ marginTop: 14 }}>
            <summary>查看尚未覆盖或未知的统计项（{data.unknowns.length}）</summary>
            <div style={{ paddingTop: 6, display: 'grid', gap: 4 }}>
              {data.unknowns.map((item: any) => <p key={item.kind} style={{ fontSize: 13.5 }}>{item.message}</p>)}
            </div>
          </details>}
        </div>

        {/* 最近几顿：3 列紧凑餐食卡片网格 */}
        {timelineList.length > 0 && <div className="panel">
          <div className="between" style={{ marginBottom: 6 }}>
            <h2>最近几顿</h2>
            <button type="button" className="secondary" style={{ minHeight: 36, padding: '0 13px', fontSize: 13.5 }} onClick={() => setView('journal')}>
              <NotebookPen size={15}/>补记一餐
            </button>
          </div>
          <div className="meal-card-grid">
            {timelineList.map((item: any) => {
              const dayStat = byDate.get(item.date)
              const isExcess = item.status === 'unplanned' && Boolean(dayStat && dayStat.plan > 0 && (dayStat.inPlanRec + dayStat.extraRec) > dayStat.plan)
              const accent = item.status === 'matched'
                ? MEAL_COLORS.plan3.border
                : isExcess
                  ? MEAL_COLORS.excess.border
                  : item.status === 'unplanned'
                    ? MEAL_COLORS.unplanned.border
                    : MEAL_COLORS.plan1.border
              const whenLabel = item.date === todayStr ? '今天' : item.date === yesterdayStr ? '昨天' : item.date.slice(5)
              const title = item.recorded?.length
                ? item.recorded.map((r: any) => r.name).join('、')
                : `计划：${(item.planned ?? []).map((p: any) => p.name).join('、')}`
              const desc = item.status === 'matched'
                ? `和计划一致 · ${item.recorded.map((r: any) => r.quantity == null ? '份量未知' : `${r.quantity}${r.unit || ''}`).join('、')}`
                : item.status === 'planned'
                  ? '还没记录实际吃了什么'
                  : item.status === 'same_slot'
                    ? `原计划：${(item.planned ?? []).map((p: any) => p.name).join('、')} · 待核对`
                    : `${isExcess ? '超出当日计划' : '非计划'} · ${item.recorded.map((r: any) => r.quantity == null ? '份量未知' : `${r.quantity}${r.unit || ''}`).join('、')}`
              return <article className="meal-card" style={{ '--card-accent': accent } as React.CSSProperties} key={`${item.date}-${item.slot}`}>
                <div className="meal-card-head">
                  <strong>{whenLabel} · {slotLabel(item.slot)}</strong>
                  <span className={`tag ${item.status === 'matched' ? 'ok' : isExcess ? 'excess' : item.status === 'unplanned' ? 'unplanned' : 'plan'}`}>
                    {item.status === 'matched' ? '已对上' : isExcess ? '超出计划' : item.status === 'unplanned' ? '非计划' : item.status === 'planned' ? '未记录' : '待核对'}
                  </span>
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
                {item.status === 'planned' && <div className="meal-card-actions">
                  <button type="button" className="secondary" onClick={() => recordPlanned(item.planned[0], item)}>按计划记下</button>
                </div>}
              </article>
            })}
          </div>
        </div>}
      </>}
    </>}
  </section></div>
}
