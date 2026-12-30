import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useState } from 'react'
import type { BoardProps } from './DrawingEditor'
import './drawing.css'

const load = () => import('./DrawingEditor')
const Board = lazy(() => load().then(m => ({ default: m.DrawingBoard })))
/** Fetches Excalidraw ahead of a click. */
export const warmDrawing = () => void load()

/**
 * Puts a live drawing into a `<slot name={slot}>` of the doc's shadow root. The board is a child of the shadow host, in
 * the page itself, so Excalidraw's styles and menus reach it while it stands in the doc's flow. Full screen moves that same
 * element to the top of the page and back. Returns what takes it away, and what hands it the drawing when that was changed somewhere else.
 */
export function mountBoard(host: HTMLElement, slot: string, start: Pick<BoardProps, 'svg' | 'onSave' | 'onClose'> & { full: boolean }) {
  const box = document.createElement('div')
  box.className = 'drawing-board'
  // Keys pressed here are the drawing's, not the app's shortcuts; and dragging a shape doesn't drag the doc's block.
  const inner = document.createElement('div')
  inner.className = 'drawing-board-in'
  box.appendChild(inner)
  box.addEventListener('keydown', e => e.stopPropagation())
  box.addEventListener('dragstart', e => { if (!(e.target as Element).closest?.('.library-unit')) e.preventDefault() })
  const place = (full: boolean) => {
    box.classList.toggle('full', full)
    if (full) { box.removeAttribute('slot'); document.body.appendChild(box) } else { box.slot = slot; host.appendChild(box) }
    box.querySelector<HTMLElement>('.excalidraw')?.focus({ preventScroll: true })
  }
  place(start.full)
  const inbox: BoardProps['inbox'] = {}
  const root = createRoot(inner)
  function Mounted() {
    const [full, setFull] = useState(start.full)
    return <Suspense fallback={<div className="drawing-loading" role="status">Opening the drawing…</div>}>
      <Board svg={start.svg} onSave={start.onSave} onClose={start.onClose} full={full} onFull={f => { place(f); setFull(f) }} box={box} inbox={inbox} />
    </Suspense>
  }
  root.render(<Mounted />)
  return { load: (svg: string) => inbox.load?.(svg), remove: () => { box.remove(); setTimeout(() => root.unmount()) } }
}
