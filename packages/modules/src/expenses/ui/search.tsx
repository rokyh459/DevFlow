import { Wallet } from 'lucide-react'
import { db } from '@devflow/core/database/db'
import { isLive } from '@devflow/core/model/plan'
import { day } from '@devflow/kit/data/format'
import type { Entry } from '@devflow/kit/registry/search'
import { amountText } from './shared'

/** Those that say something: a bare amount is found in Transactions. */
export async function moneyEntries(): Promise<Entry[]> {
  const list = await db.moneyEntries.toArray()
  return list.filter(e => isLive(e) && (e.title || e.note)).map(e => ({
    id: e.id, label: e.title || e.note.split('\n')[0], body: e.note, keys: ['expense', 'money'],
    hint: `${amountText(e)} · ${day(e.date)}`, icon: <Wallet size={15} />, group: 'Transactions', at: e.updatedAt,
    open: () => void import('./EntryForm').then(m => m.openEntry(e)),
  }))
}
