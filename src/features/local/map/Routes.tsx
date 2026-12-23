import React, { useMemo } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { GraphRoute } from '../../../../packages/code-map/src/graph'
import { plural } from '../../../app/format'
import { DataTable, Pill, type TableColumn, type TableFilter } from '../../../ui'
import { showFile } from './MapPage'
import { nameOf, type CodeMap } from './model'

const FRAMEWORKS: Record<GraphRoute['framework'], string> = { nextjs: 'Next.js', 'tanstack-start': 'TanStack Start', nestjs: 'NestJS', laravel: 'Laravel', 'laravel-rust': 'Laravel Rust', react: 'React', other: 'OpenAPI' }
const TONE: Partial<Record<GraphRoute['method'], 'green' | 'blue' | 'amber' | 'red'>> = { GET: 'green', POST: 'blue', PUT: 'amber', PATCH: 'amber', DELETE: 'red' }

/** The project's routes, what checks who asks, and where the project itself calls them. */
export function Routes({ map }: { map: CodeMap }) {
  const { routes, calls, unreadRoutes, insights } = map.doc
  const { open, by } = useMemo(() => {
    const by = new Map<string, { files: Set<string>; sure: boolean }>()
    for (const c of calls) if (c.route) { const r = by.get(c.route) ?? { files: new Set<string>(), sure: true }; r.files.add(c.file); if (!c.certain) r.sure = false; by.set(c.route, r) }
    return { open: new Set(insights.unguardedRoutes), by }
  }, [map])
  const check = (r: GraphRoute) => (open.has(r.id) ? 'none' : r.method === 'PAGE' ? 'page' : 'has')
  const columns: TableColumn<GraphRoute>[] = [
    { id: 'method', header: 'Method', width: '6rem', card: 'badge', sortValue: r => r.method, cell: r => <Pill tone={TONE[r.method]}>{r.method}</Pill> },
    { id: 'path', header: 'Path', card: 'title', hideable: false, sortValue: r => r.path, cell: r => <span className="mono map-path">{r.path}</span> },
    { id: 'file', header: 'Handler', card: 'subtitle', sortValue: r => r.file, exportValue: r => `${r.file}:${r.line}`, cell: r => <span className="map-path">{nameOf(r.file)}:{r.line}</span> },
    { id: 'guards', header: 'Sign-in check', card: 'plain', sortValue: r => r.guards.join(', '), cell: r => (check(r) === 'none' ? <Pill tone="amber">None found</Pill> : r.guards.length ? <span className="muted map-path">{r.guards.join(', ')}</span> : <span className="faint">Page</span>) },
    { id: 'calls', header: 'Called from', align: 'end', width: '9rem', card: 'meta', sortValue: r => by.get(r.id)?.files.size ?? 0, cell: r => { const c = by.get(r.id); return c ? <span>{plural(c.files.size, 'file')}{!c.sure && <span className="faint"> (a guess)</span>}</span> : <span className="faint">Not here</span> } },
  ]
  const kinds = [...new Set(routes.map(r => r.framework))]
  const filters: TableFilter<GraphRoute>[] = [
    { id: 'check', label: 'Sign-in check', options: [{ value: 'none', label: 'None found' }, { value: 'has', label: 'Has one' }], value: check },
    { id: 'method', label: 'Method', options: [...new Set(routes.map(r => r.method))].map(m => ({ value: m, label: m })), value: r => r.method },
    ...(kinds.length > 1 ? [{ id: 'framework', label: 'Framework', options: kinds.map(k => ({ value: k, label: FRAMEWORKS[k] })), value: (r: GraphRoute) => r.framework }] : []),
  ]
  const lost = calls.filter(c => !c.route && c.url.startsWith('/')).length
  return (
    <div className="stack">
      {unreadRoutes.length > 0 && <p className="notice amber"><TriangleAlert size={15} /><span>{plural(unreadRoutes.length, 'route')} couldn’t be read, because the path is put together while the app runs: {unreadRoutes.slice(0, 3).map(u => `${nameOf(u.file)}:${u.line}`).join(', ')}{unreadRoutes.length > 3 ? ' and more' : ''}.</span></p>}
      <DataTable label="Routes" noun={['route', 'routes']} data={routes} columns={columns} filters={filters} getRowId={r => r.id} searchPlaceholder="Find a path or handler…" selectable={false} onRowOpen={r => showFile(r.file)} />
      <p className="section-hint">Read from the source; nothing is run. “None found” means no check that DevFlow knows: the handler may still do its own.{lost > 0 && ` ${plural(lost, 'call')} in the code ${lost === 1 ? 'leads' : 'lead'} to no route here.`}</p>
    </div>
  )
}
