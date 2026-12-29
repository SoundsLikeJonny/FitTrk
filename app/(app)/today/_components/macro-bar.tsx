import { cn } from '@/lib/utils'

export interface MacroBarProps {
  value: number
  target: number
  label: string
  color: string
  min?: number
  unit?: string
}

const round4 = (x: number) => Math.round(x * 10000) / 10000
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi)
const pctOf = (v: number, t: number) => (t > 0 ? clamp(round4((v / t) * 100), 0, 100) : 0)

export function MacroBar({ value, target, label, color, min, unit }: MacroBarProps) {
  const safeTarget = Number.isFinite(target) ? target : 0
  const safeValue = Number.isFinite(value) ? value : 0
  const safeMin = typeof min === 'number' && Number.isFinite(min) && min > 0 ? min : 0

  const pct = pctOf(safeValue, safeTarget)
  const minPct = safeTarget > 0 && safeMin > 0 ? Math.min(pctOf(safeMin, safeTarget), 100) : null
  const over = safeTarget > 0 && safeValue > safeTarget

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

  const valueTone = over
    ? 'text-destructive'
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
              over ? 'bg-destructive' : color,
              state === 'below-min' && 'opacity-60',
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
        {minPct !== null && (
          <div
            aria-hidden="true"
            data-min-marker="true"
            className={cn(
              'absolute -top-1 -bottom-1 w-0.5 rounded-full bg-foreground',
              minPct >= 100 ? '-translate-x-full' : '-translate-x-1/2',
            )}
            style={{ left: `${minPct}%` }}
          />
        )}
      </div>
    </div>
  )
}
