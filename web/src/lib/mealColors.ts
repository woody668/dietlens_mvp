export type MealStateKey = 'planned' | 'unplanned' | 'excess' | 'pending'

export type MealColorSpec = {
  solid: string
  border: string
  soft: string
  text: string
  tagClass: string
}

/**
 * 全站统一的「餐位胶囊格 + 克制三色体系」：
 * - 数量（1/2/3 餐）由胶囊格数 / 柱高自然表达，不再用不同色相区分餐数
 * - 进度（未记 / 已记）由空心框 vs 实心填充表达
 * - 性质仅保留 3 种低噪语义色：
 *   1. 森林绿 (#1E6B4A)：计划与按计划完成（主色）
 *   2. 烟熏紫 (#7C5CBA)：非计划用餐（冷辅色）
 *   3. 陶土珊瑚 (#D95B43)：超出计划（暖点缀色）
 */
export const MEAL_COLORS: Record<MealStateKey, MealColorSpec> = {
  planned: {
    solid: '#1E6B4A',
    border: '#1E6B4A',
    soft: '#EFF7F1',
    text: '#134A33',
    tagClass: 'ok',
  },
  unplanned: {
    solid: '#7C5CBA',
    border: '#7C5CBA',
    soft: '#F1ECFA',
    text: '#5B3D96',
    tagClass: 'unplanned',
  },
  excess: {
    solid: '#D95B43',
    border: '#D95B43',
    soft: '#FDECE8',
    text: '#B03B24',
    tagClass: 'excess',
  },
  pending: {
    solid: '#4B8F6E',
    border: '#4B8F6E',
    soft: '#EFF7F1',
    text: '#2B5B44',
    tagClass: 'pending-plan',
  },
}

/**
 * 统一拆分当日实际用餐的三个互斥部分（三者之和严格等于 totalActual）：
 * - inPlanUnits：按计划完成的餐数（不超过 plan）
 * - excessUnits：有计划时，实际总餐数超出计划餐数的多余部分（陶土珊瑚）
 * - unplannedUnits：未在计划内但未超出计划总额度（含当日无计划）的非计划餐数（烟熏紫）
 */
export function splitDayMeals(plan: number, inPlanRec: number, totalActual: number) {
  const hasPlan = plan > 0
  const inPlanUnits = hasPlan ? Math.min(inPlanRec, plan) : 0
  const excessUnits = hasPlan ? Math.max(0, totalActual - plan) : 0
  const unplannedUnits = Math.max(0, totalActual - inPlanUnits - excessUnits)
  return { inPlanUnits, unplannedUnits, excessUnits }
}
