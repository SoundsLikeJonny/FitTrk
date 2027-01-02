import { describe, expect, it } from 'vitest'
import {
  SEXES,
  DEFAULT_SEX,
  SEX_FACTORS,
  barTone as webBarTone,
  calcTargets as webCalcTargets,
  calcEntryNutrition,
} from './nutrition'
import type { BarKind, BarTone, BarToneOpts } from './nutrition'
import {
  SEXES as mSEXES,
  DEFAULT_SEX as mDEFAULT_SEX,
  SEX_FACTORS as mSEX_FACTORS,
  isSex as mIsSex,
  barTone as mobileBarTone,
  calcTargets as mobileCalcTargets,
  FALLBACK_TARGETS,
  calcEntryMacros,
  calcDayTotals,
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
  it('returns the seven web keys in order, unrounded', () => {
    expect(Object.keys(mobileCalcTargets(fixture))).toEqual([
      'maintenance',
      'calorieMax',
      'proteinTarget',
      'proteinMin',
      'fatMin',
      'carbTarget',
      'cutDeficit',
    ])
    expect(mobileCalcTargets(fixture).carbTarget).toBe(156.125)
    expect(mobileCalcTargets(fixture).cutDeficit).toBe(250)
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
      'cutDeficit',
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
    expect(FALLBACK_TARGETS.cutDeficit).toBe(250)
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

// Every boundary value and one value on each side of it, for the four threshold rules.
const BOUNDARY_TABLE: {
  kind: BarKind
  value: number
  target: number
  opts?: BarToneOpts
  expected: BarTone | null
}[] = [
  // cal: target 1730, cutDeficit 250
  { kind: 'cal', value: 0, target: 1730, opts: { cutDeficit: 250 }, expected: 'success' },
  { kind: 'cal', value: 1729, target: 1730, opts: { cutDeficit: 250 }, expected: 'success' },
  { kind: 'cal', value: 1730, target: 1730, opts: { cutDeficit: 250 }, expected: 'success' },
  { kind: 'cal', value: 1730.01, target: 1730, opts: { cutDeficit: 250 }, expected: 'warning' },
  { kind: 'cal', value: 1980, target: 1730, opts: { cutDeficit: 250 }, expected: 'warning' },
  { kind: 'cal', value: 1980.01, target: 1730, opts: { cutDeficit: 250 }, expected: 'destructive' },
  { kind: 'cal', value: 2500, target: 1730, opts: { cutDeficit: 250 }, expected: 'destructive' },
  { kind: 'cal', value: 1730, target: 1730, expected: 'success' },
  { kind: 'cal', value: 1730.01, target: 1730, expected: 'destructive' },
  // protein: target 165, proteinMin 115.5
  { kind: 'protein', value: 0, target: 165, opts: { proteinMin: 115.5 }, expected: 'destructive' },
  { kind: 'protein', value: 115.49, target: 165, opts: { proteinMin: 115.5 }, expected: 'destructive' },
  { kind: 'protein', value: 115.5, target: 165, opts: { proteinMin: 115.5 }, expected: 'success' },
  { kind: 'protein', value: 165, target: 165, opts: { proteinMin: 115.5 }, expected: 'success' },
  { kind: 'protein', value: 180, target: 165, opts: { proteinMin: 115.5 }, expected: 'success' },
  { kind: 'protein', value: 164.99, target: 165, expected: 'destructive' },
  { kind: 'protein', value: 165, target: 165, expected: 'success' },
  // carbs: target 156.125
  { kind: 'carbs', value: 0, target: 156.125, expected: 'warning' },
  { kind: 'carbs', value: 78.0625, target: 156.125, expected: 'warning' },
  { kind: 'carbs', value: 78.0626, target: 156.125, expected: 'success' },
  { kind: 'carbs', value: 156.125, target: 156.125, expected: 'success' },
  { kind: 'carbs', value: 156.126, target: 156.125, expected: 'destructive' },
  // fat: target 49.5
  { kind: 'fat', value: 0, target: 49.5, expected: 'warning' },
  { kind: 'fat', value: 49.5, target: 49.5, expected: 'warning' },
  { kind: 'fat', value: 49.51, target: 49.5, expected: 'success' },
  { kind: 'fat', value: 79.5, target: 49.5, expected: 'success' },
  { kind: 'fat', value: 79.51, target: 49.5, expected: 'destructive' },
]

const KINDS: BarKind[] = ['cal', 'protein', 'carbs', 'fat']
const NULL_TARGETS = [0, -1, Number.NaN, Number.POSITIVE_INFINITY]

describe('barTone parity', () => {
  it.each(BOUNDARY_TABLE)(
    'both copies agree on $kind at $value against $target',
    ({ kind, value, target, opts, expected }) => {
      expect(mobileBarTone(kind, value, target, opts)).toBe(webBarTone(kind, value, target, opts))
      expect(webBarTone(kind, value, target, opts)).toBe(expected)
    },
  )

  it.each(KINDS.flatMap((kind) => NULL_TARGETS.map((target) => ({ kind, target }))))(
    'both copies return null for $kind with target $target',
    ({ kind, target }) => {
      expect(mobileBarTone(kind, 10, target)).toBe(webBarTone(kind, 10, target))
      expect(webBarTone(kind, 10, target)).toBeNull()
    },
  )

  it('both copies agree on a non-finite value and on the default options', () => {
    const cases: [BarKind, number, number, BarToneOpts | undefined][] = [
      ['cal', Number.NaN, 1730, { cutDeficit: 250 }],
      ['cal', 1730.01, 1730, undefined],
      ['cal', 1730.01, 1730, { cutDeficit: Number.NaN }],
      ['protein', Number.NaN, 165, { proteinMin: 115.5 }],
      ['protein', 164.99, 165, undefined],
      ['protein', 165, 165, { proteinMin: Number.NaN }],
      ['carbs', Number.POSITIVE_INFINITY, 156.125, undefined],
      ['fat', 79.51, 49.5, undefined],
    ]
    for (const [kind, value, target, opts] of cases) {
      expect(mobileBarTone(kind, value, target, opts)).toBe(webBarTone(kind, value, target, opts))
    }
  })

  it('both copies return null for an unknown kind', () => {
    expect(mobileBarTone('fibre' as never, 10, 100)).toBeNull()
    expect(webBarTone('fibre' as never, 10, 100)).toBeNull()
  })
})
