// Nutrition calculation logic mirroring the Excel formulas

export interface FoodData {
  amountG: number
  cal: number
  fatG: number
  carbG: number
  proteinG: number
  typicalG: number
}

export interface EntryData {
  multiplier: number
  amountG: number | null
  food: FoodData
}

export function calcEntryNutrition(entry: EntryData) {
  const effectiveAmount = entry.amountG ?? entry.food.typicalG
  const baseAmount = entry.food.amountG || 1
  const mult = entry.multiplier || 1

  return {
    cal: (entry.food.cal / baseAmount) * effectiveAmount * mult,
    fatG: (entry.food.fatG / baseAmount) * effectiveAmount * mult,
    carbG: (entry.food.carbG / baseAmount) * effectiveAmount * mult,
    proteinG: (entry.food.proteinG / baseAmount) * effectiveAmount * mult,
  }
}

export const SEXES = ['male', 'female'] as const
export type Sex = (typeof SEXES)[number]
export const DEFAULT_SEX: Sex = 'male'

export function isSex(value: unknown): value is Sex {
  return typeof value === 'string' && (SEXES as readonly string[]).includes(value)
}

// Per-sex adjustment factors applied inside calcTargets. Starting defaults, not clinical
// claims; the user can override the underlying multipliers in Settings.
export const SEX_FACTORS: Record<Sex, { cal: number; protein: number }> = {
  male: { cal: 1, protein: 1 },
  female: { cal: 0.9, protein: 0.85 },
}

export interface SettingsData {
  weightLb: number
  mode: string
  cutDeficit: number
  bulkSurplus: number
  calMultiplier: number
  proteinMultiplier: number
  proteinMinMultiplier: number
  fatMinMultiplier: number
  sex?: string
}

export function calcTargets(s: SettingsData) {
  const sex: Sex = isSex(s.sex) ? s.sex : DEFAULT_SEX
  const f = SEX_FACTORS[sex]
  const maintenance = s.weightLb * s.calMultiplier * f.cal
  let calorieMax: number

  if (s.mode === 'cut') {
    calorieMax = maintenance - s.cutDeficit
  } else if (s.mode === 'bulk') {
    calorieMax = maintenance + s.bulkSurplus
  } else {
    calorieMax = maintenance
  }

  const proteinTarget = s.weightLb * s.proteinMultiplier * f.protein
  const proteinMin = s.weightLb * s.proteinMinMultiplier * f.protein
  // Deliberately unscaled: fatMinMultiplier is a hormone-health floor, and scaling it down for a
  // female profile would move in the wrong direction.
  const fatMin = s.weightLb * s.fatMinMultiplier
  const carbTarget = (calorieMax - (proteinTarget * 4 + fatMin * 9)) / 4

  return {
    maintenance,
    calorieMax,
    proteinTarget,
    proteinMin,
    fatMin,
    carbTarget,
  }
}
