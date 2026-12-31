import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/font/google', () => ({
  DM_Sans: () => ({ variable: '--font-sans' }),
  Plus_Jakarta_Sans: () => ({ variable: '--font-display' }),
  JetBrains_Mono: () => ({ variable: '--font-mono' }),
}))

import { metadata, viewport } from './layout'

const layoutSource = readFileSync(path.resolve(process.cwd(), 'app/layout.tsx'), 'utf8')

describe('RootLayout — viewport export', () => {
  it('resizes the layout viewport and covers the safe area', () => {
    expect(viewport).toMatchObject({
      width: 'device-width',
      initialScale: 1,
      viewportFit: 'cover',
      interactiveWidget: 'resizes-content',
    })
  })

  it('keeps pinch zoom available', () => {
    expect(viewport).not.toHaveProperty('maximumScale')
    expect(viewport).not.toHaveProperty('userScalable')
  })
})

describe('RootLayout — metadata export', () => {
  it('keeps the five metadata keys', () => {
    expect(Object.keys(metadata).sort()).toEqual([
      'description',
      'icons',
      'metadataBase',
      'openGraph',
      'title',
    ])
  })
})

// A time literal such as `T00:00:00.000Z` is not a task identifier, so the lookahead rejects it.
const TASK_ID_PATTERN = /\bT\d+[a-z]?\b(?!:\d)/

describe('RootLayout — source', () => {
  it('keeps task identifiers out of the product comments', () => {
    expect(layoutSource).not.toMatch(TASK_ID_PATTERN)
  })

  it('still catches a task identifier in a comment', () => {
    expect('// T30 R11 pins the cap.').toMatch(TASK_ID_PATTERN)
  })

  it('does not read a time literal as a task identifier', () => {
    expect("new Date(dateStr + 'T00:00:00.000Z')").not.toMatch(TASK_ID_PATTERN)
  })
})
