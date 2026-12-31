import React, { useEffect, useRef } from 'react'
import { liveQuery } from 'dexie'
import { Keyboard } from 'lucide-react'
import { create } from 'zustand'
import { emitChange } from '@devflow/core/events'
import { overridesOf, resolve, type Lost, type Overrides, type Bindings } from '@devflow/core/shortcuts/bindings'
import { shows } from '@devflow/core/modules/flags'
import { COMMAND, COMMANDS, type Command } from '@devflow/core/shortcuts/commands'
import { ASKED } from '@devflow/core/shortcuts/outside'
import { capsOf, sayKeys, strokeOf, strokesOf, worksInText } from '@devflow/core/shortcuts/keys'
import { getShortcuts, newerShortcuts, SHORTCUTS_KEY, shareShortcuts, type ShortcutPrefs } from '@devflow/core/shortcuts/prefs'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { setKV } from '@devflow/core/database/db'
import { Button, Kbd, openWindow, Tooltip, WindowPanel, closeWindow } from '@devflow/ui'
import { act } from '../data/hooks'
import { navigate } from '../routing/router'
import { useUi } from '../data/state'
import { inPopup, onPhone } from '../routing/surface'
import './shortcuts.css'

/*
 * Every key the app listens to goes through here. What there is to run is in core/shortcuts/commands.ts, the keys the
 * person chose in core/shortcuts/prefs.ts, and what each command does in commands.tsx, loaded with the first one.
 */

export const mac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

interface State { overrides: Overrides; bindings: Bindings; lost: Lost[] }
export const useBindings = create<State>(() => ({ overrides: {}, ...resolve({}) }))

/** A command's first shortcut in words, for a tooltip or a menu; undefined when it has none. */
export const useKeys = (id: string) => { const keys = useBindings(s => s.bindings.get(id)?.[0]); return keys && !onPhone() ? sayKeys(keys, mac) : undefined }
/** The same for a list that is drawn again anyway. */
export const keysNow = (id: string) => { const keys = useBindings.getState().bindings.get(id)?.[0]; return keys && !onPhone() ? sayKeys(keys, mac) : undefined }

/** What a button's shortcut is, on pointing at it. */
export function KeyHint({ id, children }: { id: string; children: React.ReactElement }) {
  const keys = useKeys(id)
  return <Tooltip content={COMMAND.get(id)!.label} shortcut={keys} disabled={!keys} labelOnly side="bottom">{children}</Tooltip>
}

/** A shortcut as keycaps. */
export function Keys({ keys }: { keys: string }) {
  return <span className="keys" role="img" aria-label={sayKeys(keys, mac)}>{strokesOf(keys).map((s, i) => <React.Fragment key={i}>{i > 0 && <span className="keys-then" aria-hidden="true">then</span>}{capsOf(s, mac).map(c => <Kbd key={c}>{c}</Kbd>)}</React.Fragment>)}</span>
}

const use = (prefs: ShortcutPrefs) => { const overrides = overridesOf(prefs.keys); useBindings.setState({ overrides, ...resolve(overrides) }) }
/** Saved, and in use at once: whoever is told that a key works can press it. */
async function set(keys: Overrides) {
  if (!(await act('shortcuts.set', { keys }, { quiet: true, undo: false }))) return false
  use(await getShortcuts())
  return true
}
/** Saves the person's shortcuts. Says what changed, with a way back. */
export async function saveShortcuts(next: Overrides, said: string) {
  const before = useBindings.getState().overrides
  if (await set(next)) useUi.getState().toast({ text: said, action: { label: 'Undo', run: () => void set(before) } })
}

/* ── What a page can do while it is open ── */

