import { describe, expect, it } from 'vitest'
import { formatMacroTarget } from '../mobile/src/utils/format'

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
