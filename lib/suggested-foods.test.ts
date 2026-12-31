import { describe, expect, it } from 'vitest'
import {
  SUGGESTED_DAYS_DEFAULT,
  SUGGESTED_ENTRY_SCAN_CAP,
  SUGGESTED_LIMIT_DEFAULT,
  clampDays,
  clampLimit,
  rankSuggested,
  suggestedWindowStart,
} from './suggested-foods'

type Candidate = {
  foodId: string
  name: string
  count: number
  lastLoggedAt: string
}

function candidate(overrides: Partial<Candidate> = {}): Candidate {
  return { foodId: 'f1', name: 'Oats', count: 1, lastLoggedAt: '2026-12-20', ...overrides }
}

function ids(rows: Candidate[]): string[] {
  return rows.map((row) => row.foodId)
}

describe('suggested constants', () => {
  it('exports the owner default limit of 6', () => {
    expect(SUGGESTED_LIMIT_DEFAULT).toBe(6)
  })

  it('exports the owner default window of 14 days', () => {
    expect(SUGGESTED_DAYS_DEFAULT).toBe(14)
  })

  it('exports the entry scan cap of 2000', () => {
    expect(SUGGESTED_ENTRY_SCAN_CAP).toBe(2000)
  })
})

describe('clampLimit', () => {
  it.each([null, undefined, '', 'abc'])('returns the default 6 for %p', (value) => {
    expect(clampLimit(value)).toBe(SUGGESTED_LIMIT_DEFAULT)
    expect(clampLimit(value)).toBe(6)
  })

  it.each(['0', '-5', '0.4'])('clamps %p up to 1', (value) => {
    expect(clampLimit(value)).toBe(1)
  })

  it.each(['21', '1000', 'Infinity'])('clamps %p down to 20', (value) => {
    expect(clampLimit(value)).toBe(20)
  })

  it.each([
    ['1', 1],
    ['6', 6],
    ['20', 20],
  ])('returns the parsed integer for %p', (value, expected) => {
    expect(clampLimit(value)).toBe(expected)
  })

  it('floors a fractional value above the floor', () => {
    expect(clampLimit('7.9')).toBe(7)
  })

  it('accepts a number as well as a string', () => {
    expect(clampLimit(7)).toBe(7)
    expect(clampLimit(0)).toBe(1)
  })
})

describe('clampDays', () => {
  it.each([null, undefined, '', 'abc'])('returns the default 14 for %p', (value) => {
    expect(clampDays(value)).toBe(SUGGESTED_DAYS_DEFAULT)
    expect(clampDays(value)).toBe(14)
  })

  it.each(['0', '-5'])('clamps %p up to 1', (value) => {
    expect(clampDays(value)).toBe(1)
  })

  it.each(['366', '10000'])('clamps %p down to 365', (value) => {
    expect(clampDays(value)).toBe(365)
  })

  it.each([
    ['1', 1],
    ['14', 14],
    ['365', 365],
  ])('returns the parsed integer for %p', (value, expected) => {
    expect(clampDays(value)).toBe(expected)
  })
})

describe('suggestedWindowStart', () => {
  it('returns UTC midnight of now minus days days', () => {
    const start = suggestedWindowStart(new Date('2026-12-30T12:00:00.000Z'), 14)

    expect(start.toISOString()).toBe('2026-12-16T00:00:00.000Z')
  })

  it('drops the time of day from now', () => {
    const start = suggestedWindowStart(new Date('2026-12-30T23:59:59.999Z'), 1)

    expect(start.toISOString()).toBe('2026-12-29T00:00:00.000Z')
  })

  it('crosses a month boundary', () => {
    const start = suggestedWindowStart(new Date('2026-03-05T06:00:00.000Z'), 14)

    expect(start.toISOString()).toBe('2026-02-19T00:00:00.000Z')
  })

  it('returns the same UTC day for a window of one day', () => {
    const start = suggestedWindowStart(new Date('2026-12-30T00:00:00.000Z'), 1)

    expect(start.toISOString()).toBe('2026-12-29T00:00:00.000Z')
  })
})

