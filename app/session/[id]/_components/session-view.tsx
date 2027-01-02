'use client'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Plus, Timer, Square, ChevronLeft, ChevronUp, ChevronDown, X, Trash2, Search } from 'lucide-react'
import { toast } from 'sonner'
import { cn, formatRestClock, restRemainingSec, scrollContainerToTop } from '@/lib/utils'
import { SafeNumber } from '@/components/safe-format'

const REST_PRESETS = [30, 60, 90, 120, 180]
const POLL_INTERVAL_MS = 3000

export function SessionView({ sessionId }: { sessionId: string }) {
  const [session, setSession] = useState<any>(null)
  const [elapsed, setElapsed] = useState(0)
  const [selectedRestDuration, setSelectedRestDuration] = useState(90)
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)
  const [showExercisePicker, setShowExercisePicker] = useState(false)
  const [showTemplatePrompt, setShowTemplatePrompt] = useState(false)
  const [showPresetPrompt, setShowPresetPrompt] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [allExercises, setAllExercises] = useState<any[]>([])
  const [exerciseSearch, setExerciseSearch] = useState('')
  const [templateChanged, setTemplateChanged] = useState(false)
  // The clock is seeded with 0 and set inside the effect: Date.now() in a state initialiser runs
  // during SSR and again on the client, which is a hydration mismatch.
  const [nowMs, setNowMs] = useState(0)
  const router = useRouter()

  const requestRef = useRef<AbortController | null>(null)
  const inFlightRef = useRef(false)
  // The rest PUT holds its own flag. One shared boolean cannot work: a poll GET that settles first
  // clears it, and the PUT's finally would then restore the stale value and stop the poll for good.
  const writeInFlightRef = useRef(false)
  const searchListRef = useRef<HTMLDivElement>(null)
  const [notFound, setNotFound] = useState(false)

  // The rest countdown is derived from the persisted start, so a refresh restores it and no
  // per-second write is needed. nowMs is 0 until the effect runs, and a 0 clock reads as an
  // enormous countdown.
  const restRemaining = nowMs > 0
    ? restRemainingSec(session?.restStartedAt, session?.restDurationSec, nowMs)
    : 0

  const fetchSession = useCallback(async () => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    inFlightRef.current = true
    try {
      const res = await fetch(`/api/sessions/${sessionId}`, { signal: controller.signal })
      if (res.ok) setSession(await res.json())
      else if (res.status === 404) setNotFound(true)
    } catch {
      // A superseded, aborted or failed request keeps the last rendered session.
    } finally {
      if (requestRef.current === controller) inFlightRef.current = false
    }
  }, [sessionId])

  useEffect(() => { fetchSession() }, [fetchSession])
  useEffect(() => () => { requestRef.current?.abort() }, [])

  const finished = Boolean(session?.finishedAt)
  useEffect(() => {
    if (finished || notFound) return
    // Skip a tick while a request is still in flight: aborting it would starve a poll slower than
    // the interval and live updates would never land.
    const i = setInterval(() => {
      if (inFlightRef.current || writeInFlightRef.current) return
      fetchSession()
    }, POLL_INTERVAL_MS)
    return () => clearInterval(i)
  }, [fetchSession, finished, notFound])
  useEffect(() => {
    if (!session?.startedAt) return
    const startedMs = new Date(session.startedAt).getTime()
    const update = () => setElapsed(Math.floor((Date.now() - startedMs) / 1000))
    update()
    const i = setInterval(update, 1000)
    return () => clearInterval(i)
  }, [session?.startedAt])
  const prevRestRemaining = useRef(0)
  // Set when a local action stops the timer, so the drop to zero reads as a stop and not as a
  // completion. Without it a cancel fires "Rest timer done!" for a timer the user just stopped.
  const restCancelledRef = useRef(false)
  useEffect(() => {
    if (prevRestRemaining.current > 0 && restRemaining === 0) {
      if (restCancelledRef.current) {
        restCancelledRef.current = false
      } else if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Rest timer done!', { body: 'Time for your next set' })
      }
    }
    prevRestRemaining.current = restRemaining
  }, [restRemaining])

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission()
    }
  }, [])

  useEffect(() => {
    // The clock is set from a timer callback, not from the effect body, so the effect subscribes
    // and does not call setState synchronously.
    const tick = () => setNowMs(Date.now())
    const first = setTimeout(tick, 0)
    const i = setInterval(tick, 1000)
    return () => {
      clearTimeout(first)
      clearInterval(i)
    }
  }, [])

  useEffect(() => {
    if (!showExercisePicker) return
    let cancelled = false
    ;(async () => {
      const res = await fetch('/api/exercises')
      if (res.ok && !cancelled) setAllExercises(await res.json())
    })()
    return () => { cancelled = true }
  }, [showExercisePicker])

  // A poll that lands mid-write returns the row the write has not committed, so the write holds
  // its own in-flight flag and the tick skips until it settles.
  const writeRest = async (body: Record<string, unknown>) => {
    writeInFlightRef.current = true
    try {
      const res = await fetch(`/api/sessions/${sessionId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) throw new Error(`rest write failed with ${res.status}`)
    } finally {
      writeInFlightRef.current = false
    }
  }

  const startRest = async (duration: number) => {
    const restStartedAt = new Date().toISOString()
    const previousStartedAt = session?.restStartedAt ?? null
    const previousDurationSec = session?.restDurationSec ?? null
    restCancelledRef.current = false
    // Optimistic: the next poll confirms the row, and a refresh restores it from the row.
    setSession((prev: any) => (prev ? { ...prev, restStartedAt, restDurationSec: duration } : prev))
    try {
      await writeRest({ restStartedAt, restDurationSec: duration })
    } catch {
      // The row was never written, so the card must go back to what the server holds.
      restCancelledRef.current = previousStartedAt === null
      setSession((prev: any) => (prev ? { ...prev, restStartedAt: previousStartedAt, restDurationSec: previousDurationSec } : prev))
      toast.error('Could not start the rest timer')
    }
  }

  const cancelRest = async () => {
    const previousStartedAt = session?.restStartedAt ?? null
    const previousDurationSec = session?.restDurationSec ?? null
    restCancelledRef.current = true
    setSession((prev: any) => (prev ? { ...prev, restStartedAt: null, restDurationSec: null } : prev))
    try {
      await writeRest({ restStartedAt: null, restDurationSec: null })
    } catch {
      // The row still holds the timer, so the countdown goes back up.
      restCancelledRef.current = false
      setSession((prev: any) => (prev ? { ...prev, restStartedAt: previousStartedAt, restDurationSec: previousDurationSec } : prev))
      toast.error('Could not cancel the rest timer')
    }
  }

  const toggleSet = async (setLog: any) => {
    const newCompleted = !setLog.completed
    await fetch(`/api/sessions/${sessionId}/sets`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setId: setLog.id, completed: newCompleted, weight: setLog.weight, reps: setLog.reps }),
    })
    if (newCompleted) {
      // Await the write before the poll: a GET that lands first returns the row the PUT has not
      // committed, and the timer disappears until the next 3000 ms tick.
      await startRest(selectedRestDuration)
    }
    fetchSession()
  }

  const togglePartnerSet = async (setLog: any) => {
    if (finished) return
    // Only the completed flag: a stale local weight or rep count must not overwrite the partner's.
    await fetch(`/api/sessions/${sessionId}/sets`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ partnerSetId: setLog.id, completed: !setLog.completed }),
    })
    fetchSession()
  }

  const updateSet = async (setLog: any, field: string, value: number) => {
    await fetch(`/api/sessions/${sessionId}/sets`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setId: setLog.id, [field]: value }),
    })
    fetchSession()
  }

  // The partner's set lives on the partner's session, so the write goes to the partner route and
  // the route mirrors it onto the caller's twin set.
  const updatePartnerSet = async (setLog: any, field: string, value: number) => {
    await fetch(`/api/sessions/${sessionId}/partner/sets`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setId: setLog.id, [field]: value }),
    })
    fetchSession()
  }

  const addSet = async (exerciseId: string) => {
    const exSets = (session?.setLogs ?? []).filter((s: any) => s?.exerciseId === exerciseId)
    const lastSet = exSets[exSets.length - 1]
    await fetch(`/api/sessions/${sessionId}/sets`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exerciseId, setNumber: (lastSet?.setNumber ?? 0) + 1, weight: lastSet?.weight ?? 0, reps: lastSet?.reps ?? 10 }),
    })
    fetchSession()
  }

  const addExercise = async (exercise: any) => {
    await fetch(`/api/sessions/${sessionId}/sets`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exerciseId: exercise.id, setNumber: 1, weight: 0, reps: exercise.defaultReps ?? 10 }),
    })
    setShowExercisePicker(false)
    setExerciseSearch('')
    fetchSession()
  }

  const removeExercise = async (exerciseId: string, name: string) => {
    if (!window.confirm(`Remove "${name}" and all its sets from this workout?`)) return
    await fetch(`/api/sessions/${sessionId}/sets?exerciseId=${exerciseId}`, { method: 'DELETE' })
    fetchSession()
  }

  const completeSession = async () => {
    await fetch(`/api/sessions/${sessionId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ finishedAt: new Date().toISOString(), durationSec: elapsed }),
    })
    router.push('/history')
  }

  const currentExerciseIds = () => Array.from(new Set(
    (session?.setLogs ?? []).map((s: any) => s?.exerciseId).filter(Boolean)
  )) as string[]

  const moveExercise = async (exerciseId: string, direction: -1 | 1) => {
    const ids = currentExerciseIds()
    const from = ids.indexOf(exerciseId)
    const to = from + direction
    if (from < 0 || to < 0 || to >= ids.length) return
    const next = [...ids]
    next.splice(from, 1)
    next.splice(to, 0, exerciseId)

    // Reorder locally first so the list moves immediately, then persist.
    const rank = new Map(next.map((id, i) => [id, i]))
    setSession((prev: any) => prev ? {
      ...prev,
      setLogs: [...(prev.setLogs ?? [])].sort((a: any, b: any) => {
        const ra = rank.get(a?.exerciseId) ?? 0
        const rb = rank.get(b?.exerciseId) ?? 0
        return ra !== rb ? ra - rb : (a?.setNumber ?? 0) - (b?.setNumber ?? 0)
      }),
    } : prev)

    const res = await fetch(`/api/sessions/${sessionId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exerciseOrder: next }),
    })
    if (!res.ok) toast.error('Could not save the new exercise order')
    fetchSession()
  }

  const finishWorkout = async () => {
    const completedSets = (session?.setLogs ?? []).filter((s: any) => s?.completed)
    if (completedSets.length === 0) {
      toast.error('Cannot finish an empty workout. Complete at least one set first.')
      return
    }
    // A co-op session offers the shared preset first; the template prompt runs after it.
    if (session?.coopSessionId) {
      setPresetName(session?.name ?? '')
      setShowPresetPrompt(true)
      return
    }
    await continueFinish()
  }

  const continueFinish = async () => {
    if (!session?.templateId) {
      await completeSession()
      return
    }
    const res = await fetch(`/api/workouts/${session.templateId}`)
    if (!res.ok) {
      await completeSession()
      return
    }
    const template = await res.json()
    const templateExerciseIds: string[] = (template?.exercises ?? []).map((ex: any) => ex?.exerciseId)
    const sessionExerciseIds = currentExerciseIds()
    const changed = templateExerciseIds.length !== sessionExerciseIds.length ||
      templateExerciseIds.some((id, i) => id !== sessionExerciseIds[i])
    if (!changed) {
      await completeSession()
      return
    }
    setTemplateChanged(true)
    setShowTemplatePrompt(true)
  }

  const savePresetAndFinish = async () => {
    const res = await fetch('/api/coop-presets', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, name: presetName }),
    })
    // A failed save keeps the prompt open: the session is not finished, so the user can retry.
    if (!res.ok) {
      toast.error('Could not save the shared preset')
      return
    }
    setShowPresetPrompt(false)
    await continueFinish()
  }

  const skipPresetSave = async () => {
    setShowPresetPrompt(false)
    await continueFinish()
  }

  const updateTemplateAndFinish = async () => {
    if (session?.templateId) {
      // Keep each exercise's configured sets/reps/weight; only the order changes.
      const res = await fetch(`/api/workouts/${session.templateId}`)
      const template = res.ok ? await res.json() : null
      const byExercise = new Map<string, any>(
        (template?.exercises ?? []).map((ex: any) => [ex?.exerciseId, ex])
      )
      await fetch(`/api/workouts/${session.templateId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          exercises: currentExerciseIds().map(id => {
            const prev = byExercise.get(id)
            return { exerciseId: id, sets: prev?.sets ?? 3, reps: prev?.reps ?? 10, weight: prev?.weight ?? 0 }
          }),
        }),
      })
    }
    setShowTemplatePrompt(false)
    await completeSession()
  }

  const skipTemplateUpdate = async () => {
    setShowTemplatePrompt(false)
    await completeSession()
  }

  const cancelWorkout = async () => {
    await fetch(`/api/sessions/${sessionId}`, { method: 'DELETE' })
    router.push('/workouts')
  }

  if (!session) return <div className="p-4"><p className="text-muted-foreground">Loading...</p></div>
  const exerciseGroups = (session?.setLogs ?? []).reduce((acc: any, log: any) => {
    const eid = log?.exerciseId ?? 'unknown'
    if (!acc[eid]) acc[eid] = { name: log?.exercise?.name ?? 'Exercise', id: eid, restSeconds: log?.exercise?.restSeconds ?? 90, sets: [] }
    acc[eid].sets.push(log)
    return acc
  }, {} as Record<string, any>)

  const partnerSets = session?.partner?.setLogs ?? []
  const partnerGroups = partnerSets.reduce((acc: any, log: any) => {
    const eid = log?.exerciseId ?? 'unknown'
    if (!acc[eid]) acc[eid] = { name: log?.exercise?.name ?? 'Exercise', id: eid, sets: [] }
    acc[eid].sets.push(log)
    return acc
  }, {} as Record<string, any>)
  const partnerCompleted = partnerSets.filter((s: any) => s?.completed).length
  const partnerRest = nowMs > 0
    ? restRemainingSec(session?.partner?.restStartedAt, session?.partner?.restDurationSec, nowMs)
    : 0

  const filteredExercises = (allExercises ?? []).filter((e: any) =>
    (e?.name ?? '').toLowerCase().includes(exerciseSearch.toLowerCase())
  )
  const exercisesByBodyPart = filteredExercises.reduce((acc: any, e: any) => {
    const bp = e?.bodyPart ?? 'other'
    if (!acc[bp]) acc[bp] = []
    acc[bp].push(e)
    return acc
  }, {} as Record<string, any[]>)

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-24">
      <div className="flex items-center justify-between mb-4">
        <button onClick={() => router.back()} className="p-2 rounded-lg hover:bg-accent"><ChevronLeft className="w-5 h-5" /></button>
        <div className="text-center">
          <p className="font-display font-bold">{session?.name}</p>
          <p className="text-xs text-muted-foreground font-mono">{formatRestClock(elapsed)}</p>
        </div>
        <div className="w-9" />
      </div>

      <div data-testid="rest-timer-card" className="bg-primary/10 border border-primary/20 rounded-2xl p-4 mb-4 text-center">
        <Timer className="w-6 h-6 mx-auto text-primary mb-1" />
        {restRemaining > 0 ? (
          <>
            <p className="text-2xl font-mono font-bold text-primary">{formatRestClock(restRemaining)}</p>
            <p className="text-xs text-muted-foreground">Rest Timer</p>
            <button onClick={cancelRest} className="mt-2 text-xs text-primary hover:underline">Cancel</button>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">Rest Timer</p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
          {REST_PRESETS.map(d => (
            <button key={d} onClick={() => setSelectedRestDuration(d)}
              className={cn('px-3 py-1.5 rounded-full text-xs font-medium transition-colors', selectedRestDuration === d ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent')}>
              {d}s
            </button>
          ))}
        </div>
        <button onClick={() => startRest(selectedRestDuration)} className="mt-3 mx-auto rounded-xl bg-primary text-primary-foreground px-4 py-2 text-sm font-medium flex items-center justify-center gap-2 hover:bg-primary/90">
          <Timer className="w-4 h-4" /> Start Timer
        </button>
      </div>

      {session?.partner && (
        <div data-testid="partner-panel" className="bg-card border border-border rounded-xl p-4 mb-3">
          <div className="flex items-center justify-between mb-3">
            <p className="font-display font-bold">{session.partner.name}</p>
            <div className="text-right">
              {session.partner.restStartedAt && (
                <p className="text-xs font-mono text-primary">
                  {partnerRest > 0 ? formatRestClock(partnerRest) : 'Resting'}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                <SafeNumber value={partnerCompleted} />/<SafeNumber value={partnerSets.length} /> sets
              </p>
            </div>
          </div>
          {Object.values(partnerGroups).map((group: any) => (
            <div key={group.id} className="mb-2">
              <p className="text-xs font-medium text-muted-foreground mb-1">{group.name}</p>
              <div className="space-y-2">
                {(group.sets ?? []).map((set: any) => (
                  <div key={set.id} className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground w-6"><SafeNumber value={set?.setNumber ?? 0} /></span>
                    <input type="number" value={set?.weight ?? 0} onChange={e => updatePartnerSet(set, 'weight', parseFloat(e.target.value) || 0)}
                      className="w-20 rounded-lg border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring" />
                    <span className="text-xs text-muted-foreground">lb ×</span>
                    <input type="number" value={set?.reps ?? 0} onChange={e => updatePartnerSet(set, 'reps', parseInt(e.target.value) || 0)}
                      className="w-16 rounded-lg border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring" />
                    <button
                      type="button"
                      onClick={() => togglePartnerSet(set)}
                      aria-pressed={Boolean(set?.completed)}
                      aria-label={`Mark set ${set?.setNumber ?? 0} complete`}
                      className={cn(
                        'p-2 rounded-lg transition-colors',
                        set?.completed ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent'
                      )}
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {Object.values(exerciseGroups).map((g: any, index: number, groups: any[]) => (
        <div key={g.id} className="bg-card rounded-xl p-4 mb-3" style={{ boxShadow: 'var(--shadow-sm)' }}>
          <div className="flex items-center justify-between mb-3">
            <p className="font-medium">{g?.name}</p>
            <div className="flex items-center gap-1">
              <button onClick={() => moveExercise(g.id, -1)} disabled={index === 0}
                aria-label={`Move ${g?.name} up`}
                className="p-1.5 rounded-lg text-muted-foreground hover:bg-accent disabled:opacity-30 disabled:hover:bg-transparent">
                <ChevronUp className="w-4 h-4" />
              </button>
              <button onClick={() => moveExercise(g.id, 1)} disabled={index === groups.length - 1}
                aria-label={`Move ${g?.name} down`}
                className="p-1.5 rounded-lg text-muted-foreground hover:bg-accent disabled:opacity-30 disabled:hover:bg-transparent">
                <ChevronDown className="w-4 h-4" />
              </button>
              <button onClick={() => removeExercise(g.id, g?.name)} className="p-1.5 rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {(g?.sets ?? []).map((set: any) => (
              <div key={set.id} className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground w-6">{set?.setNumber}</span>
                <input type="number" value={set?.weight ?? 0} onChange={e => updateSet(set, 'weight', parseFloat(e.target.value) || 0)}
                  className="w-20 rounded-lg border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring" />
                <span className="text-xs text-muted-foreground">lb ×</span>
                <input type="number" value={set?.reps ?? 0} onChange={e => updateSet(set, 'reps', parseInt(e.target.value) || 0)}
                  className="w-16 rounded-lg border border-input bg-background px-2 py-1.5 text-sm text-center focus:outline-none focus:ring-1 focus:ring-ring" />
                <button onClick={() => toggleSet(set)}
                  className={cn('p-2 rounded-lg transition-colors', set?.completed ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground hover:bg-accent')}>
                  <Check className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
          <button onClick={() => addSet(g.id)} className="mt-2 flex items-center gap-1 text-xs text-primary hover:underline"><Plus className="w-3 h-3" /> Add Set</button>
        </div>
      ))}

      <button onClick={() => setShowExercisePicker(true)} className="w-full mb-3 rounded-xl border border-dashed border-border text-primary py-3 font-medium flex items-center justify-center gap-2 hover:bg-accent">
        <Plus className="w-4 h-4" /> Add Exercise
      </button>

      <div className="flex gap-2">
        <button onClick={() => setShowCancelConfirm(true)} className="rounded-xl border border-destructive/30 text-destructive py-3 px-4 font-medium flex items-center justify-center gap-2 hover:bg-destructive/10">
          <X className="w-4 h-4" /> Cancel
        </button>
        <button onClick={finishWorkout} className="flex-1 rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2 hover:bg-primary/90">
          <Square className="w-4 h-4" /> Finish Workout
        </button>
      </div>

      {showExercisePicker && (
        <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={() => { setShowExercisePicker(false); setExerciseSearch('') }}>
          <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[80dvh] flex flex-col" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            <div className="p-4 border-b border-border flex items-center gap-2">
              <Search className="w-4 h-4 text-muted-foreground" />
              <input autoFocus type="text" placeholder="Search exercises..." value={exerciseSearch} onChange={e => setExerciseSearch(e.target.value)} onFocus={() => scrollContainerToTop(searchListRef.current)} className="flex-1 bg-transparent text-sm focus:outline-none" />
              <button onClick={() => { setShowExercisePicker(false); setExerciseSearch('') }}><X className="w-5 h-5 text-muted-foreground" /></button>
            </div>
            <div ref={searchListRef} className="overflow-y-auto flex-1 p-2 pb-8" style={{ WebkitOverflowScrolling: 'touch' }}>
              {Object.entries(exercisesByBodyPart).map(([bodyPart, exs]) => (
                <div key={bodyPart} className="mb-2">
                  <p className="px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground capitalize">{bodyPart}</p>
                  {(exs as any[]).map((e: any) => (
                    <div key={e.id} className="p-3 hover:bg-accent active:bg-accent rounded-xl cursor-pointer" onClick={() => addExercise(e)}>
                      <p className="font-medium text-sm">{e.name}</p>
                      <p className="text-xs text-muted-foreground capitalize">{e.bodyPart} · {e.defaultSets}×{e.defaultReps}</p>
                    </div>
                  ))}
                </div>
              ))}
              {filteredExercises.length === 0 && <p className="text-center text-muted-foreground text-sm py-8">No exercises found</p>}
            </div>
          </div>
        </div>
      )}

      {showPresetPrompt && (
        <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={skipPresetSave}>
          <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl p-6" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            <h3 className="font-display font-bold text-lg mb-2">Save shared preset</h3>
            <p className="text-sm text-muted-foreground mb-4">Save this workout so either of you can start it again with your own weights and reps.</p>
            <input
              type="text"
              value={presetName}
              onChange={e => setPresetName(e.target.value)}
              placeholder="Preset name"
              className="w-full mb-6 rounded-xl border border-input bg-background px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="flex gap-2">
              <button onClick={skipPresetSave} className="flex-1 rounded-xl border border-border py-3 font-medium hover:bg-accent">Skip</button>
              <button onClick={savePresetAndFinish} disabled={!presetName.trim()} className="flex-1 rounded-xl bg-primary text-primary-foreground py-3 font-medium hover:bg-primary/90 disabled:opacity-50">Save</button>
            </div>
          </div>
        </div>
      )}

      {showTemplatePrompt && templateChanged && (
        <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={skipTemplateUpdate}>
          <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl p-6" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            <h3 className="font-display font-bold text-lg mb-2">Update Template?</h3>
            <p className="text-sm text-muted-foreground mb-6">You&apos;ve changed the exercises in this workout. Update the template to match?</p>
            <div className="flex gap-2">
              <button onClick={skipTemplateUpdate} className="flex-1 rounded-xl border border-border py-3 font-medium hover:bg-accent">Skip</button>
              <button onClick={updateTemplateAndFinish} className="flex-1 rounded-xl bg-primary text-primary-foreground py-3 font-medium hover:bg-primary/90">Update Template</button>
            </div>
          </div>
        </div>
      )}

      {showCancelConfirm && (
        <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center px-4" onClick={() => setShowCancelConfirm(false)}>
          <div className="bg-card w-full max-w-sm rounded-2xl p-6" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            <h3 className="font-display font-bold text-lg mb-2">Cancel Workout?</h3>
            <p className="text-sm text-muted-foreground mb-6">This will permanently delete the workout session and all logged sets. This cannot be undone.</p>
            <div className="flex gap-2">
              <button onClick={() => setShowCancelConfirm(false)} className="flex-1 rounded-xl border border-border py-3 font-medium hover:bg-accent">Keep Workout</button>
              <button onClick={cancelWorkout} className="flex-1 rounded-xl bg-destructive text-destructive-foreground py-3 font-medium hover:bg-destructive/90">Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
