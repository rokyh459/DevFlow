import React from 'react'

/**
 * A panel at the side that can be hidden: the sidebar, the list of docs, the files of a repo, the side panel (right). Its side is filled while
 * it is open and a thin bar when hidden, and eases between the two. One shape with no arrow, so it stays clear this small.
 */
export function PanelIcon({ open, size = 18, side = 'left' }: { open: boolean; size?: number; side?: 'left' | 'right' }) {
  return (
    <svg className="panel-icon" data-open={open || undefined} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.75" y="4.25" width="18.5" height="15.5" rx="4" stroke="currentColor" strokeWidth="1.75" />
      {/* On the right it's the same bar, mirrored: it grows inwards from the right edge. */}
      <rect className="panel-icon-side" x="6" y="7.5" width={open ? 5.5 : 2} height="9" rx="1" fill="currentColor" transform={side === 'right' ? 'matrix(-1 0 0 1 24 0)' : undefined} />
    </svg>
  )
}
