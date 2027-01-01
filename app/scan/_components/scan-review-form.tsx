import { Check } from 'lucide-react'

export type FormState = {
  name: string
  servingSizeG: string
  cal: string
  proteinG: string
  fatG: string
  carbG: string
  typicalG: string
}

export const EMPTY_FORM: FormState = {
  name: '',
  servingSizeG: '',
  cal: '',
  proteinG: '',
  fatG: '',
  carbG: '',
  typicalG: '',
}

export const NUMERIC_FIELDS: { key: Exclude<keyof FormState, 'name'>; label: string }[] = [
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

export function formFromResult(result: unknown): FormState {
  const source = (typeof result === 'object' && result !== null ? result : {}) as Record<string, unknown>
  return {
    name: typeof source.name === 'string' ? source.name : '',
    servingSizeG: numberText(source.servingSizeG, 100),
    cal: numberText(source.cal, 0),
    proteinG: numberText(source.proteinG, 0),
    fatG: numberText(source.fatG, 0),
    carbG: numberText(source.carbG, 0),
    typicalG: numberText(source.typicalG, typeof source.servingSizeG === 'number' ? source.servingSizeG : 100),
  }
}

export function validate(form: FormState): Record<string, string> {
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

type DuplicateFood = { id: string; name: string }

type ScanReviewFormProps = {
  form: FormState
  errors: Record<string, string>
  duplicates: DuplicateFood[]
  onFieldChange: (key: keyof FormState, value: string) => void
  onAdd: () => void
  onAddAnyway: () => void
  onAnother: () => void
  title: string
  anotherLabel: string
}

export function ScanReviewForm({
  form,
  errors,
  duplicates,
  onFieldChange,
  onAdd,
  onAddAnyway,
  onAnother,
  title,
  anotherLabel,
}: ScanReviewFormProps) {
  return (
    <div className="bg-card rounded-2xl p-4 space-y-3" style={{ boxShadow: 'var(--shadow-md)' }}>
      <h2 className="font-medium">{title}</h2>
      <label className="block">
        <span className="text-xs text-muted-foreground">Name</span>
        <input value={form.name} onChange={e => onFieldChange('name', e.target.value)}
          className="mt-1 w-full rounded-lg bg-muted px-3 py-2 text-sm" />
        {errors.name && <span className="text-xs text-destructive">{errors.name}</span>}
      </label>
      <div className="grid grid-cols-2 gap-2">
        {NUMERIC_FIELDS.map(field => (
          <label key={field.key} className="block">
            <span className="text-xs text-muted-foreground">{field.label}</span>
            <input value={form[field.key]} inputMode="decimal"
              onChange={e => onFieldChange(field.key, e.target.value)}
              className="mt-1 w-full rounded-lg bg-muted px-3 py-2 font-mono text-sm" />
            {errors[field.key] && <span className="text-xs text-destructive">{errors[field.key]}</span>}
          </label>
        ))}
      </div>
      <button onClick={onAdd} className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2">
        <Check className="w-4 h-4" /> Add to Food Database
      </button>
      {duplicates.length > 0 && (
        <div className="rounded-xl border border-border p-3 space-y-2">
          <p className="text-sm text-muted-foreground">A food with this name already exists.</p>
          {duplicates.map(food => (
            <p key={food.id} className="text-sm font-medium">{food.name}</p>
          ))}
          <button onClick={onAddAnyway} className="w-full rounded-lg bg-secondary text-secondary-foreground py-2 text-sm font-medium">
            Add anyway
          </button>
        </div>
      )}
      <button onClick={onAnother} className="w-full text-sm text-muted-foreground hover:underline">{anotherLabel}</button>
    </div>
  )
}
