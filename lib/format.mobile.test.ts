import { describe, expect, it } from 'vitest'
import {
  formatMacroTarget,
  formatRestClock as mobileFormatRestClock,
  restRemainingSec as mobileRestRemainingSec,
} from '../mobile/src/utils/format'
import { formatRestClock as webFormatRestClock, restRemainingSec as webRestRemainingSec } from './utils'

// The macro column on a 360dp phone gives the target line about 85dp of content width. At 12pt
// JetBrains Mono that is roughly 11 characters, so the cap below is the width budget the screen
// has, not a cosmetic preference.
const MAX_LINE_LENGTH = 10

const lines = (value: string) => value.split('\n')

describe('formatMacroTarget', () => {
  it('splits the protein target and its minimum onto two lines', () => {
    expect(formatMacroTarget(165, 116)).toBe('/ 165g\nmin 116g')
  })

  it('keeps a target with no minimum on one line', () => {
    expect(formatMacroTarget(165, 0)).toBe('/ 165g')
  })

  it('rounds a fractional carb target', () => {
    expect(formatMacroTarget(156.125, 0)).toBe('/ 156g')
  })

  it('rounds a half fat target up', () => {
    expect(formatMacroTarget(49.5, 0)).toBe('/ 50g')
  })

  it('rounds a fractional protein minimum', () => {
    expect(formatMacroTarget(140.25, 98.175)).toBe('/ 140g\nmin 98g')
  })

  it('renders a zero target as a single short line', () => {
    expect(formatMacroTarget(0, 0)).toBe('/ 0g')
  })

  it('renders a not-a-number target and minimum as zero', () => {
    expect(formatMacroTarget(NaN, NaN)).toBe('/ 0g')
  })

  it('renders an infinite target and minimum as zero', () => {
    expect(formatMacroTarget(Infinity, Infinity)).toBe('/ 0g')
  })

  it('drops a negative minimum', () => {
    expect(formatMacroTarget(165, -5)).toBe('/ 165g')
  })

  it('keeps every line within the column width budget', () => {
    const targets = [0, 49.5, 156.125, 165, 140.25, 2000]
    const minimums = [0, 98.175, 116, 1400]
    const overBudget: string[] = []
    for (const target of targets) {
      for (const min of minimums) {
        for (const line of lines(formatMacroTarget(target, min))) {
          if (line.length > MAX_LINE_LENGTH) overBudget.push(`${target}/${min}: "${line}"`)
        }
      }
    }
    expect(overBudget).toEqual([])
  })

  it('splits the protein result into exactly two whole tokens', () => {
    expect(lines(formatMacroTarget(165, 116))).toEqual(['/ 165g', 'min 116g'])
  })

  it('keeps the minimum visible above zero', () => {
    const result = formatMacroTarget(165, 116)
    expect(result).toContain('min ')
    expect(result).toContain('116')
  })

  it('emits no newline when there is no minimum', () => {
    expect(formatMacroTarget(156.125, 0)).not.toContain('\n')
    expect(formatMacroTarget(49.5, 0)).not.toContain('\n')
  })

  it('is pure, so equal arguments give equal strings', () => {
    expect(formatMacroTarget(165, 116)).toBe(formatMacroTarget(165, 116))
    expect(formatMacroTarget(140.25, 98.175)).toBe(formatMacroTarget(140.25, 98.175))
  })
})

// The rest countdown is derived on each surface from the persisted start instant, so the two
// helpers must agree. mobile/ cannot import lib/utils.ts across the package boundary, so the
// formula is duplicated in mobile/src/utils/format.ts and pinned here, as section 2.2 requires.
const NOW = 1767225600000 // 2026-01-01T00:00:00.000Z
const START = '2026-01-01T00:00:00.000Z'

