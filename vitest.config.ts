import { defineConfig } from 'vitest/config'
import { alias } from './scripts/lib/packages.mjs'

/** The unit tests of every package and app. One package: npx vitest run packages/core */
export default defineConfig({
  resolve: { alias },
  test: {
    include: ['packages/{core,ui,backend,kit,modules,worker,app}/test/**/*.test.ts', 'apps/mobile/test/**/*.test.ts'],
    setupFiles: ['tests/support/setup.ts'],
    environment: 'node',
  },
})
