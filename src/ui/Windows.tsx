import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { create } from 'zustand'
import { AppWindow, GripVertical, Minus, PanelRight, PictureInPicture2, TriangleAlert, X } from 'lucide-react'
import { Portal, cx, useMark, reducedMotion, returnFocus, ringOn } from './core'
import { Button, IconButton } from './Button'
import { ScrollArea } from './ScrollArea'
import './windows.css'

/**
 * Windows: dialogs that don't take the page away. Several can be open; each floats (drag it by its title bar, resize it
 * from its edges) or sits at the side, and any of them can be minimized into the dock at the bottom, keeping everything
 * typed in it. They belong to no page, so they stay while the person moves around.
 *
 *   openWindow(close => <SnippetForm onClose={close} />, { icon: <Code2 size={16} /> })
 *
 * and what's opened renders a `WindowForm` or a `WindowPanel` (details). <Windows /> is rendered once, in main.tsx.
 * A yes or no is one too: `<WindowForm question>`. So is the search (features/search).
 */

export type WindowPlace = 'float' | 'side'
type Content = ReactNode | ((close: () => void) => ReactNode)
export interface WindowOptions {
  /** The same id again brings that window back instead of opening a second one. Default: a new window each time. */
  id?: string
  icon?: ReactNode
  place?: WindowPlace
  /** What opens it in the address bar (?task=…), when something does. Whoever syncs the two reads it here. */
  address?: Record<string, string>
  /** How to build it again after a reload or on the next visit (set by windowKind). Without it, it isn't kept. */
  restore?: WindowRestore
}
/** A registered kind of window and the plain data it's built from. */
export interface WindowRestore { kind: string; args: unknown }
export interface Win {
  id: string
  /** Its own even when the same id is opened again while the last one is still fading out. */
  key: number
  content: Content
  icon: ReactNode
  place: WindowPlace
  address?: Record<string, string>
  restore?: WindowRestore
  /** Set by what's inside: the title, and a name that tells it apart in the dock. */
  title: string
  name: string
  x: number; y: number; width: number
  /** null: as tall as its contents. */
  height: number | null
  minimized: boolean
  closing: boolean
  /** Had the focus when this was opened: it goes back there. */
  from: Element | null
  /** It showed the focus ring then, so it does again. */
  ring: boolean
  /** Order from back to front. */
  z: number
  /** Something was typed in its form. */
  touched: boolean
}

const EDGE = 8
const NARROW = '(max-width: 56rem)'  // as in windows.css: windows are sheets there
const BAR = 52
const MIN = { width: 320, height: 220 }
const SIDE = { width: 460, min: 352, max: 960, key: 'devflow-sheet-details' }
const sideLimit = (w: number) => Math.round(Math.max(SIDE.min, Math.min(w, SIDE.max, innerWidth - 32)))

interface State { list: Win[]; sideWidth: number }
export const useWindows = create<State>(() => ({ list: [], sideWidth: Math.max(SIDE.min, Math.min(SIDE.max, Number(globalThis.localStorage?.getItem(SIDE.key)) || SIDE.width)) }))
const set = (id: string, change: Partial<Win>) => useWindows.setState(s => ({ list: s.list.map(w => (w.id === id ? { ...w, ...change } : w)) }))
export const findWindow = (id: string) => useWindows.getState().list.find(w => w.id === id && !w.closing)
const topZ = () => Math.max(0, ...useWindows.getState().list.map(w => w.z)) + 1
const shown = (w: Win) => !w.minimized && !w.closing
const frontOf = (list: Win[]) => list.reduce<Win | null>((top, w) => (shown(w) && (!top || w.z > top.z) ? w : top), null)
/** The one window at the side, if there is one. */
export const sideWindow = (list: Win[]) => list.find(w => w.place === 'side' && shown(w))
const element = (id: string) => document.querySelector<HTMLElement>(`[data-window="${CSS.escape(id)}"]`)
/** Windows that do their own thing on close (a message kept as a draft). */
const closers = new Map<string, () => void>()
/** The title bar always stays in reach. */
const keepIn = (x: number, y: number, width: number) => ({
  x: Math.round(Math.max(EDGE - width + 160, Math.min(x, innerWidth - 160))),
  y: Math.round(Math.max(EDGE, Math.min(y, innerHeight - BAR - EDGE))),
})
const centred = (width: number, step = 0) => keepIn((innerWidth - width) / 2 + step, Math.max(EDGE, innerHeight * 0.12) + step, width)
let count = 0

