import { create } from 'zustand'

/**
 * The sidebar's width and collapsed state, kept in localStorage so it looks the same after a reload.
 * packages/app/public/theme-init.js applies the saved values before the first paint (no jump); this keeps them in sync after.
 */
export const SIDEBAR_KEY = 'devflow-sidebar'
export const SIDEBAR_MIN = 192 // px (12rem)
export const SIDEBAR_MAX = 352 // px (22rem)
export const SIDEBAR_DEFAULT = 240
/** Dragging narrower than this collapses to the icon rail. */
export const SIDEBAR_SNAP = 148

interface SidebarState {
  width: number
  collapsed: boolean
  resizing: boolean
  setWidth(width: number): void
  setCollapsed(collapsed: boolean): void
  toggle(): void
  setResizing(on: boolean): void
}

const clamp = (w: number) => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)))

function load(): { width: number; collapsed: boolean } {
  try {
    const saved = JSON.parse(localStorage.getItem(SIDEBAR_KEY) ?? '{}')
    return { width: clamp(Number(saved.width) || SIDEBAR_DEFAULT), collapsed: !!saved.collapsed }
  } catch {
    return { width: SIDEBAR_DEFAULT, collapsed: false }
  }
}

function apply({ width, collapsed }: { width: number; collapsed: boolean }) {
  const root = document.documentElement
  root.style.setProperty('--sidebar-w', `${width}px`)
  root.dataset.sidebar = collapsed ? 'collapsed' : 'expanded'
  localStorage.setItem(SIDEBAR_KEY, JSON.stringify({ width, collapsed }))
}

export const useSidebar = create<SidebarState>((set, get) => ({
  ...load(),
  resizing: false,
  setWidth: width => { const w = clamp(width); apply({ width: w, collapsed: get().collapsed }); set({ width: w }) },
  setCollapsed: collapsed => { apply({ width: get().width, collapsed }); set({ collapsed }) },
  toggle: () => get().setCollapsed(!get().collapsed),
  setResizing: resizing => {
    document.documentElement.classList.toggle('sidebar-resizing', resizing)
    set({ resizing })
  },
}))
