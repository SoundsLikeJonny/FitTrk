// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

import { CoopBadge } from './coop-badge'

afterEach(cleanup)

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8')
}

describe('CoopBadge', () => {
  it('renders one Shared pill whose icon is hidden from assistive tech', () => {
    render(<CoopBadge />)

    const badges = document.querySelectorAll('[data-coop-badge]')
    expect(badges).toHaveLength(1)
    expect(screen.getByText('Shared')).toBe(badges[0])

    const icons = badges[0].querySelectorAll('svg')
    expect(icons).toHaveLength(1)
    expect(icons[0].getAttribute('aria-hidden')).toBe('true')
  })

  it('builds the default tone from design tokens only', () => {
    render(<CoopBadge />)

    const className = document.querySelector('[data-coop-badge]')?.className ?? ''
    expect(className).toContain('border-border')
    expect(className).toContain('text-muted-foreground')
    expect(className).not.toContain('bg-card')
    expect(className).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(className).not.toMatch(/rgba?\(/i)
  })

  it('inherits the surrounding colour with the inherit tone', () => {
    render(<CoopBadge tone="inherit" />)

    const className = document.querySelector('[data-coop-badge]')?.className ?? ''
    expect(className).toContain('border-current')
    expect(className).toContain('text-current')
    expect(className).not.toContain('border-border')
    expect(className).not.toContain('text-muted-foreground')
  })

  it('is a pure presentational module with no client directive or impure values', () => {
    const source = readSource('components/coop-badge.tsx')

    expect(source).toContain('export function CoopBadge')
    expect(source).not.toContain("'use client'")
    expect(source).not.toContain('window.')
    expect(source).not.toContain('localStorage')
    expect(source).not.toContain('Date.now(')
    expect(source).not.toContain('Math.random(')
  })

  it('is imported by every render site instead of being duplicated', () => {
    const todayViewSource = readSource('app/(app)/today/_components/today-view.tsx')
    const historyViewSource = readSource('app/(app)/history/_components/history-view.tsx')
    const bannerSource = readSource('components/active-workout-banner.tsx')

    for (const source of [todayViewSource, historyViewSource, bannerSource]) {
      expect(source).toContain("import { CoopBadge } from '@/components/coop-badge'")
      expect(source).not.toContain('function CoopBadge')
    }

    const lucideImport = todayViewSource
      .split('\n')
      .find((line) => line.includes("from 'lucide-react'"))
    expect(lucideImport).toBeTruthy()
    expect(lucideImport).not.toContain('Users')
  })

  it('is imported by the mobile history screen instead of being duplicated there', () => {
    const mobileHistorySource = readSource('mobile/app/tabs/history.tsx')

    expect(mobileHistorySource).toContain("import { CoopBadge } from '@/src/components/CoopBadge'")
    expect(mobileHistorySource).toContain('<CoopBadge />')
    expect(mobileHistorySource).toContain('session?.coopSessionId ?')
    expect(mobileHistorySource).not.toContain('function CoopBadge')
  })

  it('ships a mobile component that is presentational and token-only', () => {
    const source = readSource('mobile/src/components/CoopBadge.tsx')

    expect(source).toContain('export function CoopBadge')
    expect(source).toContain('Shared')
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(source).not.toMatch(/rgba?\(/i)
    expect(source).not.toContain('window.')
    expect(source).not.toContain('localStorage')
    expect(source).not.toContain('Date.now(')
    expect(source).not.toContain('Math.random(')
  })
})