/** Text that isn't saved yet: in a form window, or in a form among some details (a comment). */
export const hasDraft = (id: string) => !!findWindow(id)?.touched
  || !!element(id)?.querySelector('form:not([data-clean], .win-form) :is(input:not([type="checkbox"], [type="radio"]), textarea):not(:placeholder-shown), form:not([data-clean], .win-form) [data-written]')

/** There's one side: what was there goes to the dock. */
const clearSide = (but: string) => useWindows.getState().list.forEach(w => { if (w.id !== but && w.place === 'side' && shown(w)) set(w.id, { minimized: true }) })

export function openWindow(content: Content, { id = `window-${++count}`, icon = <AppWindow size={16} />, place = 'float', address, restore }: WindowOptions = {}) {
  if (findWindow(id)) { restoreWindow(id); return id }
  if (place === 'side') clearSide(id)
  // Each new one opens a step down and to the right, so the title bars behind it can still be read.
  const step = (useWindows.getState().list.filter(x => x.place === 'float' && shown(x)).length % 6) * 32
  const width = Math.min(480, innerWidth - 2 * EDGE)
  useWindows.setState(s => ({ list: [...s.list.filter(w => w.id !== id), {
    id, key: ++count, content, icon, place, address, restore, title: '', name: '', width, ...centred(width, step), height: null, minimized: false, closing: false, from: document.activeElement, ring: ringOn(document.activeElement), z: topZ(), touched: false,
  }] }))
  return id
}
/** New contents for an open window, when what it was opened with has changed. Does nothing when it isn't open. */
export const refreshWindow = (id: string, content: Content) => { if (findWindow(id)) set(id, { content }) }
const raise = (id: string) => { const w = findWindow(id); if (w && w.z !== topZ() - 1) set(id, { z: topZ() }) }
export const minimizeWindow = (id: string) => set(id, { minimized: true })
export function restoreWindow(id: string) {
  const w = findWindow(id)
  if (!w) return
  if (w.place === 'side') clearSide(id)
  set(id, { minimized: false, z: topZ() })
}
/** The window that asks whether this one may be closed. */
const asking = (id: string) => `close-${id}`
/** Close it now: it's saved, or the person agreed to lose what's in it. */
export function closeWindow(id: string) {
  closers.delete(id)
  if (findWindow(asking(id))) closeWindow(asking(id))
  if (findWindow(id)?.minimized || reducedMotion()) useWindows.setState(s => ({ list: s.list.filter(w => w.id !== id) }))
  else set(id, { closing: true })  // WindowFrame takes it away once it has faded out
}
/** The person wants it closed: asks first when something typed would be lost. */
export function askToClose(id: string) {
  const own = closers.get(id)
  if (own) own()
  else if (hasDraft(id)) openWindow(close => <CloseQuestion id={id} close={close} />, { id: asking(id), icon: <TriangleAlert size={16} /> })
  else closeWindow(id)
}
/** The phone's Back: asks the window in front to close. False: none is open. */
export function closeFront() {
  const front = frontOf(useWindows.getState().list)
  if (front) askToClose(front.id)
  return !!front
}
function move(id: string, place: WindowPlace) {
  const w = findWindow(id)
  if (!w) return
  if (place === 'side') { clearSide(id); set(id, { place, z: topZ() }) }
  else set(id, { place, z: topZ(), ...keepIn(innerWidth - w.width - 96, 72, w.width) })
}
const setSideWidth = (w: number) => { const sideWidth = sideLimit(w); localStorage.setItem(SIDE.key, String(sideWidth)); useWindows.setState({ sideWidth }) }

/* ───────────────────────── Kept open between visits ───────────────────────── */

/**
 * Open windows come back after a reload or when DevFlow is opened again: where they were, as big as they were, in the
 * dock if they were there. Only their kind and plain data are kept, in this browser's localStorage: nothing goes into
 * the records, so nothing reaches the backup. What was typed in a form isn't kept.
 *
 *   export const openSnippet = windowKind('snippet', (snippet: Partial<Snippet>) => ({ content: close => <SnippetForm … />, icon, id }))
 */
type Build<A> = (args: A) => Omit<WindowOptions, 'restore'> & { content: Content }
const kinds = new Map<string, Build<any>>()
const KEPT = 'devflow-windows'
interface Kept { id: string; restore: WindowRestore; place: WindowPlace; x: number; y: number; width: number; height: number | null; minimized: boolean; z: number }

/** Registers a kind of window and returns what opens one; windows opened with it are kept open between visits. */
export function windowKind<A>(kind: string, build: Build<A>) {
  kinds.set(kind, build)
  return (args: A) => { const { content, ...options } = build(args); return openWindow(content, { ...options, restore: { kind, args } }) }
}

