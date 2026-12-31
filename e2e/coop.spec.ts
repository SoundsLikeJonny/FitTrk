import { expect, test } from '@playwright/test'

import {
  coopEnvReady,
  coopSkipReason,
  createFood,
  joinSession,
  linkPartners,
  makeAccount,
  signIn,
  signUp,
  startSession,
} from './fixtures/coop'

// T19 R3: a missing database must read as a skip with a named reason, never as a product failure.
test.skip(!coopEnvReady, coopSkipReason)

const BADGE = '[data-coop-badge]'

// A cold dev server compiles the session route on the first request, and seven parallel workers
// share that compile. The panel wait covers it, so a slow first compile reads as slow, not as a
// missing element.
const COLD_ROUTE_TIMEOUT_MS = 30_000

// The wait budget above is only real when the per-test timeout is larger. Playwright defaults to
// 30 s per test, and E7 spends part of that budget on two sign-ups, two sign-ins, a partner link,
// an exercise create, a session start, a join and a set post before the first wait.
const E7_TEST_TIMEOUT_MS = 90_000

test('E1: a partner invite is sent and accepted', async ({ browser, request }) => {
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  const pageA = await ctxA.newPage()
  await pageA.goto('/settings')
  await pageA.getByPlaceholder('partner@example.com').fill(b.email)
  await pageA.getByRole('button', { name: 'Send invite' }).click()
  await expect(pageA.getByText(/Invite sent to/)).toBeVisible()
  await expect(pageA.getByText('Pending')).toBeVisible()

  const pageB = await ctxB.newPage()
  await pageB.goto('/settings')
  await expect(pageB.getByText(/invited you/)).toBeVisible()
  await pageB.getByRole('button', { name: 'Accept' }).click()
  await expect(pageB.getByText(/can edit your library/)).toBeVisible()

  await pageA.reload()
  await expect(pageA.getByText(/can edit your library/)).toBeVisible()

  await ctxA.close()
  await ctxB.close()
})

test('E2: a co-op meal carries the shared badge on both accounts', async ({ browser, request }) => {
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  // Partnership through the API: E1 already covers the invite UI, and this test is about the meal.
  await linkPartners(ctxA, ctxB, b.email)

  const food = await createFood(ctxA, `Coop Meal ${Date.now()}`)

  const pageA = await ctxA.newPage()
  await pageA.goto('/today')
  await pageA.getByRole('button', { name: 'Add Food' }).click()
  await pageA.getByPlaceholder('Search foods...').fill(food.name)
  await pageA.getByText(food.name, { exact: true }).click()
  await pageA.getByLabel('Share with partner').click()
  await pageA.getByRole('button', { name: 'Add to Log' }).click()

  await expect(pageA.locator(BADGE)).toBeVisible()

  const pageB = await ctxB.newPage()
  await pageB.goto('/today')
  await expect(pageB.getByText(food.name)).toBeVisible()
  await expect(pageB.locator(BADGE)).toBeVisible()

  await ctxA.close()
  await ctxB.close()
})

test('E3: a joined co-op workout carries the shared badge in the active banner', async ({
  browser,
  request,
}) => {
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  await linkPartners(ctxA, ctxB, b.email)

  const sessionA = await startSession(ctxA, 'Coop Workout')
  const twin = await joinSession(ctxB, sessionA.id)
  expect(twin.coopSessionId, 'twin links back to the starter').toBe(sessionA.id)

  const pageA = await ctxA.newPage()
  await pageA.goto('/today')
  await expect(pageA.locator(BADGE)).toBeVisible()

  const pageB = await ctxB.newPage()
  await pageB.goto('/today')
  await expect(pageB.locator(BADGE)).toBeVisible()

  await ctxA.close()
  await ctxB.close()
})

test('E4: a set written by one partner reaches the other within the poll window', async ({
  browser,
  request,
}) => {
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  await linkPartners(ctxA, ctxB, b.email)

  const exerciseName = `Coop Press ${Date.now()}`
  const exerciseRes = await ctxA.request.post('/api/exercises', {
    data: { name: exerciseName, bodyPart: 'Chest', category: 'Compound' },
  })
  expect(exerciseRes.status(), await exerciseRes.text()).toBe(200)
  const exercise = await exerciseRes.json()

  const sessionA = await startSession(ctxA, 'Coop Workout')
  const twin = await joinSession(ctxB, sessionA.id)

  // B watches its own twin session before the set exists, so the assertion is on the poll, not a
  // reload. The twin has its own id; navigating to A's id would be a session B does not own.
  const pageB = await ctxB.newPage()
  await pageB.goto(`/session/${twin.id}`)
  await expect(pageB.getByText(exerciseName)).toBeHidden()

  const setRes = await ctxA.request.post(`/api/sessions/${sessionA.id}/sets`, {
    data: { exerciseId: exercise.id, setNumber: 1, weight: 135, reps: 5 },
  })
  expect(setRes.status(), await setRes.text()).toBe(200)

  await expect(pageB.getByText(exerciseName)).toBeVisible({ timeout: 10_000 })

  await ctxA.close()
  await ctxB.close()
})

