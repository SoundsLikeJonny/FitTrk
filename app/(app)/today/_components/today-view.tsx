'use client'
import { useState, useEffect, useCallback, useRef, type KeyboardEvent } from 'react'
import { Plus, ChevronLeft, ChevronRight, Trash2, Camera, Search, X, Pencil, Save } from 'lucide-react'
import { toast } from 'sonner'
import { CoopBadge } from '@/components/coop-badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { calcEntryNutrition, calcTargets } from '@/lib/nutrition'
import type { LibraryOwner } from '@/lib/library-owner'
import type { PartnerState } from '@/lib/partner'
import { cn, localDateStr, scrollContainerToTop } from '@/lib/utils'
import Link from 'next/link'
import { MacroBar } from './macro-bar'

interface FoodItem {
  id: string; name: string; amountG: number; cal: number; fatG: number; carbG: number; proteinG: number; typicalG: number; presets: string | null
}
interface SuggestedFood extends FoodItem {
  owner: LibraryOwner; count: number; lastLoggedAt: string
}
interface Entry {
  id: string; foodId: string; multiplier: number; amountG: number | null; order: number; coopGroupId: string | null; food: FoodItem
}

// The partner's own targets, projected by GET /api/daily-log/partner from the partner's
// UserSettings. Null when the partner has no settings row, and then the card shows plain numbers.
interface PartnerTargets {
  maintenance: number; calorieMax: number; proteinTarget: number; proteinMin: number; fatMin: number; carbTarget: number; cutDeficit: number
}

interface PartnerDay {
  partnerName: string | null; entries: Entry[]; targets: PartnerTargets | null
}

type IntakeView = 'mine' | 'partner'

const EMPTY_FOOD = { amountG: 100, cal: 0, fatG: 0, carbG: 0, proteinG: 0, typicalG: 100 }

function sumTotals(list: Entry[]) {
  return list.reduce((acc, e) => {
    const n = calcEntryNutrition({ multiplier: e?.multiplier ?? 1, amountG: e?.amountG ?? null, food: e?.food ?? EMPTY_FOOD })
    return { cal: acc.cal + n.cal, fatG: acc.fatG + n.fatG, carbG: acc.carbG + n.carbG, proteinG: acc.proteinG + n.proteinG }
  }, { cal: 0, fatG: 0, carbG: 0, proteinG: 0 })
}

type Recipient = 'me' | 'both' | 'partner'

// A switch cannot express three states, so the recipient is a radio group. `me` omits the coop key
// entirely, which is the shape the route already treats as a single-user entry.
const recipientOptions = (partnerName: string | null) => [
  { value: 'me' as const, label: 'Just me' },
  { value: 'both' as const, label: 'Both' },
  { value: 'partner' as const, label: partnerName ? `${partnerName} only` : 'Partner only' },
]

const recipientBody = (recipient: Recipient): { coop?: true; coopFor?: 'partner' } =>
  recipient === 'me' ? {} : recipient === 'both' ? { coop: true } : { coop: true, coopFor: 'partner' }

// The roving tabindex leaves one tab stop, so the arrow keys must carry the selection and the
// focus. Without them the other two radios are unreachable from a keyboard.
const recipientStep = (key: string): number =>
  key === 'ArrowRight' || key === 'ArrowDown' ? 1 : key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 0

