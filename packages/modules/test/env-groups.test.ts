import { expect, test } from 'vitest'
import { keyGroups } from '@devflow/modules/local/ui/envGroups'

test('keys go by what they start with, and those that are alone come last', () => {
  expect(keyGroups(['APP_NAME', 'PORT', 'DB_HOST', 'APP_KEY', 'SENTRY_DSN', 'DB_PORT', '_X'])).toEqual([
    { name: 'APP', keys: ['APP_NAME', 'APP_KEY'] }, { name: 'DB', keys: ['DB_HOST', 'DB_PORT'] }, { name: '', keys: ['PORT', 'SENTRY_DSN', '_X'] },
  ])
  expect(keyGroups([])).toEqual([])
})
