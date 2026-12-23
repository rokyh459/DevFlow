import { useCallback, useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../database/db'
import { onPhone } from './surface'

/** What the phone allows DevFlow. `background`: Android doesn't hold it back to save battery. */
export interface PhoneState { notifications: boolean; background: boolean; maker: string }
export type PhonePage = 'notifications' | 'background' | 'app'
/** Set by the Android app before the first render (mobile/web/main.ts). */
export const PHONE: { current: { state: () => Promise<PhoneState>; ask: (what: PhonePage) => Promise<void> } | null } = { current: null }

/** The phone starts empty and gets everything from the backup: until that is in, nothing is known to be missing, so no page may say it is empty. */
export const useArriving = () => useLiveQuery(async () => onPhone() && !(await db.backup.get('backup'))?.lastSyncAt, []) ?? onPhone()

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
