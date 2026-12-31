import type { Partnership } from '@prisma/client'

/**
 * The partner API's shared vocabulary. Lives here rather than in `app/api/partner/route.ts` so a
 * route module exports only its handler and `dynamic`, and so the client component can import the
 * response type without importing a route handler.
 */

export type PartnerDirection = 'outgoing' | 'incoming'

export type PartnerState = {
  partnerId: string
  partnerName: string | null
  status: 'pending' | 'accepted' | 'declined'
  direction: PartnerDirection
  canWritePartnerLibrary: boolean
  partnerCanWriteMyLibrary: boolean
}

/**
 * The one serialiser for a partnership row. `partnerName` is passed in because the caller has
 * already read it (GET selects it, POST gets it from the email lookup), and because the row
 * itself carries no name. Nothing else from the row is exposed.
 */
export function toPartnerState(
  row: Partnership,
  callerId: string,
  partnerName: string | null
): PartnerState {
  const isCallerA = row.userAId === callerId
  return {
    partnerId: isCallerA ? row.userBId : row.userAId,
    partnerName,
    // `status` is a String column; the three values below are the only ones any writer sets.
    status: row.status as PartnerState['status'],
    direction: row.invitedById === callerId ? 'outgoing' : 'incoming',
    canWritePartnerLibrary: isCallerA ? row.canWriteAtoB : row.canWriteBtoA,
    partnerCanWriteMyLibrary: isCallerA ? row.canWriteBtoA : row.canWriteAtoB,
  }
}

/**
 * True only when the partnership is accepted and the caller may write the partner's rows. The one
 * place the three library surfaces read the rule from, so they cannot drift.
 */
export function partnerRowsEditable(partnership: PartnerState | null): boolean {
  return partnership?.status === 'accepted' && partnership.canWritePartnerLibrary === true
}

/**
 * Reads a required, non-blank string field out of a parsed JSON body. Returns '' when the body is
 * not an object, the key is absent, or the value is not a string, so every caller can use one
 * falsy check for its 400.
 */
export function readRequiredString(body: unknown, key: string): string {
  if (typeof body !== 'object' || body === null) return ''
  const value = (body as Record<string, unknown>)[key]
  return typeof value === 'string' ? value.trim() : ''
}
