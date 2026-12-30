import React, { useRef } from 'react'
import { Check, ChevronRight, File, Folder, FolderGit2 } from 'lucide-react'
import { choose, coveredBy, type Pick } from '@devflow/core/local/pick'
import { Checkbox, Highlight } from '@devflow/ui'

export interface PathRow extends Pick { git: boolean }

/** The folders and files of the folder that is open. With `onPicks` each has a tick, and a press on a file ticks it. */
export function Rows({ rows, label, find, first, chosen, picks, onPicks, filesOnly, onOpen, onStep, list }: {
  rows: PathRow[]; label: string; find: string; /** What Enter opens is marked. */ first: boolean; /** The one that is written out. */ chosen: string | null
  picks: Pick[]; onPicks?: (picks: Pick[]) => void; /** Folders are only opened. */ filesOnly?: boolean
  onOpen: (row: PathRow) => void; onStep: (e: React.KeyboardEvent) => void; list: React.Ref<HTMLUListElement>
}) {
  const last = useRef<string | null>(null), taken = new Set(picks.map(p => p.path))
  /** With Shift, everything from the last one to this one. */
  const tick = (row: PathRow, range: boolean) => {
    if (!onPicks || (filesOnly && row.folder) || coveredBy(row.path, picks)) return
    const to = rows.indexOf(row), from = range ? rows.findIndex(r => r.path === last.current) : -1
    onPicks(choose(picks, from < 0 ? [row] : rows.slice(Math.min(from, to), Math.max(from, to) + 1).filter(r => !filesOnly || !r.folder), !taken.has(row.path)))
    last.current = row.path
  }
  return (
    <ul ref={list} className="folder-list edge-y" aria-label={label} onKeyDown={onStep}>
      {rows.map((row, i) => {
        const inside = onPicks && coveredBy(row.path, picks), on = !!inside || taken.has(row.path), Icon = !row.folder ? File : row.git ? FolderGit2 : Folder
        return (
          <li key={row.path} data-on={(onPicks && on) || undefined}>
            {/* The press is what says whether Shift was held. */}
            {onPicks && !(filesOnly && row.folder) && <Checkbox aria-label={`Choose ${row.name}`} checked={on} disabled={!!inside} onChange={() => {}} onClick={e => tick(row, e.shiftKey)} />}
            <button type="button" data-first={(first && !i) || undefined} aria-pressed={row.folder ? undefined : onPicks ? on : row.path === chosen} disabled={!!inside && !row.folder}
              onClick={e => { if (onPicks && !row.folder) tick(row, e.shiftKey); else onOpen(row) }}
              onKeyDown={e => { if (onPicks && e.key === ' ') { e.preventDefault(); tick(row, e.shiftKey) } }}>
              <Icon size={16} aria-hidden="true" /><span><Highlight text={row.name} query={find} /></span>
              {row.git && <span className="faint">git</span>}
              {row.folder ? <ChevronRight size={14} aria-hidden="true" /> : !onPicks && row.path === chosen && <Check size={14} aria-hidden="true" />}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