/** Opens what was open last time. Once, before the first render. `code` loads the windowKinds that aren't registered yet. */
export async function restoreWindows(code: Record<string, () => Promise<unknown>> = {}) {
  let kept: Kept[] = []
  try { kept = JSON.parse(localStorage.getItem(KEPT) ?? '[]') } catch { /* unreadable: start empty */ }
  const missing = new Set(kept.map(k => k.restore?.kind).filter(kind => !kinds.has(kind) && Object.hasOwn(code, kind)))
  if (missing.size) await Promise.allSettled([...missing].map(kind => code[kind]()))
  let side = false
  const list: Win[] = []
  for (const k of [...kept].sort((a, b) => a.z - b.z)) {
    const build = kinds.get(k.restore?.kind)
    if (!build || list.some(w => w.id === k.id)) continue
    let built
    try { built = build(k.restore.args) } catch { continue }
    const width = Math.min(k.width, innerWidth - 2 * EDGE)
    // There's one side: an older one goes to the dock.
    const minimized = k.minimized || (k.place === 'side' && side)
    if (k.place === 'side' && !minimized) side = true
    list.push({
      id: k.id, key: ++count, content: built.content, icon: built.icon ?? <AppWindow size={16} />, place: k.place, address: built.address, restore: k.restore,
      title: '', name: '', width, ...keepIn(k.x, k.y, width), height: k.height, minimized, closing: false, from: null, ring: false, z: list.length + 1, touched: false,
    })
  }
  // An id like window-3 from last time stays taken.
  count = Math.max(count, ...kept.map(k => Number(/^window-(\d+)$/.exec(k.id)?.[1] ?? 0)))
  if (list.length) useWindows.setState({ list })
  useWindows.subscribe(keep)
  addEventListener('pagehide', save)
}
let timer: ReturnType<typeof setTimeout> | undefined
let last = ''
// Dragging and resizing change it many times a second: written once it's quiet.
function keep() { clearTimeout(timer); timer = setTimeout(save, 400) }
function save() {
  clearTimeout(timer)
  // The popup shares this browser's storage with the tab but keeps no windows of its own: it mustn't drop the tab's.
  if (document.documentElement.dataset.surface === 'popup') return
  const kept: Kept[] = useWindows.getState().list.filter(w => w.restore && !w.closing)
    .map(({ id, restore, place, x, y, width, height, minimized, z }) => ({ id, restore: restore!, place, x, y, width, height, minimized, z }))
  const json = JSON.stringify(kept)
  if (json === last) return
  last = json
  try { if (kept.length) localStorage.setItem(KEPT, json); else localStorage.removeItem(KEPT) } catch { /* full or private: not kept */ }
}

/* ───────────────────────── What goes in a window ───────────────────────── */

const Here = createContext<{ id: string; slot: HTMLElement | null } | null>(null)
/** For what's inside a window. */
export function useWindow() {
  const id = useContext(Here)?.id ?? ''
  return { close: () => closeWindow(id), show: () => restoreWindow(id) }
}

/** Tells the frame what this is called. Before the first paint, so nothing is seen without a title. */
function useMeta(id: string, title: string, name: string, width?: number, height?: number) {
  useLayoutEffect(() => { set(id, { title, name }) }, [id, title, name])
  useLayoutEffect(() => {
    const w = findWindow(id)
    if (!width || !w) return  // closed before what is in it was here
    const wide = Math.min(width, innerWidth - 2 * EDGE)
    set(id, { width: wide, ...(height ? { height: Math.min(height, innerHeight - 2 * EDGE), y: Math.max(EDGE, Math.round((innerHeight - height) / 2)) } : {}), x: keepIn(w.x - (wide - w.width) / 2, w.y, wide).x })
  }, [id])
}