describe('rankSuggested — order', () => {
  it('orders by count descending', () => {
    const rows = [
      candidate({ foodId: 'f1', count: 3 }),
      candidate({ foodId: 'f2', count: 9 }),
      candidate({ foodId: 'f3', count: 5 }),
    ]

    expect(ids(rankSuggested(rows, 6))).toEqual(['f2', 'f3', 'f1'])
  })

  it('breaks a count tie by lastLoggedAt descending', () => {
    const rows = [
      candidate({ foodId: 'f1', count: 3, lastLoggedAt: '2026-12-20' }),
      candidate({ foodId: 'f2', count: 3, lastLoggedAt: '2026-12-24' }),
    ]

    expect(ids(rankSuggested(rows, 6))).toEqual(['f2', 'f1'])
  })

  it('breaks a count and date tie by name ascending', () => {
    const rows = [
      candidate({ foodId: 'f1', name: 'Rice', count: 3, lastLoggedAt: '2026-12-20' }),
      candidate({ foodId: 'f2', name: 'Apple', count: 3, lastLoggedAt: '2026-12-20' }),
    ]

    expect(ids(rankSuggested(rows, 6))).toEqual(['f2', 'f1'])
  })

  it('breaks a count, date and name tie by foodId ascending', () => {
    const rows = [
      candidate({ foodId: 'f9', name: 'Oats', count: 3, lastLoggedAt: '2026-12-20' }),
      candidate({ foodId: 'f2', name: 'Oats', count: 3, lastLoggedAt: '2026-12-20' }),
    ]

    expect(ids(rankSuggested(rows, 6))).toEqual(['f2', 'f9'])
  })

  it('applies the four keys in order on a mixed list', () => {
    const rows = [
      candidate({ foodId: 'f1', name: 'Rice', count: 3, lastLoggedAt: '2026-12-20' }),
      candidate({ foodId: 'f2', name: 'Oats', count: 5, lastLoggedAt: '2026-12-18' }),
      candidate({ foodId: 'f3', name: 'Apple', count: 3, lastLoggedAt: '2026-12-24' }),
      candidate({ foodId: 'f4', name: 'Beans', count: 3, lastLoggedAt: '2026-12-20' }),
    ]

    expect(ids(rankSuggested(rows, 6))).toEqual(['f2', 'f3', 'f4', 'f1'])
  })
})

describe('rankSuggested — limit', () => {
  it('returns at most limit rows', () => {
    const rows = [
      candidate({ foodId: 'f1', count: 9 }),
      candidate({ foodId: 'f2', count: 8 }),
      candidate({ foodId: 'f3', count: 7 }),
    ]

    expect(rankSuggested(rows, 2)).toHaveLength(2)
    expect(ids(rankSuggested(rows, 2))).toEqual(['f1', 'f2'])
  })

  it('returns every row when limit exceeds the list', () => {
    expect(rankSuggested([candidate()], 20)).toHaveLength(1)
  })

  it('returns an empty array for an empty list', () => {
    expect(rankSuggested([], 6)).toEqual([])
  })
})

describe('rankSuggested — purity', () => {
  it('returns equal output for equal input', () => {
    const rows = [
      candidate({ foodId: 'f1', count: 3 }),
      candidate({ foodId: 'f2', count: 3, lastLoggedAt: '2026-12-24' }),
    ]

    expect(rankSuggested(rows, 6)).toEqual(rankSuggested(rows, 6))
  })

  it('does not mutate the input array', () => {
    const rows = [candidate({ foodId: 'f1', count: 1 }), candidate({ foodId: 'f2', count: 9 })]

    rankSuggested(rows, 6)

    expect(ids(rows)).toEqual(['f1', 'f2'])
  })

  it('reads no clock and no random value', () => {
    const rows = [candidate({ foodId: 'f1', count: 3 }), candidate({ foodId: 'f2', count: 3 })]

    expect(rankSuggested(rows, 6)).toEqual(rankSuggested(rows, 6))
  })

  it('keeps two rows equal on all four keys in their input order', () => {
    const rows = [candidate({ foodId: 'f1' }), candidate({ foodId: 'f1' })]

    expect(rankSuggested(rows, 6)).toHaveLength(2)
    expect(ids(rankSuggested(rows, 6))).toEqual(['f1', 'f1'])
  })
})
