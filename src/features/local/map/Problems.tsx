import React from 'react'
import { FileCode2, FileX2, PackageOpen, RefreshCcwDot } from 'lucide-react'
import { plural } from '../../../app/format'
import { Section } from '../../../app/Shell'
import { Card, EmptyState, Paged } from '../../../ui'
import { ListItem } from '../../home/cards'
import { showFile } from './MapPage'
import { dirOf, nameOf, type CodeMap } from './model'

const List = <T,>({ title, hint, items, noun, row }: { title: string; hint: string; items: T[]; noun: readonly [string, string]; row: (x: T) => React.ReactNode }) => (items.length ? (
  <Section title={title} count={items.length} hint={hint}>
    <Card className="home-list"><Paged items={items} size={10} noun={noun}>{page => <div className="rows">{page.map(row)}</div>}</Paged></Card>
  </Section>
) : null)
const File = ({ path, end, icon }: { path: string; end?: React.ReactNode; icon: React.ReactNode }) => <ListItem sign={icon} title={nameOf(path)} sub={dirOf(path) || 'Top folder'} end={end} label={`Show ${path} on the map`} onOpen={() => showFile(path)} />

/** What is worth a look. None of it is certain to be wrong, and the page says what each one means. */
export function Problems({ map }: { map: CodeMap }) {
  const { cycles, unusedFiles, unusedExports, mostDepended } = map.doc.insights
  // Of a file nothing imports, every export would be here again.
  const byFile = new Map<string, string[]>()
  for (const e of unusedExports) if (!map.unused.has(e.path)) byFile.set(e.path, [...(byFile.get(e.path) ?? []), e.name])
  return (
    <div className="stack">
      {!cycles.length && !unusedFiles.length && <EmptyState compact art="clear" title="No cycles, and every file is used">What follows is only good to know.</EmptyState>}
      <List title="Cycles" hint="Files that need each other to load. Types and import() don’t count." items={cycles} noun={['cycle', 'cycles']}
        row={c => <ListItem key={c.join()} tone="amber" sign={<RefreshCcwDot size={16} />} title={c.slice(0, 4).map(nameOf).join(' ↔ ') + (c.length > 4 ? ` and ${c.length - 4} more` : '')} sub={dirOf(c[0]) || 'Top folder'} end={<span className="muted">{plural(c.length, 'file')}</span>} label={`Show ${c[0]} on the map`} onOpen={() => showFile(c[0])} />} />
      <List title="Nothing imports these" hint="Something may still start one by a name DevFlow can’t see. Look before you delete." items={unusedFiles} noun={['file', 'files']} row={p => <File key={p} path={p} icon={<FileX2 size={16} />} end={<span className="muted">{plural(map.files.get(p)!.loc, 'line')}</span>} />} />
      <List title="Exports nobody imports" hint="Used only in their own file, or not at all." items={[...byFile]} noun={['file', 'files']}
        row={([p, names]) => <ListItem key={p} sign={<PackageOpen size={16} />} title={nameOf(p)} sub={<span className="mono">{names.join(', ')}</span>} end={<span className="muted">{plural(names.length, 'export')}</span>} label={`Show ${p} on the map`} onOpen={() => showFile(p)} />} />
      <List title="Most used" hint="A change to one of these reaches far." items={mostDepended} noun={['file', 'files']} row={m => <File key={m.path} path={m.path} icon={<FileCode2 size={16} />} end={<span className="muted">used by {m.dependents}</span>} />} />
    </div>
  )
}
