// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'

import { MacroBar, type MacroBarProps } from './macro-bar'

const source = readFileSync(
  path.resolve(process.cwd(), 'app/(app)/today/_components/macro-bar.tsx'),
  'utf8',
)

const proteinProps: MacroBarProps = {
  kind: 'protein',
  value: 98,
  target: 165,
  label: 'Protein',
  color: 'bg-blue-500',
  min: 115.5,
  unit: 'g',
}

function marker(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-min-marker]')
}

function idealMarker(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-ideal-marker]')
}

function fill(container: HTMLElement) {
  return container.querySelector<HTMLElement>('.h-2 > div')
}

function valueText(container: HTMLElement) {
  return container.querySelector<HTMLElement>('.font-mono.font-medium')
}

describe('MacroBar — source', () => {
  it('is a plain module with no client directive, hooks or browser globals', () => {
    expect(source).not.toContain("'use client'")
    expect(source).not.toContain('"use client"')
    expect(source).not.toContain('useState')
    expect(source).not.toContain('useEffect')
    expect(source).not.toContain('useRef')
    expect(source).not.toContain('window')
    expect(source).not.toContain('document')
    expect(source).not.toContain('localStorage')
  })

  it('exports MacroBar and MacroBarProps with the nine props', () => {
    const { container } = render(
      <MacroBar
        kind="protein"
        value={98}
        target={165}
        label="Protein"
        color="bg-blue-500"
        min={115.5}
        unit="g"
      />,
    )

    const track = screen.getByRole('progressbar')

    // value
    expect(screen.getByText('98 / 165 g (min 116)')).toBeInTheDocument()
    expect(track.getAttribute('aria-valuenow')).toBe('98')
    // target
    expect(track.getAttribute('aria-valuemax')).toBe('165')
    // label
    expect(screen.getByText('Protein')).toBeInTheDocument()
    expect(track.getAttribute('aria-label')).toBe('Protein')
    // min
    expect(marker(container)?.style.left).toBe('70%')
    // unit
    expect(track.getAttribute('aria-valuetext')).toBe('98 of 165 g, minimum 116 g')
    // kind: protein below its minimum paints the fill destructive
    expect(fill(container)?.className).toContain('bg-destructive')

    // color: kept when barTone returns null for a zero target
    const noTarget = render(
      <MacroBar
        kind="protein"
        value={98}
        target={0}
        label="Protein"
        color="bg-blue-500"
        min={115.5}
        unit="g"
      />,
    )
    expect(fill(noTarget.container)?.className).toContain('bg-blue-500')
    noTarget.unmount()

    // cutDeficit: a calorie bar inside the deficit band paints warning
    const cal = render(
      <MacroBar
        kind="cal"
        value={1980}
        target={1730}
        label="Calories"
        color="bg-primary"
        cutDeficit={250}
      />,
    )
    expect(fill(cal.container)?.className).toContain('bg-warning')
    cal.unmount()

    // ideal: a finite ideal against a positive target draws the marker
    const withIdeal = render(
      <MacroBar
        kind="cal"
        value={0}
        target={1730}
        label="Calories"
        color="bg-primary"
        ideal={1480}
      />,
    )
    expect(idealMarker(withIdeal.container)?.style.left).toBe('85.5491%')
  })
})

describe('MacroBar — value text', () => {
  it('states the minimum next to the value when min is supplied', () => {
    render(<MacroBar {...proteinProps} />)

    expect(screen.getByText('Protein')).toBeInTheDocument()
    expect(screen.getByText('98 / 165 g (min 116)')).toBeInTheDocument()
  })

  it('keeps the unit when min is absent or zero', () => {
    const withoutMin = render(
      <MacroBar kind="protein" value={98} target={165} label="Protein" color="bg-blue-500" unit="g" />,
    )
    expect(screen.getByText('98/165 g')).toBeInTheDocument()
    withoutMin.unmount()

    const zeroMin = render(
      <MacroBar kind="protein" value={98} target={165} label="Protein" color="bg-blue-500" unit="g" min={0} />,
    )
    expect(screen.getByText('98/165 g')).toBeInTheDocument()
  })

  it('keeps the value/target text unchanged when min is absent', () => {
    render(<MacroBar kind="cal" value={1730} target={1730} label="Calories" color="bg-primary" />)

    expect(screen.getByText('1730/1730')).toBeInTheDocument()
  })
})

