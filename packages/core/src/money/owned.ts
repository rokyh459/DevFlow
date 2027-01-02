import { db } from '../database/db'
import { isLive } from '../model/plan'

/** The entries of a loan or a goal, those in Trash too: they go there and come back with it. */
export const allOf = (id: string) => db.moneyEntries.filter(({ money: m }) => (m.kind === 'debt' ? m.debtId : m.kind === 'save' && m.goalId) === id).toArray()
export const entriesOf = async (id: string) => (await allOf(id)).filter(isLive)
