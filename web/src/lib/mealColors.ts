export type MealColorKey = 'plan1' | 'plan2' | 'plan3' | 'unplanned' | 'excess'

export type MealColorSpec = {
  border: string
  fill: string
  soft: string
  text: string
  tagClass: MealColorKey
}

/**
 * 全站统一的高区分度五色语义色板（色相大跨度错开，方便快速识别）：
 * - 1 餐：暖琥珀橙（~38°）
 * - 2 餐：晴空钴蓝（~199°）
 * - 3 餐：翡翠翠绿（~145°）
 * - 非计划：鲜明紫罗兰（~263°）
 * - 超出：珊瑚玫红（~348°）
 */
export const MEAL_COLORS: Record<MealColorKey, MealColorSpec> = {
  plan1: {
    border: '#D97706',
    fill: '#FCD36A',
    soft: '#FEF3C7',
    text: '#B45309',
    tagClass: 'plan1',
  },
  plan2: {
    border: '#0284C7',
    fill: '#7DD3FC',
    soft: '#E0F2FE',
    text: '#0369A1',
    tagClass: 'plan2',
  },
  plan3: {
    border: '#15803D',
    fill: '#6EE7A0',
    soft: '#DCFCE7',
    text: '#15803D',
    tagClass: 'plan3',
  },
  unplanned: {
    border: '#7C3AED',
    fill: '#C4B5FD',
    soft: '#F3E8FF',
    text: '#6D28D9',
    tagClass: 'unplanned',
  },
  excess: {
    border: '#E11D48',
    fill: '#FDA4AF',
    soft: '#FFE4E6',
    text: '#BE123C',
    tagClass: 'excess',
  },
}

export function planTierColor(planCount: number): MealColorSpec | null {
  if (planCount >= 3) return MEAL_COLORS.plan3
  if (planCount === 2) return MEAL_COLORS.plan2
  if (planCount === 1) return MEAL_COLORS.plan1
  return null
}

export function dayCellColor(planCount: number, hasRecorded: boolean): { border: string; fill: string; soft: string; text: string } {
  const tier = planTierColor(planCount)
  if (tier) return tier
  if (hasRecorded) return MEAL_COLORS.unplanned
  return { border: '#E4EBE4', fill: 'transparent', soft: '#FAFBF9', text: '#8C9D94' }
}

/**
 * 统一拆分当日实际用餐的三个互斥部分（三者之和严格等于 totalActual）：
 * - inPlanUnits：按计划完成的餐数（不超过 plan）
 * - excessUnits：有计划时，实际总餐数超出计划餐数的多余部分（珊瑚玫红）
 * - unplannedUnits：未在计划内但未超出计划总额度（含当日无计划）的非计划餐数（鲜明紫罗兰）
 */
export function splitDayMeals(plan: number, inPlanRec: number, totalActual: number) {
  const hasPlan = plan > 0
  const inPlanUnits = hasPlan ? Math.min(inPlanRec, plan) : 0
  const excessUnits = hasPlan ? Math.max(0, totalActual - plan) : 0
  const unplannedUnits = Math.max(0, totalActual - inPlanUnits - excessUnits)
  return { inPlanUnits, unplannedUnits, excessUnits }
}
