'use client'
import { useCallback, useEffect, useState } from 'react'
import { Loader2, Users } from 'lucide-react'
import { toast } from 'sonner'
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
import { Switch } from '@/components/ui/switch'
import type { PartnerState } from '@/lib/partner'
import { PartnerInviteForm } from './partner-invite-form'

const partnerLabel = (partnership: PartnerState) => partnership.partnerName ?? 'Your partner'

/**
 * A destructive control behind a confirm dialog. The request fires only from the confirm action,
 * so a stray tap on the row cannot delete the partnership.
 */
function ConfirmRemove({
  label,
  title,
  description,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
}: {
  label: string
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
  busy: boolean
  onConfirm: () => void
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          disabled={busy}
          className="w-full rounded-xl border border-border py-2.5 text-sm font-medium text-destructive disabled:opacity-50"
        >
          {label}
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} disabled={busy}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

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

  const remove = async (successMessage: string, failureMessage: string) => {
    if (!partnership) return
    setBusy(true)
    try {
      const res = await fetch('/api/partner/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ partnerId: partnership.partnerId }),
      })
      if (res.ok) {
        setPartnership(null)
        toast.success(successMessage)
      } else {
        const data = await res.json().catch(() => ({}))
        toast.error(data?.error ?? failureMessage)
      }
    } catch {
      toast.error(failureMessage)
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
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              Invite sent to {partnerLabel(partnership)}
            </p>
            <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-muted text-muted-foreground">
              Pending
            </span>
          </div>
          <ConfirmRemove
            label="Cancel request"
            title="Cancel this invite?"
            description="This withdraws the invite. You can send a new one afterwards."
            confirmLabel="Cancel invite"
            cancelLabel="Keep invite"
            busy={busy}
            onConfirm={() => remove('Request cancelled', 'Failed to cancel request')}
          />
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
          <ConfirmRemove
            label="Remove partner"
            title="Remove partner?"
            description="This ends the partnership for both of you. Shared entries stay in your logs."
            confirmLabel="Remove"
            cancelLabel="Keep partner"
            busy={busy}
            onConfirm={() => remove('Partner removed', 'Failed to remove partner')}
          />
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
