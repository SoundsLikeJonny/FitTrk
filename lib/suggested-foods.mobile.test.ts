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

// The two mobile modules load on demand so the source assertions below still run while
// mobile/src/utils/suggested.ts is absent. A static import stops this file from loading at all.
const loadMobileSuggested = () => import('../mobile/src/utils/suggested')
const loadMobileFormat = () => import('../mobile/src/utils/format')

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
  it('exports the same limit default as the web module', async () => {
    const mobile = await loadMobileSuggested()
    expect(mobile.SUGGESTED_LIMIT_DEFAULT).toBe(SUGGESTED_LIMIT_DEFAULT)
    expect(mobile.SUGGESTED_LIMIT_DEFAULT).toBe(6)
  })

  it('exports the same days default as the web module', async () => {
    const mobile = await loadMobileSuggested()
    expect(mobile.SUGGESTED_DAYS_DEFAULT).toBe(SUGGESTED_DAYS_DEFAULT)
    expect(mobile.SUGGESTED_DAYS_DEFAULT).toBe(14)
  })
})

describe('clampLimit parity', () => {
  it.each(CLAMP_VALUES)('agrees with the web clampLimit for %p', async (value) => {
    const mobile = await loadMobileSuggested()
    expect(mobile.clampLimit(value)).toBe(webClampLimit(value))
  })

  it('clamps to the same 1..20 range', async () => {
    const mobile = await loadMobileSuggested()
    expect(mobile.clampLimit('0')).toBe(1)
    expect(mobile.clampLimit('999')).toBe(20)
    expect(mobile.clampLimit('abc')).toBe(6)
  })
})

describe('clampDays parity', () => {
  it.each(CLAMP_VALUES)('agrees with the web clampDays for %p', async (value) => {
    const mobile = await loadMobileSuggested()
    expect(mobile.clampDays(value)).toBe(webClampDays(value))
  })

  it('clamps to the same 1..365 range', async () => {
    const mobile = await loadMobileSuggested()
    expect(mobile.clampDays('0')).toBe(1)
    expect(mobile.clampDays('999')).toBe(365)
    expect(mobile.clampDays('abc')).toBe(14)
  })
})

describe('todayStr parity', () => {
  it.each([
    new Date('2026-12-30T12:00:00.000Z'),
    new Date('2026-01-01T00:00:00.000Z'),
    new Date('2026-03-05T23:59:59.999Z'),
  ])('returns the same string as localDateStr for %s', async (date) => {
    const format = await loadMobileFormat()
    expect(format.todayStr(date)).toBe(localDateStr(date))
  })

  it('returns a YYYY-MM-DD string', async () => {
    const format = await loadMobileFormat()
    expect(format.todayStr(new Date('2026-12-30T12:00:00.000Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/)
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

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/

/**
 * The lines a screen adds for the suggested strip: every line that names "suggested".
 * A whole-file hex check failed on the baseline `#fff` literals at index.tsx:282,381,398 and
 * foods.tsx:215,329,370,467,478, so it could never go green.
 */
function suggestedLines(source: string): string[] {
  return source.split('\n').filter(line => /suggested/i.test(line))
}

describe('suggestedLines guard', () => {
  it('catches a hex literal on a suggested line and ignores a baseline line', () => {
    const source = [
      '<Ionicons name="add" color="#fff" />',
      '<View style={styles.suggestedStrip}>',
      '  <Text style={{ color: "#ff0000" }}>Suggested</Text>',
      '</View>',
    ].join('\n')

    const lines = suggestedLines(source)

    expect(lines).toHaveLength(2)
    expect(lines.filter(line => HEX_COLOR.test(line))).toEqual([
      '  <Text style={{ color: "#ff0000" }}>Suggested</Text>',
    ])
  })
})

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

  it('adds no hex color literal to the suggested strip', () => {
    const lines = suggestedLines(todayScreen)

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.filter(line => HEX_COLOR.test(line))).toEqual([])
  })

  it('colors the suggested strip with Colors.dark tokens', () => {
    const lines = suggestedLines(todayScreen)

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.some(line => line.includes('Colors.dark'))).toBe(true)
  })
})

describe('mobile Foods screen source', () => {
  it('reads the suggested foods hook', () => {
    expect(foodsScreen).toContain('useGetSuggestedFoods')
  })

  it('takes today from todayStr', () => {
    expect(foodsScreen).toContain('todayStr')
  })

  it('adds no hex color literal to the suggested strip', () => {
    const lines = suggestedLines(foodsScreen)

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.filter(line => HEX_COLOR.test(line))).toEqual([])
  })

  it('colors the suggested strip with Colors.dark tokens', () => {
    const lines = suggestedLines(foodsScreen)

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.some(line => line.includes('Colors.dark'))).toBe(true)
  })
})