type Run = () => unknown
/** By command, the one that came last first. */
const here = new Map<string, { current: Run }[]>()
/** A page's own commands work while it shows; `on` false puts them away (a window that is minimized). */
export function useCommands(runs: Record<string, Run | false | null | undefined>, on = true) {
  const now = useRef(runs)
  now.current = runs
  const ids = on ? Object.keys(runs).filter(id => runs[id]).join('\n') : ''
  useEffect(() => {
    if (!ids) return
    const mine = ids.split('\n').map(id => ({ id, run: { current: () => (now.current[id] || (() => {}))() } }))
    for (const { id, run } of mine) here.set(id, [run, ...(here.get(id) ?? [])])
    return () => { for (const { id, run } of mine) { const left = here.get(id)!.filter(r => r !== run); if (left.length) here.set(id, left); else here.delete(id) } }
  }, [ids])
}
/** The same for a part of a page that is only there some of the time. */
export function PageCommands({ runs }: { runs: Record<string, Run | false | null | undefined> }) { useCommands(runs); return null }
export const isHere = (c: Command) => c.scope === 'app' || here.has(c.id)

export async function runCommand(id: string) {
  try {
    const own = here.get(id)?.[0]
    if (own) await own.current()
    else await (await import('./commands')).run(id)
  } catch (e) { useUi.getState().toast({ text: `That didn’t work: ${(e as Error).message}`, tone: 'error' }) }
}

/* ── The first of two keys was pressed ── */

export interface Next { stroke: string | null; id: string }
interface Waiting { title: string; items: Next[]; shown: boolean; at: number }
const useWaiting = create<{ now: Waiting | null }>(() => ({ now: null }))
/** How long someone who knows the second key has before the list comes. */
const PAUSE = 450
let timer: ReturnType<typeof setTimeout> | undefined
const stopWaiting = () => { clearTimeout(timer); if (useWaiting.getState().now) useWaiting.setState({ now: null }) }
function wait(title: string, items: Next[], atOnce = false) {
  clearTimeout(timer)
  useWaiting.setState({ now: { title, items, shown: atOnce, at: -1 } })
  if (!atOnce) timer = setTimeout(() => { const { now } = useWaiting.getState(); if (now) useWaiting.setState({ now: { ...now, shown: true } }) }, PAUSE)
}
/** What can be made, each with the last key of its shortcut. */
export function openCreateList() {
  const used = new Set<string>()
  wait('Create', COMMANDS.filter(c => c.group === 'Create' && shows('commands', c.id)).map(c => {
    const stroke = useBindings.getState().bindings.get(c.id)!.map(strokesOf).find(s => s.length > 1)?.[1] ?? null
    if (!stroke || used.has(stroke)) return { id: c.id, stroke: null }
    used.add(stroke)
    return { id: c.id, stroke }
  }), true)
}

/** Settings is listening for new keys: nothing else does. */
export const recording = { on: false }

function useKeyListener(on: boolean) {
  useEffect(() => {
    if (!on || onPhone()) return
    /** Waiting for a second key: it is ours, whatever has the focus. */
    const second = (e: KeyboardEvent) => {
      const { now } = useWaiting.getState()
      if (!now || recording.on || e.isComposing) return
      const stroke = strokeOf(e, mac)
      if (!stroke) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.repeat && !e.key.startsWith('Arrow')) return
      const n = now.items.length
      if (now.shown && (stroke === 'ArrowDown' || stroke === 'ArrowUp')) return useWaiting.setState({ now: { ...now, at: stroke === 'ArrowDown' ? (now.at + 1) % n : (now.at <= 0 ? n : now.at) - 1 } })
      const pick = stroke === 'Enter' ? now.items[now.at] : now.items.find(i => i.stroke === stroke)
      stopWaiting()
      if (pick) void runCommand(pick.id)
    }
    const first = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || recording.on) return
      const stroke = strokeOf(e, mac)
      if (!stroke) return
      // An editor lives in a shadow root of its own: the event only names its host from out here, the path has it all.
      const path = e.composedPath().filter((x): x is HTMLElement => x instanceof HTMLElement)
      const typing = path.some(x => x.isContentEditable || x.matches('textarea, select, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="range"])'))
      // A drawing over the whole screen would cover whatever opened.
      if (document.querySelector('.drawing-board.full')) return
      const busy = !!document.querySelector('.drawing-board') || path.some(x => x.matches('dialog, .menu, .popover-panel, [role="listbox"]'))
      const { bindings } = useBindings.getState()
      const heard = COMMANDS.filter(c => isHere(c) && shows('commands', c.id) && (!busy || c.always) && !(typing && (c.notInText || !worksInText(stroke))))
      // A page's own come before the ones that work anywhere.
      const ordered = [...heard.filter(c => c.scope !== 'app'), ...heard.filter(c => c.scope === 'app')]
      const exact = ordered.find(c => bindings.get(c.id)!.includes(stroke))
      if (exact) { e.preventDefault(); void runCommand(exact.id); return }
      const items = ordered.flatMap(c => bindings.get(c.id)!.map(strokesOf).filter(s => s.length > 1 && s[0] === stroke).map(s => ({ id: c.id, stroke: s[1] })))
      if (!items.length) return
      e.preventDefault()
      const groups = [...new Set(items.map(i => COMMAND.get(i.id)!.group))]
      wait(groups.length === 1 ? groups[0] : sayKeys(stroke, mac), items)
    }
    const away = () => stopWaiting()
    window.addEventListener('keydown', second, true)
    window.addEventListener('keydown', first)
    window.addEventListener('blur', away)
    // So the first one runs at once.
    const idle = requestIdleCallback(() => void import('./commands'), { timeout: 4000 })
    return () => { stopWaiting(); cancelIdleCallback(idle); window.removeEventListener('keydown', second, true); window.removeEventListener('keydown', first); window.removeEventListener('blur', away) }
  }, [on])
}

