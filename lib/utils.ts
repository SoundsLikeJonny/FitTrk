import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"
import type { FocusEvent } from "react"
 
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// A focused field can sit under the software keyboard, so the sheet scrolls it back into view.
export function scrollFocusedIntoView(event: FocusEvent<HTMLElement>) {
  const field = event.currentTarget
  if (typeof field.scrollIntoView !== "function") return
  field.scrollIntoView({ block: "nearest" })
}

// A search field sits above its list, not inside it, so the list scrolls and the field does not.
export function scrollContainerToTop(container: HTMLElement | null) {
  if (!container) return
  container.scrollTop = 0
}

export function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// Rest state is persisted as a start instant plus a duration, so a refresh restores the countdown
// without a per-second write. Math.ceil makes a fresh start read the full duration.
export function restRemainingSec(
  restStartedAt: string | Date | null | undefined,
  restDurationSec: number | null | undefined,
  nowMs: number,
): number {
  if (restStartedAt === null || restStartedAt === undefined) return 0
  if (restDurationSec === null || restDurationSec === undefined) return 0
  const startMs = restStartedAt instanceof Date ? restStartedAt.getTime() : new Date(restStartedAt).getTime()
  if (Number.isNaN(startMs)) return 0
  return Math.max(0, Math.ceil((startMs + restDurationSec * 1000 - nowMs) / 1000))
}

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60

  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`
}

// Mirrors formatRestClock in mobile/src/utils/format.ts, so both surfaces print the same mm:ss
// countdown. lib/format.mobile.test.ts fails if the two disagree.
export function formatRestClock(seconds: number): string {
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
}