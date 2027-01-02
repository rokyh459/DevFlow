import { useEffect } from 'react'
import { Wallet } from 'lucide-react'
import { Page } from '@devflow/kit/layout/Page'
import { useRoute } from '@devflow/kit/routing/router'
import { useMoney } from './data'
import { Money } from './Money'
import { keepShape } from './seen'
import { Start } from './Start'
import { Transactions } from './Transactions'

/** #/expenses, where the addresses that were under it lead too, and #/expenses/transactions. */
export function ExpensesPages() {
  const data = useMoney()
  useEffect(() => { if (data !== undefined) keepShape(data) }, [data])
  if (useRoute().path[1] === 'transactions' && data !== null) return <Transactions data={data} />
  return data === null ? <Page title="Expenses" icon={Wallet}><Start /></Page> : <Money data={data} />
}
