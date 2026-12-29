#!/usr/bin/env node
// Starts a throwaway Postgres cluster for the E2E suite, using the embedded-postgres binaries.
// No root, no Docker, no system install: the cluster runs as this user on a non-default port.
//
// Usage:
//   node scripts/test-db.mjs            # start and stay in the foreground (Ctrl-C to stop)
//   node scripts/test-db.mjs --reset    # wipe the data directory first, then start
//
// Prints the DATABASE_URL on stdout once the cluster accepts connections, so a caller can wait
// for that line instead of sleeping.
import EmbeddedPostgres from 'embedded-postgres'
import { rm } from 'node:fs/promises'
import path from 'node:path'

const PORT = Number(process.env.TEST_DB_PORT || 55432)
const USER = 'postgres'
const PASSWORD = 'postgres'
const DATABASE = process.env.TEST_DB_NAME || 'fittrk_test'
const DATA_DIR = path.resolve(process.cwd(), '.test-db/data')
const reset = process.argv.includes('--reset')

const url = `postgresql://${USER}:${PASSWORD}@localhost:${PORT}/${DATABASE}`

const pg = new EmbeddedPostgres({
  databaseDir: DATA_DIR,
  port: PORT,
  user: USER,
  password: PASSWORD,
  persistent: true,
  // Quiet by default: initdb and postgres both log to stderr, which reads as failure in CI logs.
  onLog: (m) => {
    if (process.env.TEST_DB_VERBOSE) console.log(`[pg] ${m}`)
  },
  onError: (e) => console.error(`[pg] ${e instanceof Error ? e.message : e}`),
})

const shutdown = async (signal) => {
  console.log(`\n[test-db] ${signal} received, stopping cluster`)
  try {
    await pg.stop()
  } catch (err) {
    console.error(`[test-db] stop failed: ${err instanceof Error ? err.message : err}`)
  }
  process.exit(0)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

if (reset) {
  console.log(`[test-db] --reset: removing ${DATA_DIR}`)
  await rm(DATA_DIR, { recursive: true, force: true })
}

console.log(`[test-db] initialising cluster in ${DATA_DIR}`)
await pg.initialise()

console.log(`[test-db] starting on port ${PORT}`)
await pg.start()

try {
  await pg.createDatabase(DATABASE)
  console.log(`[test-db] created database ${DATABASE}`)
} catch (err) {
  // Already present from a previous run: not an error, the cluster is persistent.
  const message = err instanceof Error ? err.message : String(err)
  if (!/already exists/i.test(message)) throw err
  console.log(`[test-db] database ${DATABASE} already exists`)
}

console.log(`[test-db] ready`)
console.log(`DATABASE_URL=${url}`)
