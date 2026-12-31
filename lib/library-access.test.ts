import { describe, expect, it } from 'vitest'
import { partnerRowsEditable as webPartnerRowsEditable } from './partner'
import type { PartnerState } from './partner'
import { partnerRowsEditable as mobilePartnerRowsEditable } from '../mobile/src/utils/libraryAccess'

// One fixture set, run through both copies. `mobile/` cannot import `lib/partner.ts` because that
// module lives outside the mobile bundle root, so the gate is duplicated and this test is the only
// thing that stops the two bodies from drifting apart.
type Fixture = { label: string; partnership: PartnerState | null; expected: boolean }

const fixtures: Fixture[] = [
  { label: 'no partnership', partnership: null, expected: false },
  {
    label: 'a pending partnership with the flag true',
    partnership: {
      partnerId: 'u2',
      partnerName: 'Sam',
      status: 'pending',
      direction: 'outgoing',
      canWritePartnerLibrary: true,
      partnerCanWriteMyLibrary: true,
    },
    expected: false,
  },
  {
    label: 'an accepted partnership with the flag true',
    partnership: {
      partnerId: 'u2',
      partnerName: 'Sam',
      status: 'accepted',
      direction: 'outgoing',
      canWritePartnerLibrary: true,
      partnerCanWriteMyLibrary: false,
    },
    expected: true,
  },
  {
    label: 'an accepted partnership with the flag false',
    partnership: {
      partnerId: 'u2',
      partnerName: 'Sam',
      status: 'accepted',
      direction: 'incoming',
      canWritePartnerLibrary: false,
      partnerCanWriteMyLibrary: true,
    },
    expected: false,
  },
  {
    label: 'a declined partnership with the flag true',
    partnership: {
      partnerId: 'u2',
      partnerName: null,
      status: 'declined',
      direction: 'incoming',
      canWritePartnerLibrary: true,
      partnerCanWriteMyLibrary: true,
    },
    expected: false,
  },
  // The flag is absent at runtime when an older server omits it. A truthiness check answers
  // `undefined` here and a `=== true` check answers `false`, so this fixture is the only one that
  // separates the two bodies.
  {
    label: 'an accepted partnership with the flag absent',
    partnership: {
      partnerId: 'u2',
      partnerName: 'Sam',
      status: 'accepted',
      direction: 'outgoing',
      canWritePartnerLibrary: undefined as unknown as boolean,
      partnerCanWriteMyLibrary: true,
    },
    expected: false,
  },
]

describe('partnerRowsEditable parity', () => {
  it('agrees with lib/partner.ts on every fixture', () => {
    const disagreements = fixtures
      .filter(f => mobilePartnerRowsEditable(f.partnership) !== webPartnerRowsEditable(f.partnership))
      .map(f => f.label)
    expect(disagreements).toEqual([])
  })

  it('gives the expected answer on every fixture in both copies', () => {
    const wrong = fixtures
      .filter(f => webPartnerRowsEditable(f.partnership) !== f.expected)
      .map(f => `web: ${f.label}`)
      .concat(
        fixtures
          .filter(f => mobilePartnerRowsEditable(f.partnership) !== f.expected)
          .map(f => `mobile: ${f.label}`)
      )
    expect(wrong).toEqual([])
  })

  it('returns a boolean, never a truthy object', () => {
    for (const fixture of fixtures) {
      expect(typeof mobilePartnerRowsEditable(fixture.partnership)).toBe('boolean')
      expect(typeof webPartnerRowsEditable(fixture.partnership)).toBe('boolean')
    }
  })

  it('reads a partnership with no partner name the same way in both copies', () => {
    const anonymous: PartnerState = {
      partnerId: 'u2',
      partnerName: null,
      status: 'accepted',
      direction: 'outgoing',
      canWritePartnerLibrary: true,
      partnerCanWriteMyLibrary: true,
    }
    expect(mobilePartnerRowsEditable(anonymous)).toBe(webPartnerRowsEditable(anonymous))
    expect(mobilePartnerRowsEditable(anonymous)).toBe(true)
  })
})