/** Keeps the keys current, and the same in every workspace of this computer. */
function useSavedKeys(on: boolean) {
  useEffect(() => {
    if (!on) return
    let first = true
    const tell = (workspace: string) => chrome?.runtime?.sendMessage?.({ type: 'devflow:changed', tables: ['kv'], workspace })?.catch?.(() => {})
    const sub = liveQuery(getShortcuts).subscribe(prefs => {
      use(prefs)
      // Changed while this is open: the other workspaces follow. Before that, the one that was changed last is right.
      const job = first
        ? newerShortcuts().then(async newer => { if (newer) { await setKV(SHORTCUTS_KEY, newer); emitChange('kv'); tell(currentWorkspace()) } })
        : prefs.at ? shareShortcuts(prefs).then(ids => ids.forEach(tell)) : null
      first = false
      job?.catch(e => console.warn('[DevFlow] shortcuts in the other workspaces:', (e as Error).message))
    })
    return () => sub.unsubscribe()
  }, [on])
}

/** “New task” pressed outside DevFlow (background/index.ts): the popup, or the tab where there is no popup, opens its form. */
function useAskedOutside(on: boolean) {
  useEffect(() => {
    if (!on || onPhone()) return
    const { session } = chrome.storage, mine = inPopup() ? 'popup' : 'tab'
    const take = async () => {
      const asked = (await session.get(ASKED))[ASKED] as { on: string; run: string; at: number } | undefined
      if (asked?.on !== mine) return
      await session.remove(ASKED)
      // One that nobody took at the time isn't wanted now.
      if (Date.now() - asked.at < 15_000 && COMMAND.has(asked.run)) void runCommand(asked.run)
    }
    void take()
    const changed = (changes: Record<string, { newValue?: unknown }>, area: string) => { if (area === 'session' && changes[ASKED]?.newValue) void take() }
    chrome.storage.onChanged.addListener(changed)
    return () => chrome.storage.onChanged.removeListener(changed)
  }, [on])
}

/** Once, in the app: listens, and shows what can follow. */
export function Shortcuts({ on }: { on: boolean }) {
  useSavedKeys(on)
  useKeyListener(on)
  useAskedOutside(on)
  return <Following />
}

