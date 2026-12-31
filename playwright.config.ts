import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'build/test-results',
  // Screenshots for design review run only with SHOTS=1.
  testMatch: process.env.SHOTS ? /\.shot\.ts$/ : /\.spec\.ts$/,
  timeout: 60_000,
  // Files side by side, the tests of one file in order. Each worker is a whole browser: fewer on a busy computer (--workers 1).
  workers: 2,
  reporter: 'list',
})
