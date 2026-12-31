import { createContext, useContext } from 'react'

/** Where in Settings: `routine`, or `routine/planning` for a tab or a setting of it. */
export const SettingsPlace = createContext<{ at?: string; go: (place: string) => void }>({ go: () => {} })
export const useSettingsPlace = () => useContext(SettingsPlace)

/** The place in Settings that an address is, `routine/planning` of `#/settings/routine/planning`; null for any other. */
export const settingsIn = (path: string) => { const at = /^(?:#?\/)?settings(?:\/([^?]*))?(?:\?|$)/.exec(path); return at && (at[1] || 'account') }
