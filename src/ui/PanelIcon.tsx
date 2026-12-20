import React from 'react'

/**
 * A panel at the left that can be hidden: the sidebar, the list of docs, the files of a repo. Its side is filled while
 * it is open and a thin bar when hidden, and eases between the two. One shape with no arrow, so it stays clear this small.
 */
export function PanelIcon({ open, size = 18 }: { open: boolean; size?: number }) {
  return (
    <svg className="panel-icon" data-open={open || undefined} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.75" y="4.25" width="18.5" height="15.5" rx="4" stroke="currentColor" strokeWidth="1.75" />
      <rect className="panel-icon-side" x="6" y="7.5" width={open ? 5.5 : 2} height="9" rx="1" fill="currentColor" />
    </svg>
  )
}
