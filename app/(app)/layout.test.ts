import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const layoutSource = readFileSync(path.resolve(process.cwd(), 'app/(app)/layout.tsx'), 'utf8')
const globalsSource = readFileSync(path.resolve(process.cwd(), 'app/globals.css'), 'utf8')
const navSource = readFileSync(path.resolve(process.cwd(), 'components/bottom-nav.tsx'), 'utf8')

const CLEARANCE = 'calc(4rem + 1px + var(--safe-bottom) + 1rem)'

function ruleBody(css: string, name: string): string {
  const match = css.match(new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`no .${name} rule in app/globals.css`)
  return match[1]
}

function rootBlock(css: string): string {
  const start = css.indexOf(':root {')
  if (start === -1) throw new Error('no :root block in app/globals.css')
  const end = css.indexOf('}', start)
  return css.slice(start, end)
}

function declarations(body: string): string[] {
  return body
    .split(';')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

describe('AppLayout — bottom nav clearance', () => {
  it('pads the shell with pb-nav and no pb-20', () => {
    expect(layoutSource).toContain('pb-nav')
    expect(layoutSource).not.toContain('pb-20')
  })

  it('marks the shell with data-app-shell', () => {
    expect(layoutSource).toContain('data-app-shell')
  })

  it('routes the device inset through the --safe-bottom token', () => {
    expect(rootBlock(globalsSource)).toContain('--safe-bottom: env(safe-area-inset-bottom, 0px)')
  })

  it('pads .pb-nav by the nav height plus a one rem gap', () => {
    expect(declarations(ruleBody(globalsSource, 'pb-nav'))).toContain(
      `padding-bottom: ${CLEARANCE}`,
    )
  })

  it('pads .safe-area-bottom by the token', () => {
    expect(declarations(ruleBody(globalsSource, 'safe-area-bottom'))).toContain(
      'padding-bottom: var(--safe-bottom)',
    )
  })

  it('pins the nav height assumption to the nav markup', () => {
    // The clearance above is 4rem + 1px + inset + 1rem, so the nav must stay h-16 with a 1px
    // top border and the safe-area padding.
    expect(navSource).toContain('h-16')
    expect(navSource).toContain('border-t')
    expect(navSource).toContain('safe-area-bottom')
  })

  it('pins the Today bar above the nav with the same clearance', () => {
    expect(declarations(ruleBody(globalsSource, 'sticky-above-nav'))).toEqual([
      'position: sticky',
      `bottom: ${CLEARANCE}`,
    ])
  })

  it('keeps color out of the clearance utilities', () => {
    for (const name of ['pb-nav', 'sticky-above-nav']) {
      const body = ruleBody(globalsSource, name)
      expect(body, `.${name} carries a color`).not.toMatch(/#|rgb\(|hsl\(/)
    }
  })
})
