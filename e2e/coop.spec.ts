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

// A logged food also appears in the suggested strip, so a bare text locator resolves to two
// elements. The entry list is the container above the strip, marked by its own attribute so a
// class change cannot break the locator.
const ENTRY_LIST = '[data-entry-list]'

// A cold dev server compiles the session route on the first request, and seven parallel workers
// share that compile. The panel wait covers it, so a slow first compile reads as slow, not as a
// missing element.
const COLD_ROUTE_TIMEOUT_MS = 30_000

// The wait budget above is only real when the per-test timeout is larger. Playwright defaults to
// 30 s per test, and E9 spends part of that budget on two sign-ups, two sign-ins, a partner link,
// an exercise create, a session start, a join and a set post before the first wait.
const E9_TEST_TIMEOUT_MS = 90_000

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

  const food = await createFood(ctxA, `Partner Food ${b.email}`)

  const pageA = await ctxA.newPage()
  await pageA.goto('/today')
  await pageA.getByRole('button', { name: 'Add Food' }).click()
  await pageA.getByPlaceholder('Search foods...').fill(food.name)
  await pageA.getByText(food.name, { exact: true }).click()
  await pageA.getByRole('radio', { name: 'Both' }).click()
  await pageA.getByRole('button', { name: 'Add to Log' }).click()

  await expect(pageA.locator(BADGE)).toBeVisible()

  const pageB = await ctxB.newPage()
  await pageB.goto('/today')
  await expect(pageB.locator(ENTRY_LIST).getByText(food.name, { exact: true })).toBeVisible()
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

  const exerciseName = `Partner Food ${b.email}`
  const exerciseRes = await ctxA.request.post('/api/exercises', {
    data: { name: exerciseName, bodyPart: 'Chest', category: 'Compound' },
  })
  expect(exerciseRes.status(), await exerciseRes.text()).toBe(200)
  const exercise = await exerciseRes.json()

  const sessionA = await startSession(ctxA, 'Coop Workout')
  const twin = await joinSession(ctxB, sessionA.id)

  // B watches its own twin session before the set exists, so the assertion is on the poll, not a
  // reload. The twin has its own id; navigating to A's id would be a session B does not own.
  // The wait is scoped to the partner panel: T47 renders the partner's exercise name as a group
  // heading there, so a bare text locator matches the own exercise group too.
  const pageB = await ctxB.newPage()
  await pageB.goto(`/session/${twin.id}`)
  const partnerPanel = pageB.getByTestId('partner-panel')
  await expect(partnerPanel.getByText(exerciseName)).toBeHidden()

  const setRes = await ctxA.request.post(`/api/sessions/${sessionA.id}/sets`, {
    data: { exerciseId: exercise.id, setNumber: 1, weight: 135, reps: 5 },
  })
  expect(setRes.status(), await setRes.text()).toBe(200)

  await expect(partnerPanel.getByText(exerciseName)).toBeVisible({ timeout: 10_000 })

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

