import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Maximize2, Minimize2, Minus, PanelRight, PictureInPicture2, X } from 'lucide-react'
import { reducedMotion, returnFocus } from '../core'
import { IconButton } from '../Button'
import { type Win, useWindows, MIN, EDGE, set, NARROW, keepIn, SIDE, setSideWidth, raise, move, minimizeWindow, closeWindow } from './store'
import { askToClose } from './ask'
import { Here } from './form'

export function WindowFrame({ win: w, front, sideWidth }: { win: Win; front: boolean; sideWidth: number }) {
  const ref = useRef<HTMLElement>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [busy, setBusy] = useState<'move' | 'size' | null>(null)
  // Opened under the picture of the page (app/snapshot.ts): it is in that picture already, so it doesn't rise in.
  const [still] = useState(() => document.documentElement.classList.contains('restoring'))
  const side = w.place === 'side'
  const { id } = w

  // Focus goes to the first field, and back to where it was once the window is closed. Not while the app is starting.
  useEffect(() => {
    const from = w.from as HTMLElement | null
    const el = ref.current!
    // Brought back from last time (no from): the page keeps the focus.
    if (w.from && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? el.querySelector<HTMLElement>('.win-body :is(input:not([type="hidden"]), textarea, button:not(.field-info))') ?? el).focus({ preventScroll: true })
    return () => { requestAnimationFrame(() => { if (document.activeElement === document.body && from?.isConnected) returnFocus(from, w.ring) }) }
  }, [])

  // It shrinks into its place in the dock, and comes back out of it.
  const was = useRef(w.minimized)
  useLayoutEffect(() => {
    const el = ref.current!
    el.inert = w.minimized || w.closing
    if (was.current === w.minimized) return
    was.current = w.minimized
    const item = document.querySelector<HTMLElement>(`[data-dock="${CSS.escape(id)}"]`)
    const to = (item ?? document.querySelector<HTMLElement>('.dock'))?.getBoundingClientRect()
    if (w.minimized) requestAnimationFrame(() => { if (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)) item?.querySelector('button')?.focus({ preventScroll: true }) })
    else el.focus({ preventScroll: true })
    if (reducedMotion()) return
    const at = el.getBoundingClientRect()
    const x = to ? to.left + to.width / 2 - at.left - at.width / 2 : 0
    const y = to ? to.top + to.height / 2 - at.top - at.height / 2 : innerHeight - at.top
    const anim = el.animate([
      { visibility: 'visible', opacity: 1, transform: 'none' },
      { visibility: 'visible', opacity: 0.9, offset: 0.5 },
      { visibility: 'visible', opacity: 0, transform: `translate(${x}px, ${y}px) scale(${Math.max(0.12, (to?.width ?? 160) / at.width)})` },
    ], { duration: w.minimized ? 280 : 320, easing: w.minimized ? 'cubic-bezier(0.4, 0, 0.6, 1)' : 'cubic-bezier(0.4, 0, 0.7, 1)', direction: w.minimized ? 'normal' : 'reverse' })
    return () => anim.cancel()
  }, [w.minimized, w.closing])

  useEffect(() => {
    if (!w.closing) return
    const gone = () => useWindows.setState(s => ({ list: s.list.filter(x => x.key !== w.key) }))
    const anim = ref.current!.animate([{ opacity: 1 }, { opacity: 0, ...(side ? { translate: '2rem 0' } : { scale: '0.97' }) }], { duration: 150, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' })
    anim.finished.then(gone, () => {})
    return () => anim.cancel()
  }, [w.closing])

  // It grows out of where it was, and goes back there.
  const before = useRef<DOMRect | null>(null)
  const fill = () => { before.current = ref.current!.getBoundingClientRect(); set(id, { filled: !w.filled }) }
  useLayoutEffect(() => {
    const from = before.current, el = ref.current!
    before.current = null
    if (!from || reducedMotion()) return
    const to = el.getBoundingClientRect()
    const anim = el.animate([{ transformOrigin: '0 0', transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transformOrigin: '0 0', transform: 'none' }],
      { duration: 250, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' })
    return () => anim.cancel()
  }, [w.filled])

  /** Follows the pointer until it's let go. */
  const follow = (kind: 'move' | 'size', el: HTMLElement, e: React.PointerEvent, change: (dx: number, dy: number, at: PointerEvent) => void) => {
    if (e.button !== 0) return
    const { clientX, clientY, pointerId } = e
    el.setPointerCapture(pointerId)
    const onMove = (m: PointerEvent) => { setBusy(kind); change(m.clientX - clientX, m.clientY - clientY, m) }
    const end = () => { setBusy(null); el.removeEventListener('pointermove', onMove); el.removeEventListener('lostpointercapture', end) }
    el.addEventListener('pointermove', onMove)
    el.addEventListener('lostpointercapture', end)
  }
  /** Moves the edges named in `at` (n, e, s, w); the opposite ones stay where they are. */
  const size = (at: string, dx: number, dy: number, from: DOMRect) => {
    const change: Partial<Win> = {}
    if (/[ew]/.test(at)) {
      const west = at.includes('w')
      change.width = Math.round(Math.max(MIN.width, Math.min(from.width + (west ? -dx : dx), west ? from.right - EDGE : innerWidth - from.left - EDGE)))
      if (west) change.x = Math.round(from.right - change.width)
    }
    if (/[ns]/.test(at)) {
      const north = at.includes('n')
      change.height = Math.round(Math.max(MIN.height, Math.min(from.height + (north ? -dy : dy), north ? from.bottom - EDGE : innerHeight - from.top - EDGE)))
      if (north) change.y = Math.round(from.bottom - change.height)
    }
    set(id, change)
  }
  /** By the title bar, anywhere but its buttons on the right. At the side, pulling it away makes it float, under the pointer. */
  const drag = (e: React.PointerEvent<HTMLElement>) => {
    const bar = (e.target as HTMLElement).closest<HTMLElement>('.win-bar')
    // What a panel puts in the bar only bubbles to here, not to the bar. Text being edited there is left alone.
    if (!bar || !e.currentTarget.contains(bar) || (e.target as HTMLElement).closest('.win-tools, input, textarea') || e.button !== 0 || w.filled || matchMedia(NARROW).matches) return
    const at = e.currentTarget.getBoundingClientRect()
    const grip = { x: side ? Math.min((e.clientX - at.left) * (w.width / at.width), w.width - 24) : e.clientX - at.left, y: e.clientY - at.top }
    // It takes a real pull, so a click on something in the bar stays a click.
    const pull = (m: PointerEvent) => {
      if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < (side ? 12 : 4)) return
      stop()
      follow('move', bar, e, (_x, _y, to) => set(id, { place: 'float', ...keepIn(to.clientX - grip.x, to.clientY - grip.y, w.width) }))
    }
    const stop = () => { window.removeEventListener('pointermove', pull); window.removeEventListener('pointerup', stop) }
    window.addEventListener('pointermove', pull)
    window.addEventListener('pointerup', stop)
  }
  /** On the title bar: arrows move it, with Shift they resize it. */
  const steer = (e: React.KeyboardEvent) => {
    const [dx, dy] = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key] ?? []
    if (e.target !== e.currentTarget || w.filled || dx === undefined || dy === undefined) return
    e.preventDefault()
    if (e.shiftKey) size(dx ? 'e' : 's', dx, dy, ref.current!.getBoundingClientRect())
    else set(id, keepIn(w.x + dx, w.y + dy, w.width))
  }
  const steerSide = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16
    const to = { ArrowLeft: sideWidth + step, ArrowRight: sideWidth - step, Home: SIDE.min, End: SIDE.max, Enter: SIDE.width }[e.key]
    if (to !== undefined) { e.preventDefault(); setSideWidth(to) }
  }

  // The opening motion waits for the window's first frame: drawing it the first time can take long enough that the
  // motion would be over before anything is on screen, and the window would just appear.
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    let b = 0
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setDrawn(true)) })
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b) }
  }, [])
  // Chrome sometimes never starts a motion that was held: the window would stay at its first frame, which can't be seen.
  // Given its start time, it doesn't wait for one.
  useLayoutEffect(() => {
    if (!drawn) return
    for (const a of ref.current!.getAnimations()) if (a instanceof CSSAnimation && a.pending) a.startTime = document.timeline.currentTime
  }, [drawn])

  return (
    <section ref={ref} data-window={id} data-private={w.private || undefined} data-drawing={drawn ? undefined : ''} role={side ? 'complementary' : 'dialog'} aria-label={w.title} tabIndex={-1} className="win" data-place={w.place} data-filled={w.filled || undefined} data-still={still || undefined}
      data-front={front || undefined} data-minimized={w.minimized || undefined} data-busy={busy ?? undefined}
      style={side ? { width: sideWidth, zIndex: w.z } : { left: w.x, top: w.y, width: w.width, height: w.height ?? undefined, maxHeight: `calc(100dvh - ${w.y + EDGE}px)`, zIndex: w.z }}
      onPointerDown={drag} onPointerDownCapture={() => raise(id)} onFocusCapture={() => raise(id)}>
      <header className="win-bar" {...(side ? {} : { tabIndex: 0, role: 'group', 'aria-label': 'Window: arrows move it, with Shift they resize it' })}
        onKeyDown={side ? undefined : steer}
        onMouseDown={e => { if (!(e.target as HTMLElement).closest('button')) { e.preventDefault(); ref.current!.focus({ preventScroll: true }) } }}>
        <span className="win-icon" aria-hidden="true">{w.icon}</span>
        <h2>{w.title}</h2>
        <div className="win-slot" ref={setSlot} />
        <div className="win-tools">
          <IconButton small className="win-place" label={side ? 'Pop out into a window' : 'Put at the side'} onClick={() => move(id, side ? 'float' : 'side')}>
            {side ? <PictureInPicture2 size={15} /> : <PanelRight size={15} />}
          </IconButton>
          {w.big && <IconButton small label={w.filled ? 'Leave full screen' : 'Full screen'} onClick={fill}>{w.filled ? <Minimize2 size={14} /> : <Maximize2 size={14} />}</IconButton>}
          <IconButton small label="Minimize" onClick={() => minimizeWindow(id)}><Minus size={16} /></IconButton>
          <IconButton small label="Close" onClick={() => askToClose(id)}><X size={16} /></IconButton>
        </div>
      </header>
      <Here.Provider value={{ id, slot }}>{typeof w.content === 'function' ? w.content(() => closeWindow(id)) : w.content}</Here.Provider>
      {side ? (
        <div className="win-edge win-edge-left" role="separator" aria-orientation="vertical" aria-label="Resize the panel" tabIndex={0}
          aria-valuemin={SIDE.min} aria-valuemax={SIDE.max} aria-valuenow={sideWidth} aria-valuetext={`${sideWidth} pixels wide`}
          onPointerDown={e => { const from = sideWidth; follow('size', e.currentTarget, e, dx => setSideWidth(from - dx)) }} onDoubleClick={() => setSideWidth(SIDE.width)} onKeyDown={steerSide} />
      ) : ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'].map(at => (
        <div key={at} className={`win-edge win-edge-${at}`} aria-hidden="true" onDoubleClick={() => set(id, { height: null })}
          onPointerDown={e => { const from = ref.current!.getBoundingClientRect(); follow('size', e.currentTarget, e, (dx, dy) => size(at, dx, dy, from)) }} />
      ))}
    </section>
  )
}
