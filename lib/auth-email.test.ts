import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { normaliseEmail } from './auth-email'

describe('normaliseEmail', () => {
  it('lowercases and trims a mixed-case address', () => {
    expect(normaliseEmail('Wife@Example.COM')).toBe('wife@example.com')
    expect(normaliseEmail('  wife@example.com  ')).toBe('wife@example.com')
  })

  it('is idempotent', () => {
    expect(normaliseEmail(normaliseEmail('Wife@Example.COM'))).toBe('wife@example.com')
  })

  it.each([
    ['a number', 123],
    ['null', null],
    ['undefined', undefined],
    ['an object', {}],
    ['an empty string', ''],
    ['whitespace only', '   '],
  ])('returns null for %s', (_label, value) => {
    expect(normaliseEmail(value)).toBeNull()
  })
})

describe('login round trip', () => {
  // Mirrors the credentials flow: signup stores normaliseEmail(input), authorize() looks up
  // normaliseEmail(input). A store keyed by the raw string would miss every mixed-case login.
  const store = new Map([[normaliseEmail('Wife@Example.COM')!, { id: 'u1' }]])

  it.each(['wife@example.com', 'Wife@Example.COM', '  wife@example.com  ', 'WIFE@EXAMPLE.COM'])(
    'finds the stored account when logging in as %j',
    (input) => {
      const email = normaliseEmail(input)

      expect(email).not.toBeNull()
      expect(store.get(email!)).toEqual({ id: 'u1' })
    }
  )
})

describe('auth.ts wiring', () => {
  const source = readFileSync(new URL('../auth.ts', import.meta.url), 'utf8')

  it('imports the helper from @/lib/auth-email', () => {
    expect(source).toContain("from '@/lib/auth-email'")
  })

  it('normalises the credentials email before the findUnique lookup', () => {
    expect(source).toMatch(/const email = normaliseEmail\(credentials\?\.email\)/)
    expect(source).toContain('findUnique({ where: { email } })')
  })

  it('no longer casts the raw credentials email straight into the lookup', () => {
    expect(source).not.toMatch(/credentials\?\.email as string/)
  })
})