test('E7: a partner-only meal lands on the partner day and not on the caller day', async ({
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

  const food = await createFood(ctxA, `Partner Only ${a.email}`)

  // The day comes from B's own Today read, so the assertion does not depend on the host time zone
  // (rule 13): the page builds the date with localDateStr(), not a UTC slice. The response is
  // awaited, not the request: a request that is still in flight upserts the same (partnerId, date)
  // row the POST below writes, and the two then race on DailyLog_userId_date_key.
  const pageB = await ctxB.newPage()
  const dayResponse = pageB.waitForResponse((res) => res.url().includes('/api/daily-log?date='))
  await pageB.goto('/today')
  const day = await dayResponse
  expect(day.status(), `B day read: ${await day.text()}`).toBe(200)
  const date = new URL(day.url()).searchParams.get('date')
  expect(date, 'B reads a dated day').toMatch(/^\d{4}-\d{2}-\d{2}$/)

  const post = await ctxA.request.post('/api/daily-log', {
    data: { foodId: food.id, coop: true, coopFor: 'partner', date },
  })
  expect(post.status(), `partner-only post: ${await post.text()}`).toBe(200)
  const entry = await post.json()

  const logA = await (await ctxA.request.get(`/api/daily-log?date=${date}`)).json()
  expect(logA.entries.map((row: { foodId: string }) => row.foodId)).not.toContain(food.id)
  expect(entry.dailyLogId, 'the row belongs to a day A does not own').not.toBe(logA.id)

  const logB = await (await ctxB.request.get(`/api/daily-log?date=${date}`)).json()
  const rows = logB.entries.filter((row: { foodId: string }) => row.foodId === food.id)
  expect(rows, 'B holds exactly one partner-only row').toHaveLength(1)
  expect(rows[0].coopGroupId, 'the row carries a coopGroupId').toBeTruthy()
  expect(rows[0].dailyLogId, 'the row sits in the day the response named').toBe(entry.dailyLogId)

  await pageB.reload()
  await expect(pageB.locator(ENTRY_LIST).getByText(food.name, { exact: true })).toBeVisible()
  await expect(pageB.locator(BADGE)).toBeVisible()

  const pageA = await ctxA.newPage()
  await pageA.goto('/today')
  await expect(pageA.getByRole('button', { name: 'Add Food' })).toBeVisible()
  await expect(pageA.getByText(food.name, { exact: true })).toHaveCount(0)

  await ctxA.close()
  await ctxB.close()
})

test('E8: a meal logged by one partner shows a Remove control and no Edit control under the other partner toggle', async ({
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

  const food = await createFood(ctxA, `Partner Food ${b.email}`)

  const pageA = await ctxA.newPage()
  await pageA.goto('/today')
  await pageA.getByRole('button', { name: 'Add Food' }).click()
  await pageA.getByPlaceholder('Search foods...').fill(food.name)
  await pageA.getByText(food.name, { exact: true }).click()
  await pageA.getByRole('button', { name: 'Add to Log' }).click()
  await expect(pageA.getByText(food.name)).toBeVisible()

  const pageB = await ctxB.newPage()
  await pageB.goto('/today')
  await pageB.getByRole('button', { name: 'Partner', exact: true }).click()

  await expect(pageB.getByText(food.name)).toBeVisible()
  await expect(pageB.locator('[data-partner-totals]')).toBeVisible()
  await expect(pageB.getByRole('button', { name: /^Remove / })).toHaveCount(1)
  await expect(pageB.getByRole('button', { name: /^Edit / })).toHaveCount(0)

  await ctxA.close()
  await ctxB.close()
})

// Spec T45 section 7.8 asks for this test as "E6". T42 shipped its partner-remove test under that
// name first, T43 shipped the partner-only meal test as E7 and T44 shipped the partner-intake test
// as E8, so the panel test takes the next free number rather than renaming a shipped test.
test('E9: the partner panel shows the other account set and rest countdown', async ({
  browser,
  request,
}) => {
  test.setTimeout(E9_TEST_TIMEOUT_MS)
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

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
  const panel = pageB.getByTestId('partner-panel')
  await expect(panel.getByText(exerciseName)).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })
  await expect(panel).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })
  await expect(panel).toContainText('Coop Workout')
  await expect(panel.getByRole('spinbutton').nth(0)).toHaveValue('135')
  await expect(panel.getByRole('spinbutton').nth(1)).toHaveValue('5')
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

test('E10: removing a partner entry clears it from the partner view and keeps the caller twin', async ({
  browser,
  request,
}) => {
  test.setTimeout(E9_TEST_TIMEOUT_MS)
  const a = makeAccount('a')
  const b = makeAccount('b')
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()

  await signUp(request, a)
  await signUp(request, b)
  await signIn(ctxA, a)
  await signIn(ctxB, b)

  await linkPartners(ctxA, ctxB, b.email)

  const food = await createFood(ctxA, `Partner Food ${b.email}`)

  // The day comes from B's own Today read, so the assertion does not depend on the host time zone
  // (rule 13): the page builds the date with localDateStr(), not a UTC slice.
  const pageB = await ctxB.newPage()
  const dayResponse = pageB.waitForResponse((res) => res.url().includes('/api/daily-log?date='))
  await pageB.goto('/today')
  const day = await dayResponse
  expect(day.status(), `B day read: ${await day.text()}`).toBe(200)
  const date = new URL(day.url()).searchParams.get('date')
  expect(date, 'B reads a dated day').toMatch(/^\d{4}-\d{2}-\d{2}$/)

  const post = await ctxA.request.post('/api/daily-log', {
    data: { foodId: food.id, coop: true, date },
  })
  expect(post.status(), `coop post: ${await post.text()}`).toBe(200)

  await pageB.reload()
  await pageB.getByRole('button', { name: 'Partner', exact: true }).click()
  await expect(pageB.locator(ENTRY_LIST).getByText(food.name, { exact: true })).toBeVisible()

  await pageB.getByRole('button', { name: `Remove ${food.name}` }).click()
  await pageB.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()

  await expect(pageB.locator(ENTRY_LIST).getByText(food.name, { exact: true })).toHaveCount(0)

  // The twin rule: B's own log keeps its co-op row, and A's log loses the row B removed.
  const logB = await (await ctxB.request.get(`/api/daily-log?date=${date}`)).json()
  expect(
    logB.entries.filter((row: { foodId: string }) => row.foodId === food.id),
    'B keeps its own twin',
  ).toHaveLength(1)

  const logA = await (await ctxA.request.get(`/api/daily-log?date=${date}`)).json()
  expect(
    logA.entries.filter((row: { foodId: string }) => row.foodId === food.id),
    'A loses the removed row',
  ).toHaveLength(0)

  await ctxA.close()
  await ctxB.close()
})

