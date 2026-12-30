import { useEffect } from 'react'
import { Portal } from './core'
import './windows.css'
import { useWindows, frontOf, keepIn, sideLimit, hasDraft, closers, minimizeWindow, closeWindow } from './windows/store'
import { WindowFrame } from './windows/WindowFrame'
import { Dock } from './windows/Dock'

/**
 * Windows: dialogs that don't take the page away. Several can be open; each floats (drag it by its title bar, resize it
 * from its edges) or sits at the side, and any of them can be minimized into the dock at the bottom, keeping everything
 * typed in it. They belong to no page, so they stay while the person moves around.
 *
 *   openWindow(close => <SnippetForm onClose={close} />, { icon: <Code2 size={16} /> })
 *
 * and what's opened renders a `WindowForm` or a `WindowPanel` (details). <Windows /> is rendered once, in main.tsx.
 * A yes or no is one too: `<WindowForm question>`. So is the search (pages/search).
 */

/* ───────────────────────── The windows and the dock ───────────────────────── */

export function Windows() {
  const list = useWindows(s => s.list)
  const sideWidth = useWindows(s => s.sideWidth)
  const front = frontOf(list)?.id

  useEffect(() => {
    const fit = () => useWindows.setState(s => ({ list: s.list.map(w => ({ ...w, ...keepIn(w.x, w.y, w.width) })), sideWidth: sideLimit(s.sideWidth) }))
    // Escape puts a window away: closed when there's nothing to lose, else minimized. From the page it's the front one.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const target = e.target as HTMLElement
      if (target.closest('dialog, .menu, .popover, [role="listbox"], [aria-modal="true"]') || document.querySelector('dialog[open]')) return
      const own = target.closest<HTMLElement>('[data-window]')
      if (target.closest('input, textarea') && !own?.querySelector('.win-form')) return  // it only leaves the text
      const id = own?.dataset.window ?? frontOf(useWindows.getState().list)?.id
      if (!id) return
      e.preventDefault()
      if (hasDraft(id) || closers.has(id)) minimizeWindow(id)
      else closeWindow(id)
    }
    window.addEventListener('resize', fit)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('resize', fit); window.removeEventListener('keydown', onKey) }
  }, [])

  return <Portal>
    <div className="windows">{list.map(w => <WindowFrame key={w.key} win={w} front={w.id === front} sideWidth={sideWidth} />)}</div>
    <Dock list={list.filter(w => w.minimized && !w.closing)} />
  </Portal>
}
