import '@devflow/modules/system/actions'
import { beforeEach, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import { totalsOf } from '@devflow/core/money/sums'
import { db, execute } from '../../../tests/support/helpers'

const live = async () => (await db.moneyEntries.toArray()).filter(e => !e.deletedAt)
beforeEach(async () => { await execute('expenses.start', { currency: 'USD' }) })

it('one Undo takes back a whole file, also a big one', async () => {
  const accountId = (await db.moneyAccounts.toArray())[0].id, rows = Array.from({ length: 2000 }, (_, i) => ({ date: '2026-12-05', title: `Row ${i}`, amount: i % 10 ? -100 : 1000, categoryId: null }))
  const { runId } = await execute('expenses.import', { accountId, rows })
  expect(totalsOf(await live(), 'USD')).toMatchObject({ earned: 200_000, spent: 180_000 })
  await undoRun(runId!)
  expect(await live()).toEqual([])
}, 30_000)

it('adds nothing when one row is wrong', async () => {
  const accountId = (await db.moneyAccounts.toArray())[0].id, row = { date: '2026-12-05', title: '', categoryId: null }
  await expect(execute('expenses.import', { accountId, rows: [{ ...row, amount: 5 }, { ...row, amount: 5, categoryId: 'nope' }] })).rejects.toThrow()
  expect(await live()).toEqual([])
})
