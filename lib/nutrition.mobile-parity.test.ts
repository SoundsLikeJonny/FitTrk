import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SEXES,
  DEFAULT_SEX,
  SEX_FACTORS,
  calcTargets as webCalcTargets,
  calcEntryNutrition,
} from './nutrition'
import {
  SEXES as mSEXES,
  DEFAULT_SEX as mDEFAULT_SEX,
  SEX_FACTORS as mSEX_FACTORS,
  isSex as mIsSex,
  calcTargets as mobileCalcTargets,
  FALLBACK_TARGETS,
  calcEntryMacros,
  calcDayTotals,
  typicalServingCalories,
} from '../mobile/src/utils/macros'

// Drift guard: mobile/ cannot import lib/nutrition.ts across the package boundary, so the target
// math is duplicated in mobile/src/utils/macros.ts. These tests fail if the two copies diverge.

describe('SEX constants parity', () => {
  it('exports the same SEXES tuple as the web module', () => {
    expect(mSEXES).toEqual(SEXES)
    expect(mSEXES).toEqual(['male', 'female'])
  })

  it('exports the same DEFAULT_SEX as the web module', () => {
    expect(mDEFAULT_SEX).toBe(DEFAULT_SEX)
    expect(mDEFAULT_SEX).toBe('male')
  })

  it('exports isSex as a function', () => {
    expect(typeof mIsSex).toBe('function')
  })

  it('exports the same SEX_FACTORS as the web module', () => {
    expect(mSEX_FACTORS).toEqual(SEX_FACTORS)
    expect(mSEX_FACTORS.male).toEqual({ cal: 1, protein: 1 })
    expect(mSEX_FACTORS.female).toEqual({ cal: 0.9, protein: 0.85 })
  })

  it('accepts only the exact strings male and female', () => {
    expect(mIsSex('male')).toBe(true)
    expect(mIsSex('female')).toBe(true)
    expect(mIsSex('Male')).toBe(false)
    expect(mIsSex('')).toBe(false)
    expect(mIsSex(null)).toBe(false)
    expect(mIsSex(undefined)).toBe(false)
    expect(mIsSex(0)).toBe(false)
    expect(mIsSex('other')).toBe(false)
  })
})

const fixture = {
  id: 's1',
  userId: 'u1',
  weightLb: 165,
  mode: 'cut',
  cutDeficit: 250,
  bulkSurplus: 250,
  calMultiplier: 12,
  proteinMultiplier: 1,
  proteinMinMultiplier: 0.7,
  fatMinMultiplier: 0.3,
  weightUnit: 'lb',
  restTimerDefault: 90,
}

describe('calcTargets shape', () => {
  it('returns the six web keys in order, unrounded', () => {
    expect(Object.keys(mobileCalcTargets(fixture))).toEqual([
      'maintenance',
      'calorieMax',
      'proteinTarget',
      'proteinMin',
      'fatMin',
      'carbTarget',
    ])
    expect(mobileCalcTargets(fixture).carbTarget).toBe(156.125)
  })
})

describe('calcTargets parity — male', () => {
  it('matches the web result bit for bit with sex: male', () => {
    const web = webCalcTargets({ ...fixture, sex: 'male' })
    const mobile = mobileCalcTargets({ ...fixture, sex: 'male' })
    expect(mobile.maintenance).toBe(web.maintenance)
    expect(mobile.calorieMax).toBe(web.calorieMax)
    expect(mobile.proteinTarget).toBe(web.proteinTarget)
    expect(mobile.proteinMin).toBe(web.proteinMin)
    expect(mobile.fatMin).toBe(web.fatMin)
    expect(mobile.carbTarget).toBe(web.carbTarget)
    expect(mobile.calorieMax).toBe(1730)
    expect(mobile.proteinTarget).toBe(165)
    expect(mobile.carbTarget).toBe(156.125)
  })
})

describe('calcTargets parity — female', () => {
  it('matches the web result bit for bit with sex: female', () => {
    const web = webCalcTargets({ ...fixture, sex: 'female' })
    const mobile = mobileCalcTargets({ ...fixture, sex: 'female' })
    // toBe, not toBeCloseTo: every value but proteinMin is exactly representable.
    expect(mobile.maintenance).toBe(web.maintenance)
    expect(mobile.calorieMax).toBe(web.calorieMax)
    expect(mobile.proteinTarget).toBe(web.proteinTarget)
    expect(mobile.proteinMin).toBeCloseTo(web.proteinMin, 10)
    expect(mobile.fatMin).toBe(web.fatMin)
    expect(mobile.carbTarget).toBe(web.carbTarget)
    expect(mobile.maintenance).toBe(1782)
    expect(mobile.calorieMax).toBe(1532)
    expect(mobile.proteinTarget).toBe(140.25)
    expect(mobile.proteinMin).toBeCloseTo(98.175, 10)
    expect(mobile.fatMin).toBe(49.5)
    expect(mobile.carbTarget).toBe(131.375)
  })

  it('yields the female numbers for the exact row useGetSettings returns', () => {
    const settingsRow = {
      id: 's1',
      userId: 'u1',
      weightLb: 165,
      mode: 'cut',
      cutDeficit: 250,
      bulkSurplus: 300,
      calMultiplier: 12,
      proteinMultiplier: 1,
      proteinMinMultiplier: 0.7,
      fatMinMultiplier: 0.3,
      weightUnit: 'lb',
      restTimerDefault: 90,
      sex: 'female' as const,
    }
    const targets = mobileCalcTargets(settingsRow)
    expect(targets.calorieMax).toBe(1532)
    expect(targets.proteinTarget).toBe(140.25)
    expect(targets.carbTarget).toBe(131.375)
    expect(targets.fatMin).toBe(49.5)
  })
})

