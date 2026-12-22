import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Download, Minus, Plus, Printer, RotateCw } from 'lucide-react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { base64ToBytes } from '../../core/github/client'
import { PanelIcon, IconButton, Menu, cx } from '../../ui'

/*
 * DevFlow's own PDF viewer, drawn with pdf.js: pages with selectable text, thumbnails, zoom, rotate,
 * download and print, in the app's look. Pages are drawn only near the screen, so long PDFs stay light.
 */

type Zoom = number | 'auto' | 'width' | 'page'
type Size = { w: number; h: number; rotate: number }

const STEPS = [0.25, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]
const GAP = 16         // between pages and around them, in CSS px
const THUMB_W = 112

let lib: Promise<typeof import('pdfjs-dist')> | null = null
const pdfjs = () => (lib ??= import('pdfjs-dist').then(m => { m.GlobalWorkerOptions.workerSrc = workerUrl; return m }))
const dataUrl = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href

/** A page's size once turned: a quarter turn swaps width and height. */
const turned = (s: Size, rotation: number) => ((s.rotate + rotation) % 180 ? { w: s.h, h: s.w } : { w: s.w, h: s.h })

export function PdfView({ data, title, onDownload }: { data: string; title: string; onDownload: () => void }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [sizes, setSizes] = useState<Size[]>([])
  const [error, setError] = useState<string | null>(null)
  const [zoom, setZoom] = useState<Zoom>('auto')
  const [rotation, setRotation] = useState(0)
  const [current, setCurrent] = useState(1)
  const [typed, setTyped] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const pages = useRef<(HTMLDivElement | null)[]>([])
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [thumbs, setThumbs] = useState(true)

  // Load the file, and every page's size, so the whole document has its height before anything is drawn.
  useEffect(() => {
    let live = true
    let task: ReturnType<typeof import('pdfjs-dist')['getDocument']> | null = null
    setPdf(null); setError(null)
    pdfjs().then(async m => {
      task = m.getDocument({
        data: base64ToBytes(data),
        standardFontDataUrl: dataUrl('standard_fonts'), cMapUrl: dataUrl('cmaps'), cMapPacked: true, wasmUrl: dataUrl('wasm'),
      })
      const doc = await task.promise
      const all = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1).then(p => {
        const v = p.getViewport({ scale: 1, rotation: 0 })
        return { w: v.width, h: v.height, rotate: 0 }
      })))
      if (!live) return
      setSizes(all); setPdf(doc); setCurrent(1)
    }).catch((e: Error) => { if (live) setError(e?.name === 'PasswordException' ? 'This PDF is protected by a password. Download it to open it.' : 'This PDF can’t be read. Download it to open it.') })
    return () => { live = false; void task?.destroy() }
  }, [data])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [pdf])
  const narrow = box.w > 0 && box.w < 640 // 0: not measured yet
  useEffect(() => { if (narrow) setThumbs(false) }, [narrow])

  const widest = useMemo(() => Math.max(1, ...sizes.map(s => turned(s, rotation).w)), [sizes, rotation])
  const scale = useMemo(() => {
    if (typeof zoom === 'number') return zoom
    if (!box.w || !sizes.length) return 1
    const fitW = (box.w - GAP * 2) / widest
    if (zoom === 'width') return Math.min(4, Math.max(0.25, fitW))
    if (zoom === 'auto') return Math.min(1, Math.max(0.25, fitW))  // fit the width, never above actual size
    const s = turned(sizes[current - 1] ?? sizes[0], rotation)
    return Math.min(4, Math.max(0.25, Math.min((box.w - GAP * 2) / s.w, (box.h - GAP * 2) / s.h)))
  }, [zoom, box.w, box.h, widest, sizes, rotation, current])

  // Zooming keeps the same place in the document in view.
  const anchor = useRef<number | null>(null)
  const setScale = (z: Zoom) => {
    const el = scroller.current
    if (el) anchor.current = el.scrollHeight ? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight : null
    setZoom(z)
  }
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && anchor.current !== null) el.scrollTop = anchor.current * el.scrollHeight - el.clientHeight / 2
    anchor.current = null
  }, [scale, rotation])
  const zoomBy = useCallback((dir: 1 | -1) => {
    const next = dir > 0 ? STEPS.find(s => s > scale + 0.001) : [...STEPS].reverse().find(s => s < scale - 0.001)
    if (next) setScale(next)
  }, [scale])

  // Ctrl + wheel zooms the PDF rather than the whole app.
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onWheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1) } }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomBy, pdf])

  // The page shown is the one over the upper third of the view.
  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const line = el.scrollTop + el.clientHeight / 3
    let n = 1
    pages.current.forEach((p, i) => { if (p && p.offsetTop <= line) n = i + 1 })
    setCurrent(n)
  }
  const goTo = (n: number) => {
    const p = pages.current[Math.min(Math.max(n, 1), sizes.length) - 1]
    if (p && scroller.current) scroller.current.scrollTo({ top: p.offsetTop - GAP, behavior: 'smooth' })
  }

  const print = () => {
    const url = URL.createObjectURL(new Blob([base64ToBytes(data)], { type: 'application/pdf' }))
    const frame = document.createElement('iframe')
    frame.className = 'pdf-print'
    frame.src = url
    frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print() }
    document.body.append(frame)
    setTimeout(() => { frame.remove(); URL.revokeObjectURL(url) }, 60_000)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input') || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1) }
    else if (e.key === '-') { e.preventDefault(); zoomBy(-1) }
    else if (e.key === 'r') setRotation(r => (r + 90) % 360)
  }

  if (error) return <p className="notice amber">{error}</p>
  const pct = `${Math.round(scale * 100)}%`
  return (
    <div className={cx('pdf', thumbs && pdf && 'with-thumbs')} onKeyDown={onKey} data-testid="pdf">
      <div className="pdf-bar" role="toolbar" aria-label="PDF">
        <IconButton small label={thumbs ? 'Hide pages' : 'Show pages'} aria-pressed={thumbs} onClick={() => setThumbs(t => !t)}><PanelIcon open={thumbs} /></IconButton>
        <span className="pdf-sep" />
        <label className="pdf-pageno">
          <span className="sr-only">Page</span>
          <input
            inputMode="numeric" aria-label="Page" value={typed ?? String(current)} disabled={!pdf}
            onFocus={e => { setTyped(String(current)); e.target.select() }}
            onChange={e => setTyped(e.target.value.replace(/\D/g, ''))}
            onBlur={() => setTyped(null)}
            onKeyDown={e => { if (e.key === 'Enter') { goTo(Number(typed) || current); (e.target as HTMLInputElement).blur() } else if (e.key === 'Escape') (e.target as HTMLInputElement).blur() }}
            style={{ width: `${Math.max(2, String(sizes.length).length) + 1.5}ch` }}
          />
          <span>/ {sizes.length || '–'}</span>
        </label>
        <span className="pdf-sep" />
        <IconButton small label="Zoom out" onClick={() => zoomBy(-1)} disabled={!pdf || scale <= STEPS[0]}><Minus size={16} /></IconButton>
        <Menu<Zoom> label="Zoom" onPick={z => setScale(z)} items={[
          { value: 'auto', label: 'Automatic', checked: zoom === 'auto' },
          { value: 'width', label: 'Fit width', checked: zoom === 'width' },
          { value: 'page', label: 'Fit page', checked: zoom === 'page' },
          'divider',
          ...[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map(z => ({ value: z as Zoom, label: `${z * 100}%`, checked: zoom === z })),
        ]} trigger={p => <button type="button" className="pdf-zoom" disabled={!pdf} {...p}>{pct}<ChevronDown size={12} aria-hidden="true" /></button>} />
        <IconButton small label="Zoom in" onClick={() => zoomBy(1)} disabled={!pdf || scale >= STEPS[STEPS.length - 1]}><Plus size={16} /></IconButton>
        <span className="pdf-sep" />
        <IconButton small label="Rotate" onClick={() => { const el = scroller.current; if (el) anchor.current = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight; setRotation(r => (r + 90) % 360) }} disabled={!pdf}><RotateCw size={16} /></IconButton>
        <span className="spacer" />
        <IconButton small label="Download" onClick={onDownload}><Download size={16} /></IconButton>
        <IconButton small label="Print" onClick={print} disabled={!pdf}><Printer size={16} /></IconButton>
      </div>
      <div className="pdf-body">
        {pdf && thumbs && (
          <nav className="pdf-thumbs" aria-label="Pages">
            {sizes.map((s, i) => (
              <PdfThumb key={i} pdf={pdf} n={i + 1} size={turned(s, rotation)} rotation={rotation} current={current === i + 1} onPick={() => goTo(i + 1)} />
            ))}
          </nav>
        )}
        <div className="pdf-pages" ref={scroller} onScroll={onScroll} tabIndex={0} aria-label={title}>
          {!pdf ? <div className="file-bone page" /> : sizes.map((s, i) => (
            <PdfPage key={i} ref={el => { pages.current[i] = el }} pdf={pdf} n={i + 1} size={turned(s, rotation)} scale={scale} rotation={rotation} root={scroller} />
          ))}
        </div>
      </div>
    </div>
  )
}

