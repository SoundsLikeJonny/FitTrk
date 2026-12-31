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

/**
 * The style entries a screen adds for the suggested strip. A line filter misses a hex on its own
 * line inside `suggestedChip: {`, so each `suggested*` key inside StyleSheet.create is sliced out
 * by brace depth and checked as a whole block.
 */
function suggestedStyleBlocks(source: string): string[] {
  const create = source.indexOf('StyleSheet.create(')
  if (create === -1) return []
  const bodyStart = source.indexOf('{', create)
  if (bodyStart === -1) return []

  const blocks: string[] = []
  let depth = 0
  let key = ''
  let blockStart = -1

  for (let i = bodyStart; i < source.length; i += 1) {
    const char = source[i]
    if (char === '{') {
      depth += 1
      if (depth === 2) {
        blockStart = i
        const match = source.slice(bodyStart + 1, i).match(/([A-Za-z0-9_$]+)\s*:\s*$/)
        key = match ? match[1] : ''
      }
      continue
    }
    if (char !== '}') continue
    if (depth === 2 && blockStart !== -1) {
      if (/suggested/i.test(key)) blocks.push(source.slice(blockStart, i + 1))
      blockStart = -1
      key = ''
    }
    depth -= 1
    if (depth === 0) break
  }

  return blocks
}

describe('suggestedStyleBlocks guard', () => {
  it('catches a hex literal on its own line inside a suggested style block', () => {
    const source = [
      'const styles = StyleSheet.create({',
      '  suggestedChip: {',
      "    borderColor: '#ff0000',",
      '  },',
      '  fab: { color: "#fff" },',
      '})',
    ].join('\n')

    const blocks = suggestedStyleBlocks(source)

    expect(blocks).toHaveLength(1)
    expect(blocks.filter(block => HEX_COLOR.test(block))).toHaveLength(1)
  })

  it('ignores a baseline style block that carries a hex literal', () => {
    const source = [
      'const styles = StyleSheet.create({',
      '  fab: { color: "#fff" },',
      '  suggestedStrip: { marginBottom: 8 },',
      '})',
    ].join('\n')

    const blocks = suggestedStyleBlocks(source)

    expect(blocks).toHaveLength(1)
    expect(blocks.filter(block => HEX_COLOR.test(block))).toEqual([])
  })
})

/**
 * The JSX attribute value of `prop={` in `source`, sliced out by brace depth. Every brace in the
 * two list props is balanced, including the `${...}` holes in the template literals, so the depth
 * count closes on the right brace.
 */
function jsxPropBlock(source: string, prop: string): string {
  const marker = `${prop}={`
  const start = source.indexOf(marker)
  if (start === -1) return ''
  const open = start + marker.length - 1
  let depth = 0
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    else if (source[i] === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open, i + 1)
    }
  }
  return ''
}

/**
 * The `<FlatList ... />` element, from its opening tag to the `/>` that follows the last prop.
 * The close is found after ListFooterComponent, because the `</>` that closes the footer fragment
 * carries its own `/>` and would end the slice before the real close.
 */
function flatListBlock(source: string): string {
  const start = source.indexOf('<FlatList')
  if (start === -1) return ''
  const empty = jsxPropBlock(source, 'ListEmptyComponent')
  const emptyEnd = empty ? source.indexOf(empty) + empty.length : start
  const footer = jsxPropBlock(source, 'ListFooterComponent')
  const footerEnd = footer ? source.indexOf(footer) + footer.length : emptyEnd
  const close = source.indexOf('/>', footerEnd)
  if (close === -1) return ''
  return source.slice(start, close + 2)
}

describe('jsxPropBlock guard', () => {
  it('slices one prop and stops at its own closing brace', () => {
    const source = [
      '<FlatList',
      '  ListHeaderComponent={',
      '    <View style={{ width: `${pct}%` }} />',
      '  }',
      '  ListFooterComponent={<View testID="suggested-strip" />}',
      '/>',
    ].join('\n')

    const header = jsxPropBlock(source, 'ListHeaderComponent')
    const footer = jsxPropBlock(source, 'ListFooterComponent')

    expect(header).toContain('width: `${pct}%`')
    expect(header).not.toContain('ListFooterComponent')
    expect(footer).toBe('{<View testID="suggested-strip" />}')
  })

  it('returns an empty string for a prop the source does not carry', () => {
    expect(jsxPropBlock('<FlatList data={entries} />', 'ListFooterComponent')).toBe('')
  })
})