describe('MacroBar — marker position', () => {
  it('places the marker at 70% for min 115.5 against target 165', () => {
    const { container } = render(<MacroBar {...proteinProps} />)

    expect(marker(container)?.style.left).toBe('70%')
  })

  it('clamps the marker to 100% when min exceeds target', () => {
    const { container } = render(<MacroBar {...proteinProps} min={200} />)

    expect(marker(container)?.style.left).toBe('100%')
  })

  it('renders no marker without a min, with min 0, or with target 0', () => {
    const withoutMin = render(<MacroBar kind="protein" value={98} target={165} label="Protein" color="bg-blue-500" />)
    expect(marker(withoutMin.container)).toBeNull()
    withoutMin.unmount()

    const zeroMin = render(<MacroBar {...proteinProps} min={0} />)
    expect(marker(zeroMin.container)).toBeNull()
    zeroMin.unmount()

    const zeroTarget = render(<MacroBar {...proteinProps} target={0} />)
    expect(marker(zeroTarget.container)).toBeNull()
  })
})

describe('MacroBar — marker treatment', () => {
  it('draws the marker as a token-coloured vertical tick with no hardcoded colour', () => {
    const { container } = render(<MacroBar {...proteinProps} />)
    const className = marker(container)?.className ?? ''

    for (const cls of ['absolute', 'w-0.5', '-translate-x-1/2', 'rounded-full', 'bg-foreground']) {
      expect(className).toContain(cls)
    }
    expect(className).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(className).not.toMatch(/rgba?\(/i)
  })

  it('pins the marker inside the track at 100% and centres it below that', () => {
    const atFull = render(<MacroBar {...proteinProps} min={200} />)
    const fullClass = marker(atFull.container)?.className ?? ''

    expect(marker(atFull.container)?.style.left).toBe('100%')
    expect(fullClass).not.toContain('-translate-x-1/2')
    expect(fullClass).toContain('-translate-x-full')
    atFull.unmount()

    const below = render(<MacroBar {...proteinProps} />)
    const belowClass = marker(below.container)?.className ?? ''

    expect(belowClass).toContain('-translate-x-1/2')
    expect(belowClass).not.toContain('-translate-x-full')
  })

  it('hides the marker from assistive tech and tags it for tests', () => {
    const { container } = render(<MacroBar {...proteinProps} />)
    const el = marker(container)

    expect(el?.getAttribute('aria-hidden')).toBe('true')
    expect(el?.getAttribute('data-min-marker')).toBe('true')
  })
})

describe('MacroBar — states', () => {
  it('reports below-min for value 31 against target 165 with min 115.5', () => {
    const { container } = render(<MacroBar {...proteinProps} value={31} />)

    expect(container.firstElementChild?.getAttribute('data-state')).toBe('below-min')
  })

  it('reports at-min for value 120 against target 165 with min 115.5', () => {
    const { container } = render(<MacroBar {...proteinProps} value={120} />)

    expect(container.firstElementChild?.getAttribute('data-state')).toBe('at-min')
  })

  it('reports at-min when the value equals the printed minimum', () => {
    // calcTargets yields proteinMin = 165 * 0.7 = 115.49999999999999, printed as "min 115".
    const { container } = render(
      <MacroBar {...proteinProps} min={115.49999999999999} value={115} />,
    )

    expect(container.firstElementChild?.getAttribute('data-state')).toBe('at-min')
    expect(screen.getByText('115 / 165 g (min 115)').className).toContain('text-destructive')
  })

  it('reports at-target at and above target', () => {
    const atTarget = render(<MacroBar {...proteinProps} value={165} />)
    expect(atTarget.container.firstElementChild?.getAttribute('data-state')).toBe('at-target')
    atTarget.unmount()

    const overTarget = render(<MacroBar {...proteinProps} value={180} />)
    expect(overTarget.container.firstElementChild?.getAttribute('data-state')).toBe('at-target')
  })

  it('reports no-target when the target is zero', () => {
    const { container } = render(<MacroBar {...proteinProps} target={0} />)

    expect(container.firstElementChild?.getAttribute('data-state')).toBe('no-target')
  })

  it('reports below-target when no min is supplied', () => {
    const { container } = render(
      <MacroBar kind="cal" value={500} target={1730} label="Calories" color="bg-primary" />,
    )

    expect(container.firstElementChild?.getAttribute('data-state')).toBe('below-target')
  })

  it('dims the fill and paints the value text destructive below the minimum', () => {
    const { container } = render(<MacroBar {...proteinProps} value={31} />)

    expect(fill(container)?.className).toContain('opacity-60')
    expect(screen.getByText('31 / 165 g (min 116)').className).toContain('text-destructive')
  })

  it('renders the fill at full opacity and the value text success at the minimum', () => {
    const { container } = render(<MacroBar {...proteinProps} value={120} />)

    expect(fill(container)?.className).not.toContain('opacity-60')
    expect(screen.getByText('120 / 165 g (min 116)').className).toContain('text-success')
  })

  it('keeps the protein fill and the value text success at and above target', () => {
    const over = render(<MacroBar {...proteinProps} value={180} />)
    expect(fill(over.container)?.className).toContain('bg-success')
    expect(fill(over.container)?.className).not.toContain('bg-destructive')
    expect(screen.getByText('180 / 165 g (min 116)').className).toContain('text-success')
    over.unmount()

    const exact = render(<MacroBar {...proteinProps} value={165} />)
    expect(fill(exact.container)?.className).toContain('bg-success')
    expect(fill(exact.container)?.className).not.toContain('bg-destructive')
    expect(screen.getByText('165 / 165 g (min 116)').className).toContain('text-success')
  })

  it('renders a zero-width fill, no marker and muted text when there is no target', () => {
    const { container } = render(<MacroBar {...proteinProps} target={0} />)

    expect(fill(container)?.style.width).toBe('0%')
    expect(marker(container)).toBeNull()
    expect(screen.getByText('98 / 0 g (min 116)').className).toContain('text-muted-foreground')
  })
})

describe('MacroBar — zero and non-finite target', () => {
  it('never emits NaN or Infinity for a zero, negative, NaN or infinite target', () => {
    for (const target of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const { container, unmount } = render(<MacroBar {...proteinProps} target={target} />)

      expect(container.textContent).not.toMatch(/NaN|Infinity/)
      for (const el of Array.from(container.querySelectorAll<HTMLElement>('[style]'))) {
        expect(el.getAttribute('style') ?? '').not.toMatch(/NaN|Infinity/)
      }
      unmount()
    }
  })

  it('never emits NaN or Infinity for a NaN value', () => {
    const { container } = render(<MacroBar {...proteinProps} value={Number.NaN} />)

    expect(container.textContent).not.toMatch(/NaN|Infinity/)
    for (const el of Array.from(container.querySelectorAll<HTMLElement>('[style]'))) {
      expect(el.getAttribute('style') ?? '').not.toMatch(/NaN|Infinity/)
    }
  })

  it('clamps the fill width to the 0 to 100 range', () => {
    const negative = render(<MacroBar {...proteinProps} value={-10} />)
    expect(fill(negative.container)?.style.width).toBe('0%')
    negative.unmount()

    const over = render(<MacroBar {...proteinProps} value={200} />)
    expect(fill(over.container)?.style.width).toBe('100%')
  })
})

describe('MacroBar — accessible label', () => {
  it('exposes the track as a progressbar with value bounds and a minimum in the value text', () => {
    render(<MacroBar {...proteinProps} />)

    const track = screen.getByRole('progressbar', { name: 'Protein' })
    expect(track.getAttribute('aria-valuemin')).toBe('0')
    expect(track.getAttribute('aria-valuemax')).toBe('165')
    expect(track.getAttribute('aria-valuenow')).toBe('98')
    expect(track.getAttribute('aria-valuetext')).toBe('98 of 165 g, minimum 116 g')
  })

  it('never announces a value above the maximum', () => {
    render(<MacroBar {...proteinProps} value={180} />)

    const track = screen.getByRole('progressbar', { name: 'Protein' })
    expect(track.getAttribute('aria-valuemax')).toBe('165')
    expect(track.getAttribute('aria-valuenow')).toBe('165')
  })

  it('exposes a targetless track as an image with no value attributes', () => {
    render(<MacroBar {...proteinProps} target={0} />)

    const track = screen.getByRole('img', { name: 'Protein: 98 g, no target set' })
    expect(track.hasAttribute('aria-valuemin')).toBe(false)
    expect(track.hasAttribute('aria-valuemax')).toBe(false)
    expect(track.hasAttribute('aria-valuenow')).toBe(false)
    expect(track.hasAttribute('aria-valuetext')).toBe(false)
  })
})

const toneBase: MacroBarProps = {
  kind: 'cal',
  value: 0,
  target: 1730,
  label: 'Bar',
  color: 'bg-primary',
}

const TONE_CASES: Array<[string, Partial<MacroBarProps>, string]> = [
  ['cal at target', { kind: 'cal', value: 1730, target: 1730, cutDeficit: 250 }, 'bg-success'],
  ['cal just above target', { kind: 'cal', value: 1730.01, target: 1730, cutDeficit: 250 }, 'bg-warning'],
  ['cal at target plus deficit', { kind: 'cal', value: 1980, target: 1730, cutDeficit: 250 }, 'bg-warning'],
  ['cal just above target plus deficit', { kind: 'cal', value: 1980.01, target: 1730, cutDeficit: 250 }, 'bg-destructive'],
  ['protein below minimum', { kind: 'protein', value: 115.49, target: 165, min: 115.5 }, 'bg-destructive'],
  ['protein at minimum', { kind: 'protein', value: 115.5, target: 165, min: 115.5 }, 'bg-success'],
  ['protein above target', { kind: 'protein', value: 180, target: 165, min: 115.5 }, 'bg-success'],
  ['carbs at half target', { kind: 'carbs', value: 78.0625, target: 156.125 }, 'bg-warning'],
  ['carbs just above half target', { kind: 'carbs', value: 78.0626, target: 156.125 }, 'bg-success'],
  ['carbs at target', { kind: 'carbs', value: 156.125, target: 156.125 }, 'bg-success'],
  ['carbs above target', { kind: 'carbs', value: 156.126, target: 156.125 }, 'bg-destructive'],
  ['fat at minimum', { kind: 'fat', value: 49.5, target: 49.5 }, 'bg-warning'],
  ['fat above minimum', { kind: 'fat', value: 49.51, target: 49.5 }, 'bg-success'],
  ['fat at minimum plus 30', { kind: 'fat', value: 79.5, target: 49.5 }, 'bg-success'],
  ['fat above minimum plus 30', { kind: 'fat', value: 79.51, target: 49.5 }, 'bg-destructive'],
]

const TONE_TEXT_CASES: Array<[string, Partial<MacroBarProps>, string]> = [
  ['cal at target', { kind: 'cal', value: 1730, target: 1730, cutDeficit: 250 }, 'text-success'],
  ['cal just above target', { kind: 'cal', value: 1730.01, target: 1730, cutDeficit: 250 }, 'text-warning'],
  ['cal at target plus deficit', { kind: 'cal', value: 1980, target: 1730, cutDeficit: 250 }, 'text-warning'],
  ['cal just above target plus deficit', { kind: 'cal', value: 1980.01, target: 1730, cutDeficit: 250 }, 'text-destructive'],
  ['protein below minimum', { kind: 'protein', value: 115.49, target: 165, min: 115.5 }, 'text-destructive'],
  ['protein at minimum', { kind: 'protein', value: 115.5, target: 165, min: 115.5 }, 'text-success'],
  ['protein above target', { kind: 'protein', value: 180, target: 165, min: 115.5 }, 'text-success'],
  ['carbs at half target', { kind: 'carbs', value: 78.0625, target: 156.125 }, 'text-warning'],
  ['carbs just above half target', { kind: 'carbs', value: 78.0626, target: 156.125 }, 'text-success'],
  ['carbs at target', { kind: 'carbs', value: 156.125, target: 156.125 }, 'text-success'],
  ['carbs above target', { kind: 'carbs', value: 156.126, target: 156.125 }, 'text-destructive'],
  ['fat at minimum', { kind: 'fat', value: 49.5, target: 49.5 }, 'text-warning'],
  ['fat above minimum', { kind: 'fat', value: 49.51, target: 49.5 }, 'text-success'],
  ['fat at minimum plus 30', { kind: 'fat', value: 79.5, target: 49.5 }, 'text-success'],
  ['fat above minimum plus 30', { kind: 'fat', value: 79.51, target: 49.5 }, 'text-destructive'],
]

describe('MacroBar — ideal marker', () => {
  const calProps: MacroBarProps = {
    kind: 'cal',
    value: 0,
    target: 1730,
    label: 'Calories',
    color: 'bg-primary',
  }

  it('places the ideal marker at 85.5491% for ideal 1480 against target 1730', () => {
    const { container } = render(<MacroBar {...calProps} ideal={1480} />)

    expect(idealMarker(container)?.style.left).toBe('85.5491%')
  })

  it('clamps the ideal marker to 100% when ideal exceeds target', () => {
    const { container } = render(<MacroBar {...calProps} ideal={2000} />)

    expect(idealMarker(container)?.style.left).toBe('100%')
  })

  it('clamps the ideal marker to 0% when ideal is negative', () => {
    const { container } = render(<MacroBar {...calProps} ideal={-50} />)

    expect(idealMarker(container)?.style.left).toBe('0%')
  })

  it('renders no ideal marker without an ideal, with a non-finite ideal or with target 0', () => {
    const withoutIdeal = render(<MacroBar {...calProps} />)
    expect(idealMarker(withoutIdeal.container)).toBeNull()
    withoutIdeal.unmount()

    for (const ideal of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const bad = render(<MacroBar {...calProps} ideal={ideal} />)
      expect(idealMarker(bad.container)).toBeNull()
      bad.unmount()
    }

    const zeroTarget = render(<MacroBar {...calProps} target={0} ideal={1480} />)
    expect(idealMarker(zeroTarget.container)).toBeNull()
  })

  it('hides the ideal marker from assistive tech and tags it for tests', () => {
    const { container } = render(<MacroBar {...calProps} ideal={1480} />)
    const el = idealMarker(container)

    expect(el?.getAttribute('aria-hidden')).toBe('true')
    expect(el?.getAttribute('data-ideal-marker')).toBe('true')
  })

  it('draws the ideal marker as a token-coloured tick with the min marker classes', () => {
    const { container } = render(<MacroBar {...calProps} ideal={1480} />)
    const className = idealMarker(container)?.className ?? ''

    for (const cls of ['absolute', 'w-0.5', '-translate-x-1/2', 'rounded-full', 'bg-foreground']) {
      expect(className).toContain(cls)
    }
    expect(className).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(className).not.toMatch(/rgba?\(/i)
  })

  it('pins the ideal marker inside the track at 100% and centres it below that', () => {
    const atFull = render(<MacroBar {...calProps} ideal={2000} />)
    const fullClass = idealMarker(atFull.container)?.className ?? ''

    expect(idealMarker(atFull.container)?.style.left).toBe('100%')
    expect(fullClass).not.toContain('-translate-x-1/2')
    expect(fullClass).toContain('-translate-x-full')
    atFull.unmount()

    const below = render(<MacroBar {...calProps} ideal={1480} />)
    const belowClass = idealMarker(below.container)?.className ?? ''

    expect(belowClass).toContain('-translate-x-1/2')
    expect(belowClass).not.toContain('-translate-x-full')
  })

  it('keeps the minimum marker beside the ideal marker', () => {
    const { container } = render(
      <MacroBar kind="protein" value={98} target={165} label="Protein" color="bg-macro-protein" min={115.5} ideal={1480} />,
    )

    expect(marker(container)?.style.left).toBe('70%')
    expect(idealMarker(container)?.style.left).toBe('100%')
  })
})

describe('MacroBar — threshold fill tone', () => {
  it.each(TONE_CASES)('paints the fill for %s', (_name, props, expected) => {
    const { container } = render(<MacroBar {...toneBase} {...props} />)

    expect(fill(container)?.className).toContain(expected)
  })

  it('paints the protein fill destructive below the minimum', () => {
    const { container } = render(
      <MacroBar kind="protein" value={31} target={165} label="Protein" color="bg-macro-protein" min={115.5} />,
    )

    expect(fill(container)?.className).toContain('bg-destructive')
  })

  it('paints the fat fill warning at 19 against target 42', () => {
    const { container } = render(
      <MacroBar kind="fat" value={19} target={42} label="Fat (g) min" color="bg-macro-fat" />,
    )

    expect(fill(container)?.className).toContain('bg-warning')
  })

  it('paints the carbs fill success at 100 against target 156.125', () => {
    const { container } = render(
      <MacroBar kind="carbs" value={100} target={156.125} label="Carbs (g)" color="bg-macro-carb" />,
    )

    expect(fill(container)?.className).toContain('bg-success')
  })

  it('keeps the color prop when the target is zero', () => {
    const { container } = render(
      <MacroBar kind="cal" value={0} target={0} label="Calories" color="bg-primary" />,
    )

    expect(fill(container)?.className).toContain('bg-primary')
  })
})

describe('MacroBar — value text tone', () => {
  it.each(TONE_TEXT_CASES)('paints the value text for %s', (_name, props, expected) => {
    const { container } = render(<MacroBar {...toneBase} {...props} />)

    expect(valueText(container)?.className).toContain(expected)
  })

  it('paints the value text destructive and keeps it at full opacity below the minimum', () => {
    const { container } = render(
      <MacroBar kind="protein" value={31} target={165} label="Protein" color="bg-macro-protein" min={115.5} />,
    )

    expect(valueText(container)?.className).toContain('text-destructive')
    expect(valueText(container)?.className).not.toContain('opacity-')
    expect(fill(container)?.className).toContain('bg-destructive')
    expect(fill(container)?.className).toContain('opacity-60')
  })

  it('keeps the muted fallback and the color prop when the target is zero', () => {
    const { container } = render(
      <MacroBar kind="protein" value={98} target={0} label="Protein" color="bg-blue-500" min={115.5} />,
    )

    expect(valueText(container)?.className).toContain('text-muted-foreground')
    expect(fill(container)?.className).toContain('bg-blue-500')
  })

  it('paints the value text success above the protein target', () => {
    const { container } = render(
      <MacroBar kind="protein" value={180} target={165} label="Protein" color="bg-macro-protein" min={115.5} />,
    )

    expect(fill(container)?.className).toContain('bg-success')
    expect(valueText(container)?.className).toContain('text-success')
  })

  it('leaves the value text untoned when the target is zero and no min is supplied', () => {
    const { container } = render(
      <MacroBar kind="cal" value={0} target={0} label="Calories" color="bg-primary" />,
    )

    const className = valueText(container)?.className ?? ''
    for (const cls of ['text-success', 'text-warning', 'text-destructive', 'text-muted-foreground']) {
      expect(className).not.toContain(cls)
    }
  })
})

describe('MacroBar — tokens', () => {
  it('produces no hardcoded colour in any className or inline style', () => {
    const { container } = render(<MacroBar {...proteinProps} value={180} />)

    for (const el of Array.from(container.querySelectorAll<HTMLElement>('[class]'))) {
      expect(el.className).not.toMatch(/#[0-9a-f]{3,8}\b/i)
      expect(el.className).not.toMatch(/rgba?\(/i)
    }
    for (const el of Array.from(container.querySelectorAll<HTMLElement>('[style]'))) {
      expect(el.getAttribute('style') ?? '').not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i)
    }
  })

  it('holds no color literal in the macro-bar source', () => {
    expect(source).not.toMatch(/#[0-9a-f]{3,8}\b/i)
    expect(source).not.toMatch(/rgba?\(/i)
  })
})
