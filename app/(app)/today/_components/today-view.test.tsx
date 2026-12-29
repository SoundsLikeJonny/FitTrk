// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { AnchorHTMLAttributes, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children?: ReactNode } & Omit<
    AnchorHTMLAttributes<HTMLAnchorElement>,
    'href'
  >) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

import { TodayView } from './today-view'

const todayViewSource = readFileSync(
  path.resolve(process.cwd(), 'app/(app)/today/_components/today-view.tsx'),
  'utf8',
)

const fetchMock = vi.fn()

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body }
}

const dailyLog = {
  id: 'l1',
  entries: [
    {
      id: 'e1',
      foodId: 'f1',
      multiplier: 1,
      amountG: 100,
      order: 0,
      food: {
        id: 'f1',
        name: 'Chicken',
        amountG: 100,
        cal: 165,
        fatG: 3.6,
        carbG: 0,
        proteinG: 31,
        typicalG: 100,
        presets: null,
      },
    },
  ],
}

const settings = {
  weightLb: 165,
  mode: 'cut',
  cutDeficit: 250,
  bulkSurplus: 250,
  calMultiplier: 12,
  proteinMultiplier: 1,
  proteinMinMultiplier: 0.7,
  fatMinMultiplier: 0.3,
  sex: 'male',
}

beforeEach(() => {
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.startsWith('/api/daily-log')) return jsonResponse(dailyLog)
    if (url === '/api/settings') return jsonResponse(settings)
    if (url === '/api/foods') return jsonResponse([])
    return jsonResponse({})
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function barRow(label: string) {
  const row = screen.getByText(label).closest('[data-state]')
  if (!(row instanceof HTMLElement)) throw new Error(`no bar row for ${label}`)
  return row
}

describe('TodayView — protein minimum', () => {
  it('imports MacroBar and no longer declares a local Bar', () => {
    expect(todayViewSource).toContain("import { MacroBar } from './macro-bar'")
    expect(todayViewSource).not.toContain('const Bar =')
  })

  it('renders the protein value with its minimum and the marker at 70%', async () => {
    render(<TodayView />)

    // calcTargets computes proteinMin as 165 * 0.7 = 115.49999999999999, so Math.round gives 115.
    expect(await screen.findByText('31 / 165 g (min 115)')).toBeInTheDocument()

    const track = screen.getByRole('progressbar', { name: 'Protein' })
    const row = track.closest('[data-state]')
    const marker = row?.querySelector<HTMLElement>('[data-min-marker]')

    expect(marker?.style.left).toBe('70%')
  })

  it('treats the printed minimum as reachable', async () => {
    // 115 is the number the bar prints for proteinMin 115.49999999999999, so it must clear the
    // threshold the state ladder applies.
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.startsWith('/api/daily-log')) {
        return jsonResponse({
          ...dailyLog,
          entries: [
            { ...dailyLog.entries[0], food: { ...dailyLog.entries[0].food, proteinG: 115 } },
          ],
        })
      }
      if (url === '/api/settings') return jsonResponse(settings)
      if (url === '/api/foods') return jsonResponse([])
      return jsonResponse({})
    })

    render(<TodayView />)

    expect(await screen.findByText('115 / 165 g (min 115)')).toBeInTheDocument()
    expect(barRow('Protein').getAttribute('data-state')).toBe('at-min')
  })
})

describe('TodayView — other bars unchanged', () => {
  it('keeps the calories, fat and carbs rows free of a minimum', async () => {
    render(<TodayView />)

    expect(await screen.findByText('165/1730')).toBeInTheDocument()
    for (const label of ['Calories', 'Fat (g) min', 'Carbs (g)']) {
      expect(barRow(label).textContent).not.toContain('(min')
    }
  })
})
