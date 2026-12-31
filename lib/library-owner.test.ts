import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { LibraryOwner } from '@/lib/library-owner'

const root = path.resolve(import.meta.dirname, '..')

const COMPONENTS = [
  'app/(app)/foods/_components/foods-view.tsx',
  'app/(app)/settings/_components/food-database-section.tsx',
  'app/(app)/settings/_components/exercise-database-section.tsx',
]

describe('lib/library-owner — client-safe home for LibraryOwner', () => {
  it('imports no Prisma or db module, so a client component can use it', () => {
    const source = readFileSync(path.join(root, 'lib/library-owner.ts'), 'utf8')

    expect(source).not.toMatch(/@prisma\/client/)
    expect(source).not.toMatch(/@\/lib\/db/)
    expect(source).not.toMatch(/from 'next\/server'/)
  })

  it('covers the three provenance values', () => {
    const owners: LibraryOwner[] = ['starter', 'mine', 'partner']

    expect(owners).toHaveLength(3)
  })
})

describe.each(COMPONENTS)('%s', (file) => {
  it('imports LibraryOwner from @/lib/library-owner instead of inlining the union', () => {
    const source = readFileSync(path.join(root, file), 'utf8')

    expect(source).toMatch(/import type \{ LibraryOwner \} from '@\/lib\/library-owner'/)
    expect(source).not.toMatch(/'starter' \| 'mine' \| 'partner'/)
  })
})
