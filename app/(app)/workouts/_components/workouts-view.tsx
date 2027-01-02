'use client'
import { useState, useEffect, useRef, type KeyboardEvent } from 'react'
import { Plus, Play, Trash2, Dumbbell, Clock, X, ChevronDown, ChevronUp, History, Users } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import type { PartnerState } from '@/lib/partner'

const EST_WORK_SEC = 45

type StartWith = 'me' | 'coop'

// `me` omits the coop key entirely, which is the shape the route already treats as a solo start.
const startOptions = (partnerName: string | null) => [
  { value: 'me' as const, label: 'Just me' },
  { value: 'coop' as const, label: `With ${partnerName ?? 'partner'}` },
]

// The roving tabindex leaves one tab stop, so the arrow keys must carry the selection and the
// focus. Without them the other radio is unreachable from a keyboard.
const startStep = (key: string): number =>
  key === 'ArrowRight' || key === 'ArrowDown' ? 1 : key === 'ArrowLeft' || key === 'ArrowUp' ? -1 : 0

export function WorkoutsView() {
  const [templates, setTemplates] = useState<any[]>([])
  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [selectedExercises, setSelectedExercises] = useState<any[]>([])
  const [allExercises, setAllExercises] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<any>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null)
  const [partner, setPartner] = useState<PartnerState | null>(null)
  const [partnerActiveSessionId, setPartnerActiveSessionId] = useState<string | null>(null)
  const [joining, setJoining] = useState(false)
  const [startWith, setStartWith] = useState<StartWith>('me')
  const [presets, setPresets] = useState<any[]>([])
  const startRefs = useRef<Array<HTMLButtonElement | null>>([])
  const presetStartRef = useRef(false)
  const router = useRouter()

  const onStartKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = startStep(event.key)
    if (step === 0) return
    event.preventDefault()
    const options = startOptions(partner?.partnerName ?? null)
    const current = options.findIndex(option => option.value === startWith)
    const next = (current + step + options.length) % options.length
    setStartWith(options[next].value)
    startRefs.current[next]?.focus()
  }

  useEffect(() => {
    Promise.all([fetch('/api/workouts'), fetch('/api/exercises')]).then(async ([t, e]) => {
      if (t.ok) setTemplates(await t.json())
      if (e.ok) setAllExercises(await e.json())
      setLoading(false)
    })
  }, [])

  useEffect(() => {
    // A rejected or failed read leaves both values null, so the template list still renders and no
    // join control shows. Read once on mount: the join path reports its own conflict.
    fetch('/api/partner')
      .then(async (r) => (r.ok ? r.json() : null))
      .then((body) => {
        setPartner(body?.partnership ?? null)
        setPartnerActiveSessionId(body?.partnerActiveSessionId ?? null)
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    // A failed read leaves the list empty, so the template list still renders and no section shows.
    fetch('/api/coop-presets')
      .then(async (r) => (r.ok ? r.json() : []))
      .then((body) => setPresets(Array.isArray(body) ? body : []))
      .catch(() => {})
  }, [])

  const startSession = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.ok) { const s = await res.json(); router.push(`/session/${s.id}`); return }
    if (res.status !== 409) return
    const data = await res.json()
    // A coop 409 carries no sessionId, so an unguarded push would open /session/undefined.
    if (typeof data?.sessionId === 'string' && data.sessionId) {
      toast.error('You already have an active workout')
      router.push(`/session/${data.sessionId}`)
      return
    }
    toast.error(typeof data?.error === 'string' && data.error ? data.error : 'Failed to start workout')
  }

  const withCoop = (body: Record<string, unknown>) =>
    startWith === 'coop' ? { ...body, coop: true } : body

  const startPreset = async (presetId: string) => {
    // A second tap while the first POST is in flight would create a second pair of sessions.
    if (presetStartRef.current) return
    presetStartRef.current = true
    try {
      await startSession({ coopPresetId: presetId })
    } finally {
      presetStartRef.current = false
    }
  }

  const deletePreset = async (presetId: string, presetName: string) => {
    if (!window.confirm(`Delete the shared preset "${presetName}"?`)) return
    const res = await fetch(`/api/coop-presets/${presetId}`, { method: 'DELETE' })
    if (!res.ok) {
      toast.error('Could not delete the shared preset')
      return
    }
    setPresets((prev) => prev.filter((preset) => preset?.id !== presetId))
  }

  const joinPartnerWorkout = async (sessionId: string) => {
    // A second tap while the first POST is in flight would create a second twin session and orphan
    // one. Mobile guards the same control with startMutation.isPending.
    if (joining) return
    setJoining(true)
    try {
      const res = await fetch('/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId }) })
      if (res.ok) { const s = await res.json(); router.push(`/session/${s.id}`) }
      else if (res.status === 409) {
        const data = await res.json()
        // A 409 body without a string sessionId would push /session/undefined. Mobile checks the
        // same field before it navigates.
        if (typeof data?.sessionId === 'string' && data.sessionId) {
          toast.error('You already have an active workout')
          router.push(`/session/${data.sessionId}`)
        } else toast.error('Failed to join workout')
      } else toast.error('Failed to join workout')
    } catch {
      toast.error('Failed to join workout')
    } finally {
      setJoining(false)
    }
  }

  const openDetail = async (templateId: string) => {
    setDetailLoading(true)
    setExpandedHistory(null)
    const res = await fetch(`/api/workouts/${templateId}?history=true`)
    if (res.ok) setDetail(await res.json())
    else toast.error('Failed to load workout')
    setDetailLoading(false)
  }

  const estMinutes = (template: any) => {
    const sets = (template?.exercises ?? []).reduce((sum: number, e: any) => sum + (e?.sets ?? 0), 0)
    return Math.max(1, Math.round((sets * EST_WORK_SEC) / 60))
  }

  const createTemplate = async () => {
    if (!name) return
    const res = await fetch('/api/workouts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, exercises: selectedExercises.map((e: any) => ({ exerciseId: e.id, sets: e.defaultSets ?? 3, reps: e.defaultReps ?? 10, weight: 0 })) }) })
    if (res.ok) { const t = await res.json(); setTemplates(prev => [t, ...prev]); setShowCreate(false); setName(''); setSelectedExercises([]) }
  }

  const deleteTemplate = async (id: string) => {
    await fetch(`/api/workouts/${id}`, { method: 'DELETE' })
    setTemplates(prev => prev.filter(t => t.id !== id))
  }

  const grouped = (allExercises ?? []).reduce((acc: any, ex: any) => {
    const bp = ex?.bodyPart ?? 'other'
    if (!acc[bp]) acc[bp] = []
    acc[bp].push(ex)
    return acc
  }, {} as Record<string, any[]>)

  return (
    <div className="max-w-lg mx-auto px-4 pt-4">
      <div className="flex items-center justify-between mb-4">
        <h1 className="font-display font-bold text-xl">Workouts</h1>
        <button onClick={() => setShowCreate(true)} className="p-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90"><Plus className="w-5 h-5" /></button>
      </div>
      {partner?.status === 'accepted' && (
        <div role="radiogroup" aria-label="Who is this workout for?" className="flex gap-2 mb-3" onKeyDown={onStartKeyDown}>
          {startOptions(partner.partnerName).map((option, index) => (
            <button
              key={option.value}
              ref={el => { startRefs.current[index] = el }}
              type="button"
              role="radio"
              aria-checked={startWith === option.value}
              tabIndex={startWith === option.value ? 0 : -1}
              onClick={() => setStartWith(option.value)}
              className={cn('flex-1 text-xs px-3 py-2 rounded-lg', startWith === option.value ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-primary/20 hover:text-primary')}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
      {partner?.status === 'accepted' && partnerActiveSessionId && (
        <button onClick={() => joinPartnerWorkout(partnerActiveSessionId)} disabled={joining} className="w-full mb-3 rounded-xl border border-border bg-card py-3 font-medium flex items-center justify-center gap-2 hover:bg-accent disabled:opacity-50">
          <Users className="w-4 h-4" /> Join partner&apos;s workout
        </button>
      )}
      {(templates ?? []).map((t: any) => (
        <div key={t.id} className="bg-card rounded-xl p-4 mb-3 flex items-center justify-between" style={{ boxShadow: 'var(--shadow-sm)' }}>
          <button onClick={() => openDetail(t.id)} className="flex-1 min-w-0 text-left">
            <p className="font-medium">{t?.name}</p>
            <p className="text-xs text-muted-foreground">{t?.exercises?.length ?? 0} exercises · ~{estMinutes(t)} min</p>
          </button>
          <div className="flex gap-1">
            <button onClick={() => startSession(withCoop({ templateId: t.id }))} className="p-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20"><Play className="w-4 h-4" /></button>
            <button onClick={() => deleteTemplate(t.id)} className="p-2 rounded-lg text-muted-foreground hover:text-destructive"><Trash2 className="w-4 h-4" /></button>
          </div>
        </div>
      ))}
      {!loading && templates.length === 0 && (
        <div className="text-center py-12 text-muted-foreground"><Dumbbell className="w-12 h-12 mx-auto mb-3 opacity-30" /><p>No workout templates yet</p></div>
      )}
      {presets.length > 0 && (
        <div className="mt-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-2">Shared presets</p>
          {presets.map((preset: any) => (
            <div key={preset?.id} className="bg-card rounded-xl p-4 mb-3 flex items-center justify-between border border-border">
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{preset?.name}</p>
                <p className="text-xs text-muted-foreground">{preset?.entries?.length ?? 0} entries</p>
              </div>
              <div className="flex gap-1">
                <button onClick={() => startPreset(preset?.id)} aria-label={`Start ${preset?.name}`} className="p-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20"><Play className="w-4 h-4" /></button>
                <button onClick={() => deletePreset(preset?.id, preset?.name)} aria-label={`Delete ${preset?.name}`} className="p-2 rounded-lg text-muted-foreground hover:text-destructive"><Trash2 className="w-4 h-4" /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <button onClick={() => startSession(withCoop({ name: 'Quick Workout' }))} className="w-full mt-4 rounded-xl border border-border py-3 font-medium text-center hover:bg-accent flex items-center justify-center gap-2"><Play className="w-4 h-4" /> Start Empty Workout</button>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => setShowCreate(false)}>
          <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            <div className="p-4 border-b border-border">
              <h2 className="font-display font-bold text-lg">New Template</h2>
              <input type="text" placeholder="Name" value={name} onChange={e => setName(e.target.value)} className="w-full mt-2 rounded-xl border border-input bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {selectedExercises.length > 0 && <div className="mb-3">{selectedExercises.map((ex: any, i: number) => (
                <div key={i} className="flex items-center justify-between py-1.5 px-3 bg-muted rounded-lg mb-1"><span className="text-sm">{ex?.name}</span><button onClick={() => setSelectedExercises(p => p.filter((_, j) => j !== i))}><Trash2 className="w-3 h-3" /></button></div>
              ))}</div>}
              {Object.entries(grouped).map(([bp, exs]: [string, any]) => (
                <div key={bp} className="mb-3"><p className="text-xs font-medium text-muted-foreground uppercase mb-1">{bp}</p>
                  {(exs as any[]).map((ex: any) => (
                    <button key={ex.id} onClick={() => setSelectedExercises(p => [...p, ex])} className="w-full text-left py-2 px-3 hover:bg-accent rounded-lg text-sm flex items-center justify-between"><span>{ex?.name}</span><Plus className="w-3 h-3 text-muted-foreground" /></button>
                  ))}
                </div>
              ))}
            </div>
            <div className="p-4 border-t border-border"><button onClick={createTemplate} disabled={!name || selectedExercises.length === 0} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium disabled:opacity-50">Create Template</button></div>
          </div>
        </div>
      )}

      {(detail || detailLoading) && (
        <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => { if (!detailLoading) setDetail(null) }}>
          <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            <div className="p-4 border-b border-border flex items-center justify-between">
              <div className="min-w-0">
                <h2 className="font-display font-bold text-lg truncate">{detail?.name ?? 'Workout'}</h2>
                <p className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                  <Dumbbell className="w-3 h-3" /><span>{detail?.exercises?.length ?? 0} exercises</span>
                  <Clock className="w-3 h-3" /><span>~{estMinutes(detail)} min est.</span>
                </p>
              </div>
              <button onClick={() => setDetail(null)}><X className="w-5 h-5 text-muted-foreground" /></button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 pb-8" style={{ WebkitOverflowScrolling: 'touch' }}>
              {detailLoading ? (
                <p className="text-center text-muted-foreground text-sm py-8">Loading...</p>
              ) : (detail?.exercises ?? []).length === 0 ? (
                <p className="text-center text-muted-foreground text-sm py-8">No exercises in this workout</p>
              ) : (detail?.exercises ?? []).map((te: any, i: number) => {
                const exName = te?.exercise?.name ?? 'Exercise'
                const exBodyPart = te?.exercise?.bodyPart
                const isOpen = expandedHistory === te?.exerciseId
                const history: any[] = te?.history ?? []
                return (
                  <div key={te?.id ?? i} className="rounded-xl border border-border bg-background p-3 mb-2.5">
                    <div className="flex items-center justify-between">
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{exName}</p>
                        {exBodyPart && <p className="text-[11px] text-muted-foreground capitalize">{exBodyPart}</p>}
                      </div>
                      <span className="text-xs font-medium text-primary whitespace-nowrap">{te?.sets ?? 0}×{te?.reps ?? 0}</span>
                    </div>

                    <button onClick={() => setExpandedHistory(isOpen ? null : te?.exerciseId)}
                      className="mt-2 w-full flex items-center justify-between text-[11px] text-muted-foreground hover:text-foreground">
                      <span className="flex items-center gap-1"><History className="w-3 h-3" /> Last {history.length || 0} times</span>
                      {isOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                    {isOpen && (
                      <div className="mt-2 space-y-1.5">
                        {history.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">No history for this exercise yet</p>
                        ) : history.map((h: any, hi: number) => (
                          <div key={h?.sessionId ?? hi} className={cn('rounded-lg bg-muted/60 p-2', hi === 0 && 'border border-primary/30')}>
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-[11px] font-medium">
                                {new Date(h?.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}{hi === 0 ? ' · latest' : ''}
                              </span>
                              {h?.durationSec && <span className="text-[10px] text-muted-foreground">{Math.round(h.durationSec / 60)}m</span>}
                            </div>
                            <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                              {(h?.sets ?? []).map((s: any, si: number) => (
                                <span key={si} className="text-[10px] text-muted-foreground">{s?.weight ?? 0}lb × {s?.reps ?? 0}</span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {!detailLoading && detail && (
              <div className="p-4 border-t border-border">
                <button onClick={() => { startSession(withCoop({ templateId: detail.id })); setDetail(null) }}
                  className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2 hover:bg-primary/90">
                  <Play className="w-4 h-4" /> Start Workout
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
