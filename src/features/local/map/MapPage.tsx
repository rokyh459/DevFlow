import React, { useEffect, useState } from 'react'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import type { LocalGit } from '../../../core/local/client'
import { ago, plural, useNow } from '../../../app/format'
import { setParams, useRoute } from '../../../app/router'
import { useCommands } from '../../../app/shortcuts'
import { Button, EmptyState, InRow, Segmented } from '../../../ui'
import { Compare } from './Compare'
import { MapView } from './MapView'
import { Problems } from './Problems'
import { Routes } from './Routes'
import { useMap } from './useMap'
import './map.css'

export type See = 'map' | 'problems' | 'routes' | 'compare'
/** Shows a file on the map, from any of the lists. */
export const showFile = (path: string) => setParams({ see: null, file: path, dir: null, affects: null })

/** How a linked folder's code hangs together: what imports what, what looks wrong, its routes, and what another branch changes. Its controls go in `row`, beside the folder's views. */
export function MapPage({ folder, git, row }: { folder: string; git: LocalGit | null; row: HTMLElement | null }) {
  const [beside, setBeside] = useState<HTMLElement | null>(null)
  const { map, at, scan, error, rescan } = useMap(folder), asked = useRoute().params.get('see')
  useNow()
  useCommands({ 'folder.rescan': !scan && rescan })
  if (!map) return error ? <EmptyState art="missing" title="The code can’t be mapped" actions={<Button variant="primary" onClick={rescan}>Try again</Button>}>{error}</EmptyState> : <First scan={scan} />
  const { doc } = map, problems = doc.insights.cycles.length + doc.insights.unusedFiles.length, lost = doc.coverage.total - doc.coverage.resolved
  const routes = doc.routes.length + doc.unreadRoutes.length > 0, see: See = asked === 'problems' || asked === 'compare' || (asked === 'routes' && routes) ? asked : 'map'
  if (!doc.files.length) return <EmptyState art="search" title="No code found here" actions={<Button loading={!!scan} onClick={rescan}>Look again</Button>}>The map reads TypeScript, JavaScript, PHP and Rust. What .gitignore leaves out isn’t read.</EmptyState>
  return (
    <div className="map-page">
      <InRow row={row}>
        <Segmented<See> label="Show" size="s" value={see} onChange={v => setParams({ see: v === 'map' ? null : v })} options={[
          { value: 'map', label: 'Map' }, { value: 'problems', label: <>Problems{problems > 0 && <span className="tab-count">{problems}</span>}</> },
          ...(routes ? [{ value: 'routes' as const, label: <>Routes<span className="tab-count">{doc.routes.length}</span></> }] : []), { value: 'compare', label: 'Compare' }]} />
        {see === 'compare' && <div ref={setBeside} className="map-with" />}
        <div className="map-age"><span className="muted" role="status">{scan ? says(scan) : `Read ${ago(at!)}`}</span><Button size="s" variant="ghost" icon={<RefreshCw size={13} className={scan ? 'spin' : ''} />} disabled={!!scan} onClick={rescan}>Rescan</Button></div>
      </InRow>
      {error && <p className="notice red" role="alert"><TriangleAlert size={15} /><span>The code couldn’t be read again, so this is the map from {ago(at!)}. {error}</span></p>}
      {lost > 0 && see === 'map' && <p className="map-lost muted">{plural(lost, 'import')} couldn’t be followed: {doc.unresolved.slice(0, 3).map(u => u.specifier).join(', ')}{doc.unresolved.length > 3 ? ' and more' : ''}.</p>}
      {see === 'problems' ? <Problems map={map} /> : see === 'routes' ? <Routes map={map} /> : see === 'compare' ? <Compare folder={folder} git={git} map={map} row={beside} /> : <MapView map={map} folder={folder} />}
    </div>
  )
}

const says = (s: { read?: number; total?: number }) => (s.total ? `Reading ${(s.read ?? 0).toLocaleString()} of ${plural(s.total, 'file')}` : 'Looking for files')
function First({ scan }: { scan: { read?: number; total?: number } | null }) {
  // Until the helper answers, nobody knows whether there is a map already. That is quick, so it is only said when it isn't.
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), 500); return () => clearTimeout(t) }, [])
  if (!scan) return <div className="map-first" role="status">{slow && <><strong>Opening the map</strong><progress aria-label="Opening the map" /></>}</div>
  return (
    <div className="map-first" role="status">
      <strong>Reading the code for the first time</strong>
      <span className="muted">{says(scan)}. It stays on this computer, and nothing in the project is run.</span>
      <progress max={scan.total || 1} value={scan.total ? scan.read ?? 0 : undefined} aria-label="Files read" />
    </div>
  )
}
