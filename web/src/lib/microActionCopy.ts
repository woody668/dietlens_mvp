export type BarrierKey = 'busy' | 'budget_tight' | 'social' | 'craving' | 'eat_fast' | 'no_veg'
export type DimensionKey = 'substitution' | 'add_on' | 'sequence' | 'timing'

export const DIMENSION_LABELS: Record<string, string> = {
  substitution: '换一样',
  add_on: '顺手加一点',
  sequence: '换个顺序吃',
  timing: '放慢一点',
  choice: '选餐参考',
}

export const BARRIER_OPTIONS: Array<{ key: BarrierKey; label: string; hint: string }> = [
  { key: 'busy', label: '赶时间 / 忙', hint: '不耽误等餐，几乎零步骤' },
  { key: 'budget_tight', label: '预算有点紧', hint: '只推不用多花钱的小办法' },
  { key: 'social', label: '聚餐不好改菜', hint: '只调自己手边能决定的' },
  { key: 'craving', label: '嘴馋想喝甜的', hint: '换个顺口又轻松的替代' },
  { key: 'eat_fast', label: '老是吃太快', hint: '从刚开吃的前三口放慢' },
  { key: 'no_veg', label: '想多吃点菜', hint: '主菜照常，顺手添份蔬菜' },
]

export const DIMENSION_OPTIONS: Array<{ key: DimensionKey; label: string }> = [
  { key: 'substitution', label: '换一样' },
  { key: 'add_on', label: '顺手加一点' },
  { key: 'sequence', label: '换个顺序吃' },
  { key: 'timing', label: '放慢一点' },
]

export const REASON_LABELS: Record<string, string> = {
  queue: '排队或赶时间',
  social: '临时聚餐',
  transient: '那会儿没胃口',
  salty: '口味太咸',
  dislike: '一直不太喜欢',
  unknown: '说不上来',
}

export function executionBadge(state: string | null | undefined): { label: string; tagClass: string; accent: string } {
  switch (state) {
    case 'complete':
      return { label: '做到了', tagClass: 'ok', accent: '#1E6B4A' }
    case 'partial':
      return { label: '做了一点', tagClass: 'plan', accent: '#D9822B' }
    case 'not_done':
      return { label: '这次没做', tagClass: 'excess', accent: '#D95B43' }
    case 'pending_feedback':
      return { label: '待填结果', tagClass: 'unplanned', accent: '#7C5CBA' }
    default:
      return { label: '没记结果', tagClass: 'gray', accent: '#9AB0A3' }
  }
}

export function dimensionLabel(dim?: string | null): string {
  return DIMENSION_LABELS[dim || ''] ?? '小改变'
}

export function feedbackTakeaway(execution: string, reason?: string | null): string {
  if (execution === 'complete') {
    return '记好了，顺手做到这一小步就很不错！'
  }
  if (execution === 'unknown') {
    return '先记作暂不确定，想起来随时都能回来补填或改一下。'
  }
  if (reason === 'queue') {
    return execution === 'partial'
      ? '赶时间的时候能做到一点已经不错了，下次类似情况优先推不用花时间的小办法。'
      : '明白，排队赶时间不好兼顾很正常，下次赶时间时优先推几乎不费事的小办法。'
  }
  if (reason === 'social') {
    return '明白，临时聚餐不好改主菜很正常，下次聚餐优先推只调自己手边饮品或顺序的办法。'
  }
  if (reason === 'salty' || reason === 'dislike') {
    return '明白，不合口味就别勉强自己，记下来后下次会避开同类建议。'
  }
  if (reason === 'transient') {
    return '明白，当时没胃口就顺着自己来，这次不算失败。'
  }
  return execution === 'partial'
    ? '做到一点也很有价值，不勉强自己才能坚持下去。'
    : '记好了，没做到不算失败，之后随时可以换个更轻松的小办法试试。'
}