test('E5: finishing one side finishes the twin and badges the partner history row', async ({
  browser,
  request,
}) => {
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  await linkPartners(ctxA, ctxB, b.email)

  const sessionA = await startSession(ctxA, 'Coop Workout')
  await joinSession(ctxB, sessionA.id)

  const finish = await ctxA.request.put(`/api/sessions/${sessionA.id}`, {
    data: { finishedAt: new Date().toISOString(), durationSec: 600 },
  })
  expect(finish.status(), await finish.text()).toBe(200)

  const pageB = await ctxB.newPage()
  await pageB.goto('/history')
  await expect(pageB.getByText('Coop Workout')).toBeVisible()
  await expect(pageB.locator(BADGE)).toBeVisible()

  await ctxA.close()
  await ctxB.close()
})

test('E6: removing a partner clears both sides and hides the ex-partner foods', async ({
  browser,
  request,
}) => {
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  await linkPartners(ctxA, ctxB, b.email)

  // The account email carries the per-run stamp, so the name is unique per run without reading
  // the wall clock (rule 13).
  const food = await createFood(ctxB, `Partner Food ${b.email}`)

  // While the partnership holds, A reads B's private food.
  const before = await (await ctxA.request.get('/api/foods')).json()
  expect(before.map((row: { name: string }) => row.name)).toContain(food.name)

  // `toPartnerState` reports the other party, so A's own state names B.
  const stateA = await (await ctxA.request.get('/api/partner')).json()
  const partnerId = stateA?.partnership?.partnerId
  expect(partnerId, 'A sees the accepted partner').toBeTruthy()

  const remove = await ctxA.request.post('/api/partner/remove', { data: { partnerId } })
  expect(remove.status(), `remove: ${await remove.text()}`).toBe(200)
  expect(await remove.json()).toEqual({ partnership: null })

  const afterA = await (await ctxA.request.get('/api/partner')).json()
  expect(afterA.partnership, 'A has no partner').toBeNull()
  const afterB = await (await ctxB.request.get('/api/partner')).json()
  expect(afterB.partnership, 'B has no partner').toBeNull()

  const foodsA = await (await ctxA.request.get('/api/foods')).json()
  expect(foodsA.map((row: { name: string }) => row.name)).not.toContain(food.name)

  await ctxA.close()
  await ctxB.close()
})

// Spec T43 section 7.8 asks for this test as "E6". T42 shipped its partner-remove test under that
// name first, so the panel test takes the next free number rather than renaming a shipped test.
test('E7: the partner panel shows the other account set and rest countdown', async ({
  browser,
  request,
}) => {
  test.setTimeout(E7_TEST_TIMEOUT_MS)

  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  await linkPartners(ctxA, ctxB, b.email)

  const exerciseName = `Coop Press ${Date.now()}`
  const exerciseRes = await ctxA.request.post('/api/exercises', {
    data: { name: exerciseName, bodyPart: 'Chest', category: 'Compound' },
  })
  expect(exerciseRes.status(), await exerciseRes.text()).toBe(200)
  const exercise = await exerciseRes.json()

  const sessionA = await startSession(ctxA, 'Coop Workout')
  const twin = await joinSession(ctxB, sessionA.id)

  const setRes = await ctxA.request.post(`/api/sessions/${sessionA.id}/sets`, {
    data: { exerciseId: exercise.id, setNumber: 1, weight: 135, reps: 5 },
  })
  expect(setRes.status(), await setRes.text()).toBe(200)

  // B watches its own twin session, so the panel is fed by B's own GET and never by a read of
  // A's row (rule 2). The twin has its own id.
  const pageB = await ctxB.newPage()
  await pageB.goto(`/session/${twin.id}`)
  await expect(pageB.getByText(exerciseName)).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })

  const panel = pageB.getByTestId('partner-panel')
  await expect(panel).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })
  await expect(panel).toContainText('Coop Workout')
  await expect(panel).toContainText('135')
  await expect(panel).toContainText('5')
  await expect(panel).toContainText('0/1 sets')

  // A starts a rest on its own row. The countdown is asserted as a shape, never as a wall-clock
  // value (rule 13).
  const rest = await ctxA.request.put(`/api/sessions/${sessionA.id}`, {
    data: { restStartedAt: new Date().toISOString(), restDurationSec: 90 },
  })
  expect(rest.status(), await rest.text()).toBe(200)

  await expect(panel).toContainText(/\d{2}:\d{2}/, { timeout: COLD_ROUTE_TIMEOUT_MS })

  await ctxA.close()
  await ctxB.close()
})
