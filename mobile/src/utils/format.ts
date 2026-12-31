export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  } catch {
    return dateStr;
  }
}

export function formatDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0) return '0:00';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Mirrors restRemainingSec in lib/utils.ts, so the partner countdown reads the same on both
// surfaces. lib/format.mobile.test.ts fails if the two disagree.
export function restRemainingSec(
  restStartedAt: string | Date | null | undefined,
  restDurationSec: number | null | undefined,
  nowMs: number,
): number {
  if (restStartedAt === null || restStartedAt === undefined) return 0;
  if (restDurationSec === null || restDurationSec === undefined) return 0;
  const startMs = restStartedAt instanceof Date ? restStartedAt.getTime() : new Date(restStartedAt).getTime();
  if (Number.isNaN(startMs)) return 0;
  return Math.max(0, Math.ceil((startMs + restDurationSec * 1000 - nowMs) / 1000));
}

// Mirrors formatRestClock in lib/utils.ts, so both surfaces print the same mm:ss countdown.
// lib/format.mobile.test.ts fails if the two disagree.
export function formatRestClock(seconds: number): string {
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
}

export function roundNum(n?: number | null, digits = 0): string {
  if (n == null || isNaN(n)) return '0';
  return n.toFixed(digits);
}

// Mirrors localDateStr in lib/utils.ts, so a daily-log date is client-local on both surfaces.
// lib/suggested-foods.mobile.test.ts fails if the two disagree.
export function todayStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// The macro column gives this line about 85dp, which is roughly 11 characters of 12pt mono, so the
// minimum goes on its own line instead of wrapping mid-token. Kept free of react-native imports so
// a node-environment test can load it.
export function formatMacroTarget(target: number, min: number): string {
  const t = Number.isFinite(target) ? Math.round(target) : 0;
  const m = Number.isFinite(min) && min > 0 ? Math.round(min) : 0;
  return m > 0 ? `/ ${t}g\nmin ${m}g` : `/ ${t}g`;
}
