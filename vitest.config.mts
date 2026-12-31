import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      // `mobile/` resolves `@/` against `mobile/` (mobile/tsconfig.json), so a root test that
      // imports a mobile module needs this entry ahead of the root `@` alias.
      '@/src/utils': path.resolve(import.meta.dirname, 'mobile/src/utils'),
      '@': path.resolve(import.meta.dirname),
    },
  },
  test: {
    environment: 'node',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    include: ['**/*.test.{ts,tsx}', '**/*.spec.{ts,tsx}'],
    exclude: [
      'node_modules/**',
      'mobile/**',
      'e2e/**',
      '.next/**',
      'public/**',
      'dist/**',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['lib/**', 'app/api/**', 'components/**'],
      exclude: ['**/*.d.ts', 'mobile/**', '**/*.test.{ts,tsx}'],
    },
  },
})
