import React, { useMemo, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { db, type DbServer, type TableRef } from '@devflow/core/databases/client'
import { modelOf, type Mode } from '@devflow/core/diagram/model'
import { useLoad } from '@devflow/kit/computer/shared'
import type { View } from '@devflow/kit/diagram/boardTypes'
import { Stage, read, takeLeft, write } from '@devflow/kit/diagram/Stage'
import { EmptyState, Portal } from '@devflow/ui'
import { BlockGhost } from './Pane'

/** A database's tables and what ties them together. */
export function Diagram({ server, database, open }: { server: DbServer; database: string; open: (t: TableRef) => void }) {
  const schema = useLoad(`schema:${server.id}:${database}`, () => db.schema(server, database))
  const at = `devflow-diagram:${server.id}:${database}`
  const [mode, setMode] = useState<Mode>(() => read<Mode>(`${at}:mode`) ?? 'all')
  const [left] = useState(() => takeLeft(`${at}:left`))
  const [full, setFull] = useState(left?.full ?? false)
  const [active, setActive] = useState<string | null>(left?.active ?? null)
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(read<string[]>(`${at}:hidden`) ?? []))
  const view = useRef<View | null>(left?.view ?? null)
  const model = useMemo(() => schema.data && modelOf(schema.data, mode), [schema.data, mode])
  if (schema.error) return <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{schema.error.message}</span></p>
  if (!model) return <BlockGhost />
  if (!model.cards.length) return <EmptyState compact art="tasks" title="No tables to draw">Tables show up here.</EmptyState>
  const stage = <Stage {...{ model, mode, at, full, setFull, active, setActive, hidden, view, left }} name={database === 'main' ? server.name : database} open={open}
    setMode={m => { setMode(m); write(`${at}:mode`, m); view.current = null }} setHidden={h => { setHidden(h); write(`${at}:hidden`, [...h]) }} />
  return full ? <Portal>{stage}</Portal> : stage
}
