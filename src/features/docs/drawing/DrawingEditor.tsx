import { useEffect, useRef, useState } from 'react'
import { CaptureUpdateAction, Excalidraw, getCommonBounds, loadFromBlob, FONT_FAMILY, MIME_TYPES } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import { Maximize2, Minimize2, Wand2 } from 'lucide-react'
import { svgOf, tidy } from '../../../core/drawing/draw'
import { isBox, type El } from '../../../core/drawing/scene'
import { Button } from '../../../ui/Button'

type Api = Parameters<NonNullable<React.ComponentProps<typeof Excalidraw>['excalidrawAPI']>>[0]
type Elements = ReturnType<Api['getSceneElements']>

const CLEAN = { viewBackgroundColor: 'transparent', currentItemRoughness: 0, currentItemFontFamily: FONT_FAMILY.Nunito, currentItemRoundness: 'round' as const }
const UI = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, clearCanvas: true, changeViewBackgroundColor: false, toggleTheme: false } } as const
/** All of a drawing in view, between the toolbar above and the buttons below. */
function show(a: Api) {
  const [x1, y1, x2, y2] = getCommonBounds(a.getSceneElements()), { width, height } = a.getAppState()
  const top = 88, bottom = 64, side = 24
  const zoom = Math.min(1, Math.max(0.1, Math.min((width - side * 2) / (x2 - x1 || 1), (height - top - bottom) / (y2 - y1 || 1))))
  a.updateScene({
    appState: { zoom: { value: zoom as never }, scrollX: width / 2 / zoom - (x1 + x2) / 2, scrollY: (top + (height - top - bottom) / 2) / zoom - (y1 + y2) / 2 },
    captureUpdate: CaptureUpdateAction.NEVER,
  })
}
const marks = (elements: Elements) => JSON.stringify(elements.map(e => [e.id, e.version]))

export interface BoardProps {
  svg: string | null
  /** Keeps the drawing; false when it couldn't. */
  onSave: (svg: string) => Promise<boolean>
  /** `empty`: everything in it was erased, or nothing was drawn. */
  onClose: (empty: boolean) => void
  full: boolean
  onFull: (full: boolean) => void
  /** The board's element in the page: a press outside it is "done". */
  box: HTMLElement
  /** Takes the drawing as it was changed somewhere else, by an agent or another window. */
  inbox: { load?: (svg: string) => void }
}

/**
 * A drawing worked on where it stands in the doc, with everything Excalidraw has. It saves by itself; Done, or a click
 * anywhere else, leaves it. Full screen is this same board made larger, so nothing is lost going in or out.
 */
export function DrawingBoard({ svg, onSave, onClose, full, onFull, box, inbox }: BoardProps) {
  const [initial, setInitial] = useState<{ elements: Elements; files?: Record<string, unknown> } | null>(svg ? null : { elements: [] })
  const [state, setState] = useState<'saved' | 'saving' | 'failed' | 'unreadable'>('saved')
  const api = useRef<Api | null>(null)
  const latest = useRef<{ elements: Elements; appState: Parameters<typeof svgOf>[1]; files: ReturnType<Api['getFiles']> } | null>(null)
  const kept = useRef<string | null>(null)
  const queue = useRef<Promise<boolean>>(Promise.resolve(true))
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const call = useRef({ onSave, onClose }); call.current = { onSave, onClose }

  useEffect(() => {
    if (!svg) return
    loadFromBlob(new Blob([svg], { type: MIME_TYPES.svg }), null, null)
      .then(scene => setInitial({ elements: scene.elements as Elements, files: scene.files }))
      .catch(() => setState('unreadable'))
  }, [svg])

  const flush = useRef(() => {
    clearTimeout(timer.current)
    queue.current = queue.current.then(async () => {
      const now = latest.current
      if (!now || !now.elements.length || marks(now.elements) === kept.current) return true
      const mark = marks(now.elements)
      setState('saving')
      const ok = await svgOf(now.elements, now.appState, now.files).then(s => call.current.onSave(s)).catch(() => false)
      if (ok) kept.current = mark
      setState(ok ? 'saved' : 'failed')
      return ok
    })
    return queue.current
  }).current

  const done = useRef(async () => {
    const now = latest.current
    if (await flush()) call.current.onClose(!!now && !now.elements.length)
  }).current

  // Leaving the page keeps what was drawn.
  useEffect(() => () => { void flush() }, [flush])
  useEffect(() => {
    if (full) return
    const out = (e: PointerEvent) => {
      const path = e.composedPath()
      if (path.includes(box) || path.some(n => n instanceof Element && n.matches('.excalidraw, .excalidraw-modal-container, [data-radix-popper-content-wrapper]'))) return
      void done()
    }
    document.addEventListener('pointerdown', out, true)
    return () => document.removeEventListener('pointerdown', out, true)
  }, [full, box, done])

  inbox.load = svg => {
    const a = api.current, now = latest.current
    // What is being drawn here goes first: it is saved over the other change a moment later.
    if (!a || (now && marks(now.elements) !== kept.current)) return
    void loadFromBlob(new Blob([svg], { type: MIME_TYPES.svg }), null, null).then(scene => {
      const elements = scene.elements as Elements
      kept.current = marks(elements)
      if (scene.files) a.addFiles(Object.values(scene.files))
      a.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    }).catch(() => {})
  }
  const [boxes, setBoxes] = useState(0)
  const layOut = () => {
    const a = api.current
    if (!a) return
    const elements = tidy(a.getSceneElements()) as unknown as Elements
    a.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY })
    show(a)
  }

  const ready = (a: Api) => {
    api.current = a
    requestAnimationFrame(() => { const all = a.getSceneElements(); if (all.length) show(a) })
  }
  return <>
    <header className="drawing-head">
      <div className="drawing-name"><strong>Diagram</strong><span role="status">{{ saved: 'Saved', saving: 'Saving…', failed: 'Couldn’t be saved', unreadable: 'This picture has no drawing inside it' }[state]}</span></div>
      {state === 'failed' && <Button small onClick={() => onClose(false)}>Leave without saving</Button>}
      {boxes > 1 && <Button small title="Lay the boxes out again" onClick={layOut}><Wand2 size={14} aria-hidden />Tidy up</Button>}
      <Button small onClick={() => onFull(!full)}>{full ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}{full ? 'Back to the page' : 'Full screen'}</Button>
      <Button small variant="primary" onClick={() => void (state === 'unreadable' ? onClose(false) : done())}>Done</Button>
    </header>
    <div className="drawing-canvas" onPointerEnter={() => api.current?.refresh()}>
      {initial && <Excalidraw
        excalidrawAPI={ready} autoFocus
        initialData={{ elements: initial.elements, files: initial.files as never, appState: CLEAN }}
        theme={document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'}
        onChange={(all, appState, files) => {
          const elements = all.filter(e => !e.isDeleted) as unknown as Elements, mark = marks(elements)
          const before = latest.current && marks(latest.current.elements)
          latest.current = { elements, appState, files }
          setBoxes(elements.filter(e => isBox(e as unknown as El)).length)
          if (kept.current === null && initial.elements.length) { kept.current = mark; return }
          if (mark === before || mark === kept.current || !elements.length) return
          clearTimeout(timer.current)
          timer.current = setTimeout(() => void flush(), kept.current ? 1200 : 400)
        }}
        UIOptions={UI}
      />}
    </div>
  </>
}
