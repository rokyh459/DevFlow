import { useRef, type ReactNode } from 'react'
import { EyeOff, GripVertical, MoreHorizontal, Pencil, Pin } from 'lucide-react'
import { Menu, Tooltip } from '@devflow/ui'
import type { Project } from '@devflow/core/model/schemas'
import { useProjectQuick } from '@devflow/kit/projects/quick'
import { href } from '@devflow/kit/routing/router'
import { ALWAYS } from '@devflow/kit/routing/navGroups'
import { editSidebar, useNavLayout } from '@devflow/kit/routing/useNavLayout'

/** Something the sidebar links to: a page, or a project (whose name is changed in the project, not here). */
export interface NavEntry { label: string; icon: ReactNode; count?: number; attention?: boolean; project?: Project }
export type NavEntries = Record<string, NavEntry>

/** An entry under the name the person gave it here. */
export const withName = (path: string, entries: NavEntries, labels: Record<string, string>): NavEntry => ({ ...entries[path], label: labels[path] || entries[path].label })

/* ─────────────────────────────── Normal mode ─────────────────────────────── */

/** One nav link. In the icon rail its label becomes a tooltip; counts become a dot on the icon. */
export function NavLink({ path, entry: { label, icon, count = 0, attention, project }, current, rail, dragging }: {
  path: string; entry: NavEntry; current: boolean; rail: boolean; dragging?: boolean
}) {
  const quick = useProjectQuick(project)
  const more = useRef<HTMLElement | null>(null)
  const pick = (v: string) => {
    if (quick.pick(v)) return
    if (v === 'rename') editSidebar({ path })
    else if (v === 'hide') useNavLayout.getState().hideItem(path)
    else if (v === 'edit') editSidebar()
  }
  return (
    <div className="nav-item" data-path={path} onContextMenu={e => { e.preventDefault(); more.current?.click() }}>
      <Tooltip content={count ? `${label} · ${count}` : label} side="right" labelOnly disabled={!rail || dragging}>
        <a href={href(path)} className="nav-link" draggable={false} aria-current={current ? 'page' : undefined}
          aria-label={rail || count ? `${label}${count ? `, ${count}${attention ? ' waiting' : ''}` : ''}` : undefined}>
          <span className="nav-icon">{icon}{count ? <span className={`nav-dot ${attention ? 'attention' : ''}`} /> : null}</span>
          <span className="nav-text">{label}</span>
          {count ? <span className={`count ${attention ? 'attention' : ''}`} aria-hidden="true">{count > 99 ? '99+' : count}</span> : null}
          {project?.pinned && <Pin size={12} className="nav-pin" aria-label="Pinned" />}
        </a>
      </Tooltip>
      <Menu label={`${label} options`} onPick={pick} placement="right-start"
          items={[
            ...(project ? [...quick.items, 'divider' as const] : [{ value: 'rename', label: 'Rename', icon: <Pencil size={14} /> }]),
            ...(path === ALWAYS ? [] : [{ value: 'hide', label: 'Hide from sidebar', icon: <EyeOff size={14} /> }]),
            'divider',
            { value: 'edit', label: 'Edit sidebar…', icon: <GripVertical size={14} /> },
          ]}
          trigger={({ ref, ...props }) => (
            <button type="button" className="nav-more" aria-label={`${label} options`} tabIndex={-1}
              ref={el => { more.current = el; ref(el) }} {...props}>
              <MoreHorizontal size={15} />
            </button>
          )} />
    </div>
  )
}
