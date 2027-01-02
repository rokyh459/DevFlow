import type { ReactNode } from 'react'
import { create } from 'zustand'
import { AppWindow } from 'lucide-react'
import { reducedMotion, ringOn } from '../core'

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
  /** Its title bar has a button that makes it as big as the app. For what is read, like a long answer. */
  big?: boolean
  /** Not even its name is kept in the picture of the page for a reload. Open it with openWindow: a windowKind's data is stored. */
  private?: boolean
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
  private?: boolean
  big?: boolean
  /** As big as the app now. Its own place and size wait for it. */
  filled?: boolean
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

export const EDGE = 8
export const NARROW = '(max-width: 56rem)'  // as in windows.css: windows are sheets there
const BAR = 52
export const MIN = { width: 320, height: 220 }
export const SIDE = { width: 460, min: 352, max: 960, key: 'devflow-sheet-details' }
export const sideLimit = (w: number) => Math.round(Math.max(SIDE.min, Math.min(w, SIDE.max, innerWidth - 32)))

interface State { list: Win[]; sideWidth: number }
export const useWindows = create<State>(() => ({ list: [], sideWidth: Math.max(SIDE.min, Math.min(SIDE.max, Number(globalThis.localStorage?.getItem(SIDE.key)) || SIDE.width)) }))
export const set = (id: string, change: Partial<Win>) => useWindows.setState(s => ({ list: s.list.map(w => (w.id === id ? { ...w, ...change } : w)) }))
export const findWindow = (id: string) => useWindows.getState().list.find(w => w.id === id && !w.closing)
const topZ = () => Math.max(0, ...useWindows.getState().list.map(w => w.z)) + 1
const shown = (w: Win) => !w.minimized && !w.closing
export const frontOf = (list: Win[]) => list.reduce<Win | null>((top, w) => (shown(w) && (!top || w.z > top.z) ? w : top), null)
/** The one window at the side, if there is one. */
export const sideWindow = (list: Win[]) => list.find(w => w.place === 'side' && shown(w))
const element = (id: string) => document.querySelector<HTMLElement>(`[data-window="${CSS.escape(id)}"]`)
/** Windows that do their own thing on close (a message kept as a draft). */
export const closers = new Map<string, () => void>()
/** The title bar always stays in reach. */
export const keepIn = (x: number, y: number, width: number) => ({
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

export function openWindow(content: Content, { id = `window-${++count}`, icon = <AppWindow size={16} />, place = 'float', address, restore, private: hidden, big }: WindowOptions = {}) {
  if (findWindow(id)) { restoreWindow(id); return id }
  if (place === 'side') clearSide(id)
  // Each new one opens a step down and to the right, so the title bars behind it can still be read.
  const step = (useWindows.getState().list.filter(x => x.place === 'float' && shown(x)).length % 6) * 32
  const width = Math.min(480, innerWidth - 2 * EDGE)
  useWindows.setState(s => ({ list: [...s.list.filter(w => w.id !== id), {
    id, key: ++count, content, icon, place, address, restore, private: hidden, big, title: '', name: '', width, ...centred(width, step), height: null, minimized: false, closing: false, from: document.activeElement, ring: ringOn(document.activeElement), z: topZ(), touched: false,
  }] }))
  return id
}
/** New contents for an open window, when what it was opened with has changed. Does nothing when it isn't open. */
export const refreshWindow = (id: string, content: Content) => { if (findWindow(id)) set(id, { content }) }
export const raise = (id: string) => { const w = findWindow(id); if (w && w.z !== topZ() - 1) set(id, { z: topZ() }) }
export const minimizeWindow = (id: string) => set(id, { minimized: true })
export function restoreWindow(id: string) {
  const w = findWindow(id)
  if (!w) return
  if (w.place === 'side') clearSide(id)
  set(id, { minimized: false, z: topZ() })
}
/** The window that asks whether this one may be closed. */
export const asking = (id: string) => `close-${id}`
/** Close it now: it's saved, or the person agreed to lose what's in it. */
export function closeWindow(id: string) {
  closers.delete(id)
  if (findWindow(asking(id))) closeWindow(asking(id))
  if (findWindow(id)?.minimized || reducedMotion()) useWindows.setState(s => ({ list: s.list.filter(w => w.id !== id) }))
  else set(id, { closing: true })  // WindowFrame takes it away once it has faded out
}
export function move(id: string, place: WindowPlace) {
  const w = findWindow(id)
  if (!w) return
  if (place === 'side') { clearSide(id); set(id, { place, filled: false, z: topZ() }) }
  else set(id, { place, filled: false, z: topZ(), ...keepIn(innerWidth - w.width - 96, 72, w.width) })
}
export const setSideWidth = (w: number) => { const sideWidth = sideLimit(w); localStorage.setItem(SIDE.key, String(sideWidth)); useWindows.setState({ sideWidth }) }

/* ───────────────────────── Kept open between visits ───────────────────────── */

/**
 * Open windows come back after a reload or when DevFlow is opened again: where they were, as big as they were, in the
 * dock if they were there. Only their kind and plain data are kept, in this browser's localStorage: nothing goes into
 * the records, so nothing reaches the backup. What was typed in a form isn't kept.
 *
 *   export const openSnippet = windowKind('snippet', (snippet: Partial<Snippet>) => ({ content: close => <SnippetForm … />, icon, id }))
 */
type Build<A> = (args: A) => Omit<WindowOptions, 'restore'> & { content: Content }
const kinds = new Map<string, Build<never>>()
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
    try { built = build(k.restore.args as never) } catch { continue }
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
