import { Users } from 'lucide-react'
import { cn } from '@/lib/utils'

const BASE =
  'inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium'

const TONES = {
  muted: 'border-border text-muted-foreground',
  inherit: 'border-current text-current',
} as const

export function CoopBadge({ tone = 'muted' }: { tone?: keyof typeof TONES }) {
  return (
    <span data-coop-badge="true" className={cn(BASE, TONES[tone])}>
      <Users className="w-3 h-3" aria-hidden="true" />
      Shared
    </span>
  )
}
