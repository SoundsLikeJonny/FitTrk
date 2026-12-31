'use client'
import { useState, useRef } from 'react'
import { Camera, Upload, ArrowLeft, Check, Loader2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

type FormState = {
  name: string
  servingSizeG: string
  cal: string
  proteinG: string
  fatG: string
  carbG: string
  typicalG: string
}

const EMPTY_FORM: FormState = {
  name: '',
  servingSizeG: '',
  cal: '',
  proteinG: '',
  fatG: '',
  carbG: '',
  typicalG: '',
}

const NUMERIC_FIELDS: { key: Exclude<keyof FormState, 'name'>; label: string }[] = [
  { key: 'servingSizeG', label: 'Serving size (g)' },
  { key: 'cal', label: 'Calories' },
  { key: 'proteinG', label: 'Protein (g)' },
  { key: 'fatG', label: 'Fat (g)' },
  { key: 'carbG', label: 'Carbs (g)' },
  { key: 'typicalG', label: 'Typical amount (g)' },
]

function numberText(value: unknown, fallback: number): string {
  const n = typeof value === 'number' ? value : Number(value)
  return String(Number.isFinite(n) ? n : fallback)
}

function formFromResult(result: any): FormState {
  return {
    name: typeof result?.name === 'string' ? result.name : '',
    servingSizeG: numberText(result?.servingSizeG, 100),
    cal: numberText(result?.cal, 0),
    proteinG: numberText(result?.proteinG, 0),
    fatG: numberText(result?.fatG, 0),
    carbG: numberText(result?.carbG, 0),
    typicalG: numberText(result?.typicalG, typeof result?.servingSizeG === 'number' ? result.servingSizeG : 100),
  }
}

function validate(form: FormState): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!form.name.trim()) errors.name = 'Enter a name'
  for (const field of NUMERIC_FIELDS) {
    const raw = form[field.key].trim()
    const value = Number(raw)
    if (raw === '' || !Number.isFinite(value)) errors[field.key] = 'Enter a number'
    else if (value < 0) errors[field.key] = 'Must be zero or more'
  }
  return errors
}