test('E11: a co-op workout started from the web screen creates the partner twin at once', async ({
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

  const pageA = await ctxA.newPage()
  await pageA.goto('/workouts')
  await pageA.getByRole('radio', { name: 'With Coop b' }).click()
  await pageA.getByRole('button', { name: 'Start Empty Workout' }).click()
  await pageA.waitForURL(/\/session\//)
  const sessionId = new URL(pageA.url()).pathname.split('/').pop()
  expect(sessionId, 'the caller lands in a session').toBeTruthy()

  // No join step: the twin exists the moment the caller's session does.
  const activeB = await (await ctxB.request.get('/api/sessions?active=true')).json()
  expect(activeB?.coopSessionId, 'the twin links back to the caller session').toBe(sessionId)
  expect(activeB?.name, 'the twin carries the caller session name').toBe('Quick Workout')

  await ctxA.close()
  await ctxB.close()
})

test('E12: a partner set tapped on the twin screen completes the other account set', async ({
  browser,
  request,
}) => {
  test.setTimeout(E9_TEST_TIMEOUT_MS)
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
  const exerciseName = `Coop Press ${b.email}`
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

  // B taps the partner set on B's own twin screen, so the write is scoped to B's session and the
  // resolved partner, never to an id from A's screen (rule 2).
  const pageB = await ctxB.newPage()
  await pageB.goto(`/session/${twin.id}`)

  // The exercise name sits in the partner panel heading and in B's own exercise group, so the
  // wait is scoped to the panel rather than to a bare text locator.
  const panel = pageB.getByTestId('partner-panel')
  await expect(panel).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })
  await expect(panel.getByText(exerciseName)).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })
  await panel.getByRole('button').first().click()

  await expect
    .poll(
      async () => {
        const res = await ctxA.request.get(`/api/sessions/${sessionA.id}`)
        const body = await res.json()
        return body.setLogs[0]?.completed
      },
      { timeout: COLD_ROUTE_TIMEOUT_MS }
    )
    .toBe(true)

  // The rest timer belongs to the person who performs the set, so neither side starts one.
  const aRow = await (await ctxA.request.get(`/api/sessions/${sessionA.id}`)).json()
  const bRow = await (await ctxB.request.get(`/api/sessions/${twin.id}`)).json()
  expect(aRow.restStartedAt, 'A started no rest timer').toBeNull()
  expect(bRow.restStartedAt, 'B started no rest timer').toBeNull()

  await ctxA.close()
  await ctxB.close()
})

test('E13: an edit to one partner set leaves the twin value and reaches the partner panel', async ({
  browser,
  request,
}) => {
  test.setTimeout(E9_TEST_TIMEOUT_MS)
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
  const exerciseName = `Coop Press ${b.email}`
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
  const setA = await setRes.json()

  // A edits A's own set. The write names only A's row, so B's twin row keeps the seeded value.
  const editA = await ctxA.request.put(`/api/sessions/${sessionA.id}/sets`, {
    data: { setId: setA.id, weight: 155 },
  })
  expect(editA.status(), await editA.text()).toBe(200)

  const rowA = await (await ctxA.request.get(`/api/sessions/${sessionA.id}`)).json()
  expect(rowA.setLogs[0].weight, 'A reads the edited value').toBe(155)

  const twinRow = await (await ctxB.request.get(`/api/sessions/${twin.id}`)).json()
  expect(twinRow.setLogs[0].weight, 'B keeps the seeded twin value').toBe(135)

  // B's partner panel is fed by B's own GET on the 3s poll, so the new value arrives without a
  // reload and without a read of A's row (rule 2).
  const pageB = await ctxB.newPage()
  await pageB.goto(`/session/${twin.id}`)
  const panelB = pageB.getByTestId('partner-panel')
  await expect(panelB).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })
  await expect(panelB.locator('input[type="number"]').first()).toHaveValue('155', {
    timeout: COLD_ROUTE_TIMEOUT_MS,
  })

  // B edits B's own twin set. The write names only B's row, so A's row keeps the value A wrote.
  const editB = await ctxB.request.put(`/api/sessions/${twin.id}/sets`, {
    data: { setId: twinRow.setLogs[0].id, weight: 95 },
  })
  expect(editB.status(), await editB.text()).toBe(200)

  await expect
    .poll(
      async () => {
        const res = await ctxB.request.get(`/api/sessions/${twin.id}`)
        const body = await res.json()
        return body.setLogs[0]?.weight
      },
      { timeout: COLD_ROUTE_TIMEOUT_MS }
    )
    .toBe(95)

  const rowAAfter = await (await ctxA.request.get(`/api/sessions/${sessionA.id}`)).json()
  expect(rowAAfter.setLogs[0].weight, 'A keeps the value A wrote').toBe(155)

  const pageA = await ctxA.newPage()
  await pageA.goto(`/session/${sessionA.id}`)
  const panelA = pageA.getByTestId('partner-panel')
  await expect(panelA).toBeVisible({ timeout: COLD_ROUTE_TIMEOUT_MS })
  await expect(panelA.locator('input[type="number"]').first()).toHaveValue('95', {
    timeout: COLD_ROUTE_TIMEOUT_MS,
  })

  await ctxA.close()
  await ctxB.close()
})