describe('mobile Today screen source', () => {
  it('reads the suggested foods hook', () => {
    expect(todayScreen).toContain('useGetSuggestedFoods')
  })

  it('renders the summary card inside ListHeaderComponent', () => {
    expect(todayScreen).toContain('ListHeaderComponent')
    expect(jsxPropBlock(todayScreen, 'ListHeaderComponent')).toContain('styles.summaryCard')
  })

  it('quick-adds with multiplier 1', () => {
    expect(todayScreen).toContain('multiplier: 1')
  })

  it('separates the count from the grams with the multiplication sign', () => {
    expect(todayScreen).toContain('{food.count}×')
  })

  it('refreshes the suggested counts on focus and after a quick-add', () => {
    expect(todayScreen).toContain('refetch: refetchSuggested')

    const focus = todayScreen.match(/useFocusEffect\([\s\S]*?\n  \);/)?.[0] ?? ''
    expect(focus).toContain('refetchSuggested()')

    const quickAdd = todayScreen.match(/const quickAdd = [\s\S]*?\n  \};/)?.[0] ?? ''
    expect(quickAdd).toContain('refetchSuggested()')
  })

  it('adds no hex color literal to the suggested strip', () => {
    const lines = suggestedLines(todayScreen)

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.filter(line => HEX_COLOR.test(line))).toEqual([])
  })

  it('adds no hex color literal inside a suggested style block', () => {
    const blocks = suggestedStyleBlocks(todayScreen)

    expect(blocks.length).toBeGreaterThan(0)
    expect(blocks.filter(block => HEX_COLOR.test(block))).toEqual([])
  })

  it('colors the suggested strip with Colors.dark tokens', () => {
    const lines = suggestedLines(todayScreen)

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.some(line => line.includes('Colors.dark'))).toBe(true)
  })
})

describe('mobile Today screen suggested strip position', () => {
  it('renders the strip inside ListFooterComponent', () => {
    const footer = jsxPropBlock(todayScreen, 'ListFooterComponent')

    expect(footer).toContain('styles.suggestedStrip')
    expect(footer).toContain('suggestedFoods.length > 0')
    expect(footer).toContain('testID="suggested-strip"')
  })

  it('keeps the strip out of ListHeaderComponent', () => {
    const header = jsxPropBlock(todayScreen, 'ListHeaderComponent')

    expect(header).toContain('styles.summaryCard')
    expect(header).not.toContain('styles.suggestedStrip')
    expect(header).not.toContain('Suggested')
  })

  it('places ListFooterComponent after ListEmptyComponent', () => {
    const empty = todayScreen.indexOf('ListEmptyComponent={')
    const footer = todayScreen.indexOf('ListFooterComponent={')

    expect(empty).toBeGreaterThan(-1)
    expect(footer).toBeGreaterThan(empty)
  })

  it('keeps the strip inside the FlatList element', () => {
    const list = flatListBlock(todayScreen)

    expect(list).toContain('ListFooterComponent=')
    expect(list).toContain('ListEmptyComponent=')
  })

  it('slices the FlatList block past the close of ListFooterComponent', () => {
    const list = flatListBlock(todayScreen)
    const footer = jsxPropBlock(todayScreen, 'ListFooterComponent')
    const footerEnd = todayScreen.indexOf(footer) + footer.length
    const listEnd = todayScreen.indexOf(list) + list.length

    expect(footer.length).toBeGreaterThan(0)
    expect(listEnd, `listEnd ${listEnd} must be after footerEnd ${footerEnd}`).toBeGreaterThan(
      footerEnd
    )
  })

  it('keeps the chip role and label on each suggested chip', () => {
    const footer = jsxPropBlock(todayScreen, 'ListFooterComponent')

    expect(footer).toContain('accessibilityRole="button"')
    expect(footer).toContain('accessibilityLabel={`Add ${food.name} to today`}')
    expect(footer).toContain('onPress={() => quickAdd(food.id)}')
  })

  it('keeps the Add Food FAB outside the FlatList', () => {
    const list = flatListBlock(todayScreen)
    const listEnd = todayScreen.indexOf(list) + list.length
    const fab = todayScreen.indexOf("router.push('/food-picker')")

    expect(list.length).toBeGreaterThan(0)
    expect(fab).toBeGreaterThan(listEnd)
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

  it('adds no hex color literal inside a suggested style block', () => {
    const blocks = suggestedStyleBlocks(foodsScreen)

    expect(blocks.length).toBeGreaterThan(0)
    expect(blocks.filter(block => HEX_COLOR.test(block))).toEqual([])
  })

  it('separates the count from the grams with the multiplication sign', () => {
    expect(foodsScreen).toContain('{food.count}×')
  })

  it('colors the suggested strip with Colors.dark tokens', () => {
    const lines = suggestedLines(foodsScreen)

    expect(lines.length).toBeGreaterThan(0)
    expect(lines.some(line => line.includes('Colors.dark'))).toBe(true)
  })
})
