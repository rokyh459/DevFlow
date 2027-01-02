import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { MoneyCategory } from '@devflow/core/model/schemas'
import { moneyText } from '@devflow/core/money/currency'
import { act } from '@devflow/kit/data/hooks'
import { Button, IconButton, Input, Switch } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { useMoney, type MoneyData } from './data'
import { readRate } from '../draft'
import { openAccount, openCategory } from './forms'
import { ACCOUNT_KINDS, CurrencyField, MoneyMark } from './shared'
import { Start } from './Start'

const put = (patch: { currency?: string; rates?: Record<string, string | null>; accounts?: boolean }) => act('expenses.prefs.update', patch, { quiet: true, undo: false })

export function ExpensesPanel() {
  const data = useMoney()
  return <SetSection id="expenses" title="Expenses">{data === null ? <Start /> : data && <Panel data={data} />}</SetSection>
}

function Panel({ data }: { data: MoneyData }) {
  const { main, prefs } = data, foreign = [...new Set([...Object.keys(prefs.rates), ...data.accounts.map(a => a.currency)])].filter(c => c !== main).sort()
  const [adding, setAdding] = useState<string[]>([])
  const codes = [...new Set([...foreign, ...adding])]
  const add = (title: string, run: () => void) => <Button size="s" icon={<Plus size={13} />} aria-label={title} onClick={run}>Add</Button>
  return <>
    <SetGroup id="money-currency"><SetRow title="Main currency" hint={data.entries.length ? 'Stays as it is once there are transactions' : undefined}>
      <CurrencyField size="s" label="Main currency" value={main} disabled={data.entries.length > 0} onChange={currency => void put({ currency })} /></SetRow></SetGroup>
    <SetGroup id="money-rates" title="Exchange rates" actions={
      <CurrencyField size="s" className="money-currency" label="Add a currency" placeholder="Add a currency" value={null} onChange={c => c !== main && setAdding(a => [...a, c])} />}>
      {codes.length ? codes.map(c => <RateRow key={c} code={c} main={main} rate={prefs.rates[c] ?? ''}
        onDrop={foreign.includes(c) && !prefs.rates[c] ? undefined : () => { setAdding(a => a.filter(x => x !== c)); if (prefs.rates[c]) void put({ rates: { [c]: null } }) }} />)
        : <SetRow title={`Only ${main} so far`} />}
    </SetGroup>
    <SetGroup id="money-accounts" actions={prefs.accounts ? add('Add an account', () => openAccount(data)) : undefined} title="Accounts">
      <SetRow title="Separate accounts" hint={prefs.accounts ? undefined : 'Off: all your money is one total'}><Switch label="Separate accounts" checked={prefs.accounts}
        onChange={accounts => void put({ accounts })} /></SetRow>
      {prefs.accounts && data.accounts.map(a => { const { icon: Icon, label } = ACCOUNT_KINDS[a.kind]; return <SetRow key={a.id} icon={<Icon size={15} />} title={a.name}
        hint={a.archived ? 'Archived' : `${a.name === label ? '' : `${label} · `}${moneyText(data.balances.get(a.id) ?? 0, a.currency)}`}>
        <Button size="s" aria-label={`Edit ${a.name}`} onClick={() => openAccount(data, a)}>Edit</Button></SetRow> })}
    </SetGroup>
    {(['expense', 'income'] as const).map(kind => <SetGroup key={kind} id={kind === 'expense' ? 'money-categories' : undefined} title={kind === 'expense' ? 'Expense categories' : 'Income categories'}
      actions={add(`Add ${kind === 'expense' ? 'an expense' : 'an income'} category`, () => openCategory(undefined, kind))}><Chips list={data.categories.filter(c => c.kind === kind)} /></SetGroup>)}
  </>
}

const Chips = ({ list }: { list: MoneyCategory[] }) => (
  <div className="money-chips">{list.map(c =>
    <button key={c.id} type="button" aria-label={`Edit ${c.name}`} onClick={() => openCategory(c)}><MoneyMark emoji={c.icon} color={c.color} />{c.name}</button>)}</div>
)

function RateRow({ code, main, rate, onDrop }: { code: string; main: string; rate: string; onDrop?: () => void }) {
  const [text, setText] = useState(rate), [wrong, setWrong] = useState(false)
  const save = () => {
    if (text.trim() === rate) return
    const next = readRate(text)
    if (!next) return setWrong(!!text.trim())
    setText(next); void put({ rates: { [code]: next } })
  }
  return <SetRow title={`1 ${code} in ${main}`}>
    <Input size="s" aria-label={`1 ${code} in ${main}`} className="money-type" wrapperClassName="money-rate" inputMode="decimal" invalid={wrong} value={text}
      onChange={e => { setText(e.target.value); setWrong(false) }} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') save() }} />
    {onDrop && <IconButton small label={`Remove ${code}`} onClick={onDrop}><X size={14} /></IconButton>}
  </SetRow>
}
