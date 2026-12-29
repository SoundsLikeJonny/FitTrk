import { describe, expect, it } from 'vitest'
import { formatDuration, localDateStr } from '@/lib/utils'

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
