import type React from 'react'
import { Check, Plus } from 'lucide-react'
import { Button, Card, CardHeader, IconButton } from '@devflow/ui'
import { usePaged } from './paged'

/* What the lists of the page share: + adds one, a click on a row opens it, and its button does the usual thing. */

interface ListProps<T> {
  title: string; /** Beside the title: a sum. */ said?: string; add: string; onAdd: () => void; /** What it would hold. */ none: string
  list: readonly T[]; idOf: (item: T) => string; noun: readonly [string, string]; row: (item: T) => React.ReactNode
}
export function MoneyList<T>({ title, said, add, onAdd, none, list, idOf, noun, row }: ListProps<T>) {
  const { shown, paged, pager } = usePaged(list, idOf, noun)
  return (
    <Card aria-label={title} className="money-paged">
      <CardHeader title={title} actions={<>{said && <span className="money-said">{said}</span>}{list.length > 0 && <IconButton small label={add} onClick={onAdd}><Plus size={15} /></IconButton>}</>} />
      {list.length ? <div className="rows money-rows" data-paged={paged}>{shown.map(row)}</div> : <div className="money-none"><p>{none}</p><Button size="s" icon={<Plus size={13} />} onClick={onAdd}>{add}</Button></div>}
      {pager}
    </Card>
  )
}

/** How much of something is done, 0 to 1, and what that means. */
interface Part { of: number; tone?: 'saved' | 'near' | 'over' }
interface RowProps {
  id: string; open?: string; onOpen?: () => void; mark: React.ReactNode; name: string; under?: string; late?: boolean
  part?: Part; /** Settled: it steps back behind what is still open. */ done?: boolean; amount?: string; of?: string; children?: React.ReactNode
}
export const MoneyRow = ({ id, open, onOpen, mark, name, under, late, part, done, amount, of, children }: RowProps) => (
  <div className="row money-row" data-testid={id} data-done={done || undefined}>
    {onOpen && <button type="button" className="row-open" aria-label={open} onClick={onOpen} />}
    {mark}
    <div className="money-body">
      <div className="routine-text">
        <span className="routine-habit-title">{name}</span>
        {under && <span className="routine-meta" data-late={late || undefined}>{under}</span>}
      </div>
      {amount && <span className="money-amount"><span>{amount}{of && <small> {of}</small>}</span></span>}
      {part && <PartBar {...part} />}
    </div>
    {children && <span className="money-end">{children}</span>}
  </div>
)
/** A little of something is still a dot, not nothing. */
const PartBar = ({ of, tone }: Part) => (
  <i className="money-part" data-tone={tone} aria-hidden="true"
    style={{ '--part': `${Math.min(100, Math.max(0, of * 100))}%`, '--least': of > 0 ? '6px' : '0px' } as React.CSSProperties} />
)
/** `plain`: only words, for what is done now and then; what has to be done looks like a button. */
export const RowButton = ({ label, children, onClick, plain }: { label: string; children: string; onClick: () => void; plain?: boolean }) =>
  <Button size="s" variant={plain ? 'quiet' : 'secondary'} className={plain ? 'money-pay money-plain' : 'money-pay'} aria-label={label} onClick={onClick}>{children}</Button>
export const Done = ({ children }: { children: string }) => <span className="money-done"><Check size={14} aria-hidden="true" />{children}</span>
