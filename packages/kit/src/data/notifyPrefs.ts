import { useLiveQuery } from 'dexie-react-hooks'
import { execute } from '@devflow/core/actions/registry'
import type { PrefsPatch } from '@devflow/core/notify/actions'
import { DEFAULT_PREFS, PREFS_KEY, readPrefs, type NotifyPrefs } from '@devflow/core/notify/prefs'
import { getKV } from '@devflow/core/database/db'
import { useUi } from './state'

export const usePrefs = (): NotifyPrefs => useLiveQuery(async () => readPrefs(await getKV(PREFS_KEY, {})), []) ?? DEFAULT_PREFS

export const changePrefs = (patch: PrefsPatch) =>
  execute('notify.prefs.update', patch).catch(e => useUi.getState().toast({ text: (e as Error).message, tone: 'error' }))
