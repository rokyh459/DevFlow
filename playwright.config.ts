import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // Screenshots for design review run only with SHOTS=1.
  testMatch: process.env.SHOTS ? /\.shot\.ts$/ : /\.spec\.ts$/,
  timeout: 60_000,
  workers: 1,
  reporter: 'list',
})
