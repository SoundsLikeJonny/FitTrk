'use client'
import { useCallback, useEffect, useState } from 'react'
import { Loader2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Switch } from '@/components/ui/switch'
import type { PartnerState } from '@/lib/partner'
import { PartnerInviteForm } from './partner-invite-form'

const partnerLabel = (partnership: PartnerState) => partnership.partnerName ?? 'Your partner'

export function PartnerSection() {
  const [partnership, setPartnership] = useState<PartnerState | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/partner')
      if (res.ok) {
        const data = await res.json().catch(() => ({}))
        setPartnership(data?.partnership ?? null)
      } else {
        toast.error('Failed to load partner')
      }
    } catch {
      toast.error('Failed to load partner')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const transition = async (path: 'accept' | 'decline') => {
    if (!partnership) return
    setBusy(true)
    try {
      const res = await fetch(`/api/partner/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: partnership.partnerId }),
      })
      if (res.ok) {
        const data = await res.json().catch(() => ({}))
        setPartnership(data?.partnership ?? null)
        toast.success(path === 'accept' ? 'Invite accepted' : 'Invite declined')
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data?.error ?? 'Failed to update invite')
      }
    } catch {
      toast.error('Failed to update invite')
    } finally {
      setBusy(false)
    }
  }

  const setPartnerCanWrite = async (value: boolean) => {
    if (!partnership) return
    setBusy(true)
    try {
      const res = await fetch('/api/partner/permissions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: partnership.partnerId, partnerCanWriteMyLibrary: value }),
      })
      if (res.ok) {
        const data = await res.json().catch(() => ({}))
        setPartnership(data?.partnership ?? null)
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data?.error ?? 'Failed to update permission')
      }
    } catch {
      toast.error('Failed to update permission')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="bg-card rounded-2xl p-4 space-y-3 mb-4" style={{ boxShadow: 'var(--shadow-md)' }}>
      <div className="flex items-center gap-2">
        <Users className="w-4 h-4 text-primary" />
        <h2 className="text-sm font-semibold">Partner</h2>
      </div>
      <p className="text-xs text-muted-foreground -mt-1">
        Share your food and exercise libraries with one partner.
      </p>

      {loading ? (
        <p className="text-muted-foreground text-xs py-2">Loading...</p>
      ) : !partnership ? (
        <PartnerInviteForm onInvited={load} />
      ) : partnership.status === 'pending' && partnership.direction === 'outgoing' ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Invite sent to {partnerLabel(partnership)}
          </p>
          <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-muted text-muted-foreground">
            Pending
          </span>
        </div>
      ) : partnership.status === 'pending' ? (
        <div className="space-y-2">
          <p className="text-sm">{partnerLabel(partnership)} invited you</p>
          <div className="flex gap-2">
            <button
              onClick={() => transition('accept')}
              disabled={busy}
              className="flex-1 rounded-xl bg-primary text-primary-foreground py-2.5 text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Accept
            </button>
            <button
              onClick={() => transition('decline')}
              disabled={busy}
              className="flex-1 rounded-xl border border-border py-2.5 text-sm font-medium disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        </div>
      ) : partnership.status === 'accepted' ? (
        <div className="space-y-3">
          <p className="text-sm font-medium">{partnerLabel(partnership)}</p>
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm text-muted-foreground">
                You can edit {partnerLabel(partnership)}&apos;s library
              </p>
              <p className="text-[11px] text-muted-foreground">
                Only {partnerLabel(partnership)} can change this
              </p>
            </div>
            <Switch checked={partnership.canWritePartnerLibrary} disabled />
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm">
              {partnerLabel(partnership)} can edit your library
            </p>
            <Switch
              checked={partnership.partnerCanWriteMyLibrary}
              disabled={busy}
              onCheckedChange={setPartnerCanWrite}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Invite declined</p>
          <PartnerInviteForm onInvited={load} />
        </div>
      )}
    </div>
  )
}
