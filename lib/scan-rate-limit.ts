import { prisma } from '@/lib/db'

// One fixed window per hour, counted from the epoch, so every user shares the same boundary and
// no per-user offset has to be stored.
export const WINDOW_MS = 3_600_000
export const SCAN_QUOTA = 30
export const PRUNE_WINDOWS = 2

export type ScanRateLimitDecision =
  | { allowed: true; count: number; windowStart: number }
  | {
      allowed: false
      count: number
      windowStart: number
      retryAfterSeconds: number
      message: string
    }

export function scanWindowStart(now: number): number {
  return Math.floor(now / WINDOW_MS) * WINDOW_MS
}

export function scanRetryAfterSeconds(windowStart: number, now: number): number {
  return Math.max(1, Math.ceil((windowStart + WINDOW_MS - now) / 1000))
}

export function scanRateLimitMessage(retryAfterSeconds: number, noun: string = 'label'): string {
  const minutes = Math.ceil(retryAfterSeconds / 60)
  const unit = minutes === 1 ? 'minute' : 'minutes'
  return `Too many ${noun} scans. Try again in ${minutes} ${unit}.`
}

// One row per user per window. The increment happens in the database, so two parallel scans cannot
// read the same count. The prune is the one query here that is not scoped to the user: it removes
// stale rows for every user, and its cutoff is two windows back, so no live window loses a row.
export async function checkScanRateLimit(
  userId: string,
  now: number = Date.now(),
  noun: string = 'label',
): Promise<ScanRateLimitDecision> {
  const windowStart = scanWindowStart(now)

  let count: number
  try {
    const row = await prisma.scanRateLimit.upsert({
      where: { userId_windowStart: { userId, windowStart: new Date(windowStart) } },
      create: { userId, windowStart: new Date(windowStart), count: 1 },
      update: { count: { increment: 1 } },
    })
    count = row.count
  } catch (error) {
    // A limiter failure must not block a scan. The line carries the message only, never a token.
    console.error('Scan rate limit upsert failed:', error instanceof Error ? error.message : error)
    return { allowed: true, count: 0, windowStart }
  }

  if (count === 1) {
    try {
      await prisma.scanRateLimit.deleteMany({
        where: { windowStart: { lt: new Date(windowStart - PRUNE_WINDOWS * WINDOW_MS) } },
      })
    } catch {
      // Housekeeping only: a failed prune leaves the count correct and must not deny the scan.
    }
  }

  if (count <= SCAN_QUOTA) return { allowed: true, count, windowStart }

  const retryAfterSeconds = scanRetryAfterSeconds(windowStart, now)
  return {
    allowed: false,
    count,
    windowStart,
    retryAfterSeconds,
    message: scanRateLimitMessage(retryAfterSeconds, noun),
  }
}
