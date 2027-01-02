import { useId, useState } from 'react'
import type { Env } from '@devflow/core/model/environments'
import { Fold, FoldToggle } from '@devflow/ui'
import { Row } from '../List'
import type { Credentials } from './data'

/** What the project has, but not in the environment that is chosen: a click opens it, where that can be changed. */
export function Elsewhere({ items, env, all, searched }: { items: Credentials['all']; env: Env; all: Credentials; searched: boolean }) {
  const [picked, setOpen] = useState(false), id = useId(), open = picked || searched
  if (!items.length) return null
  return (
    <div className="pw-more pw-elsewhere">
      <FoldToggle across open={open} onToggle={() => setOpen(!open)} label={`Not in ${env.name}`} controls={id}>
        <strong>Not in {env.name}</strong><span className="pw-many">{items.length}</span></FoldToggle>
      <Fold open={open} id={id}><div className="rows pw-grid">{items.map(i => <Row key={i.id} item={i} note={all.where.get(i.id)!.map(e => e.name).join(', ')} />)}</div></Fold>
    </div>
  )
}
