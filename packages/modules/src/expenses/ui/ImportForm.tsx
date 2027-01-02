import React, { useMemo, useRef, useState } from 'react'
import { FileDown, Upload } from 'lucide-react'
import { moneyText } from '@devflow/core/money/currency'
import { guessColumns, guessOrder, readSheet, rowsOf, type Columns, type DateOrder, type Field as Part, type Sheet } from '@devflow/core/money/import'
import { act } from '@devflow/kit/data/hooks'
import { day, plural } from '@devflow/kit/data/format'
import { Button, Checkbox, Dropdown, Field, Input, Pill, Segmented, WindowForm, windowKind } from '@devflow/ui'
import { rememberAccount, usualAccount } from './AddLine'
import { useMoney, type MoneyData } from './data'
import { readRate } from '../draft'
import { accountOptions, categoryName } from './shared'
import { Start } from './Start'

const MOST = 2000, BIGGEST = 5_000_000, SHOWN = 200
export const openImport = windowKind('money-import', (_: object) => ({ content: close => <ImportWindow onClose={close} />, icon: <FileDown size={16} />, id: 'money-import' }))
function ImportWindow({ onClose }: { onClose: () => void }) {
  const data = useMoney()
  if (data === null) return <WindowForm title="Expenses"><Start /></WindowForm>
  return data ? <ImportForm data={data} onClose={onClose} /> : null
}

interface File1 { name: string; sheet: Sheet; columns: Columns; order: DateOrder | null }
function ImportForm({ data, onClose }: { data: MoneyData; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null), [file, setFile] = useState<File1 | null>(null), [failed, setFailed] = useState(''), [busy, setBusy] = useState(false)
  const [v, setV] = useState({ accountId: usualAccount(data), flip: false, rate: '' }), [picked, setPicked] = useState<Record<number, boolean>>({})
  const set = (p: Partial<typeof v>) => { setV(x => ({ ...x, ...p })); setPicked({}); setFailed('') }
  const read = async (f: File | undefined) => {
    if (!f) return
    setFailed(''); setPicked({})
    try {
      if (f.size > BIGGEST) throw new Error('The file is over 5 MB. Export fewer months at once.')
      const sheet = readSheet(await f.text()), columns = guessColumns(sheet.names)
      setFile({ name: f.name, sheet, columns, order: columns.date < 0 ? null : guessOrder(sheet.rows.map(r => r[columns.date] ?? '')) })
    } catch (e) { setFile(null); setFailed((e as Error).message) }
  }
  const account = v.accountId ? data.account.get(v.accountId) : undefined, foreign = !!account && account.currency !== data.main, rate = readRate(v.rate
    || data.prefs.rates[account?.currency ?? ''] || '')
  const { rows, bad } = useMemo(() => (file && account ? rowsOf(file.sheet, { columns: file.columns, order: file.order ?? 'dmy', account, flip: v.flip }, data.entries, data.categories)
    : { rows: [], bad: [] }),
    [file, account, v.flip, data.entries, data.categories])
  // One that is there already is left out until it is ticked.
  const on = (r: (typeof rows)[number]) => picked[r.line] ?? !r.there, chosen = rows.filter(on), there = rows.filter(r => r.there).length
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!account || !chosen.length) return
    if (foreign && !rate) return setFailed(`Say what one ${account.currency} is in ${data.main}.`)
    if (chosen.length > MOST) return setFailed(`At most ${MOST.toLocaleString()} at once. Split the file.`)
    setBusy(true)
    try {
      await act('expenses.import', { accountId: account.id, rate: foreign ? rate : null, rows: chosen.map(({ date, title, amount, categoryId }) => ({ date, title, amount, categoryId })) },
        { throws: true })
      rememberAccount(account.id)
      onClose()
    } catch (err) { setFailed((err as Error).message) } finally { setBusy(false) }
  }
  const column = (part: Part, label: string) => file && <Field label={label} className="half"><Dropdown label={label} allowEmpty="Not in the file" value={file.columns[part] >= 0
    ? String(file.columns[part]) : null}
    options={file.sheet.names.map((n, i) => ({ value: String(i), label: n || `Column ${i + 1}` }))} onChange={x => { setPicked({}); setFile({ ...file, columns: { ...file.columns,
      [part]: x === null ? -1 : Number(x) } }) }} /></Field>
  const apart = !!file && file.columns.out >= 0
  return (
    <WindowForm name="Import" title="Import transactions" onSubmit={save} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!chosen.length || !account}>{chosen.length
        ? `Add ${plural(chosen.length, 'transaction')}` : 'Add'}</Button></>}>
      <div className="form-grid">
        {failed && <p className="notice error" role="alert">{failed}</p>}
        <input ref={input} type="file" hidden accept=".csv,text/csv,text/plain" aria-label="CSV file" onChange={e => { void read(e.target.files?.[0]); e.target.value = '' }} />
        <div className="money-file"><Button icon={<Upload size={14} />} onClick={() => input.current?.click()}>{file ? 'Another file' : 'Choose a CSV file'}</Button>{file
          && <span>{file.name}</span>}</div>
        {file && <>
          {data.prefs.accounts && <Field label="Into account" className={foreign ? 'half' : undefined}><Dropdown label="Into account" value={v.accountId} options={accountOptions(data, v.accountId)}
            onChange={accountId => accountId && set({ accountId })} /></Field>}
          {foreign && <Field label={`1 ${account.currency} in ${data.main}`} className="half"><Input inputMode="decimal" value={v.rate || data.prefs.rates[account.currency] || ''}
            onChange={e => set({ rate: e.target.value })} /></Field>}
          {column('date', 'Date')}{column('title', 'What for')}
          {apart ? <>{column('out', 'Spent')}{column('in', 'Earned')}</> : <>{column('amount', 'Amount')}{column('category', 'Category')}</>}
          {file.columns.date >= 0 && guessOrder(file.sheet.rows.map(r => r[file.columns.date] ?? '')) === null && <Segmented label="Dates are" value={file.order ?? 'dmy'}
            onChange={order => { setPicked({}); setFile({ ...file, order }) }} options={[{ value: 'dmy', label: 'Day first' }, { value: 'mdy', label: 'Month first' }]} />}
          {!apart && <Checkbox checked={v.flip} onChange={flip => set({ flip })} label="Amounts without a minus were spent" />}
          <p className="money-found" role="status">{plural(rows.length, 'transaction')}{there > 0 && `, ${there} already here`}
            {bad.length > 0 && `, ${plural(bad.length, 'line')} without a date or amount (${bad.slice(0, 5).join(', ')}${bad.length > 5 ? '…' : ''})`}</p>
          {rows.length > 0 && account && <ul className="money-preview">{rows.slice(0, SHOWN).map(r => <li key={r.line} data-off={!on(r) || undefined}>
            <Checkbox checked={on(r)} onChange={x => setPicked(p => ({ ...p, [r.line]: x }))} label={r.title || 'Without a name'}
              description={[day(r.date), r.categoryId && categoryName(data, r.categoryId)].filter(Boolean).join(' · ')} />
            {r.there && <Pill tone="amber">Already here</Pill>}<span className="money-amount" data-in={r.amount > 0 || undefined}>{r.amount > 0 ? '+' : '−'}{moneyText(Math.abs(r.amount),
              account.currency)}</span></li>)}</ul>}
          {rows.length > SHOWN && <p className="routine-none">And {(rows.length - SHOWN).toLocaleString()} more</p>}
        </>}
      </div>
    </WindowForm>
  )
}
