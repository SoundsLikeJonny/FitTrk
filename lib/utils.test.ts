import type { FocusEvent } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { formatDuration, localDateStr, restRemainingSec, scrollContainerToTop, scrollFocusedIntoView } from '@/lib/utils'

describe('localDateStr', () => {
  it('formats a date as local YYYY-MM-DD with zero padding', () => {
    expect(localDateStr(new Date(2026, 0, 5))).toBe('2026-01-05')
  })

  it('uses the local calendar day, not the UTC slice', () => {
    // 23:30 local on the 4th is the 5th in UTC for a UTC-7 offset.
    const lateEvening = new Date(2026, 6, 4, 23, 30)
    expect(localDateStr(lateEvening)).toBe('2026-07-04')
  })

  it('defaults to today when called with no argument', () => {
    expect(localDateStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('formatDuration', () => {
  it('formats seconds as zero-padded HH:MM:SS', () => {
    expect(formatDuration(3661)).toBe('01:01:01')
  })

  it('handles zero', () => {
    expect(formatDuration(0)).toBe('00:00:00')
  })

  it('handles durations under a minute', () => {
    expect(formatDuration(45)).toBe('00:00:45')
  })
})

describe('restRemainingSec', () => {
  const NOW = 1767225600000
  const START = '2026-01-01T00:00:00.000Z'

  it('returns 0 when the start is null', () => {
    expect(restRemainingSec(null, 90, NOW)).toBe(0)
  })

  it('returns 0 when the duration is null', () => {
    expect(restRemainingSec(START, null, NOW)).toBe(0)
  })

  it('returns the full duration at the start instant', () => {
    expect(restRemainingSec(START, 90, NOW)).toBe(90)
  })

  it('counts down from the persisted start', () => {
    expect(restRemainingSec(START, 90, NOW + 30_000)).toBe(60)
  })

  it('returns 0 exactly at the end of the rest', () => {
    expect(restRemainingSec(START, 90, NOW + 90_000)).toBe(0)
  })

  it('clamps at 0 once the rest is over', () => {
    expect(restRemainingSec(START, 90, NOW + 120_000)).toBe(0)
  })

  it('returns 0 when the start does not parse', () => {
    expect(restRemainingSec('not-a-date', 90, NOW)).toBe(0)
  })

  it('accepts a Date instance', () => {
    expect(restRemainingSec(new Date(START), 90, NOW + 30_000)).toBe(60)
  })
})

describe('scrollFocusedIntoView', () => {
  function focusEvent(field: HTMLElement) {
    return { currentTarget: field } as unknown as FocusEvent<HTMLElement>
  }

  it('scrolls the focused field into view with block nearest', () => {
    const scrollIntoView = vi.fn()
    const field = { scrollIntoView } as unknown as HTMLElement

    scrollFocusedIntoView(focusEvent(field))

    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
  })

  it('returns without a throw when the field has no scrollIntoView', () => {
    const field = {} as HTMLElement

    expect(() => scrollFocusedIntoView(focusEvent(field))).not.toThrow()
  })
})

describe('scrollContainerToTop', () => {
  it('resets the container scroll offset', () => {
    const container = { scrollTop: 400 } as unknown as HTMLElement

    scrollContainerToTop(container)

    expect(container.scrollTop).toBe(0)
  })

  it('returns without a throw when there is no container', () => {
    expect(() => scrollContainerToTop(null)).not.toThrow()
  })
})
