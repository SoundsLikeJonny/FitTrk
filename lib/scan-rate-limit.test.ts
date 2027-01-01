import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({
  prisma: { scanRateLimit: { upsert: vi.fn(), deleteMany: vi.fn() } },
}))

import { prisma } from '@/lib/db'
import {
  PRUNE_WINDOWS,
  SCAN_QUOTA,
  WINDOW_MS,
  checkScanRateLimit,
  scanRateLimitMessage,
  scanRetryAfterSeconds,
  scanWindowStart,
} from './scan-rate-limit'

// 2026-01-01T00:00:00.000Z, a window boundary, so a mid-window instant is NOW + 60_000.
const NOW = 1_767_225_600_000
const MID = NOW + 60_000

const upsertMock = vi.mocked(prisma.scanRateLimit.upsert)
const deleteManyMock = vi.mocked(prisma.scanRateLimit.deleteMany)

function upsertReturns(count: number) {
  upsertMock.mockResolvedValue({ count } as never)
}

beforeEach(() => {
  upsertMock.mockReset()
  deleteManyMock.mockReset()
  upsertReturns(1)
  deleteManyMock.mockResolvedValue({ count: 0 } as never)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('scan rate limit constants', () => {
  it('uses a one hour window and a quota of 30', () => {
    expect(WINDOW_MS).toBe(3_600_000)
    expect(SCAN_QUOTA).toBe(30)
  })

  it('prunes two windows back', () => {
    expect(PRUNE_WINDOWS).toBe(2)
  })
})

describe('scanWindowStart', () => {
  it('floors an instant inside the hour to the window start', () => {
    expect(scanWindowStart(NOW + 59_999)).toBe(NOW)
  })

  it('keeps an instant on the boundary at that boundary', () => {
    expect(scanWindowStart(NOW)).toBe(NOW)
  })

  it('advances one window for an instant one window later', () => {
    expect(scanWindowStart(NOW + WINDOW_MS)).toBe(NOW + WINDOW_MS)
  })

  it('gives the same value for two instants in one hour', () => {
    expect(scanWindowStart(NOW + 1)).toBe(scanWindowStart(NOW + 3_599_999))
  })
})

describe('scanRetryAfterSeconds', () => {
  it('counts the whole seconds to the window end', () => {
    expect(scanRetryAfterSeconds(NOW, MID)).toBe(3540)
  })

  it('never returns less than one second', () => {
    expect(scanRetryAfterSeconds(NOW, NOW + WINDOW_MS)).toBe(1)
  })

  it('rounds a partial second up', () => {
    expect(scanRetryAfterSeconds(NOW, NOW + 60_500)).toBe(3540)
  })

  it('returns an integer for every instant in the window', () => {
    const values = [0, 1, 999, 60_000, 1_800_000, 3_599_999, 3_600_000].map((offset) =>
      scanRetryAfterSeconds(NOW, NOW + offset),
    )

    expect(values.filter((value) => !Number.isInteger(value))).toEqual([])
    expect(values.filter((value) => value < 1)).toEqual([])
  })
})

describe('scanRateLimitMessage', () => {
  it('rounds the seconds up to whole minutes', () => {
    expect(scanRateLimitMessage(3540)).toBe('Too many label scans. Try again in 59 minutes.')
  })

  it('rounds a partial minute up', () => {
    expect(scanRateLimitMessage(61)).toBe('Too many label scans. Try again in 2 minutes.')
  })

  it('caps the message at one hour', () => {
    expect(scanRateLimitMessage(3600)).toBe('Too many label scans. Try again in 60 minutes.')
  })

  it('uses the singular unit for one minute', () => {
    expect(scanRateLimitMessage(1)).toBe('Too many label scans. Try again in 1 minute.')
    expect(scanRateLimitMessage(60)).toBe('Too many label scans. Try again in 1 minute.')
  })

  it('uses the plural unit above one minute', () => {
    expect(scanRateLimitMessage(120)).toBe('Too many label scans. Try again in 2 minutes.')
  })

  it('keeps the label noun when no noun is passed', () => {
    expect(scanRateLimitMessage(3540)).toBe('Too many label scans. Try again in 59 minutes.')
  })

  it('names the description noun when the noun is description', () => {
    expect(scanRateLimitMessage(3540, 'description')).toBe(
      'Too many description scans. Try again in 59 minutes.',
    )
  })
})

describe('checkScanRateLimit', () => {
  it('allows the first request of a window', async () => {
    upsertReturns(1)

    const decision = await checkScanRateLimit('u1', NOW)

    expect(decision).toEqual({ allowed: true, count: 1, windowStart: NOW })
  })

  it('allows request 30 of a window', async () => {
    upsertReturns(30)

    const decision = await checkScanRateLimit('u1', NOW)

    expect(decision).toEqual({ allowed: true, count: 30, windowStart: NOW })
  })

  it('denies request 31 of a window with the retry seconds and the message', async () => {
    upsertReturns(31)

    const decision = await checkScanRateLimit('u1', MID)

    expect(decision).toEqual({
      allowed: false,
      count: 31,
      windowStart: NOW,
      retryAfterSeconds: 3540,
      message: 'Too many label scans. Try again in 59 minutes.',
    })
  })

  it('allows the first request of the next window', async () => {
    upsertReturns(1)

    const decision = await checkScanRateLimit('u1', NOW + WINDOW_MS)

    expect(decision).toEqual({ allowed: true, count: 1, windowStart: NOW + WINDOW_MS })
  })

  it('upserts once with the user and window key, a count of one and an increment', async () => {
    await checkScanRateLimit('u1', NOW)

    expect(upsertMock).toHaveBeenCalledTimes(1)
    expect(upsertMock.mock.calls[0][0]).toEqual({
      where: { userId_windowStart: { userId: 'u1', windowStart: new Date(NOW) } },
      create: { userId: 'u1', windowStart: new Date(NOW), count: 1 },
      update: { count: { increment: 1 } },
    })
  })

  it('prunes rows older than two windows on the first request of a window', async () => {
    upsertReturns(1)

    await checkScanRateLimit('u1', NOW)

    expect(deleteManyMock).toHaveBeenCalledTimes(1)
    expect(deleteManyMock.mock.calls[0][0]).toEqual({
      where: { windowStart: { lt: new Date(NOW - 2 * WINDOW_MS) } },
    })
  })

  it('skips the prune when the count is above one', async () => {
    upsertReturns(2)

    await checkScanRateLimit('u1', NOW)

    expect(deleteManyMock).not.toHaveBeenCalled()
  })

  it('still allows the scan when the prune rejects', async () => {
    upsertReturns(1)
    deleteManyMock.mockRejectedValue(new Error('prune failed'))

    const decision = await checkScanRateLimit('u1', NOW)

    expect(decision).toEqual({ allowed: true, count: 1, windowStart: NOW })
  })

  it('fails open and logs one line when the upsert rejects', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    upsertMock.mockRejectedValue(new Error('upsert failed'))

    const decision = await checkScanRateLimit('u1', NOW)

    expect(decision).toEqual({ allowed: true, count: 0, windowStart: NOW })
    expect(consoleError).toHaveBeenCalledTimes(1)
  })

  it('logs no secret when the upsert rejects', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    upsertMock.mockRejectedValue(new Error('upsert failed'))

    await checkScanRateLimit('u1', NOW)

    const logged = consoleError.mock.calls.flat().map(String).join(' ')
    expect(logged).not.toContain('ABACUSAI_API_KEY')
    expect(logged).not.toContain('test-key')
  })

  it('logs a non-Error rejection without a stack', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    upsertMock.mockRejectedValue('boom')

    const decision = await checkScanRateLimit('u1', NOW)

    expect(decision).toEqual({ allowed: true, count: 0, windowStart: NOW })
    expect(consoleError).toHaveBeenCalledTimes(1)
    expect(consoleError.mock.calls.flat().map(String).join(' ')).not.toContain('\n    at ')
  })

  it('takes the window from the injected clock', async () => {
    await checkScanRateLimit('u1', MID)

    expect(upsertMock.mock.calls[0][0].where).toEqual({
      userId_windowStart: { userId: 'u1', windowStart: new Date(NOW) },
    })
  })

  it('reads Date.now when the clock is not passed', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW)

    await checkScanRateLimit('u1')

    expect(upsertMock.mock.calls[0][0].where).toEqual({
      userId_windowStart: { userId: 'u1', windowStart: new Date(NOW) },
    })
  })

  it('reads no clock when the clock is passed', async () => {
    const dateNow = vi.spyOn(Date, 'now')

    await checkScanRateLimit('u1', NOW)

    expect(dateNow).not.toHaveBeenCalled()
  })

  it('returns equal decisions for equal arguments', async () => {
    upsertReturns(31)

    expect(await checkScanRateLimit('u1', MID)).toEqual(await checkScanRateLimit('u1', MID))
  })

  it('returns no NaN, no Infinity and no negative retry seconds', async () => {
    upsertReturns(31)

    const decisions = [
      await checkScanRateLimit('u1', NOW),
      await checkScanRateLimit('u1', MID),
      await checkScanRateLimit('u1', NOW + WINDOW_MS - 1),
    ]
    const retry = decisions.map((decision) =>
      decision.allowed ? 0 : decision.retryAfterSeconds,
    )

    expect(retry.filter((value) => !Number.isFinite(value))).toEqual([])
    expect(retry.filter((value) => value < 1)).toEqual([])
  })

  it('names the description noun in the denial message when the noun is description', async () => {
    upsertReturns(31)

    const decision = await checkScanRateLimit('u1', MID, 'description')

    expect(decision).toEqual({
      allowed: false,
      count: 31,
      windowStart: NOW,
      retryAfterSeconds: 3540,
      message: 'Too many description scans. Try again in 59 minutes.',
    })
  })

  it('keeps the label noun for a one-argument and a two-argument call', async () => {
    upsertReturns(31)
    vi.spyOn(Date, 'now').mockReturnValue(MID)

    const oneArg = await checkScanRateLimit('u1')
    const twoArg = await checkScanRateLimit('u1', MID)

    expect(oneArg.allowed ? '' : oneArg.message).toBe(
      'Too many label scans. Try again in 59 minutes.',
    )
    expect(twoArg.allowed ? '' : twoArg.message).toBe(
      'Too many label scans. Try again in 59 minutes.',
    )
  })
})