describe('calcTargets parity — unknown sex', () => {
  it('falls back to the male result for an unrecognised sex string', () => {
    const unknown = mobileCalcTargets({ ...fixture, sex: 'other' })
    expect(unknown).toEqual(mobileCalcTargets({ ...fixture, sex: 'male' }))
    expect(Object.keys(unknown)).toEqual([
      'maintenance',
      'calorieMax',
      'proteinTarget',
      'proteinMin',
      'fatMin',
      'carbTarget',
    ])
    expect(unknown.calorieMax).toBe(1730)
  })
})

describe('calcTargets parity — absent settings', () => {
  it('returns FALLBACK_TARGETS for undefined and null', () => {
    expect(mobileCalcTargets(undefined)).toEqual(FALLBACK_TARGETS)
    expect(mobileCalcTargets(null)).toEqual(FALLBACK_TARGETS)
    expect(FALLBACK_TARGETS.calorieMax).toBe(2000)
    expect(FALLBACK_TARGETS.proteinTarget).toBe(150)
    expect(FALLBACK_TARGETS.carbTarget).toBe(250)
    expect(FALLBACK_TARGETS.fatMin).toBe(65)
  })

  it('treats a settings row with no sex key as male', () => {
    expect(mobileCalcTargets(fixture)).toEqual(mobileCalcTargets({ ...fixture, sex: 'male' }))
  })

  it('returns a fresh fallback object on every call', () => {
    // A caller that mutates a target must not poison every later fallback render.
    const first = mobileCalcTargets(undefined)
    const second = mobileCalcTargets(null)
    expect(first).not.toBe(second)
    expect(first).toEqual(second)
    expect(first).toEqual(FALLBACK_TARGETS)
    expect(first).not.toBe(FALLBACK_TARGETS)
  })
})

describe('calcTargets — sex is the only input that moves', () => {
  it('changes maintenance, proteinTarget and proteinMin but not fatMin', () => {
    const male = mobileCalcTargets({ ...fixture, sex: 'male' })
    const female = mobileCalcTargets({ ...fixture, sex: 'female' })
    expect(female.fatMin).toBe(49.5)
    expect(male.fatMin).toBe(49.5)
    expect(female.maintenance).not.toBe(male.maintenance)
    expect(female.proteinTarget).not.toBe(male.proteinTarget)
    expect(female.proteinMin).not.toBe(male.proteinMin)
    expect(female.carbTarget).not.toBe(male.carbTarget)
  })
})

const WEIGHT_MULTIPLIER_MATRIX = [
  { weightLb: 165, calMultiplier: 12, proteinMultiplier: 1, proteinMinMultiplier: 0.7, fatMinMultiplier: 0.3, cutDeficit: 250, bulkSurplus: 250 },
  { weightLb: 120, calMultiplier: 15, proteinMultiplier: 1.2, proteinMinMultiplier: 0.9, fatMinMultiplier: 0.35, cutDeficit: 250, bulkSurplus: 250 },
  { weightLb: 240, calMultiplier: 10, proteinMultiplier: 0.8, proteinMinMultiplier: 0.6, fatMinMultiplier: 0.25, cutDeficit: 250, bulkSurplus: 250 },
]

const SEX_MATRIX: (string | undefined)[] = [undefined, 'male', 'female', 'other']
const MODE_MATRIX = ['cut', 'bulk', 'maintain']

describe('drift guard — matrix', () => {
  it.each(
    SEX_MATRIX.flatMap((sex) =>
      MODE_MATRIX.flatMap((mode) =>
        WEIGHT_MULTIPLIER_MATRIX.map((numbers) => ({ sex, mode, ...numbers })),
      ),
    ),
  )('mobile equals web for sex=$sex mode=$mode weight=$weightLb', (s) => {
    expect(mobileCalcTargets(s)).toEqual(webCalcTargets(s))
  })
})

