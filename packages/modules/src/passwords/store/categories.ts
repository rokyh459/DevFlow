import { entryOf, type Entry } from '@devflow/core/secrets/entry'
import { STATUS_COLORS } from '@devflow/kit/layout/status'
import { addEntries, type Item } from './entries'

/*
 * Categories to choose from before there are any. One is only saved with the first password in it: saved from the start,
 * a device that can't open them can't tell them from passwords, and says there are some where nobody added any.
 */
const FIRST: [icon: string, title: string][] = [['✉️', 'Email'], ['💬', 'Social'], ['🏦', 'Banking'], ['💼', 'Work'], ['🛒', 'Shopping'], ['🧑‍💻', 'Development'], ['🎬', 'Entertainment']]
const NOT_SAVED = 'first:'
export interface Offer { id: string; entry: Entry }
const OFFERS: Offer[] = FIRST.map(([icon, title], i) => ({ id: NOT_SAVED + title, entry: entryOf({ type: 'category', title, icon, color: STATUS_COLORS[i % STATUS_COLORS.length], order: i }) }))
const named = (list: readonly Item[], title: string) => list.find(c => c.entry.title.toLowerCase() === title.toLowerCase())

/** Those that aren't there yet, by name. */
export const offered = (saved: readonly Item[]) => OFFERS.filter(o => !named(saved, o.entry.title))

/** The id to save in a password. One that was only offered is saved now. */
export async function savedCategory(id: string | null, saved: readonly Item[]): Promise<string | null> {
  const offer = OFFERS.find(o => o.id === id)
  if (!offer) return id
  return named(saved, offer.entry.title)?.id ?? (await addEntries([{ projectId: null, entry: offer.entry }]))[0]
}