export function ScanView() {
  const [image, setImage] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [frontImage, setFrontImage] = useState<File | null>(null)
  const [frontPreview, setFrontPreview] = useState<string | null>(null)
  const [scanning, setScanning] = useState(false)
  const [result, setResult] = useState<any>(null)
  const [progress, setProgress] = useState(0)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [duplicates, setDuplicates] = useState<any[]>([])
  const inputRef = useRef<HTMLInputElement>(null)
  const frontInputRef = useRef<HTMLInputElement>(null)
  const router = useRouter()

  const handleFile = (file: File | null) => {
    if (!file) return
    if (preview) URL.revokeObjectURL(preview)
    setImage(file)
    setPreview(URL.createObjectURL(file))
    setResult(null)
    setForm(EMPTY_FORM)
    setErrors({})
  }

  const handleFrontFile = (file: File | null) => {
    if (!file) return
    if (frontPreview) URL.revokeObjectURL(frontPreview)
    setFrontImage(file)
    setFrontPreview(URL.createObjectURL(file))
  }

  const clearFront = () => {
    if (frontPreview) URL.revokeObjectURL(frontPreview)
    setFrontImage(null)
    setFrontPreview(null)
    if (frontInputRef.current) frontInputRef.current.value = ''
  }

  const scan = async () => {
    if (!image) return
    setScanning(true); setProgress(0)
    const formData = new FormData()
    formData.append('image', image)
    if (frontImage) formData.append('frontImage', frontImage)
    try {
      const response = await fetch('/api/scan-label', { method: 'POST', body: formData })
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        toast.error(data?.error ?? 'Failed to analyze')
        setScanning(false); return
      }
      const reader = response.body?.getReader()
      if (!reader) { setScanning(false); return }
      const decoder = new TextDecoder()
      let partialRead = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        partialRead += decoder.decode(value, { stream: true })
        const lines = partialRead.split('\n')
        partialRead = lines.pop() ?? ''
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const parsed = JSON.parse(line.slice(6))
              if (parsed.status === 'processing') setProgress(p => Math.min(p + 5, 95))
              else if (parsed.status === 'completed') {
                setResult(parsed.result)
                setForm(formFromResult(parsed.result))
                setErrors({})
                setScanning(false)
                setProgress(100)
                return
              }
              else if (parsed.status === 'error') { toast.error(parsed.message); setScanning(false); return }
            } catch {}
          }
        }
      }
    } catch (e: any) { toast.error('Scan failed'); }
    setScanning(false)
  }

  const addToDatabase = async (force = false) => {
    const found = validate(form)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    const res = await fetch('/api/foods', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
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
    if (res.ok) { toast.success('Added to food database!'); router.push('/today') }
    else if (res.status === 409) {
      const data = await res.json().catch(() => ({}))
      setDuplicates(data?.foods ?? [])
    }
    else {
      const data = await res.json().catch(() => ({}))
      toast.error(data?.error ?? 'Failed to add')
    }
  }

  const scanAnother = () => {
    if (preview) URL.revokeObjectURL(preview)
    setImage(null)
    setPreview(null)
    clearFront()
    setResult(null)
    setForm(EMPTY_FORM)
    setErrors({})
    setProgress(0)
  }

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-8">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => router.back()} className="p-2 rounded-lg hover:bg-accent"><ArrowLeft className="w-5 h-5" /></button>
        <h1 className="font-display font-bold text-xl">Scan Label</h1>
      </div>

      {!preview ? (
        <div className="space-y-3">
          <button onClick={() => inputRef.current?.click()}
            className="w-full aspect-[4/3] rounded-2xl border-2 border-dashed border-border flex flex-col items-center justify-center gap-3 hover:bg-accent/50 transition-colors">
            <Camera className="w-10 h-10 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Take photo or upload image</p>
          </button>
          <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => handleFile(e.target.files?.[0] ?? null)} />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative rounded-2xl overflow-hidden bg-muted aspect-[4/3]">
            <img src={preview} alt="Label preview" className="w-full h-full object-contain" />
          </div>
          {!result && (
            <div className="space-y-3">
              {frontPreview ? (
                <div className="relative rounded-2xl overflow-hidden bg-muted aspect-[4/3]">
                  <img src={frontPreview} alt="Front photo preview" className="w-full h-full object-contain" />
                  <button onClick={clearFront} aria-label="Clear front photo"
                    className="absolute top-2 right-2 rounded-full bg-card p-1.5 text-muted-foreground">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <button onClick={() => frontInputRef.current?.click()}
                  className="w-full rounded-2xl border-2 border-dashed border-border py-4 flex items-center justify-center gap-2 text-sm text-muted-foreground hover:bg-accent/50 transition-colors">
                  <Camera className="w-5 h-5" />
                  Add front photo (optional)
                </button>
              )}
              <input ref={frontInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => handleFrontFile(e.target.files?.[0] ?? null)} />
              <button onClick={scan} disabled={scanning}
                className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2 disabled:opacity-50">
                {scanning ? <><Loader2 className="w-4 h-4 animate-spin" /> Analyzing... {progress}%</> : <><Upload className="w-4 h-4" /> Analyze Label</>}
              </button>
            </div>
          )}
          {result && (
            <div className="bg-card rounded-2xl p-4 space-y-3" style={{ boxShadow: 'var(--shadow-md)' }}>
              <h2 className="font-medium">Review before you add</h2>
              <label className="block">
                <span className="text-xs text-muted-foreground">Name</span>
                <input value={form.name} onChange={e => { setForm(prev => ({ ...prev, name: e.target.value })); setErrors(prev => ({ ...prev, name: '' })) }}
                  className="mt-1 w-full rounded-lg bg-muted px-3 py-2 text-sm" />
                {errors.name && <span className="text-xs text-destructive">{errors.name}</span>}
              </label>
              <div className="grid grid-cols-2 gap-2">
                {NUMERIC_FIELDS.map(field => (
                  <label key={field.key} className="block">
                    <span className="text-xs text-muted-foreground">{field.label}</span>
                    <input value={form[field.key]} inputMode="decimal"
                      onChange={e => { setForm(prev => ({ ...prev, [field.key]: e.target.value })); setErrors(prev => ({ ...prev, [field.key]: '' })) }}
                      className="mt-1 w-full rounded-lg bg-muted px-3 py-2 font-mono text-sm" />
                    {errors[field.key] && <span className="text-xs text-destructive">{errors[field.key]}</span>}
                  </label>
                ))}
              </div>
              <button onClick={() => addToDatabase()} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2">
                <Check className="w-4 h-4" /> Add to Food Database
              </button>
              {duplicates.length > 0 && (
                <div className="rounded-xl border border-border p-3 space-y-2">
                  <p className="text-sm text-muted-foreground">A food with this name already exists.</p>
                  {duplicates.map((food: any) => (
                    <p key={food.id} className="text-sm font-medium">{food.name}</p>
                  ))}
                  <button onClick={() => addToDatabase(true)} className="w-full rounded-lg bg-secondary text-secondary-foreground py-2 text-sm font-medium">
                    Add anyway
                  </button>
                </div>
              )}
              <button onClick={scanAnother} className="w-full text-sm text-muted-foreground hover:underline">Scan another</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