/** A form in a window: a card that scrolls, with the buttons on the frame under it. ⌘↵ submits. Takes what Modal takes. */
export function WindowForm({ title, name, description, children, footer, size = 'm', fill, question, onSubmit, onClose }: {
  title: string
  /** What tells it apart in the dock, like the title being typed. Default: `title`. */
  name?: string
  description?: ReactNode
  children?: ReactNode
  /** Buttons at the bottom, secondary first, primary last. */
  footer?: ReactNode
  size?: 'm' | 'l' | 'xl'
  /** One of its parts takes the height that is left, and scrolls by itself (`flex: 1 1 …; min-height`). */
  fill?: boolean
  /** Only a yes or no: a small window that shows its whole title. Mark the safe button data-autofocus. */
  question?: boolean
  onSubmit?: (e: React.FormEvent<HTMLFormElement>) => void
  /** Only when closing does something itself. Otherwise the window closes, and asks first if something was typed. */
  onClose?: () => void
}) {
  const { id } = useContext(Here)!
  useMeta(id, title, name?.trim() || title, question ? 416 : { m: 480, l: 640, xl: 880 }[size])
  useEffect(() => { if (onClose) closers.set(id, onClose) })
  useEffect(() => () => { closers.delete(id) }, [id])
  const Body = onSubmit ? 'form' : 'div'
  return (
    <Body className="win-form" data-question={question || undefined} noValidate={onSubmit ? true : undefined}
      onSubmit={onSubmit && ((e: React.FormEvent<any>) => {
        const form = e.currentTarget as HTMLElement
        onSubmit(e)
        // What has to be fixed, once it's marked.
        requestAnimationFrame(() => requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()))
      })}
      onInput={(e: React.FormEvent<HTMLElement>) => { if (e.currentTarget.contains(e.target as Node) && !findWindow(id)?.touched) set(id, { touched: true }) }}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => {
        if (onSubmit && !e.defaultPrevented && e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.currentTarget.contains(e.target as Node)) { e.preventDefault(); (e.currentTarget as HTMLFormElement).requestSubmit() }
      }}>
      <ScrollArea className="win-card" innerClassName={cx('win-body', fill && 'fill')} focusable={false}>
        {description && <p className="win-about">{description}</p>}
        {children}
      </ScrollArea>
      {footer && <footer className="win-foot">{footer}</footer>}
    </Body>
  )
}

/** Details in a window: `header` goes in the title bar, the contents scroll. They adapt with `@container sheet (min-width: …)`. */
export function WindowPanel({ label, name, header, tools, footer, children, className, bare, width, height }: {
  label: string
  /** What tells it apart in the dock. Default: `label`. */
  name?: string
  /** Replaces the title. */
  header?: ReactNode
  /** Beside the title, which stays. */
  tools?: ReactNode
  /** The window's own buttons, as a form has them. */
  footer?: ReactNode
  children: ReactNode
  className?: string
  /** The contents scroll by themselves. */
  bare?: boolean
  width?: number
  height?: number
}) {
  const here = useContext(Here)!
  useMeta(here.id, label, name?.trim() || label, width, height)
  return <>
    {(header || tools) && here.slot && createPortal(header ?? <span className="win-beside">{tools}</span>, here.slot)}
    <div className={cx('win-card win-panel', className)}>
      {bare ? children : <ScrollArea className="sheet-scroll" innerClassName="sheet-body" focusable={false}>{children}</ScrollArea>}
    </div>
    {footer && <footer className="win-foot">{footer}</footer>}
  </>
}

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

function CloseQuestion({ id, close }: { id: string; close: () => void }) {
  const name = useWindows(s => s.list.find(w => w.id === id)?.name)
  return (
    <WindowForm question title={`Close “${name || 'this window'}”?`} description="What you typed will be lost. Minimize to keep it."
      footer={<><Button variant="ghost" data-autofocus onClick={close}>Cancel</Button><Button variant="danger" solid onClick={() => closeWindow(id)}>Close and lose it</Button></>} />
  )
}

