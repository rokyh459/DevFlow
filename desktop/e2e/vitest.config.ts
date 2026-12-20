import { defineConfig } from 'vitest/config'

/** The desktop app's end-to-end tests: one app, so one file at a time and the tests in order. */
export default defineConfig({
  test: {
    root: __dirname + '/../..',
    include: ['desktop/e2e/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 120_000,
  },
})
