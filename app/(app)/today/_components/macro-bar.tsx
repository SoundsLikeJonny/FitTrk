import { barTone, type BarKind, type BarTone } from '@/lib/nutrition'
import { cn } from '@/lib/utils'

export interface MacroBarProps {
  kind: BarKind
  value: number
  target: number
  label: string
  color: string
  min?: number
  unit?: string
  cutDeficit?: number
  ideal?: number
}

const TONE_CLASS: Record<BarTone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
}

const TONE_TEXT: Record<BarTone, string> = {
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
}

const round4 = (x: number) => Math.round(x * 10000) / 10000
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi)
const pctOf = (v: number, t: number) => (t > 0 ? clamp(round4((v / t) * 100), 0, 100) : 0)

function Marker({ pct, role }: { pct: number; role: 'min' | 'ideal' }) {
  return (
    <div
      aria-hidden="true"
      data-min-marker={role === 'min' ? 'true' : undefined}
      data-ideal-marker={role === 'ideal' ? 'true' : undefined}
      className={cn(
        'absolute -top-1 -bottom-1 w-0.5 rounded-full bg-foreground',
        pct >= 100 ? '-translate-x-full' : '-translate-x-1/2',
      )}
      style={{ left: `${pct}%` }}
    />
  )
}

export function MacroBar({ kind, value, target, label, color, min, unit, cutDeficit, ideal }: MacroBarProps) {
  const safeTarget = Number.isFinite(target) ? target : 0
  const safeValue = Number.isFinite(value) ? value : 0
  const safeMin = typeof min === 'number' && Number.isFinite(min) && min > 0 ? min : 0

  const tone = barTone(kind, safeValue, safeTarget, {
    cutDeficit,
    proteinMin: safeMin > 0 ? safeMin : undefined,
  })

  const pct = pctOf(safeValue, safeTarget)
  const minPct = safeTarget > 0 && safeMin > 0 ? Math.min(pctOf(safeMin, safeTarget), 100) : null
  const idealPct =
    typeof ideal === 'number' && Number.isFinite(ideal) && safeTarget > 0
      ? pctOf(ideal, safeTarget)
      : null
  const state =
    safeTarget <= 0
      ? 'no-target'
      : safeValue >= safeTarget
        ? 'at-target'
        : safeMin > 0 && Math.round(safeValue) >= Math.round(safeMin)
          ? 'at-min'
          : safeMin > 0
            ? 'below-min'
            : 'below-target'

  const valueTone = tone
    ? TONE_TEXT[tone]
    : safeMin > 0 && (state === 'at-min' || state === 'at-target')
      ? 'text-foreground'
      : safeMin > 0
        ? 'text-muted-foreground'
        : ''

  const unitSuffix = unit ? ` ${unit}` : ''
  const hasTarget = safeTarget > 0

  const valueText =
    safeMin > 0
      ? `${Math.round(safeValue)} / ${Math.round(safeTarget)}${unitSuffix} (min ${Math.round(safeMin)})`
      : `${Math.round(safeValue)}/${Math.round(safeTarget)}${unitSuffix}`

  const ariaValueText = hasTarget
    ? `${Math.round(safeValue)} of ${Math.round(safeTarget)}${unitSuffix}${
        safeMin > 0 ? `, minimum ${Math.round(safeMin)}${unitSuffix}` : ''
      }`
    : undefined

  return (
    <div className="space-y-1" data-state={state}>
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className={cn('font-mono font-medium', valueTone)}>{valueText}</span>
      </div>
      <div className="relative">
        <div
          className="h-2 rounded-full bg-muted overflow-hidden"
          role={hasTarget ? 'progressbar' : 'img'}
          aria-label={
            hasTarget ? label : `${label}: ${Math.round(safeValue)}${unitSuffix}, no target set`
          }
          aria-valuemin={hasTarget ? 0 : undefined}
          aria-valuemax={hasTarget ? Math.round(safeTarget) : undefined}
          aria-valuenow={
            hasTarget ? Math.min(Math.round(safeValue), Math.round(safeTarget)) : undefined
          }
          aria-valuetext={ariaValueText}
        >
          <div
            className={cn(
              'h-full rounded-full transition-all',
              tone ? TONE_CLASS[tone] : color,
              state === 'below-min' && 'opacity-60',
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
        {minPct !== null && <Marker pct={minPct} role="min" />}
        {idealPct !== null && <Marker pct={idealPct} role="ideal" />}
      </div>
    </div>
  )
}
