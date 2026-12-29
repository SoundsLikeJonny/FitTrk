'use client'
import { useState } from 'react'
import { Loader2, UserPlus } from 'lucide-react'
import { toast } from 'sonner'

/**
 * Sends one invite by email. The parent re-reads the partnership state after a successful send,
 * so this form owns only the input and the in-flight flag.
 */
export function PartnerInviteForm({ onInvited }: { onInvited?: () => void }) {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const value = email.trim()
    if (!value) {
      toast.error('Email required')
      return
    }
    setSending(true)
    const res = await fetch('/api/partner', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: value }),
    })
    setSending(false)
    if (res.ok) {
      setEmail('')
      toast.success('Invite sent')
      onInvited?.()
    } else {
      const data = await res.json().catch(() => ({}))
      toast.error(data?.error ?? 'Failed to send invite')
    }
  }

  return (
    <form onSubmit={submit} className="flex gap-2">
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="partner@example.com"
        className="flex-1 rounded-xl border border-input bg-background px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <button
        type="submit"
        disabled={sending}
        className="flex items-center gap-1.5 rounded-xl bg-primary text-primary-foreground px-3 py-2.5 text-sm font-medium disabled:opacity-50"
      >
        {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
        Send invite
      </button>
    </form>
  )
}
