import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  SUGGESTED_DAYS_DEFAULT,
  SUGGESTED_LIMIT_DEFAULT,
  clampDays as webClampDays,
  clampLimit as webClampLimit,
} from './suggested-foods'
import { localDateStr } from './utils'
import {
  SUGGESTED_DAYS_DEFAULT as mSUGGESTED_DAYS_DEFAULT,
  SUGGESTED_LIMIT_DEFAULT as mSUGGESTED_LIMIT_DEFAULT,
  clampDays as mobileClampDays,
  clampLimit as mobileClampLimit,
} from '../mobile/src/utils/suggested'
import { todayStr } from '../mobile/src/utils/format'

// Drift guard: mobile/ cannot import lib/suggested-foods.ts across the package boundary, so the
// two clamps are duplicated in mobile/src/utils/suggested.ts. These tests fail if the copies
// diverge, as lib/nutrition.mobile-parity.test.ts does for the target math.

const CLAMP_VALUES: unknown[] = [
  null,
  undefined,
  '',
  'abc',
  '0',
  '-5',
  '0.4',
  '1',
  '6',
  '7.9',
  '20',
  '21',
  '365',
  '366',
  '1000',
  '10000',
  'Infinity',
  '-Infinity',
  0,
  7,
]

describe('suggested constant parity', () => {
  it('exports the same limit default as the web module', () => {
    expect(mSUGGESTED_LIMIT_DEFAULT).toBe(SUGGESTED_LIMIT_DEFAULT)
    expect(mSUGGESTED_LIMIT_DEFAULT).toBe(6)
  })

  it('exports the same days default as the web module', () => {
    expect(mSUGGESTED_DAYS_DEFAULT).toBe(SUGGESTED_DAYS_DEFAULT)
    expect(mSUGGESTED_DAYS_DEFAULT).toBe(14)
  })
})

describe('clampLimit parity', () => {
  it.each(CLAMP_VALUES)('agrees with the web clampLimit for %p', (value) => {
    expect(mobileClampLimit(value)).toBe(webClampLimit(value))
  })

  it('clamps to the same 1..20 range', () => {
    expect(mobileClampLimit('0')).toBe(1)
    expect(mobileClampLimit('999')).toBe(20)
    expect(mobileClampLimit('abc')).toBe(6)
  })
})

describe('clampDays parity', () => {
  it.each(CLAMP_VALUES)('agrees with the web clampDays for %p', (value) => {
    expect(mobileClampDays(value)).toBe(webClampDays(value))
  })

  it('clamps to the same 1..365 range', () => {
    expect(mobileClampDays('0')).toBe(1)
    expect(mobileClampDays('999')).toBe(365)
    expect(mobileClampDays('abc')).toBe(14)
  })
})

describe('todayStr parity', () => {
  it.each([
    new Date('2026-12-30T12:00:00.000Z'),
    new Date('2026-01-01T00:00:00.000Z'),
    new Date('2026-03-05T23:59:59.999Z'),
  ])('returns the same string as localDateStr for %s', (date) => {
    expect(todayStr(date)).toBe(localDateStr(date))
  })

  it('returns a YYYY-MM-DD string', () => {
    expect(todayStr(new Date('2026-12-30T12:00:00.000Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

const todayScreen = readFileSync(
  path.resolve(process.cwd(), 'mobile/app/tabs/index.tsx'),
  'utf8'
)
const foodsScreen = readFileSync(
  path.resolve(process.cwd(), 'mobile/app/tabs/foods.tsx'),
  'utf8'
)

describe('mobile Today screen source', () => {
  it('reads the suggested foods hook', () => {
    expect(todayScreen).toContain('useGetSuggestedFoods')
  })

  it('renders the strip inside ListHeaderComponent', () => {
    expect(todayScreen).toContain('ListHeaderComponent')
  })

  it('quick-adds with multiplier 1', () => {
    expect(todayScreen).toContain('multiplier: 1')
  })

  it('adds no hex color literal', () => {
    expect(todayScreen).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})

describe('mobile Foods screen source', () => {
  it('reads the suggested foods hook', () => {
    expect(foodsScreen).toContain('useGetSuggestedFoods')
  })

  it('takes today from todayStr', () => {
    expect(foodsScreen).toContain('todayStr')
  })

  it('adds no hex color literal', () => {
    expect(foodsScreen).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })
})
