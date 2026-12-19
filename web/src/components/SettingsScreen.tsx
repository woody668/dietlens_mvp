import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Bell, Download, History, Leaf, Shield, Trash2 } from 'lucide-react'
import { api, type Profile, type Task } from '../lib/api'
import { clearSessionDrafts } from '../lib/useSessionDraft'
import { labelOf, type PreferenceEditor } from '../lib/preferences'
import { StatusPill } from './StatusPill'

type Props = {
  userId: string
  onSignOut?: () => Promise<void>
  profile: Profile | null
  onEditProfile: (section: PreferenceEditor) => void
  onProfileSaved?: (value: Profile, message: string) => void
  onDataDeleted: () => void
  onResume: (task: Task) => void | Promise<void>
}

const errText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback

function updatedAt(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
}

function taskSummary(task: Task) {
  if (task.meal_choice) return task.meal_choice.name
  if (task.linked_objects?.chosen_food) return String(task.linked_objects.chosen_food)
  const selected = task.candidates?.find(candidate => candidate.action_id === task.selected_action_id)
  if (selected) return selected.behavior.replace(/^选择/, '')
  const linked = (task as any).linked_objects?.meal_record
  if (linked) return `${String(linked.name)} · ${linked.quantity == null ? '份量未知' : `${linked.quantity}${linked.unit}`}`
  if (String(task.task_type) === 'plan' && (task as any).linked_objects?.plan_id) return '已保存的餐食安排'
  if (String(task.task_type) === 'reflect') return '阶段回顾与下一步调整'
  return Array.isArray(task.context?.options) ? task.context.options.map(String).join('、') : '尚未填写餐食'
}

function taskKindMeta(task: Task): { label: string; cls: string } {
  const map: Record<string, { label: string; cls: string }> = {
    quick_log: { label: '快速记录', cls: 'plan' },
    plan: { label: '计划', cls: 'ok' },
    explore: { label: '查资料', cls: 'gray' },
    reflect: { label: '回顾', cls: 'plum' },
    micro_action: { label: '选餐', cls: 'ok' },
    meal_choice: { label: '选餐', cls: 'plan' },
  }
  return map[String(task.task_type)] ?? { label: '事项', cls: 'gray' }
}

