import { liveQuery } from 'dexie'
import { db } from '@devflow/core/database/db'

/*
 * One read of a table for everything on the page that lists it. Home alone has a dozen lists of tasks and projects: each
 * reading the whole table, and all of them again after every change, was most of the work of a page.
 */

export interface Rows { /** undefined until the first read. */ rows?: readonly unknown[]; /** These are what is there now, not what was there when the last list went. */ live: boolean; error?: unknown }
interface Table { now: Rows; told: Set<() => void>; stop?: () => void; ending?: ReturnType<typeof setTimeout> }

/** Going from one page to the next, the lists of the one go before those of the other are there. */
const LINGER = 5000
const NOTHING: Rows = { live: false }
let tables = new Map<string, Table>(), of = db

const tableOf = (name: string) => {
  if (of !== db) { for (const t of tables.values()) { clearTimeout(t.ending); t.stop?.() } tables = new Map(); of = db }
  let t = tables.get(name)
  if (!t) tables.set(name, t = { now: NOTHING, told: new Set() })
  return t
}

export function followRows(name: string, tell: () => void): () => void {
  const t = tableOf(name)
  clearTimeout(t.ending)
  t.told.add(tell)
  if (!t.stop) {
    const set = (now: Rows) => { t.now = now; for (const f of [...t.told]) f() }
    const sub = liveQuery(() => db.table(name).toArray()).subscribe({
      next: rows => set({ rows, live: true }),
      // Read anew by the next list that asks: this one is over.
      error: error => { t.stop = undefined; set({ ...t.now, live: true, error }) },
    })
    t.stop = () => { sub.unsubscribe(); t.stop = undefined; t.now = { rows: t.now.rows, live: false } }
  }
  return () => {
    t.told.delete(tell)
    if (!t.told.size) t.ending = setTimeout(() => t.stop?.(), LINGER)
  }
}
export const rowsNow = (name: string): Rows => tableOf(name).now
