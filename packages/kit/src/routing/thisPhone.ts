import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { backend } from '@devflow/backend'
import { onPhone } from './surface'

/** What DevFlow does with the app closed, as the person chose (Checks.kt). `every`: minutes between checks; `keep`: every 5 minutes instead, by a service with a notification that stays. */
export interface Checks { on: boolean; every: number; keep: boolean; wifi: boolean }
/** What the phone allows DevFlow. `background`: Android doesn't hold it back to save battery. */
export interface PhoneState { notifications: boolean; background: boolean; maker: string; checks: Checks }
export type PhonePage = 'notifications' | 'background' | 'app'
/** Set by the Android app before the first render (apps/mobile/web/main.ts). */
export const PHONE: { current: { /** This build can ask Google for a sign-in. */ google: boolean; state: () => Promise<PhoneState>; ask: (what: PhonePage) => Promise<void>; choose: (checks: Checks) => Promise<Checks> } | null } = { current: null }

/** The phone starts empty and gets everything from the backup: until that is in, nothing is known to be missing, so no page may say it is empty. */
export const useArriving = () => useLiveQuery(async () => onPhone() && !(await backend.status())?.at, []) ?? onPhone()

/** Read again whenever the person comes back from Android's settings. */
export function usePhoneState() {
  const [state, setState] = useState<PhoneState | null>(null)
  const read = useCallback(() => { void PHONE.current?.state().then(setState, () => {}) }, [])
  useEffect(() => {
    read()
    const back = () => { if (document.visibilityState === 'visible') read() }
    window.addEventListener('focus', back); document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [read])
  return state
}
