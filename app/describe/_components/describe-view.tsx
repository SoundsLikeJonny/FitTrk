'use client'
import { useRef, useState } from 'react'
import { ArrowLeft, Loader2, Sparkles, Square } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  EMPTY_FORM,
  ScanReviewForm,
  formFromResult,
  validate,
  type FormState,
} from '@/app/scan/_components/scan-review-form'
import type { FoodApproximation } from '@/lib/food-approximation'
import { DESCRIPTION_MAX_CHARS } from '@/lib/food-approximation'

const MAX_MESSAGE_CHARS = 180
const NETWORK_FAILED = 'Could not reach the server. Check your connection and try again.'
const ANALYSE_FAILED = 'The analysis failed. Try again.'
const TOO_LONG = 'That description is too long. Shorten it and try again.'
const RATE_LIMITED = 'Too many description scans. Try again in a minute.'

type DuplicateFood = { id: string; name: string }

function errorField(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const value = (body as { error?: unknown }).error
  if (typeof value !== 'string' || value.trim() === '') return null
  return value.slice(0, MAX_MESSAGE_CHARS)
}

function describeErrorMessage(status: number, body: unknown): string {
  if (status === 401) return 'Your session expired. Sign in again.'
  // The route refuses a body over 8 KB before it reads the description, so the field text is not
  // the cause; the message says what the user can change.
  if (status === 413) return TOO_LONG
  // The limiter message names the window, so the body wins when it carries one.
  if (status === 429) return errorField(body) ?? RATE_LIMITED
  return errorField(body) ?? ANALYSE_FAILED
}

