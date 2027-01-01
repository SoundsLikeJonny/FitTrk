'use client'
import { useState, useEffect, useCallback, type FocusEvent } from 'react'
import { Plus, Search, Pencil, Trash2, X, Save, Loader2, Sparkles } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { cn, localDateStr, scrollFocusedIntoView } from '@/lib/utils'
import type { LibraryOwner } from '@/lib/library-owner'
import { partnerRowsEditable } from '@/lib/partner'
import type { PartnerState } from '@/lib/partner'

interface Food {
  id: string; name: string; amountG: number; cal: number; fatG: number; carbG: number; proteinG: number;
  typicalG: number; isCustom: boolean; presets: string | null; owner: LibraryOwner
}
interface FormState { name: string; amountG: string; cal: string; fatG: string; carbG: string; proteinG: string; typicalG: string }
interface SuggestedFood {
  id: string; name: string; typicalG: number; count: number; lastLoggedAt: string
}

const emptyForm: FormState = { name: '', amountG: '100', cal: '0', fatG: '0', carbG: '0', proteinG: '0', typicalG: '100' }
const foodToForm = (f: Food): FormState => ({
  name: f.name, amountG: String(f.amountG), cal: String(f.cal), fatG: String(f.fatG),
  carbG: String(f.carbG), proteinG: String(f.proteinG), typicalG: String(f.typicalG),
})

function Field({ label, value, onChange, type = 'number', onFocus }: { label: string; value: string; onChange: (v: string) => void; type?: string; onFocus?: (e: FocusEvent<HTMLInputElement>) => void }) {
  return (
    <div>
      <label className="text-xs text-muted-foreground">{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} onFocus={onFocus}
        className="w-full mt-1 rounded-xl border border-input bg-background px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
    </div>
  )
}

