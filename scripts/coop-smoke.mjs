#!/usr/bin/env node
// Two-account co-op smoke test: partnership -> shared libraries -> permissions -> co-op workout -> co-op meal.
// Usage: node scripts/coop-smoke.mjs [emailA] [passwordA] [emailB] [passwordB] [--dry-run]
//   (defaults create two throwaway accounts)
// Exits 0 with "COOP SMOKE: PASS" or 1 with the first failing step.
const BASE = process.env.COOP_SMOKE_BASE || process.env.AUTH_SMOKE_BASE || `http://localhost:${process.env.PORT || 3000}`;
const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const pos = argv.filter((a) => a !== '--dry-run');
const stamp = Date.now();
const emailA = pos[0] || `coop_a_${stamp}@example.com`;
const passwordA = pos[1] || `Coop!A${stamp}`;
const emailB = pos[2] || `coop_b_${stamp}@example.com`;
const passwordB = pos[3] || `Coop!B${stamp}`;

const makeClient = () => {
  const jar = {};
  const cookies = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  const save = (res) => (res.headers.getSetCookie?.() || []).forEach((c) => {
    const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1);
  });
  const req = async (p, init = {}) => {
    const r = await fetch(BASE + p, {
      ...init,
      redirect: 'manual',
      headers: { ...(init.headers || {}), cookie: cookies() },
    });
    save(r);
    return r;
  };
  const json = async (p, init = {}) => {
    const r = await req(p, init);
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  return { req, json };
};

const step = async (name, fn) => {
  try { await fn(); console.log(`ok   ${name}`); }
  catch (e) { console.error(`FAIL ${name}: ${e.message}`); console.error('COOP SMOKE: FAIL'); process.exit(1); }
};

if (dryRun) {
  console.log(`ok   argv (${emailA} / ${emailB})`);
  console.log(`ok   base ${BASE}`);
  console.log('COOP SMOKE: PASS (dry run)');
  process.exit(0);
}

const A = makeClient();
const B = makeClient();

const signup = async (client, email, password, name) => {
  const r = await client.req('/api/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, name }),
  });
  if (!r.ok && r.status !== 409) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
};

const login = async (client, email, password) => {
  const { csrfToken } = await client.json('/api/auth/csrf');
  if (!csrfToken) throw new Error('no csrfToken in response');
  const r = await client.req('/api/auth/callback/credentials', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ csrfToken, email, password }),
  });
  if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
  const dest = r.headers.get('location') || '';
  if (/error=/i.test(dest)) throw new Error(`redirected to ${dest}`);
  const s = await client.json('/api/auth/session');
  if (!s?.user) throw new Error(`no user in session: ${JSON.stringify(s).slice(0, 200)}`);
};

const today = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

await step('account A signup + login', async () => {
  await signup(A, emailA, passwordA, 'Coop A');
  await login(A, emailA, passwordA);
});
await step('account B signup + login', async () => {
  await signup(B, emailB, passwordB, 'Coop B');
  await login(B, emailB, passwordB);
});

let partnerId;
await step('prereq 0: partnership invited and accepted', async () => {
  const invite = await A.json('/api/partner', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: emailB }),
  });
  const incoming = await B.json('/api/partner');
  const pending = (incoming.incoming || incoming.pending || []).find((p) => p.id === invite.id || p.status === 'pending');
  if (!pending) throw new Error(`no pending invite for B: ${JSON.stringify(incoming).slice(0, 200)}`);
  await B.json('/api/partner/accept', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: pending.id }),
  });
  const after = await A.json('/api/partner');
  const accepted = (after.partners || after.accepted || []).find((p) => p.status === 'accepted');
  if (!accepted) throw new Error(`partnership not accepted: ${JSON.stringify(after).slice(0, 200)}`);
  partnerId = accepted.partnerId || accepted.userId || accepted.id;
});

let foodId;
await step('prereq 2: shared food database', async () => {
  const food = await A.json('/api/foods', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `Coop Food ${stamp}`, calories: 100, proteinG: 10, fatG: 2, carbG: 5, servingG: 100 }),
  });
  foodId = food.id;
  const list = await B.json('/api/foods');
  const rows = list.foods || list;
  const shared = rows.find((f) => f.id === foodId);
  if (!shared) throw new Error('A food not visible to B');
  if (shared.owner !== 'partner') throw new Error(`expected owner partner, got ${shared.owner}`);
});

await step('prereq 4: permission control governs writes', async () => {
  await A.json('/api/partner/permissions', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ canWriteAtoB: false, canWriteBtoA: false }),
  });
  const denied = await B.req(`/api/foods/${foodId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `Coop Food ${stamp} edited` }),
  });
  if (denied.status !== 403) throw new Error(`expected 403 with permission off, got ${denied.status}`);
});

await step('prereq 3: partner can adjust the other entry once permitted', async () => {
  await A.json('/api/partner/permissions', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ canWriteAtoB: false, canWriteBtoA: true }),
  });
  const allowed = await B.req(`/api/foods/${foodId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `Coop Food ${stamp} edited` }),
  });
  if (allowed.status !== 200) throw new Error(`expected 200 with permission on, got ${allowed.status}`);
});

await step('prereq 1: shared exercise database', async () => {
  const ex = await A.json('/api/exercises', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `Coop Exercise ${stamp}`, muscleGroup: 'chest' }),
  });
  const list = await B.json('/api/exercises');
  const rows = list.exercises || list;
  const shared = rows.find((e) => e.id === ex.id);
  if (!shared) throw new Error('A exercise not visible to B');
  if (shared.owner !== 'partner') throw new Error(`expected owner partner, got ${shared.owner}`);
});

await step('prereq 6: a meal eaten together is tracked once', async () => {
  const groupId = `coop-${stamp}`;
  const entry = await A.json('/api/daily-log', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ date: today(), foodId, multiplier: 1, coop: true, coopGroupId: groupId }),
  });
  if (!entry.coopGroupId) throw new Error('caller entry has no coopGroupId');
  const bLog = await B.json(`/api/daily-log?date=${today()}`);
  const twin = (bLog.entries || []).find((e) => e.coopGroupId === groupId);
  if (!twin) throw new Error('no twin entry in B daily log');
  if (twin.id === entry.id) throw new Error('twin is the same row as the caller entry');
  const again = await A.json('/api/daily-log', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ date: today(), foodId, multiplier: 1, coop: true, coopGroupId: groupId }),
  });
  if (again.id !== entry.id) throw new Error('repeat POST created a second pair');
});

await step('prereq 5: a workout logged once records for both', async () => {
  const session = await A.json('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  const joined = await B.json('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionId: session.id }),
  });
  if (!joined.id) throw new Error('join returned no session');
  const set = await A.json(`/api/sessions/${session.id}/sets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ exerciseId: (await A.json('/api/exercises')).exercises?.[0]?.id, setNumber: 1, weight: 100, reps: 5 }),
  });
  if (!set.coopSetId) throw new Error('caller set has no coopSetId');
  const twinSession = await B.json(`/api/sessions/${joined.id}`);
  const twin = (twinSession.setLogs || []).find((s) => s.coopSetId === set.id);
  if (!twin) throw new Error('no twin set in the partner session');
});

await step('second account carries a sex field', async () => {
  const s = await B.json('/api/settings');
  if (!('sex' in s)) throw new Error(`no sex field: ${JSON.stringify(s).slice(0, 200)}`);
});

console.log('COOP SMOKE: PASS');