export function DescribeView() {
  const router = useRouter()
  const abortRef = useRef<AbortController | null>(null)
  const [description, setDescription] = useState('')
  const [analysing, setAnalysing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<FoodApproximation | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [duplicates, setDuplicates] = useState<DuplicateFood[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [messageSource, setMessageSource] = useState<'analyse' | 'save' | null>(null)
  const [saving, setSaving] = useState(false)

  const analyse = async () => {
    const trimmed = description.trim()
    if (!trimmed || analysing) return
    const controller = new AbortController()
    abortRef.current = controller
    setAnalysing(true)
    setProgress(0)
    setMessage(null)
    setMessageSource(null)
    setResult(null)
    setForm(EMPTY_FORM)
    setErrors({})
    setDuplicates([])
    try {
      const response = await fetch('/api/analyse-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: trimmed }),
        signal: controller.signal,
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        setMessage(describeErrorMessage(response.status, data))
        setMessageSource('analyse')
        return
      }
      const reader = response.body?.getReader()
      if (!reader) {
        setMessage(ANALYSE_FAILED)
        setMessageSource('analyse')
        return
      }
      const decoder = new TextDecoder()
      let partialRead = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        partialRead += decoder.decode(value, { stream: true })
        const lines = partialRead.split('\n')
        partialRead = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          let parsed: any
          try {
            parsed = JSON.parse(line.slice(6))
          } catch {
            continue
          }
          if (parsed.status === 'processing') setProgress(p => Math.min(p + 5, 95))
          else if (parsed.status === 'completed') {
            // The stream owes nothing more once the result arrives, so release the connection.
            void reader.cancel()
            setResult(parsed.result)
            setForm(formFromResult(parsed.result))
            setErrors({})
            setProgress(100)
            return
          } else if (parsed.status === 'error') {
            setMessage(
              typeof parsed.message === 'string'
                ? parsed.message.slice(0, MAX_MESSAGE_CHARS)
                : ANALYSE_FAILED,
            )
            setMessageSource('analyse')
            return
          }
        }
      }
    } catch {
      // A stop is a user action, not a failure, so it shows no message.
      if (controller.signal.aborted) return
      setMessage(NETWORK_FAILED)
      setMessageSource('analyse')
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setAnalysing(false)
    }
  }

  const stop = () => {
    abortRef.current?.abort()
    abortRef.current = null
    setAnalysing(false)
  }

  const addToDatabase = async (force = false) => {
    const found = validate(form)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setSaving(true)
    try {
      const res = await fetch('/api/foods', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          amountG: Number(form.servingSizeG),
          cal: Number(form.cal),
          proteinG: Number(form.proteinG),
          fatG: Number(form.fatG),
          carbG: Number(form.carbG),
          typicalG: Number(form.typicalG),
          force,
        }),
      })
      if (res.ok) {
        toast.success('Added to food database!')
        router.back()
        return
      }
      const data = await res.json().catch(() => null)
      if (res.status === 409) {
        setDuplicates((data?.foods ?? []) as DuplicateFood[])
        return
      }
      setMessage(errorField(data) ?? 'Failed to add')
      setMessageSource('save')
    } catch {
      setMessage(NETWORK_FAILED)
      setMessageSource('save')
    } finally {
      setSaving(false)
    }
  }

  // A save failure keeps the edited form, so its retry must save again. analyse() would clear the
  // result, the form and the errors, and discard every edit.
  const retry = () => {
    if (messageSource === 'save') {
      void addToDatabase()
      return
    }
    void analyse()
  }

  const describeAnother = () => {
    setDescription('')
    setResult(null)
    setForm(EMPTY_FORM)
    setErrors({})
    setDuplicates([])
    setMessage(null)
    setMessageSource(null)
    setProgress(0)
  }

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-8">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => router.back()} aria-label="Back" className="p-2 rounded-lg hover:bg-accent">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="font-display font-bold text-xl">Describe a Food</h1>
      </div>

      {message && (
        <div className="mb-4 rounded-xl border border-destructive/40 bg-card p-3 space-y-2">
          <p className="text-sm text-foreground">{message}</p>
          <button onClick={retry} className="rounded-lg bg-secondary text-secondary-foreground px-3 py-2 text-sm font-medium">
            Try again
          </button>
        </div>
      )}

      {!result && (
        <div className="space-y-3">
          <label className="block">
            <span className="text-xs text-muted-foreground">Food description</span>
            <textarea
              aria-label="Food description"
              value={description}
              maxLength={DESCRIPTION_MAX_CHARS}
              rows={4}
              onChange={e => setDescription(e.target.value.slice(0, DESCRIPTION_MAX_CHARS))}
              placeholder="e.g. two scrambled eggs with a slice of sourdough toast"
              className="mt-1 w-full rounded-xl bg-muted px-3 py-2 text-sm"
            />
          </label>
          <p className="text-xs text-muted-foreground">{description.length}/300</p>
          {analysing && (
            <div className="rounded-xl border border-border bg-card p-3 space-y-1">
              <p className="text-sm">Analyzing description...</p>
              <p className="text-xs font-mono text-muted-foreground">Analyzing... {progress}%</p>
              <button onClick={stop}
                className="w-full rounded-lg border border-border py-2 text-sm font-medium flex items-center justify-center gap-2">
                <Square className="w-4 h-4" /> Stop
              </button>
            </div>
          )}
          <button onClick={analyse} disabled={analysing || description.trim() === ''}
            className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2 disabled:opacity-50">
            {analysing
              ? <><Loader2 className="w-4 h-4 animate-spin" /> Analysing... {progress}%</>
              : <><Sparkles className="w-4 h-4" /> Analyse</>}
          </button>
        </div>
      )}

      {result && (
        <ScanReviewForm
          form={form}
          errors={errors}
          duplicates={duplicates}
          onFieldChange={(key, value) => {
            setForm(prev => ({ ...prev, [key]: value }))
            setErrors(prev => ({ ...prev, [key]: '' }))
          }}
          onAdd={() => { void addToDatabase() }}
          onAddAnyway={() => { void addToDatabase(true) }}
          onAnother={describeAnother}
          title="Review before you add"
          anotherLabel="Describe another"
        />
      )}
      {saving && <p className="mt-2 text-xs text-muted-foreground">Saving...</p>}
    </div>
  )
}
