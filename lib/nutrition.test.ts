import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SEX,
  SEXES,
  SEX_FACTORS,
  barTone,
  calcEntryNutrition,
  calcTargets,
  isSex,
} from './nutrition'
import type { BarKind, BarTone, BarToneOpts, SettingsData } from './nutrition'

// Schema defaults from prisma/schema.prisma model UserSettings.
const defaults: SettingsData = {
  weightLb: 165,
  mode: 'cut',
  cutDeficit: 250,
  bulkSurplus: 250,
  calMultiplier: 12,
  proteinMultiplier: 1,
  proteinMinMultiplier: 0.7,
  fatMinMultiplier: 0.3,
}

describe('SEX constants', () => {
  it('exposes the two allowed values and a male default', () => {
    expect(SEXES).toEqual(['male', 'female'])
    expect(DEFAULT_SEX).toBe('male')
    expect(typeof isSex).toBe('function')
  })

  it('scales female calories and protein while leaving male at exactly 1', () => {
    expect(SEX_FACTORS.male).toEqual({ cal: 1, protein: 1 })
    expect(SEX_FACTORS.female).toEqual({ cal: 0.9, protein: 0.85 })
  })

  it('accepts only the exact lowercase strings male and female', () => {
    expect(isSex('male')).toBe(true)
    expect(isSex('female')).toBe(true)
    expect(isSex('Male')).toBe(false)
    expect(isSex('')).toBe(false)
    expect(isSex(null)).toBe(false)
    expect(isSex(undefined)).toBe(false)
    expect(isSex(0)).toBe(false)
    expect(isSex('other')).toBe(false)
  })
})

describe('calcTargets — male unchanged', () => {
  it('returns the pre-change numbers for a settings object with no sex key', () => {
    const t = calcTargets(defaults)

    expect(t.maintenance).toBe(1980)
    expect(t.calorieMax).toBe(1730)
    expect(t.proteinTarget).toBe(165)
    // 165 * 0.7 is 115.49999999999999 in IEEE-754; the spec's table rounds it to 115.5.
    expect(t.proteinMin).toBe(165 * 0.7)
    expect(t.fatMin).toBe(49.5)
    expect(t.carbTarget).toBe(156.125)
  })

  it('returns bit-identical numbers for sex male', () => {
    const legacy = calcTargets(defaults)
    const male = calcTargets({ ...defaults, sex: 'male' })

    expect(male.maintenance).toBe(legacy.maintenance)
    expect(male.calorieMax).toBe(legacy.calorieMax)
    expect(male.proteinTarget).toBe(legacy.proteinTarget)
    expect(male.proteinMin).toBe(legacy.proteinMin)
    expect(male.fatMin).toBe(legacy.fatMin)
    expect(male.carbTarget).toBe(legacy.carbTarget)
  })

  it('keeps the same seven keys in the same order', () => {
    expect(Object.keys(calcTargets(defaults))).toEqual([
      'maintenance',
      'calorieMax',
      'proteinTarget',
      'proteinMin',
      'fatMin',
      'carbTarget',
      'cutDeficit',
    ])
  })

  it('returns the input cutDeficit as the seventh key', () => {
    expect(calcTargets(defaults).cutDeficit).toBe(250)
    expect(calcTargets({ ...defaults, cutDeficit: 400 }).cutDeficit).toBe(400)
  })
})

describe('calcTargets — female', () => {
  it('scales maintenance and protein by the female factors and leaves fatMin alone', () => {
    const t = calcTargets({ ...defaults, sex: 'female' })

    expect(t.maintenance).toBeCloseTo(1782, 6)
    expect(t.calorieMax).toBeCloseTo(1532, 6)
    expect(t.proteinTarget).toBeCloseTo(140.25, 6)
    expect(t.proteinMin).toBeCloseTo(98.175, 6)
    expect(t.fatMin).toBeCloseTo(49.5, 6)
    expect(t.carbTarget).toBeCloseTo(131.375, 6)
  })
})

describe('calcTargets — unknown sex', () => {
  it('falls back to the male factors', () => {
    const male = calcTargets({ ...defaults, sex: 'male' })
    const unknown = calcTargets({ ...defaults, sex: 'other' })

    expect(unknown).toEqual(male)
  })
})

describe('calcTargets — mode branches', () => {
  it('adds the bulk surplus in bulk mode', () => {
    expect(calcTargets({ ...defaults, mode: 'bulk' }).calorieMax).toBe(2230)
  })

  it('leaves maintenance untouched in maintain mode', () => {
    expect(calcTargets({ ...defaults, mode: 'maintain' }).calorieMax).toBe(1980)
  })

  it('scales the bulk surplus path for a female profile', () => {
    expect(calcTargets({ ...defaults, mode: 'bulk', sex: 'female' }).calorieMax).toBeCloseTo(2032, 6)
  })
})

describe('calcEntryNutrition', () => {
  const food = { amountG: 100, cal: 200, fatG: 10, carbG: 20, proteinG: 15, typicalG: 50 }

  it('scales by the entry amount and multiplier', () => {
    const e = calcEntryNutrition({ multiplier: 2, amountG: 150, food })

    expect(e.cal).toBe(600)
    expect(e.fatG).toBe(30)
    expect(e.carbG).toBe(60)
    expect(e.proteinG).toBe(45)
  })

  it('falls back to the typical amount, a base of 1 and a multiplier of 1', () => {
    const e = calcEntryNutrition({
      multiplier: 0,
      amountG: null,
      food: { ...food, amountG: 0 },
    })

    expect(e.cal).toBe(10000)
    expect(e.proteinG).toBe(750)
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

describe('barTone', () => {
  it.each(BOUNDARY_TABLE)(
    '$kind at $value against $target is $expected',
    ({ kind, value, target, opts, expected }) => {
      expect(barTone(kind, value, target, opts)).toBe(expected)
    },
  )

  it.each(KINDS.flatMap((kind) => NULL_TARGETS.map((target) => ({ kind, target }))))(
    '$kind returns null for target $target',
    ({ kind, target }) => {
      expect(barTone(kind, 10, target)).toBeNull()
    },
  )

  it('treats a non-finite value as 0', () => {
    expect(barTone('cal', Number.NaN, 1730, { cutDeficit: 250 })).toBe('success')
    expect(barTone('protein', Number.NaN, 165, { proteinMin: 115.5 })).toBe('destructive')
    expect(barTone('carbs', Number.POSITIVE_INFINITY, 156.125)).toBe('warning')
    expect(barTone('carbs', 200, 156.125)).toBe('destructive')
  })

  it('treats a missing or non-finite cutDeficit as 0', () => {
    expect(barTone('cal', 1730.01, 1730)).toBe('destructive')
    expect(barTone('cal', 1730.01, 1730, { cutDeficit: Number.NaN })).toBe('destructive')
    expect(barTone('cal', 1730.01, 1730, { cutDeficit: Number.POSITIVE_INFINITY })).toBe(
      'destructive',
    )
  })

  it('treats a missing or non-finite proteinMin as the target', () => {
    expect(barTone('protein', 164.99, 165)).toBe('destructive')
    expect(barTone('protein', 165, 165)).toBe('success')
    expect(barTone('protein', 164.99, 165, { proteinMin: Number.NaN })).toBe('destructive')
    expect(barTone('protein', 165, 165, { proteinMin: Number.NaN })).toBe('success')
  })

  it('returns null for an unknown kind', () => {
    expect(barTone('fibre' as never, 10, 100)).toBeNull()
  })
})
