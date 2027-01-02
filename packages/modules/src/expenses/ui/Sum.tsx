import type { MoneyEntry } from '@devflow/core/model/schemas'
import type { Flow } from '@devflow/core/money/report'
import { moneyText } from '@devflow/core/money/currency'
import { plural } from '@devflow/kit/data/format'
import { href } from '@devflow/kit/routing/router'

type Sums = Pick<Flow, 'earned' | 'spent' | 'loans' | 'saved' | 'unknown'>
interface SumProps { flow: Sums; main: string; /** What it is the sum of: loans that came to nothing are still said. */ entries: readonly MoneyEntry[]; /** Ends with what is left, where nothing above it says so. */ total?: boolean }
/** How what is left comes about: Earned − Spent + Loans − Saved. */
export function Sum({ flow, main, entries, total }: SumProps) {
  const say = (n: number) => moneyText(n, main), lent = entries.some(e => e.money.kind === 'debt')
  const signed = (label: string, n: number, always = false) => (n !== 0 || always)
    && <span data-part={n < 0 ? label.toLowerCase() : undefined}>{n < 0 ? '−' : '+'} {label} <b>{say(Math.abs(n))}</b></span>
  const left = flow.earned - flow.spent + flow.loans - flow.saved
  return (
    <>
      <p className="money-sum" data-testid="sum">
        <span>Earned <b>{say(flow.earned)}</b></span><span data-part="spent">− Spent <b>{say(flow.spent)}</b></span>
        {signed('Loans', flow.loans, lent)}{signed('Saved', -flow.saved)}{total && <span>= Left <b data-below={left < 0 || undefined}>{say(left)}</b></span>}
      </p>
      {flow.unknown > 0 && <p className="money-unknown"><a href={href('settings/expenses')}>
        {plural(flow.unknown, 'transaction')} without an exchange rate {flow.unknown === 1 ? 'isn’t' : 'aren’t'} counted
      </a></p>}
    </>
  )
}

/** Where what came in went; what stays empty is left. All of it in the sum's own words, so it is only for the eye. */
export function MonthBar({ flow }: { flow: Sums }) {
  const out = { spent: Math.max(0, flow.spent), saved: Math.max(0, flow.saved), loans: Math.max(0, -flow.loans) }
  const gone = out.spent + out.saved + out.loans, came = flow.earned + Math.max(0, flow.loans), all = Math.max(gone, came)
  return (
    <div className="money-bar" data-over={gone > came || undefined} aria-hidden="true">
      {all > 0 && Object.entries(out).map(([part, n]) => n > 0 && <i key={part} data-part={part} style={{ width: `${(n / all) * 100}%` }} />)}
    </div>
  )
}