export function FoodsView() {
  const router = useRouter()
  const [foods, setFoods] = useState<Food[]>([])
  const [suggested, setSuggested] = useState<SuggestedFood[]>([])
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Food | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [dupes, setDupes] = useState<Food[] | null>(null)
  const [partnership, setPartnership] = useState<PartnerState | null>(null)
  const [partnershipLoaded, setPartnershipLoaded] = useState(false)

  const fetchFoods = useCallback(async () => {
    // allSettled: a failing suggested read must never blank the food list.
    const [foodsRes, suggestedRes] = await Promise.allSettled([
      fetch('/api/foods'), fetch('/api/foods/suggested'),
    ])
    if (foodsRes.status === 'fulfilled' && foodsRes.value.ok) setFoods(await foodsRes.value.json())
    if (suggestedRes.status === 'fulfilled' && suggestedRes.value.ok) setSuggested(await suggestedRes.value.json())
  }, [])
  useEffect(() => { fetchFoods() }, [fetchFoods])

  // This view holds no date state, so a quick-add lands on the client-local today.
  const quickAdd = async (foodId: string) => {
    const res = await fetch('/api/daily-log', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: localDateStr(), foodId, multiplier: 1, amountG: null }),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      toast.error(data?.error ?? 'Failed to add food')
      return
    }
    fetchFoods()
  }

  // Fail closed: while this is in flight, or if it fails, partner rows render without controls.
  const fetchPartnership = useCallback(async () => {
    try {
      const res = await fetch('/api/partner')
      if (res.ok) setPartnership((await res.json())?.partnership ?? null)
    } catch {
      setPartnership(null)
    } finally {
      setPartnershipLoaded(true)
    }
  }, [])
  useEffect(() => { fetchPartnership() }, [fetchPartnership])

  const editable = (owner: LibraryOwner) =>
    owner === 'starter' || owner === 'mine' || (owner === 'partner' && partnerRowsEditable(partnership))

  const toPayload = (force: boolean) => ({
    name: form.name.trim(),
    amountG: parseFloat(form.amountG) || 100,
    cal: parseFloat(form.cal) || 0,
    fatG: parseFloat(form.fatG) || 0,
    carbG: parseFloat(form.carbG) || 0,
    proteinG: parseFloat(form.proteinG) || 0,
    typicalG: parseFloat(form.typicalG) || 100,
    force,
  })

  const save = async (force = false) => {
    if (!form.name.trim()) { toast.error('Name required'); return }
    setSaving(true)
    const res = editing
      ? await fetch(`/api/foods/${editing.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(toPayload(force)) })
      : await fetch('/api/foods', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(toPayload(force)) })
    setSaving(false)
    if (res.ok) {
      toast.success(editing ? 'Food updated' : 'Food added')
      setOpen(false); setDupes(null); fetchFoods()
    } else {
      const data = await res.json().catch(() => ({}))
      if (res.status === 409 && data?.foods?.length) setDupes(data.foods)
      else toast.error(data?.error ?? 'Failed to save')
    }
  }

  const remove = async (food: Food) => {
    if (!window.confirm(`Delete "${food.name}" from the database?`)) return
    const res = await fetch(`/api/foods/${food.id}`, { method: 'DELETE' })
    if (res.ok) { toast.success('Food deleted'); fetchFoods() }
    else { const data = await res.json().catch(() => ({})); toast.error(data?.error ?? 'Failed to delete') }
  }

  const applyExisting = (food: Food) => {
    setEditing(food); setForm(foodToForm(food)); setDupes(null)
  }

  const openAdd = () => { setEditing(null); setForm(emptyForm); setDupes(null); setOpen(true) }
  const openEdit = (food: Food) => { setEditing(food); setForm(foodToForm(food)); setDupes(null); setOpen(true) }
  const close = () => { if (saving) return; setOpen(false); setDupes(null) }

  const filtered = foods.filter(f => f.name.toLowerCase().includes(search.toLowerCase()))

  return (
    <div className="max-w-lg mx-auto px-4 pt-4" data-partnership-loaded={partnershipLoaded ? 'true' : 'false'}>
      <h1 className="font-display font-bold text-xl mb-4">Foods</h1>
      {suggested.length > 0 && (
        <div className="mb-4" data-suggested-strip>
          <p className="text-xs font-medium text-muted-foreground mb-2">Suggested</p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {suggested.map(f => (
              <button key={f.id} onClick={() => quickAdd(f.id)} className="shrink-0 rounded-xl bg-card border border-border px-3 py-2 text-left hover:bg-accent" style={{ boxShadow: 'var(--shadow-sm)' }}>
                <p className="text-sm font-medium truncate max-w-[9rem]">{f.name}</p>
                <p className="text-[10px] text-muted-foreground">{f.count}× · {Math.round(f.typicalG)}g</p>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="flex gap-2 mb-4">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={e => setSearch(e.target.value)} onFocus={scrollFocusedIntoView} placeholder="Search foods..."
            className="w-full rounded-xl border border-input bg-background pl-9 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
        </div>
        <button onClick={() => router.push('/describe')} className="flex items-center gap-2 rounded-xl bg-card border border-border px-3 py-2.5 text-sm font-medium hover:bg-accent">
          <Sparkles className="w-4 h-4" /> Describe
        </button>
        <button onClick={openAdd} className="flex items-center gap-2 rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-sm font-medium hover:bg-primary/90">
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>
      <div className="space-y-2">
        {filtered.map(f => (
          <div key={f.id} className="bg-card rounded-xl p-3 flex items-center gap-2" style={{ boxShadow: 'var(--shadow-sm)' }}>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <p className="font-medium text-sm truncate">{f.name}</p>
                <span className={cn('text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0', f.owner === 'starter' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                  {f.owner === 'mine' ? 'Custom' : f.owner === 'partner' ? 'Partner' : 'Database'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {Math.round(f.typicalG)}g · {Math.round((f.cal / (f.amountG || 1)) * f.typicalG)} cal · {Math.round((f.proteinG / (f.amountG || 1)) * f.typicalG)}g P
              </p>
            </div>
            {editable(f.owner) && (
              <>
                <button onClick={() => openEdit(f)} className="p-2 text-muted-foreground hover:text-primary" title="Edit"><Pencil className="w-4 h-4" /></button>
                <button onClick={() => remove(f)} className="p-2 text-muted-foreground hover:text-destructive" title="Delete"><Trash2 className="w-4 h-4" /></button>
              </>
            )}
          </div>
        ))}
        {filtered.length === 0 && <p className="text-center text-muted-foreground text-sm py-8">No foods found</p>}
      </div>
      {open && (
        <div className="fixed inset-0 z-[60] bg-background/80 backdrop-blur-sm flex items-end sm:items-center justify-center" onClick={close}>
          <div className="bg-card w-full max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[85dvh] overflow-y-auto p-4 pb-6 space-y-4" onClick={e => e.stopPropagation()} style={{ boxShadow: 'var(--shadow-lg)' }}>
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-lg">{editing ? 'Edit Food' : 'Add Food'}</h2>
              <button onClick={close}><X className="w-5 h-5 text-muted-foreground" /></button>
            </div>
            {dupes && (
              <div className="rounded-xl bg-primary/5 border border-primary/20 p-3 space-y-2">
                <p className="text-sm font-medium text-primary">Already in database</p>
                <p className="text-xs text-muted-foreground">A food named "{form.name}" already exists. Use the existing one or save anyway.</p>
                {dupes.map(f => (
                  <button key={f.id} onClick={() => applyExisting(f)}
                    className="w-full text-left bg-background border border-border rounded-lg p-2 hover:bg-accent">
                    <p className="text-sm font-medium">{f.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {Math.round(f.typicalG)}g · {Math.round((f.cal / (f.amountG || 1)) * f.typicalG)} cal · {Math.round((f.proteinG / (f.amountG || 1)) * f.typicalG)}g P
                    </p>
                  </button>
                ))}
                <button onClick={() => save(true)} disabled={saving}
                  className="w-full rounded-xl bg-primary text-primary-foreground py-2.5 text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save anyway
                </button>
              </div>
            )}
            <Field label="Name" type="text" value={form.name} onChange={v => setForm(p => ({ ...p, name: v }))} onFocus={scrollFocusedIntoView} />
            <div className="grid grid-cols-3 gap-3">
              <Field label="Calories" value={form.cal} onChange={v => setForm(p => ({ ...p, cal: v }))} onFocus={scrollFocusedIntoView} />
              <Field label="Protein (g)" value={form.proteinG} onChange={v => setForm(p => ({ ...p, proteinG: v }))} onFocus={scrollFocusedIntoView} />
              <Field label="Fat (g)" value={form.fatG} onChange={v => setForm(p => ({ ...p, fatG: v }))} onFocus={scrollFocusedIntoView} />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Carbs (g)" value={form.carbG} onChange={v => setForm(p => ({ ...p, carbG: v }))} onFocus={scrollFocusedIntoView} />
              <Field label="Per (g)" value={form.amountG} onChange={v => setForm(p => ({ ...p, amountG: v }))} onFocus={scrollFocusedIntoView} />
              <Field label="Typical (g)" value={form.typicalG} onChange={v => setForm(p => ({ ...p, typicalG: v }))} onFocus={scrollFocusedIntoView} />
            </div>
            <button onClick={() => save()} disabled={saving}
              className="w-full rounded-xl bg-primary text-primary-foreground py-3 font-medium flex items-center justify-center gap-2 disabled:opacity-50">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {editing ? 'Save Changes' : 'Add to Database'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