export function SettingsScreen({ userId, profile, onSignOut, onEditProfile, onProfileSaved, onDataDeleted, onResume }: Props) {
  const [recent, setRecent] = useState<Task[]>([])
  const [recentLoading, setRecentLoading] = useState(true)
  const [recentError, setRecentError] = useState('')
  const [recentAttempt, setRecentAttempt] = useState(0)
  const [resumeError, setResumeError] = useState('')
  const [taskId, setTaskId] = useState('')
  const [task, setTask] = useState<Task | null>(null)
  const [lookupError, setLookupError] = useState('')
  const [busy, setBusy] = useState('')
  const [dataError, setDataError] = useState('')
  const [notice, setNotice] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const deleteCancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!deleteOpen) return
    const previous = document.activeElement as HTMLElement | null
    deleteCancelRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) { event.preventDefault(); setDeleteOpen(false); return }
      if (event.key !== 'Tab') return
      const dialog = document.querySelector<HTMLElement>('.confirm-modal')
      if (!dialog) return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled]),[href],input:not([disabled])'))
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown); if (previous?.isConnected) previous.focus() }
  }, [deleteOpen, busy])

  useEffect(() => {
    let active = true; setRecentLoading(true); setRecentError('')
    api.recentTasks(userId).then(result => { if (active) setRecent(result) })
      .catch(e => { if (active) setRecentError(errText(e, '最近的餐次暂时无法读取')) })
      .finally(() => { if (active) setRecentLoading(false) })
    return () => { active = false }
  }, [userId, recentAttempt])

  async function toggleConsent(key: 'history' | 'reminders' | 'review_history', label: string) {
    if (busy) return
    const currentConsents = {
      history: profile?.consents?.history ?? true,
      reminders: profile?.consents?.reminders ?? false,
      review_history: profile?.consents?.review_history ?? false,
    }
    const nextVal = !currentConsents[key]
    setBusy(`consent:${key}`); setDataError(''); setNotice('')
    try {
      const expected = profile?.version ?? 0
      const draft = await api.profilePreview({
        user_id: userId, changes: {}, expected_version: expected,
        consents: { ...currentConsents, [key]: nextVal },
      })
      const saved = await api.profileConfirm({
        user_id: userId, task_id: draft.task_id,
        operation_key: `settings-consent-${draft.task_id}`, expected_version: expected,
      })
      onProfileSaved?.(saved, `${label}已${nextVal ? '开启' : '关闭'}`)
    } catch (e) { setDataError(errText(e, '设置暂时无法保存，请重试')) }
    finally { setBusy('') }
  }

  async function resume(selected: Task) {
    if (busy) return
    setBusy(`resume:${selected.task_id}`); setResumeError('')
    try { onResume(await api.task(selected.task_id)) } catch (e) { setResumeError(errText(e, '暂时无法恢复，请重试')) } finally { setBusy('') }
  }

  async function lookup() {
    if (busy || !taskId.trim()) return
    setBusy('lookup'); setLookupError(''); setTask(null)
    try { setTask(await api.task(taskId.trim())) } catch (e) { setLookupError(errText(e, '找不到这餐记录，或它不属于当前账号')) } finally { setBusy('') }
  }

  async function exportData() {
    if (busy) return
    setBusy('export'); setDataError(''); setNotice('')
    try {
      const payload = await api.exportData(userId)
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `dietlens-${userId}-export.json`; anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setNotice('已经把你的数据导出到本地文件。')
    } catch (e) { setDataError(errText(e, '导出暂时不可用')) } finally { setBusy('') }
  }

  async function deleteData() {
    if (busy) return
    setBusy('delete'); setDataError(''); setNotice('')
    try { await api.deleteData(userId); clearSessionDrafts(userId); setDeleteOpen(false); onDataDeleted() } catch (e) { setDataError(errText(e, '删除暂时不可用')) } finally { setBusy('') }
  }

  async function signOut() {
    if (busy) return
    setBusy('signout'); setDataError('')
    try { await onSignOut?.() } catch { setDataError('退出未完成，请重试。') } finally { setBusy('') }
  }

  const allergiesConfirmed = Boolean(profile?.confirmed_fields?.includes('allergies'))
  const flavorLabels = (profile?.flavor_preferences ?? []).map(labelOf)
  const cuisineLabels = (profile?.cuisine_preferences ?? []).map(labelOf)
  const habitLabels = (profile?.dining_habits ?? []).map(labelOf)
  const consentHistory = profile?.consents?.history ?? true
  const consentReminders = profile?.consents?.reminders ?? false
  const consentReview = profile?.consents?.review_history ?? false

  return <div className="workspace"><section className="workspace-main">
    <div className="ws-topbar">
      <div><p className="ws-sub">饮食偏好、站内提醒与本地数据管理</p><h1>设置</h1></div>
      <div className="ws-topbar-actions">
        <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => void exportData()}><Download size={16}/>导出我的数据</button>
        <button type="button" className="danger-action" disabled={Boolean(busy)} onClick={() => setDeleteOpen(true)}><Trash2 size={16}/>清空全部数据</button>
        {onSignOut && <button type="button" className="secondary" disabled={Boolean(busy)} onClick={() => void signOut()}>退出登录</button>}
      </div>
    </div>

    {notice && <p className="notice" role="status">{notice}</p>}
    {dataError && <p className="error" role="alert">{dataError}</p>}

    {/* 第一层：2 列偏好胶囊卡 */}
    <div className="profile-grid">
      <div className="panel" style={{ borderColor: '#F3C6BE', padding: '20px 22px' }}>
        <div className="between">
          <h2><Shield size={19} style={{ color: 'var(--tomato)' }}/>过敏和忌口</h2>
          <button type="button" className="plain-btn" onClick={() => onEditProfile('restrictions')}>修改 →</button>
        </div>
        <div className="pref-chips">
          {!allergiesConfirmed && <span className="chip warn">尚未确认过敏史（推荐前需填写）</span>}
          {(profile?.allergies ?? []).map(item => <span className="chip warn" key={`a-${item}`}>{item}</span>)}
          {(profile?.hard_avoids ?? []).map(item => <span className="chip yolk" key={`h-${item}`}>不吃{item}</span>)}
          {(profile?.dislikes ?? []).map(item => <span className="chip line" key={`d-${item}`}>少吃{item}</span>)}
          {allergiesConfirmed && !profile?.allergies?.length && !profile?.hard_avoids?.length && !profile?.dislikes?.length && (
            <span className="chip">已确认：无过敏与硬忌口</span>
          )}
        </div>
      </div>

      <div className="panel" style={{ padding: '20px 22px' }}>
        <div className="between">
          <h2><Leaf size={19}/>口味和习惯</h2>
          <div className="row" style={{ gap: 4 }}>
            <button type="button" className="plain-btn" onClick={() => onEditProfile('tastes')}>改口味</button>
            <button type="button" className="plain-btn" onClick={() => onEditProfile('habits')}>改习惯</button>
          </div>
        </div>
        <div className="pref-chips">
          {flavorLabels.map(t => <span className="chip" key={`f-${t}`}>{t}</span>)}
          {cuisineLabels.map(t => <span className="chip" key={`c-${t}`}>{t}</span>)}
          {habitLabels.map(t => <span className="chip line" key={`hb-${t}`}>{t}</span>)}
          {profile?.goal && <span className="chip plum">{profile.goal}</span>}
          {!flavorLabels.length && !cuisineLabels.length && !habitLabels.length && !profile?.goal && (
            <button type="button" className="secondary" style={{ minHeight: 34, fontSize: 13.5 }} onClick={() => onEditProfile('welcome')}>补充口味与习惯</button>
          )}
        </div>
      </div>
    </div>

    {/* 第二层：3 列横向开关卡片 */}
    <div className="section-head">
      <h2><Bell size={18}/>记忆和提醒</h2>
      <button type="button" className="plain-btn" onClick={() => onEditProfile('behavior')}>吃饭节奏与建议风格 →</button>
    </div>
    <div className="consent-grid">
      <div className="consent-card">
        <div><strong>选餐参考历史反馈</strong><span>结合近期排队或口味反馈调整排序</span></div>
        <button type="button" className={`switch ${consentHistory ? '' : 'off'}`} aria-pressed={consentHistory} aria-label="选餐参考历史反馈"
          disabled={Boolean(busy)} onClick={() => void toggleConsent('history', '参考历史反馈')} />
      </div>
      <div className="consent-card">
        <div><strong>首页临期与小改变提醒</strong><span>每天最多提醒 1 次，连续 2 次忽略就会先安静一阵</span></div>
        <button type="button" className={`switch ${consentReminders ? '' : 'off'}`} aria-pressed={consentReminders} aria-label="首页临期与小目标提醒"
          disabled={Boolean(busy)} onClick={() => void toggleConsent('reminders', '站内提醒')} />
      </div>
      <div className="consent-card">
        <div><strong>汇总生成饮食回顾</strong><span>关闭后原记录仍保留，仅暂停统计</span></div>
        <button type="button" className={`switch ${consentReview ? '' : 'off'}`} aria-pressed={consentReview} aria-label="汇总生成饮食回顾"
          disabled={Boolean(busy)} onClick={() => void toggleConsent('review_history', '饮食回顾')} />
      </div>
    </div>

    {/* 第三层：3 列最近餐次与任务恢复卡片网格 */}
    <div className="section-head">
      <h2><History size={18}/>最近餐次与任务恢复</h2>
      {recentError && <button type="button" className="plain-btn" onClick={() => setRecentAttempt(v => v + 1)}>重新读取</button>}
    </div>
    {recentLoading ? <p className="busy-note" role="status">正在读取最近餐次…</p>
      : recentError ? <p className="error" role="alert">{recentError}</p>
      : recent.length ? <div className="task-card-grid">
        {recent.slice(0, 6).map(item => {
          const kind = taskKindMeta(item)
          const mealName = String(item.context?.meal || item.linked_objects?.meal || (item.task_type === 'meal_choice' ? '餐次' : ''))
          return <button key={item.task_id} type="button" className="task-card" disabled={Boolean(busy)} onClick={() => void resume(item)}>
            <div className="task-card-head">
              <span className={`tag ${kind.cls}`}>{kind.label}</span>
              {item.meal_choice ? <span className="tag plan">可补记</span> : <StatusPill state={item.state} />}
            </div>
            <div className="task-card-title">{mealName ? `${mealName} · ` : ''}{taskSummary(item)}</div>
            <div className="task-card-foot">
              <time dateTime={item.updated_at}>{updatedAt(item.updated_at) || '可恢复'}</time>
              <ArrowUpRight size={15} />
            </div>
          </button>
        })}
      </div> : <div className="panel" style={{ padding: '20px 22px' }}><p className="sub">还没有可恢复的餐次记录。</p></div>}
    {resumeError && <p className="error" role="alert">{resumeError}</p>}

    <details style={{ marginTop: 14 }}>
      <summary>按任务编号查找记录</summary>
      <div className="row" style={{ marginTop: 8 }}>
        <input style={{ maxWidth: 320 }} value={taskId} onChange={e => setTaskId(e.target.value)} placeholder="输入任务编号" />
        <button type="button" className="secondary" disabled={Boolean(busy) || !taskId.trim()} onClick={() => void lookup()}>查找</button>
      </div>
      {lookupError && <p className="error" role="alert">{lookupError}</p>}
      {task && <div className="button-row"><button type="button" className="primary-action" onClick={() => void resume(task)}>恢复 {taskSummary(task)}</button></div>}
    </details>

    {deleteOpen && <div className="confirm-modal-layer" role="dialog" aria-modal="true" aria-labelledby="del-title">
      <div className="confirm-modal">
        <h2 id="del-title">确认清空全部数据？</h2>
        <p className="sub" style={{ marginTop: 8 }}>将级联删除你的饮食档案、计划、采购清单、食材库存、用餐记录、微行动反馈与操作回执，且无法撤销。</p>
        <div className="button-row" style={{ marginTop: 22 }}>
          <button ref={deleteCancelRef} type="button" className="secondary" disabled={Boolean(busy)} onClick={() => setDeleteOpen(false)}>取消</button>
          <button type="button" className="danger-action" disabled={Boolean(busy)} onClick={() => void deleteData()}>{busy === 'delete' ? '正在清空…' : '确认彻底清空'}</button>
        </div>
      </div>
    </div>}
  </section></div>
}
