import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// AC16 pins lib/ownership.test.ts: it must keep passing with zero edits. `git diff --exit-code`
// cannot prove that here because the file is untracked, so the content is pinned by checksum
// instead. The expected digest is recorded on the AC16 line of .agents/specs/T3.md.
const PINNED_SHA256 = 'a284f5130b09e0b29058b8172b50ccadd2e15011adfec6d7ad0e2bc0764c9a9c'
// AC29 pins lib/ownership.shared-reads.test.ts the same way. The expected digest is recorded on
// the AC29 line of .agents/specs/T4.md.
const SHARED_READS_SHA256 = 'e5382b6fa9ca109751e78171195867826e0a65cf37ab72eb6273ca7c8ed04d7c'

const pinnedFile = path.join(import.meta.dirname, 'ownership.test.ts')
const sharedReadsFile = path.join(import.meta.dirname, 'ownership.shared-reads.test.ts')

describe('AC16 — lib/ownership.test.ts is unmodified', () => {
  it('matches the sha256 recorded in the T3 spec', () => {
    const digest = createHash('sha256').update(readFileSync(pinnedFile)).digest('hex')

    expect(digest).toBe(PINNED_SHA256)
  })
})

describe('AC29 — lib/ownership.shared-reads.test.ts is unmodified', () => {
  it('matches the sha256 recorded in the T4 spec', () => {
    const digest = createHash('sha256').update(readFileSync(sharedReadsFile)).digest('hex')

    expect(digest).toBe(SHARED_READS_SHA256)
  })
})
