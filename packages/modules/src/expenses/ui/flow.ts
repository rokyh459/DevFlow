import { flowOf, type Period } from '@devflow/core/money/report'
import type { MoneyData } from './data'

export const flowIn = (data: MoneyData, p: Period) => flowOf({ ...data, rates: data.prefs.rates }, p)
