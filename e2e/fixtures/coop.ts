import { expect, type APIRequestContext, type BrowserContext } from '@playwright/test'

/**
 * The co-op flows cannot run without a database: `authorize()` in `auth.ts` queries
 * `prisma.user`, so sign-in fails before any co-op surface is reachable. Both variables are
 * required, and a missing one must read as a skip rather than a product failure (T19 R3).
 */
export const coopEnvReady = Boolean(process.env.DATABASE_URL && process.env.AUTH_SECRET)

export const coopSkipReason =
  'needs DATABASE_URL and AUTH_SECRET: sign-in queries prisma.user, so the co-op flows cannot run without a database'

export type Account = { email: string; password: string; name: string }

/**
 * Per-run unique accounts, matching `scripts/coop-smoke.mjs:9-13`, so repeated runs never collide
 * on `User.email` (T19 R2). Called per test, never at module scope.
 */
export function makeAccount(prefix: string): Account {
  const stamp = `${Date.now()}${Math.random().toString(36).slice(2, 8)}`
  return {
    email: `coop_${prefix}_${stamp}@example.com`,
    password: `Coop!${stamp}`,
    name: `Coop ${prefix}`,
  }
}

export async function signUp(request: APIRequestContext, account: Account) {
  const res = await request.post('/api/signup', {
    data: { email: account.email, password: account.password, name: account.name },
  })
  expect(res.status(), `signup ${account.email}: ${await res.text()}`).toBe(200)
}

/**
 * Signs in through the real credentials callback (T19 R1). No cookie injection and no committed
 * `storageState`: the csrf token is fetched, the callback is posted, and the session is read back.
 */
export async function signIn(context: BrowserContext, account: Account) {
  const csrfRes = await context.request.get('/api/auth/csrf')
  expect(csrfRes.ok(), 'csrf endpoint').toBeTruthy()
  const { csrfToken } = await csrfRes.json()
  expect(csrfToken, 'csrf token').toBeTruthy()

  const res = await context.request.post('/api/auth/callback/credentials', {
    form: { csrfToken, email: account.email, password: account.password },
    maxRedirects: 0,
  })
  expect(res.status(), `credentials callback for ${account.email}`).toBeLessThan(400)
  expect(res.headers()['location'] ?? '', 'callback redirect').not.toContain('error=')

  const sessionRes = await context.request.get('/api/auth/session')
  const session = await sessionRes.json()
  expect(session?.user?.email, `session for ${account.email}`).toBe(account.email)
}

/** Creates the account and signs the context in. */
export async function signUpAndSignIn(
  context: BrowserContext,
  request: APIRequestContext,
  account: Account
) {
  await signUp(request, account)
  await signIn(context, account)
}

/**
 * Seeds the co-op workout join through the API. `POST /api/sessions` accepts `sessionId` and
 * treats it as `joinId`, but no UI caller passes it (T19 §2.3), so the join cannot be clicked.
 * The tests assert the resulting UI, never this call (T19 R4).
 */
export async function joinSession(context: BrowserContext, sessionId: string) {
  const res = await context.request.post('/api/sessions', { data: { sessionId } })
  expect(res.status(), `join ${sessionId}: ${await res.text()}`).toBe(200)
  return (await res.json()) as { id: string; coopSessionId: string | null }
}

/** Starts a plain workout for the signed-in account and returns its id. */
export async function startSession(context: BrowserContext, name: string) {
  const res = await context.request.post('/api/sessions', { data: { name } })
  expect(res.status(), `start session: ${await res.text()}`).toBe(200)
  return (await res.json()) as { id: string; coopSessionId: string | null }
}

/** Creates a private food for the signed-in account and returns its id. */
export async function createFood(context: BrowserContext, name: string) {
  const res = await context.request.post('/api/foods', {
    data: { name, amountG: 100, cal: 200, fatG: 5, carbG: 20, proteinG: 15, typicalG: 100 },
  })
  expect(res.status(), `create food: ${await res.text()}`).toBe(200)
  return (await res.json()) as { id: string; name: string }
}

/**
 * Links two signed-in contexts as partners through the API.
 *
 * `toPartnerState` reports `partnerId` as the *other* party relative to the caller
 * (`lib/partner.ts:32`), so B must read its own state to learn A's id. Reading it from A's state
 * yields B's own id, and `accept` then looks for a partnership B has with itself — a 404.
 */
export async function linkPartners(ctxA: BrowserContext, ctxB: BrowserContext, bEmail: string) {
  const invite = await ctxA.request.post('/api/partner', { data: { email: bEmail } })
  expect(invite.status(), `invite: ${await invite.text()}`).toBe(200)

  const state = await (await ctxB.request.get('/api/partner')).json()
  const partnerId = state?.partnership?.partnerId
  expect(partnerId, 'B sees a pending invite from A').toBeTruthy()

  const accept = await ctxB.request.post('/api/partner/accept', { data: { partnerId } })
  expect(accept.status(), `accept: ${await accept.text()}`).toBe(200)
}
