import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Source-text assertions: mobile/ has no test runner and mobile/src/theme/index.ts imports
// react-native, whose Flow source the node test environment cannot parse. Precedent:
// lib/nutrition.mobile-screens.test.ts and lib/scan.mobile.test.ts.
const read = (relative: string) => readFileSync(path.resolve(process.cwd(), relative), 'utf8')

const theme = read('mobile/src/theme/index.ts')
const sessionScreen = read('mobile/app/session/[id]/index.tsx')

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/

// The partner panel runs from its testID to the first exercise section that follows it.
const partnerPanel = sessionScreen.match(/testID="partner-panel"([\s\S]*?)\{exerciseGroups\.map/)

describe('mobile theme on-primary token', () => {
  it('declares an onPrimary token', () => {
    expect(theme).toMatch(/\bonPrimary:/)
  })

  it('sets onPrimary to white', () => {
    expect(theme).toContain("onPrimary: '#ffffff'")
  })

  it('keeps the existing primary tokens unchanged', () => {
    expect(theme).toContain("primary: '#22c55e'")
    expect(theme).toContain("primaryLight: '#4ade80'")
    expect(theme).toContain("primaryDark: '#16a34a'")
  })

  it('declares the success and warning tokens', () => {
    expect(theme).toContain("success: '#22c55e'")
    expect(theme).toContain("warning: '#f59e0b'")
  })
})

describe('mobile session screen partner checkmark', () => {
  it('renders the partner panel', () => {
    expect(partnerPanel).not.toBeNull()
  })

  it('colors the partner checkmark from the theme, not a literal', () => {
    expect(partnerPanel?.[1]).toContain('color={Colors.onPrimary}')
  })

  it('holds no color literal in the partner panel', () => {
    const literals = (partnerPanel?.[1] ?? '')
      .split('\n')
      .filter((line) => HEX_COLOR.test(line))

    expect(literals).toEqual([])
  })

  it('keeps the completed marker on a completed partner set', () => {
    expect(partnerPanel?.[1]).toContain('name="checkmark"')
    expect(partnerPanel?.[1]).toContain('s?.completed &&')
  })
})
