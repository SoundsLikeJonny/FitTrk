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

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60

  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`
}