/** True while the element is within a screen or so of the scroller's view. */
function useNear(el: React.RefObject<HTMLElement | null>, root: React.RefObject<HTMLElement | null> | null, margin: string) {
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!el.current) return
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: root?.current ?? null, rootMargin: margin })
    io.observe(el.current)
    return () => io.disconnect()
  }, [])
  return near
}

/** One page: a canvas at the screen's pixel density, with an invisible text layer on top for selecting and finding. */
const PdfPage = React.forwardRef<HTMLDivElement, { pdf: PDFDocumentProxy; n: number; size: { w: number; h: number }; scale: number; rotation: number; root: React.RefObject<HTMLDivElement | null> }>(
  function PdfPage({ pdf, n, size, scale, rotation, root }, ref) {
    const el = useRef<HTMLDivElement | null>(null)
    const near = useNear(el, root, '150% 0px')
    const drawn = useRef('')
    useEffect(() => {
      const host = el.current!
      const key = `${scale}:${rotation}`
      if (!near) { host.querySelector('canvas')?.remove(); host.querySelector('.textLayer')?.remove(); drawn.current = ''; return }
      if (drawn.current === key) return
      let task: RenderTask | null = null
      let text: { cancel(): void } | null = null
      let live = true
      void (async () => {
        const [m, page] = await Promise.all([pdfjs(), pdf.getPage(n)])
        if (!live) return
        const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })
        const dpr = Math.min(window.devicePixelRatio || 1, 3)
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        task = page.render({ canvasContext: canvas.getContext('2d')!, canvas, viewport, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined })
        await task.promise
        if (!live) return
        // The new drawing replaces the old one only when it's ready, so zooming never flashes white.
        host.querySelector('canvas')?.remove()
        host.prepend(canvas)
        const layer = document.createElement('div')
        layer.className = 'textLayer'
        const tl = new m.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport })
        text = tl
        await tl.render()
        if (!live) return
        host.querySelector('.textLayer')?.remove()
        host.append(layer)
        drawn.current = key
      })().catch(() => { /* cancelled by a newer zoom, or a page pdf.js couldn't draw: the page stays blank */ })
      return () => { live = false; task?.cancel(); text?.cancel() }
    }, [near, scale, rotation, pdf, n])
    return (
      <div
        ref={node => { el.current = node; if (typeof ref === 'function') ref(node); else if (ref) ref.current = node }}
        className="pdf-page" data-page={n} aria-label={`Page ${n}`}
        style={{ width: Math.floor(size.w * scale), height: Math.floor(size.h * scale), '--total-scale-factor': scale, '--scale-round-x': '1px', '--scale-round-y': '1px' } as React.CSSProperties}
      />
    )
  })

