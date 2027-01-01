'use client'
import { useState, useRef } from 'react'
import { Camera, Upload, ArrowLeft, Loader2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  EMPTY_FORM,
  ScanReviewForm,
  formFromResult,
  validate,
  type FormState,
} from './scan-review-form'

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
            <ScanReviewForm
              form={form}
              errors={errors}
              duplicates={duplicates}
              onFieldChange={(key, value) => {
                setForm(prev => ({ ...prev, [key]: value }))
                setErrors(prev => ({ ...prev, [key]: '' }))
              }}
              onAdd={() => addToDatabase()}
              onAddAnyway={() => addToDatabase(true)}
              onAnother={scanAnother}
              title="Review before you add"
              anotherLabel="Scan another"
            />
          )}
        </div>
      )}
    </div>
  )
}
