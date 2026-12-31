import { describe, expect, it } from 'vitest'
import { DEFAULT_SEX, SEXES, SEX_FACTORS, calcEntryNutrition, calcTargets, isSex } from './nutrition'
import type { SettingsData } from './nutrition'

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

  it('keeps the same six keys in the same order', () => {
    expect(Object.keys(calcTargets(defaults))).toEqual([
      'maintenance',
      'calorieMax',
      'proteinTarget',
      'proteinMin',
      'fatMin',
      'carbTarget',
    ])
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
