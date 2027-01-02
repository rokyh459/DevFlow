import { z } from 'zod'
import { getKV } from '../database/db'
import { currencyCode, monthText, rateText } from '../model/schemas/money'
import { settingsFile } from '../storage/settingsFile'

/** How the person's money is counted. In kv, and in the backup as expenses.json. */
export const MONEY_PREFS_KEY = 'money:prefs'
export const MONEY_PREFS_PATH = 'expenses.json'

export const moneyPrefsSchema = z.object({
  /** Null until it is chosen: nothing is added before that. */
  currency: currencyCode.nullable().default(null).describe('The main currency, which totals are in'),
  rates: z.record(currencyCode, rateText).default({}).describe('One unit of each in the main currency, offered for a new entry'),
  vaultNotNow: monthText.nullable().default(null).describe('The month whose rest isn’t asked about any more'),
  accounts: z.boolean().default(false).describe('Each account is seen and chosen by itself, instead of one total'),
})
export type MoneyPrefs = z.infer<typeof moneyPrefsSchema>
export const readMoneyPrefs = (raw: unknown): MoneyPrefs => {
  const r = moneyPrefsSchema.safeParse(raw ?? {})
  return r.success ? r.data : moneyPrefsSchema.parse({})
}
export const getMoneyPrefs = async () => readMoneyPrefs(await getKV<unknown>(MONEY_PREFS_KEY, {}))
export const { file: moneyPrefsFile, take: takeMoneyPrefs } = settingsFile(MONEY_PREFS_KEY, readMoneyPrefs)