function WindowFrame({ win: w, front, sideWidth }: { win: Win; front: boolean; sideWidth: number }) {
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
    if (!bar || !e.currentTarget.contains(bar) || (e.target as HTMLElement).closest('.win-tools, input, textarea') || e.button !== 0 || matchMedia(NARROW).matches) return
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
    if (e.target !== e.currentTarget || dx === undefined || dy === undefined) return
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
    <section ref={ref} data-window={id} data-drawing={drawn ? undefined : ''} role={side ? 'complementary' : 'dialog'} aria-label={w.title} tabIndex={-1} className="win" data-place={w.place} data-still={still || undefined}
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

/* Where the dock was put: its top left corner, kept in this browser. Without it, it sits at the bottom middle. */
const DOCK_KEY = 'dock-place'
type Spot = { x: number; y: number }
const readSpot = (): Spot | null => { try { const v = JSON.parse(localStorage.getItem(DOCK_KEY) ?? 'null'); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null } catch { return null } }
const wide = () => matchMedia('(min-width: 56.01rem)').matches
const MARGIN = 8
/** Inside the window, whatever its size now. */
const within = (s: Spot, el: HTMLElement): Spot => {
  const r = el.getBoundingClientRect()
  return { x: Math.round(Math.max(MARGIN, Math.min(innerWidth - r.width - MARGIN, s.x))), y: Math.round(Math.max(MARGIN, Math.min(innerHeight - r.height - MARGIN, s.y))) }
}

/** Every minimized window, at the bottom of the page, or wherever it was dragged to. It's only there while something is in it. */
function Dock({ list }: { list: Win[] }) {
  const ref = useRef<HTMLElement>(null)
  const [spot, setSpot] = useState<Spot | null>(readSpot)
  const [dragging, setDragging] = useState(false)
  const dragged = useRef(false)
  // The middle of its first place (it moves with the sidebar), measured while it's there.
  const home = useRef<number | null>(null)
  useLayoutEffect(() => { const el = ref.current; if (!spot && el && list.length && !dragging) { const r = el.getBoundingClientRect(); home.current = r.left + r.width / 2 } })
  const put = (s: Spot | null) => {
    setSpot(s)
    try { if (s) localStorage.setItem(DOCK_KEY, JSON.stringify(s)); else localStorage.removeItem(DOCK_KEY) } catch { /* not kept */ }
  }

  useMark('docked', list.length > 0)

  // Kept on screen when the window gets smaller or the dock gets longer: it slides back in.
  useLayoutEffect(() => {
    const fit = () => setSpot(s => { const el = ref.current; if (!s || !el) return s; const t = within(s, el); return t.x === s.x && t.y === s.y ? s : t })
    fit()
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [list.length])

  // Dragged by any part of it. A press that doesn't move is still a click on what's under it.
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !wide()) return
    const el = ref.current!
    const start = el.getBoundingClientRect()
    const from = { x: e.clientX, y: e.clientY }
    let moved = false
    let frame = 0
    let at = { x: start.left, y: start.top }
    dragged.current = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - from.x, dy = ev.clientY - from.y
      if (!moved) {
        if (Math.hypot(dx, dy) < 5) return
        moved = true
        dragged.current = true
        el.setPointerCapture(e.pointerId)
        setDragging(true)
      }
      // Soft at the edges: it follows the pointer, but pulls against going off the screen.
      const raw = { x: start.left + dx, y: start.top + dy }
      const hard = within(raw, el)
      at = { x: hard.x + (raw.x - hard.x) * 0.25, y: hard.y + (raw.y - hard.y) * 0.25 }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { el.style.transform = `translate3d(${at.x - start.left}px, ${at.y - start.top}px, 0)` })
    }
    const end = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      cancelAnimationFrame(frame)
      if (!moved) return
      // Its place becomes where it was let go, with no jump (still dragging, so nothing glides); then it settles inside the screen.
      const next = { x: Math.round(at.x), y: Math.round(at.y) }
      el.style.transform = ''
      flushSync(() => setSpot(next))
      // Let go near its first place, at the bottom middle: it glides back there and stays at home.
      const homeX = home.current ?? innerWidth / 2
      const homeSpot = { x: Math.round(homeX - start.width / 2), y: Math.round(innerHeight - 18 - start.height) }
      const nearHome = Math.abs(next.x - homeSpot.x) < 48 && Math.abs(next.y - homeSpot.y) < 36
      requestAnimationFrame(() => {
        setDragging(false)
        if (!nearHome) return put(within(next, el))
        setSpot(homeSpot)
        setTimeout(() => put(null), 450)
      })
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }

  const moved = spot && wide()
  return (
    <nav ref={ref} className="dock" aria-label="Minimized windows" data-empty={!list.length || undefined} data-moved={moved || undefined} data-dragging={dragging || undefined}
      style={moved ? { left: spot.x, top: spot.y, bottom: 'auto' } : undefined}
      onPointerDown={onPointerDown}
      onClickCapture={e => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); dragged.current = false } }}
      onDoubleClick={e => { if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.dock-grip')) put(null) }}>
      <span className="dock-grip" aria-hidden="true" title="Drag to move. Double-click to put it back."><GripVertical size={14} /></span>
      <ul>
        {list.map(w => (
          <li key={w.id} data-dock={w.id}>
            <button type="button" className="dock-open" onClick={() => restoreWindow(w.id)} title={w.name}>
              <span aria-hidden="true">{w.icon}</span><span className="dock-name">{w.name}</span>
              {w.touched && <span className="dock-draft"><span className="visually-hidden">Not saved yet</span></span>}
            </button>
            <button type="button" className="dock-close" aria-label={`Close ${w.name}`} onClick={() => askToClose(w.id)}><X size={13} /></button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