const ENTRY_FIXTURES = [
  {
    id: 'e1',
    dailyLogId: 'd1',
    foodId: 'f1',
    multiplier: 1.5,
    amountG: null,
    order: 0,
    food: {
      id: 'f1',
      name: 'Chicken',
      amountG: 100,
      cal: 165,
      fatG: 3.6,
      carbG: 0,
      proteinG: 31,
      typicalG: 120,
      isCustom: false,
    },
  },
  {
    id: 'e2',
    dailyLogId: 'd1',
    foodId: 'f2',
    multiplier: 2,
    amountG: 50,
    order: 1,
    food: {
      id: 'f2',
      name: 'Rice',
      amountG: 100,
      cal: 130,
      fatG: 0.3,
      carbG: 28,
      proteinG: 2.7,
      typicalG: 150,
      isCustom: false,
    },
  },
]

// The web result rounded per key. calcEntryMacros returns integers, so the parity check is
// against the rounded web value, not the raw float.
function roundedWebEntry(entry: (typeof ENTRY_FIXTURES)[number]) {
  const web = calcEntryNutrition(entry)
  return {
    cal: Math.round(web.cal),
    protein: Math.round(web.proteinG),
    carbs: Math.round(web.carbG),
    fat: Math.round(web.fatG),
  }
}

describe('entry and day totals unchanged', () => {
  it('matches the web calcEntryNutrition result rounded per key', () => {
    expect(calcEntryMacros(ENTRY_FIXTURES[0])).toEqual(roundedWebEntry(ENTRY_FIXTURES[0]))
    expect(calcEntryMacros(ENTRY_FIXTURES[1])).toEqual(roundedWebEntry(ENTRY_FIXTURES[1]))
  })

  it('keeps calcEntryMacros returning { cal, protein, carbs, fat }', () => {
    expect(calcEntryMacros(ENTRY_FIXTURES[0])).toEqual({
      cal: 297,
      protein: 56,
      carbs: 0,
      fat: 6,
    })
    expect(calcEntryMacros(ENTRY_FIXTURES[1])).toEqual({
      cal: 130,
      protein: 3,
      carbs: 28,
      fat: 0,
    })
  })

  it('keeps calcDayTotals summing the same four keys', () => {
    expect(calcDayTotals(ENTRY_FIXTURES)).toEqual({
      cal: 427,
      protein: 59,
      carbs: 28,
      fat: 6,
    })
    expect(calcDayTotals(undefined)).toEqual({ cal: 0, protein: 0, carbs: 0, fat: 0 })
  })

  it('returns zeros for an entry with no food', () => {
    // Defensive branch: a malformed entry whose food did not load.
    expect(calcEntryMacros({ ...ENTRY_FIXTURES[0], food: undefined })).toEqual({
      cal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
    })
  })

  it('falls back to zero macros and a multiplier of one', () => {
    expect(
      // Defensive branch: a partially populated food row.
      calcEntryMacros({
        ...ENTRY_FIXTURES[0],
        multiplier: undefined,
        food: { ...ENTRY_FIXTURES[0].food, cal: undefined },
      }),
    ).toEqual({ cal: 0, protein: 37, carbs: 0, fat: 4 })
  })
})

// The web copy of this formula is inline in the suggested chip at
// app/(app)/today/_components/today-view.tsx. It cannot be imported across the package boundary,
// so the mobile copy lives in mobile/src/utils/macros.ts and these tests pin the two together.
const WEB_TYPICAL_CALORIES = 'Math.round((f.cal / (f.amountG || 1)) * f.typicalG)'

const TYPICAL_FIXTURES = [
  { name: 'Chicken', cal: 165, amountG: 100, typicalG: 150 },
  { name: 'Greek Yogurt', cal: 100, amountG: 170, typicalG: 170 },
  { name: 'Oats', cal: 380, amountG: 40, typicalG: 40 },
  { name: 'Zero typical', cal: 250, amountG: 100, typicalG: 0 },
]

describe('typical serving calories parity', () => {
  it('matches the web formula for every fixture', () => {
    for (const food of TYPICAL_FIXTURES) {
      const web = Math.round((food.cal / (food.amountG || 1)) * food.typicalG)
      expect(typicalServingCalories(food)).toBe(web)
    }
  })

  it('keeps the documented numbers', () => {
    expect(typicalServingCalories(TYPICAL_FIXTURES[0])).toBe(248)
    expect(typicalServingCalories(TYPICAL_FIXTURES[1])).toBe(100)
    expect(typicalServingCalories(TYPICAL_FIXTURES[2])).toBe(380)
    expect(typicalServingCalories(TYPICAL_FIXTURES[3])).toBe(0)
  })

  it('divides by one when the food has no amountG', () => {
    // Same guard as the web copy: a food with no amountG divides by one, not by zero.
    expect(typicalServingCalories({ cal: 380, amountG: 0, typicalG: 40 })).toBe(15200)
  })

  it('keeps the web copy of the formula in today-view.tsx', () => {
    const source = readFileSync(
      path.resolve(process.cwd(), 'app/(app)/today/_components/today-view.tsx'),
      'utf8',
    )
    // Two web call sites carry the formula: the suggested chip and the picker row. A change to
    // either one must reach the mobile helper, so the count is pinned, not a bare presence check.
    const occurrences = source.split(WEB_TYPICAL_CALORIES).length - 1
    expect(occurrences).toBe(2)
  })
})