const REST_CASES: Array<{
  label: string
  restStartedAt: string | Date | null
  restDurationSec: number | null
  nowMs: number
  expected: number
}> = [
  { label: 'a null start', restStartedAt: null, restDurationSec: 90, nowMs: NOW, expected: 0 },
  { label: 'a null duration', restStartedAt: START, restDurationSec: null, nowMs: NOW, expected: 0 },
  { label: 'a fresh start', restStartedAt: START, restDurationSec: 90, nowMs: NOW, expected: 90 },
  { label: '30 s elapsed', restStartedAt: START, restDurationSec: 90, nowMs: NOW + 30_000, expected: 60 },
  { label: '30.5 s elapsed', restStartedAt: START, restDurationSec: 90, nowMs: NOW + 30_500, expected: 60 },
  { label: '90 s elapsed', restStartedAt: START, restDurationSec: 90, nowMs: NOW + 90_000, expected: 0 },
  { label: '120 s elapsed', restStartedAt: START, restDurationSec: 90, nowMs: NOW + 120_000, expected: 0 },
  { label: 'an unparseable start', restStartedAt: 'not-a-date', restDurationSec: 90, nowMs: NOW, expected: 0 },
  { label: 'a Date start', restStartedAt: new Date(START), restDurationSec: 90, nowMs: NOW + 30_000, expected: 60 },
]

describe('restRemainingSec parity', () => {
  it('returns the shared expected value on both surfaces', () => {
    const mismatches = REST_CASES.filter(
      (c) =>
        webRestRemainingSec(c.restStartedAt, c.restDurationSec, c.nowMs) !== c.expected ||
        mobileRestRemainingSec(c.restStartedAt, c.restDurationSec, c.nowMs) !== c.expected,
    ).map((c) => c.label)
    expect(mismatches).toEqual([])
  })

  it('returns the same number from lib/utils.ts and mobile/src/utils/format.ts', () => {
    const disagreements = REST_CASES.filter(
      (c) =>
        webRestRemainingSec(c.restStartedAt, c.restDurationSec, c.nowMs) !==
        mobileRestRemainingSec(c.restStartedAt, c.restDurationSec, c.nowMs),
    ).map((c) => c.label)
    expect(disagreements).toEqual([])
  })

  it('clamps at zero and never returns a negative countdown', () => {
    const negatives = REST_CASES.filter(
      (c) => mobileRestRemainingSec(c.restStartedAt, c.restDurationSec, c.nowMs) < 0,
    ).map((c) => c.label)
    expect(negatives).toEqual([])
  })

  it('reads a fresh start as the full duration', () => {
    expect(mobileRestRemainingSec(START, 90, NOW)).toBe(90)
    expect(webRestRemainingSec(START, 90, NOW)).toBe(90)
  })
})

// The countdown is printed as mm:ss on both surfaces. The formatter is one function per surface,
// pinned here so a later edit to one cannot drift from the other, as section 2.2 requires.
const CLOCK_CASES = [0, 5, 9, 59, 60, 61, 90, 125, 599, 600, 3599, 3600]

describe('formatRestClock parity', () => {
  it('prints the same mm:ss clock on both surfaces', () => {
    const disagreements = CLOCK_CASES.filter(
      (seconds) => webFormatRestClock(seconds) !== mobileFormatRestClock(seconds),
    ).map((seconds) => `${seconds}s: web "${webFormatRestClock(seconds)}" mobile "${mobileFormatRestClock(seconds)}"`)
    expect(disagreements).toEqual([])
  })

  it('pads both fields to two digits', () => {
    expect(mobileFormatRestClock(0)).toBe('00:00')
    expect(mobileFormatRestClock(5)).toBe('00:05')
    expect(mobileFormatRestClock(60)).toBe('01:00')
    expect(mobileFormatRestClock(90)).toBe('01:30')
    expect(webFormatRestClock(0)).toBe('00:00')
    expect(webFormatRestClock(5)).toBe('00:05')
    expect(webFormatRestClock(60)).toBe('01:00')
    expect(webFormatRestClock(90)).toBe('01:30')
  })

  it('prints a rest countdown past an hour as minutes, not hours', () => {
    expect(mobileFormatRestClock(3600)).toBe('60:00')
    expect(webFormatRestClock(3600)).toBe('60:00')
  })
})
