import { defineConfig } from 'vitest/config'
import { alias, repo } from '../../../scripts/lib/packages.mjs'

/** The desktop app's end-to-end tests: one app, so one file at a time and the tests in order. */
export default defineConfig({
  resolve: { alias },
  test: {
    root: repo,
    include: ['apps/desktop/e2e/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 120_000,
  },
})
