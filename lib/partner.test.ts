import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Partnership } from '@prisma/client'

vi.mock('@/auth', () => ({ auth: vi.fn() }))
vi.mock('@/lib/db', () => ({
  prisma: {
    partnership: { findUnique: vi.fn(), findFirst: vi.fn(), upsert: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
  },
}))

import * as partnerRoute from '@/app/api/partner/route'
import * as acceptRoute from '@/app/api/partner/accept/route'
import * as declineRoute from '@/app/api/partner/decline/route'
import * as permissionsRoute from '@/app/api/partner/permissions/route'
import { readRequiredString, partnerRowsEditable, toPartnerState } from './partner'
import type { PartnerState } from './partner'

const CALLER = 'u1'
const PARTNER = 'u2'

function makeRow(overrides: Partial<Partnership> = {}): Partnership {
  return {
    id: 'p1',
    userAId: CALLER,
    userBId: PARTNER,
    status: 'accepted',
    canWriteAtoB: true,
    canWriteBtoA: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    invitedById: null,
    ...overrides,
  }
}

describe('toPartnerState', () => {
  it('maps the caller-as-userA row to the six PartnerState keys', () => {
    const state = toPartnerState(makeRow({ invitedById: CALLER }), CALLER, 'Wife')

    expect(state).toEqual({
      partnerId: PARTNER,
      partnerName: 'Wife',
      status: 'accepted',
      direction: 'outgoing',
      canWritePartnerLibrary: true,
      partnerCanWriteMyLibrary: false,
    })
  })

  it('maps the caller-as-userB row with the flags reversed', () => {
    const state = toPartnerState(makeRow({ invitedById: PARTNER }), PARTNER, null)

    expect(state).toEqual({
      partnerId: CALLER,
      partnerName: null,
      status: 'accepted',
      direction: 'outgoing',
      canWritePartnerLibrary: false,
      partnerCanWriteMyLibrary: true,
    })
  })

  it('treats a row with no recorded inviter as incoming', () => {
    expect(toPartnerState(makeRow({ invitedById: null }), CALLER, null).direction).toBe('incoming')
  })
})

describe('partnerRowsEditable', () => {
  function state(overrides: Partial<PartnerState> = {}): PartnerState {
    return {
      partnerId: PARTNER,
      partnerName: 'Wife',
      status: 'accepted',
      direction: 'outgoing',
      canWritePartnerLibrary: true,
      partnerCanWriteMyLibrary: false,
      ...overrides,
    }
  }

  it('is false when there is no partnership', () => {
    expect(partnerRowsEditable(null)).toBe(false)
  })

  it('is false for a pending partnership', () => {
    expect(partnerRowsEditable(state({ status: 'pending' }))).toBe(false)
  })

  it('is false for a declined partnership', () => {
    expect(partnerRowsEditable(state({ status: 'declined' }))).toBe(false)
  })

  it('is false for an accepted partnership that withholds the flag', () => {
    expect(partnerRowsEditable(state({ canWritePartnerLibrary: false }))).toBe(false)
  })

  it('is true only for an accepted partnership that grants the flag', () => {
    expect(partnerRowsEditable(state())).toBe(true)
  })
})

describe('readRequiredString', () => {
  it('trims a string value', () => {
    expect(readRequiredString({ partnerId: '  u2  ' }, 'partnerId')).toBe('u2')
  })

  it('returns an empty string for a missing, non-string or non-object body', () => {
    expect(readRequiredString({}, 'partnerId')).toBe('')
    expect(readRequiredString({ partnerId: 42 }, 'partnerId')).toBe('')
    expect(readRequiredString(null, 'partnerId')).toBe('')
    expect(readRequiredString('partnerId', 'partnerId')).toBe('')
  })
})

describe('route module export surface', () => {  it('keeps app/api/partner/route.ts to dynamic, GET and POST', () => {
    expect(Object.keys(partnerRoute).sort()).toEqual(['GET', 'POST', 'dynamic'])
  })

  it('keeps the three sibling routes to dynamic plus their one handler', () => {
    expect(Object.keys(acceptRoute).sort()).toEqual(['POST', 'dynamic'])
    expect(Object.keys(declineRoute).sort()).toEqual(['POST', 'dynamic'])
    expect(Object.keys(permissionsRoute).sort()).toEqual(['PUT', 'dynamic'])
  })
})

describe('partner-section type import', () => {
  const source = readFileSync(
    path.resolve(import.meta.dirname, '../app/(app)/settings/_components/partner-section.tsx'),
    'utf8'
  )

  it('imports PartnerState from lib/partner instead of redeclaring it', () => {
    expect(source).toContain("import type { PartnerState } from '@/lib/partner'")
    expect(source).not.toMatch(/type PartnerState = \{/)
  })
})