export function TodayView() {
  const [date, setDate] = useState('')

  useEffect(() => {
    setDate(localDateStr())
  }, [])
  const [log, setLog] = useState<{ id: string; entries: Entry[] } | null>(null)
  const [settings, setSettings] = useState<any>(null)
  const [foods, setFoods] = useState<FoodItem[]>([])
  const [suggested, setSuggested] = useState<SuggestedFood[]>([])
  const [showAdd, setShowAdd] = useState(false)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [selectedFood, setSelectedFood] = useState<FoodItem | null>(null)
  const [multInput, setMultInput] = useState('1')
  const [weightInput, setWeightInput] = useState('')
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null)
  const [detailEntry, setDetailEntry] = useState<Entry | null>(null)
  const [partnership, setPartnership] = useState<PartnerState | null>(null)
  const [view, setView] = useState<IntakeView>('mine')
  const [partnerDay, setPartnerDay] = useState<PartnerDay | null>(null)
  const [recipient, setRecipient] = useState<Recipient>('me')
  const searchListRef = useRef<HTMLDivElement>(null)
  const recipientRefs = useRef<Array<HTMLButtonElement | null>>([])

  const onRecipientKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = recipientStep(event.key)
    if (step === 0) return
    event.preventDefault()
    const options = recipientOptions(partnership?.partnerName ?? null)
    const current = options.findIndex(option => option.value === recipient)
    const next = (current + step + options.length) % options.length
    setRecipient(options[next].value)
    recipientRefs.current[next]?.focus()
  }

  const fetchData = useCallback(async () => {
    if (!date) return
    setLoading(true)
    // allSettled: a failing suggested read must never blank the log, the macro card or the list.
    const [logRes, settingsRes, foodsRes, suggestedRes] = await Promise.allSettled([
      fetch(`/api/daily-log?date=${date}`), fetch('/api/settings'), fetch('/api/foods'),
      fetch('/api/foods/suggested'),
    ])
    if (logRes.status === 'fulfilled' && logRes.value.ok) setLog(await logRes.value.json())
    if (settingsRes.status === 'fulfilled' && settingsRes.value.ok) setSettings(await settingsRes.value.json())
    if (foodsRes.status === 'fulfilled' && foodsRes.value.ok) setFoods(await foodsRes.value.json())
    if (suggestedRes.status === 'fulfilled' && suggestedRes.value.ok) setSuggested(await suggestedRes.value.json())
    setLoading(false)
  }, [date])

  useEffect(() => { fetchData() }, [fetchData])

  useEffect(() => {
    let active = true
    fetch('/api/partner')
      .then(res => (res.ok ? res.json() : null))
      .then(data => { if (active) setPartnership(data?.partnership ?? null) })
      .catch(() => { if (active) setPartnership(null) })
    return () => { active = false }
  }, [])

  // One read per date while the partner segment is selected. A failed read leaves the partner card
  // at zero rather than blanking the caller's own day. The previous day is cleared first, so a new
  // date never renders the old day's entries and totals under it. The sequence number drops a
  // response that lands after a newer read, so a stale day cannot overwrite the current one.
  const partnerDayRead = useRef(0)
  const fetchPartnerDay = useCallback(async () => {
    if (!date) return
    const read = ++partnerDayRead.current
    setPartnerDay(null)
    try {
      const res = await fetch(`/api/daily-log/partner?date=${date}`)
      const data = res.ok ? await res.json() : null
      if (partnerDayRead.current === read) setPartnerDay(data ?? null)
    } catch {
      if (partnerDayRead.current === read) setPartnerDay(null)
    }
  }, [date])

  useEffect(() => {
    if (view !== 'partner' || partnership?.status !== 'accepted' || !date) return
    fetchPartnerDay()
  }, [view, date, partnership?.status, fetchPartnerDay])

  const addEntry = async (food: FoodItem, mult = 1, amountG?: number, recipient: Recipient = 'me') => {
    const res = await fetch('/api/daily-log', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, foodId: food.id, multiplier: mult, amountG: amountG ?? null, ...recipientBody(recipient) }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      toast.error(data?.error ?? 'Failed to add food')
      return
    }
    setShowAdd(false); setSearch(''); setSelectedFood(null); setMultInput('1'); setWeightInput(''); setEditingEntry(null); setRecipient('me'); fetchData()
  }

  const selectFood = (f: FoodItem) => {
    setSelectedFood(f)
    setMultInput('1')
    setWeightInput(String(f.typicalG))
    setRecipient('me')
  }

  const closeAddSheet = () => {
    setShowAdd(false); setSelectedFood(null); setEditingEntry(null); setRecipient('me')
  }

  const confirmAdd = () => {
    if (!selectedFood) return
    const mult = parseFloat(multInput) || 1
    const weight = parseFloat(weightInput) || selectedFood.typicalG
    addEntry(selectedFood, mult, weight, recipient)
  }

  const startEdit = (entry: Entry) => {
    setEditingEntry(entry)
    setSelectedFood(entry.food)
    setMultInput(String(entry.multiplier ?? 1))
    setWeightInput(String(entry.amountG ?? entry.food.typicalG))
    setDetailEntry(null)
    setShowAdd(true)
  }

  const confirmEdit = async () => {
    if (!editingEntry) return
    const mult = parseFloat(multInput) || 1
    const weight = parseFloat(weightInput) || (editingEntry.food?.typicalG ?? 100)
    await fetch(`/api/daily-log/${editingEntry.id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ multiplier: mult, amountG: weight }),
    })
    setShowAdd(false); setEditingEntry(null); setSelectedFood(null); setMultInput('1'); setWeightInput(''); fetchData()
  }

  const deleteEntry = async (id: string) => {
    setDetailEntry(null)
    await fetch(`/api/daily-log/${id}`, { method: 'DELETE' })
    fetchData()
  }

  // Removes the partner's row only. The caller's own co-op twin is a separate row and stays.
  const deletePartnerEntry = async (id: string) => {
    try {
      const res = await fetch(`/api/daily-log/partner/${id}`, { method: 'DELETE' })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        toast.error(data?.error ?? 'Failed to remove entry')
        return
      }
      fetchPartnerDay()
    } catch {
      toast.error('Failed to remove entry')
    }
  }

  const changeDate = (days: number) => {
    const d = new Date(date + 'T12:00:00')
    d.setDate(d.getDate() + days)
    setDate(localDateStr(d))
  }

  const entries = log?.entries ?? []
  const partnerEntries = partnerDay?.entries ?? []
  const totals = sumTotals(entries)
  const partnerTotals = sumTotals(partnerEntries)
  const partnerTargets = partnerDay?.targets ?? null

  const targets = settings ? calcTargets(settings) : null
  const filteredFoods = foods?.filter(f => f?.name?.toLowerCase()?.includes(search?.toLowerCase() ?? '')) ?? []

  useEffect(() => {
    if (searchListRef.current) searchListRef.current.scrollTop = 0
  }, [search])

  return (
    <div className="max-w-lg mx-auto px-4 pt-4">
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => changeDate(-1)} className="p-2 rounded-lg hover:bg-accent"><ChevronLeft className="w-5 h-5" /></button>
        <div className="text-center">
          <h1 className="font-display font-bold text-lg">{new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</h1>
          <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium', settings?.mode === 'cut' ? 'bg-red-500/10 text-red-500' : settings?.mode === 'bulk' ? 'bg-blue-500/10 text-blue-500' : 'bg-primary/10 text-primary')}>
            {settings?.mode?.toUpperCase?.() ?? 'CUT'}
          </span>
        </div>
        <button onClick={() => changeDate(1)} className="p-2 rounded-lg hover:bg-accent"><ChevronRight className="w-5 h-5" /></button>
      </div>
      {partnership?.status === 'accepted' && (
        <div role="group" aria-label="Intake view" className="flex gap-1 rounded-xl bg-muted p-1 mb-4">
          {(['mine', 'partner'] as const).map(v => (
            <button
              key={v}
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={cn(
                'flex-1 rounded-lg py-2 text-sm font-medium',
                view === v ? 'bg-card text-foreground' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {v === 'mine' ? 'Mine' : 'Partner'}
            </button>
          ))}
        </div>
      )}
      {view === 'partner' ? (
        <div data-partner-totals className="bg-card rounded-2xl p-4 mb-4" style={{ boxShadow: 'var(--shadow-md)' }}>
          <p className="text-xs font-medium text-muted-foreground mb-2">{partnerDay?.partnerName ?? 'Partner'}</p>
          {partnerTargets ? (
            <div className="space-y-3">
              <MacroBar kind="cal" value={partnerTotals.cal} target={partnerTargets.calorieMax} cutDeficit={partnerTargets.cutDeficit} ideal={partnerTargets.calorieMax - partnerTargets.cutDeficit} label="Calories" color="bg-primary" />
              <MacroBar kind="protein" value={partnerTotals.proteinG} target={partnerTargets.proteinTarget} label="Protein" unit="g" min={partnerTargets.proteinMin} color="bg-macro-protein" />
              <MacroBar kind="fat" value={partnerTotals.fatG} target={partnerTargets.fatMin} label="Fat (g) min" color="bg-macro-fat" />
              <MacroBar kind="carbs" value={partnerTotals.carbG} target={partnerTargets.carbTarget} label="Carbs (g)" color="bg-macro-carb" />
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2 text-center">
              <div><p className="font-mono text-lg font-medium">{Math.round(partnerTotals.cal)}</p><p className="text-[10px] text-muted-foreground">cal</p></div>
              <div><p className="font-mono text-lg font-medium">{Math.round(partnerTotals.proteinG)}g</p><p className="text-[10px] text-muted-foreground">protein</p></div>
              <div><p className="font-mono text-lg font-medium">{Math.round(partnerTotals.carbG)}g</p><p className="text-[10px] text-muted-foreground">carbs</p></div>
              <div><p className="font-mono text-lg font-medium">{Math.round(partnerTotals.fatG)}g</p><p className="text-[10px] text-muted-foreground">fat</p></div>
            </div>
          )}
        </div>
      ) : targets && (
        <div className="bg-card rounded-2xl p-4 space-y-3 mb-4" style={{ boxShadow: 'var(--shadow-md)' }}>
          <MacroBar kind="cal" value={totals.cal} target={targets.calorieMax} cutDeficit={targets.cutDeficit} ideal={targets.calorieMax - targets.cutDeficit} label="Calories" color="bg-primary" />
          <MacroBar kind="protein" value={totals.proteinG} target={targets.proteinTarget} label="Protein" unit="g" min={targets.proteinMin} color="bg-macro-protein" />
          <MacroBar kind="fat" value={totals.fatG} target={targets.fatMin} label="Fat (g) min" color="bg-macro-fat" />
          <MacroBar kind="carbs" value={totals.carbG} target={targets.carbTarget} label="Carbs (g)" color="bg-macro-carb" />
        </div>
      )}
      <div className="space-y-2 mb-4" data-entry-list>
        {view === 'partner' ? (
          partnerEntries.length === 0 ? (
            <p className="text-center text-muted-foreground text-sm py-8">No food logged</p>
          ) : (
            partnerEntries.map(e => {
              const n = calcEntryNutrition({ multiplier: e?.multiplier ?? 1, amountG: e?.amountG ?? null, food: e?.food ?? EMPTY_FOOD })
              const label = e?.food?.name ?? 'entry'
              return (
                <div key={e.id} className="w-full bg-card rounded-xl p-3 flex items-center gap-2" style={{ boxShadow: 'var(--shadow-sm)' }}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="font-medium text-sm truncate">{e?.food?.name ?? 'Unknown'}</p>
                      {e.coopGroupId ? <CoopBadge /> : null}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {e.multiplier !== 1 ? `${e.multiplier}x · ` : ''}{Math.round(e?.amountG ?? e?.food?.typicalG ?? 0)}g · {Math.round(n.cal)} cal · {Math.round(n.proteinG)}g P
                    </p>
                  </div>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <button
                        aria-label={`Remove ${label}`}
                        className="shrink-0 rounded-lg border border-border p-2 text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Remove this entry?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This removes {label} from your partner&apos;s log. Your own copy stays.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => deletePartnerEntry(e.id)}>Remove</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )
            })
          )
        ) : (
          entries.map(e => {
            const n = calcEntryNutrition({ multiplier: e?.multiplier ?? 1, amountG: e?.amountG ?? null, food: e?.food ?? EMPTY_FOOD })
            return (
              <button key={e.id} onClick={() => setDetailEntry(e)} className="w-full text-left bg-card rounded-xl p-3 flex items-center justify-between" style={{ boxShadow: 'var(--shadow-sm)' }}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="font-medium text-sm truncate">{e?.food?.name ?? 'Unknown'}</p>
                    {e.coopGroupId ? <CoopBadge /> : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {e.multiplier !== 1 ? `${e.multiplier}x · ` : ''}{Math.round(e?.amountG ?? e?.food?.typicalG ?? 0)}g · {Math.round(n.cal)} cal · {Math.round(n.proteinG)}g P
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            )
          })
        )}
      </div>
      {view !== 'partner' && suggested.length > 0 && (
        <div className="mb-4" data-suggested-strip>
          <p className="text-xs font-medium text-muted-foreground mb-2">Suggested</p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {suggested.map(f => (
              <button key={f.id} onClick={() => addEntry(f)} className="shrink-0 rounded-xl bg-card border border-border px-3 py-2 text-left hover:bg-accent" style={{ boxShadow: 'var(--shadow-sm)' }}>
                <p className="text-sm font-medium truncate max-w-[9rem]">{f.name}</p>
                <p className="text-[10px] text-muted-foreground">{f.count}× · {Math.round(f.typicalG)}g</p>
              </button>
            ))}
          </div>
        </div>
      )}
      {view !== 'partner' && (
        <div data-add-food-bar className="sticky-above-nav z-40 bg-background pt-2">
          <div className="flex gap-2">
            <button onClick={() => setShowAdd(true)} className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground py-3 font-medium hover:bg-primary/90"><Plus className="w-5 h-5" /> Add Food</button>
            <Link href="/scan" className="flex items-center justify-center rounded-xl bg-card border border-border px-4 py-3 hover:bg-accent"><Camera className="w-5 h-5" /></Link>
          </div>
        </div>
      )}
      {detailEntry && (() => {
        const e = detailEntry
        const n = calcEntryNutrition({ multiplier: e.multiplier ?? 1, amountG: e.amountG ?? null, food: e.food })
        return (
          <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => setDetailEntry(null)}>
            <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[80dvh] overflow-y-auto p-4 pb-6 space-y-4" onClick={ev => ev.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-lg truncate">{e.food?.name ?? 'Unknown'}</h2>
                <button onClick={() => setDetailEntry(null)}><X className="w-5 h-5 text-muted-foreground" /></button>
              </div>
              <p className="text-sm text-muted-foreground">
                {e.multiplier !== 1 ? `${e.multiplier}x · ` : ''}{Math.round(e.amountG ?? e.food?.typicalG ?? 0)}g serving
              </p>
              <div className="rounded-xl bg-muted/50 p-4 grid grid-cols-4 gap-2 text-center">
                <div><p className="font-mono text-lg font-medium">{Math.round(n.cal)}</p><p className="text-[10px] text-muted-foreground">cal</p></div>
                <div><p className="font-mono text-lg font-medium text-blue-500">{Math.round(n.proteinG)}g</p><p className="text-[10px] text-muted-foreground">protein</p></div>
                <div><p className="font-mono text-lg font-medium text-orange-500">{Math.round(n.carbG)}g</p><p className="text-[10px] text-muted-foreground">carbs</p></div>
                <div><p className="font-mono text-lg font-medium text-yellow-500">{Math.round(n.fatG)}g</p><p className="text-[10px] text-muted-foreground">fat</p></div>
              </div>
              <div className="rounded-xl border border-border p-3 space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Multiplier</span><span className="font-mono">{e.multiplier ?? 1}x</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Weight</span><span className="font-mono">{Math.round(e.amountG ?? e.food?.typicalG ?? 0)}g</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Per {Math.round(e.food?.amountG ?? 100)}g</span><span className="font-mono">{Math.round(e.food?.cal ?? 0)} cal</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Typical serving</span><span className="font-mono">{Math.round(e.food?.typicalG ?? 0)}g</span></div>
              </div>
              <div className="flex gap-2">
                <button onClick={() => startEdit(e)} className="flex-1 rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2 hover:bg-primary/90"><Pencil className="w-4 h-4" /> Edit</button>
                <button onClick={() => deleteEntry(e.id)} className="flex-1 rounded-xl border border-destructive text-destructive py-3 font-medium flex items-center justify-center gap-2 hover:bg-destructive/10"><Trash2 className="w-4 h-4" /> Remove</button>
              </div>
            </div>
          </div>
        )
      })()}
      {showAdd && (
        <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={closeAddSheet}>
          <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[80dvh] flex flex-col" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            {selectedFood ? (
              <div className="p-4 pb-6 space-y-4 overflow-y-auto">
                <div className="flex items-center gap-2">
                  <button onClick={() => { if (editingEntry) closeAddSheet(); else setSelectedFood(null) }} className="p-1 rounded-lg hover:bg-accent"><ChevronLeft className="w-5 h-5" /></button>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">{selectedFood.name}</p>
                    <p className="text-xs text-muted-foreground">{Math.round(selectedFood.typicalG)}g typical · {Math.round((selectedFood.cal / (selectedFood.amountG || 1)) * selectedFood.typicalG)} cal</p>
                  </div>
                  <button onClick={closeAddSheet}><X className="w-5 h-5 text-muted-foreground" /></button>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Multiplier</label>
                  <div className="flex gap-2 mt-1">
                    {(() => { let presets: number[] = [0.5, 1, 2]; try { presets = JSON.parse(selectedFood?.presets ?? '[0.5,1,2]') } catch {} return presets })().map((p: number) => (
                      <button key={p} onClick={() => setMultInput(String(p))} className={cn('text-xs px-3 py-2 rounded-lg', parseFloat(multInput) === p ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-primary/20 hover:text-primary')}>{p}x</button>
                    ))}
                    <input type="number" inputMode="decimal" value={multInput} onChange={e => setMultInput(e.target.value)}
                      className="flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring" placeholder="e.g. 3.5" />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Weight (g)</label>
                  <input type="number" inputMode="decimal" value={weightInput} onChange={e => setWeightInput(e.target.value)}
                    className="w-full mt-1 rounded-lg border border-input bg-background px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
                  <p className="text-[10px] text-muted-foreground mt-1">Defaults to typical serving ({Math.round(selectedFood.typicalG)}g)</p>
                </div>
                {partnership?.status === 'accepted' && !editingEntry && (
                  <div role="radiogroup" aria-labelledby="coop-recipient-label" className="space-y-1.5" onKeyDown={onRecipientKeyDown}>
                    <p id="coop-recipient-label" className="text-xs text-muted-foreground">Who is this for?</p>
                    <div className="flex gap-2">
                      {recipientOptions(partnership.partnerName).map((option, index) => (
                        <button
                          key={option.value}
                          ref={el => { recipientRefs.current[index] = el }}
                          type="button"
                          role="radio"
                          aria-checked={recipient === option.value}
                          tabIndex={recipient === option.value ? 0 : -1}
                          onClick={() => setRecipient(option.value)}
                          className={cn('flex-1 text-xs px-3 py-2 rounded-lg', recipient === option.value ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-primary/20 hover:text-primary')}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {(() => {
                  const n = calcEntryNutrition({ multiplier: parseFloat(multInput) || 1, amountG: parseFloat(weightInput) || selectedFood.typicalG, food: selectedFood })
                  return (
                    <div className="rounded-xl bg-muted/50 p-3 grid grid-cols-4 gap-2 text-center">
                      <div><p className="font-mono text-sm font-medium">{Math.round(n.cal)}</p><p className="text-[10px] text-muted-foreground">cal</p></div>
                      <div><p className="font-mono text-sm font-medium text-blue-500">{Math.round(n.proteinG)}g</p><p className="text-[10px] text-muted-foreground">protein</p></div>
                      <div><p className="font-mono text-sm font-medium text-orange-500">{Math.round(n.carbG)}g</p><p className="text-[10px] text-muted-foreground">carbs</p></div>
                      <div><p className="font-mono text-sm font-medium text-yellow-500">{Math.round(n.fatG)}g</p><p className="text-[10px] text-muted-foreground">fat</p></div>
                    </div>
                  )
                })()}
                <button onClick={editingEntry ? confirmEdit : confirmAdd} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2 hover:bg-primary/90">{editingEntry ? <Save className="w-5 h-5" /> : <Plus className="w-5 h-5" />} {editingEntry ? 'Save Changes' : 'Add to Log'}</button>
              </div>
            ) : (
              <>
                <div className="p-4 border-b border-border flex items-center gap-2">
                  <Search className="w-4 h-4 text-muted-foreground" />
                  <input autoFocus type="text" placeholder="Search foods..." value={search} onChange={e => setSearch(e.target.value)} onFocus={() => scrollContainerToTop(searchListRef.current)} className="flex-1 bg-transparent text-sm focus:outline-none" />
                  <button onClick={closeAddSheet}><X className="w-5 h-5 text-muted-foreground" /></button>
                </div>
                <div ref={searchListRef} className="overflow-y-auto flex-1 p-2 pb-32" style={{ WebkitOverflowScrolling: 'touch' }}>
                  {filteredFoods.map(f => (
                    <div key={f.id} className="p-3 hover:bg-accent active:bg-accent rounded-xl cursor-pointer" onClick={() => selectFood(f)}>
                      <p className="font-medium text-sm">{f.name}</p>
                      <p className="text-xs text-muted-foreground">{Math.round(f.typicalG)}g · {Math.round((f.cal / (f.amountG || 1)) * f.typicalG)} cal</p>
                    </div>
                  ))}
                  {filteredFoods.length === 0 && <p className="text-center text-muted-foreground text-sm py-8">No foods found</p>}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