/** A page's thumbnail, drawn once when it scrolls into the list. */
function PdfThumb({ pdf, n, size, rotation, current, onPick }: { pdf: PDFDocumentProxy; n: number; size: { w: number; h: number }; rotation: number; current: boolean; onPick: () => void }) {
  const btn = useRef<HTMLButtonElement>(null)
  const near = useNear(btn, null, '200px 0px')
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => { setSrc(null) }, [rotation])
  useEffect(() => {
    if (!near || src) return
    let live = true
    let task: RenderTask | null = null
    void pdf.getPage(n).then(async page => {
      const scale = (THUMB_W * 2) / size.w
      const viewport = page.getViewport({ scale, rotation: (page.rotate + rotation) % 360 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height)
      task = page.render({ canvasContext: canvas.getContext('2d')!, canvas, viewport })
      await task.promise
      if (live) setSrc(canvas.toDataURL('image/png'))
    }).catch(() => { /* the thumbnail stays blank */ })
    return () => { live = false; task?.cancel() }
  }, [near, src, rotation])
  useEffect(() => { if (current) btn.current?.scrollIntoView({ block: 'nearest' }) }, [current])
  return (
    <button ref={btn} type="button" className="pdf-thumb" aria-current={current ? 'page' : undefined} aria-label={`Page ${n}`} onClick={onPick}>
      <span className="pdf-thumb-img" style={{ aspectRatio: `${size.w} / ${size.h}` }}>{src && <img src={src} alt="" />}</span>
      <span className="pdf-thumb-n">{n}</span>
    </button>
  )
}