/** What the next key does, once someone waits for it. */
function Following() {
  const now = useWaiting(s => s.now)
  const list = useRef<HTMLUListElement>(null), panel = useRef<HTMLElement>(null)
  useEffect(() => { list.current?.querySelector('[data-at]')?.scrollIntoView({ block: 'nearest' }) }, [now?.at])
  useEffect(() => {
    if (!now) return
    const press = (e: PointerEvent) => { if (!panel.current?.contains(e.target as Node)) stopWaiting() }
    window.addEventListener('pointerdown', press, true)
    return () => window.removeEventListener('pointerdown', press, true)
  }, [!now])
  // What was in it stays while it fades out.
  const last = useRef<Waiting | null>(null)
  if (now?.shown) last.current = now
  const show = !!now?.shown, what = last.current
  if (!what) return null
  return (
    <section ref={panel} className="next-keys" data-open={show || undefined} data-few={what.items.length < 9 || undefined} aria-label={what.title} role="dialog" inert={!show}>
      <header><h2>{what.title}</h2><p>Press a key, or <Kbd>Esc</Kbd></p></header>
      <ul ref={list}>{what.items.map((i, n) => (
        <li key={`${i.id}:${i.stroke}`}><button type="button" tabIndex={-1} data-at={n === what.at || undefined} onClick={() => { stopWaiting(); void runCommand(i.id) }}>
          <span>{COMMAND.get(i.id)!.label}</span>{i.stroke && <Keys keys={i.stroke} />}</button></li>
      ))}</ul>
      <p className="visually-hidden" role="status">{show && what.at >= 0 ? COMMAND.get(what.items[what.at].id)!.label : ''}</p>
    </section>
  )
}

/* ── The list of all of them ── */

/** Keys that belong to what they are typed in. They stay as they are. */
export const FIXED: { title: string; keys: [string[], string][] }[] = [
  { title: 'Moving around', keys: [
    [['Esc'], 'Close or put away the window in front'], [['Tab'], 'The next button or field'], [['↑', '↓'], 'The next in a menu or list; on Today, the next habit'], [['←', '→'], 'On Today, the day before or after'], [['Space'], 'Check off, or press the button'],
  ] },
  { title: 'Adding a task', keys: [
    [['!high'], 'Priority: urgent, high, medium, low'], [['~s'], 'Size: xs, s, m, l, xl'], [['#label'], 'A label'], [['@KEY'], 'The project, by its key or name'],
    [['due:fri'], 'Due: today, tomorrow, a weekday, 3d, 2w or a date'], [['at:15:00'], 'The time it is due, also at:3pm'],
    [['in:morning'], 'The day block: early, morning, midday, afternoon, evening or night'], [['every:week'], 'Repeats: day, week, 2w, month, year'],
  ] },
  { title: 'Writing', keys: [
    [['/'], 'Headings, lists and other blocks'], [['[['], 'Link to a task, doc or note'], [[mac ? '⌘' : 'Ctrl', 'Enter'], 'Save or add what you wrote'], [[mac ? '⌘' : 'Ctrl', 'S'], 'Save a doc now'],
  ] },
]

const ID = 'shortcuts'
/** Every shortcut, in a window. */
export const openShortcuts = () => openWindow(<AllShortcuts />, { id: ID, icon: <Keyboard size={16} /> })
function AllShortcuts() {
  const bindings = useBindings(s => s.bindings)
  const groups = [...new Set(COMMANDS.filter(c => shows('commands', c.id)).map(c => c.group))]
  // What this page has comes first: that is what someone who asks here wants to know.
  const page = groups.filter(g => COMMANDS.some(c => c.group === g && c.scope !== 'app' && isHere(c)))
  return (
    <WindowPanel label="Keyboard shortcuts" width={820} className="shortcuts">
      <div className="shortcuts-top"><Button size="s" onClick={() => { closeWindow(ID); navigate('settings/shortcuts') }}>Change shortcuts</Button></div>
      <div className="shortcuts-in">
        {[...page, ...groups.filter(g => !page.includes(g))].map(g => (
          <section key={g}><h3>{g}</h3>
            <dl>{COMMANDS.filter(c => c.group === g && shows('commands', c.id)).map(c => <div key={c.id}><dt>{c.label}</dt><dd>{bindings.get(c.id)!.length ? bindings.get(c.id)!.map(k => <Keys key={k} keys={k} />) : <span className="faint">Not set</span>}</dd></div>)}</dl></section>
        ))}
        {FIXED.map(g => <section key={g.title}><h3>{g.title}</h3><dl>{g.keys.map(([keys, what]) => <div key={what}><dt>{what}</dt><dd><span className="keys">{keys.map(k => <Kbd key={k}>{k}</Kbd>)}</span></dd></div>)}</dl></section>)}
      </div>
    </WindowPanel>
  )
}
