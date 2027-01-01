import { expect, test } from '@playwright/test'

import { coopEnvReady, coopSkipReason, createFood, makeAccount, signIn, signUp } from './fixtures/coop'

test.skip(!coopEnvReady, coopSkipReason)

test.use({ viewport: { width: 390, height: 664 } })

// Chromium resolves env(safe-area-inset-bottom) to 0, so the inset is set through the token that
// both clearance utilities read. An unlayered :root rule beats the @layer base token.
const INSET_STYLE = ':root { --safe-bottom: 34px; }'

const ENTRY_COUNT = 8

// A cold dev server compiles the Today route on the first request.
const COLD_ROUTE_TIMEOUT_MS = 30_000

type Geometry = {
  navTop: number
  navHeight: number
  barTop: number
  buttonTop: number
  buttonBottom: number
  lastEntryBottom: number
  innerHeight: number
  hitIsButton: boolean
}

async function measure(page: import('@playwright/test').Page): Promise<Geometry> {
  return page.evaluate(() => {
    const nav = document.querySelector('nav')
    const bar = document.querySelector('[data-add-food-bar]')
    const button = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Add Food'),
    )
    const rows = document.querySelectorAll('[data-entry-list] > *')
    if (!nav || !bar || !button || rows.length === 0) throw new Error('missing Today geometry')
    const buttonRect = button.getBoundingClientRect()
    const hit = document.elementFromPoint(
      buttonRect.left + buttonRect.width / 2,
      buttonRect.bottom - 1,
    )
    return {
      navTop: nav.getBoundingClientRect().top,
      navHeight: nav.getBoundingClientRect().height,
      barTop: bar.getBoundingClientRect().top,
      buttonTop: buttonRect.top,
      buttonBottom: buttonRect.bottom,
      lastEntryBottom: rows[rows.length - 1].getBoundingClientRect().bottom,
      innerHeight: window.innerHeight,
      hitIsButton: hit === button || button.contains(hit),
    }
  })
}

async function scrollToBottom(page: import('@playwright/test').Page) {
  // html { scroll-behavior: smooth } animates a plain scrollTo, so the scroll is instant and the
  // position is polled until it settles.
  await page.evaluate(() =>
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  )
  await expect
    .poll(() =>
      page.evaluate(
        () => Math.abs(window.scrollY + window.innerHeight - document.documentElement.scrollHeight),
      ),
    )
    .toBeLessThanOrEqual(1)
}

async function shellPadding(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const shell = document.querySelector('[data-app-shell]')
    if (!shell) throw new Error('no app shell')
    return getComputedStyle(shell).paddingBottom
  })
}

test('A1: the Add Food button stays visible above the nav at every scroll position', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000)

  const account = makeAccount('today')
  await signUp(request, account)
  await signIn(page.context(), account)

  const dayResponse = page.waitForResponse((res) => res.url().includes('/api/daily-log?date='))
  await page.goto('/today', { timeout: COLD_ROUTE_TIMEOUT_MS })
  const day = await dayResponse
  expect(day.status(), `day read: ${await day.text()}`).toBe(200)
  const date = new URL(day.url()).searchParams.get('date')
  expect(date, 'the page reads a dated day').toMatch(/^\d{4}-\d{2}-\d{2}$/)

  for (let i = 0; i < ENTRY_COUNT; i += 1) {
    const food = await createFood(page.context(), `Phone Food ${i} ${account.email}`)
    const res = await page.context().request.post('/api/daily-log', {
      data: { foodId: food.id, date },
    })
    expect(res.status(), `entry ${i}: ${await res.text()}`).toBe(200)
  }

  await page.reload()
  await expect(page.locator('[data-entry-list] > *')).toHaveCount(ENTRY_COUNT)
  await page.addStyleTag({ content: INSET_STYLE })

  const navHeight = await page.evaluate(
    () => document.querySelector('nav')?.getBoundingClientRect().height ?? 0,
  )
  expect(navHeight, 'nav is 64px + 1px border + 34px inset').toBeCloseTo(99, 0)
  expect(await shellPadding(page), 'shell clears the nav plus a 16px gap').toBe('115px')

  const top = await measure(page)
  expect(top.buttonBottom, 'button bottom at scroll 0').toBeLessThanOrEqual(top.navTop)
  expect(top.buttonTop, 'button top at scroll 0').toBeGreaterThanOrEqual(0)

  await scrollToBottom(page)
  const bottom = await measure(page)

  expect(bottom.buttonBottom, 'button bottom at max scroll').toBeLessThanOrEqual(bottom.navTop)
  expect(bottom.buttonBottom, 'button bottom is on screen').toBeLessThanOrEqual(bottom.innerHeight)
  expect(bottom.hitIsButton, 'the button bottom edge is the hit target').toBe(true)
  expect(bottom.lastEntryBottom, 'the last entry clears the pinned bar').toBeLessThanOrEqual(
    bottom.barTop,
  )
})

test('A2: another tab page clears the nav too', async ({ page, request }) => {
  test.setTimeout(90_000)

  const account = makeAccount('today')
  await signUp(request, account)
  await signIn(page.context(), account)

  await page.goto('/settings', { timeout: COLD_ROUTE_TIMEOUT_MS })
  await page.addStyleTag({ content: INSET_STYLE })

  expect(await shellPadding(page)).toBe('115px')
})
