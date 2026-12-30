import type { Searchable } from '@devflow/core/query'

/** Something found. `body` is text it was found by that its label doesn't show. */
export interface Found { id: string; label: string; hint?: string; body?: string; /** A small marker after the label, such as where a file is kept. */ mark?: React.ReactNode; icon: React.ReactNode; group: string; open: () => void }
/** A service that is asked over the network. */
export interface Source { name: string; find: (term: string) => Promise<Found[]> }
/** Something on this device, with what it is found by. `at`: when it last changed, for the ones offered before anything is typed. */
export interface Entry extends Found, Pick<Searchable, 'keys'> { at?: string }

/** The search window is a page's. The app puts it here when it starts (mount.tsx), for the commands that open it. */
export const SEARCH: { current: { open(): void; toggle(): void } | null } = { current: null }
