import { create } from 'zustand'
import type { Keys } from '@devflow/core/secrets/ring'
import { getLocal, setLocal } from '@devflow/core/session'
import { currentWorkspace, wsKey } from '@devflow/core/workspace/scope'

/*
 * Open or locked. The keys are only in the memory of DevFlow's open pages: in no storage, as chrome.storage.session is on
 * disk on the website. A page that has just opened asks the others for them. They can be used, but no code can read them.
 */
export const useLock = create<{ keys: Keys | null }>(() => ({ keys: null }))
export const keysNow = () => useLock.getState().keys

export const LOCK_CHOICES = [1, 5, 15, 30, 60] as const
const MINUTES_KEY = 'devflow_passwords_lock'
/** Of this device: a phone may lock sooner than a computer at home. */
export const getLockMinutes = async () => {
  const m = await getLocal<number>(wsKey(MINUTES_KEY), 5)
  return (LOCK_CHOICES as readonly number[]).includes(m) ? m : 5
}
export async function setLockMinutes(m: number) { await setLocal(wsKey(MINUTES_KEY), m); minutes = m; tell({ type: 'minutes', minutes: m }) }

type Message = { type: 'ask' } | { type: 'keys'; keys: Keys; used: number } | { type: 'lock' } | { type: 'used'; used: number } | { type: 'minutes'; minutes: number }
let channel: BroadcastChannel | null = null
const tell = (m: Message) => channel?.postMessage(m)

const CHECK_MS = 2000, TELL_MS = 5000, ASK_MS = 250
const EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
let minutes = 5, used = 0, told = 0, timer: ReturnType<typeof setInterval> | undefined

/** Someone is there. */
export function touch() {
  used = Date.now()
  if (used - told > TELL_MS) { told = used; tell({ type: 'used', used }) }
}
/** By the clock and not by a timer's length: after sleep it is late at once. */
export const isLate = (now = Date.now()) => now - used > minutes * 60_000
const check = () => { if (keysNow() && isLate()) void lock() }

/** Run while the keys are still there: a form seals what was typed in it. */
const before = new Set<(keys: Keys) => Promise<void> | void>()
export const beforeLock = (fn: (keys: Keys) => Promise<void> | void) => { before.add(fn); return () => { before.delete(fn) } }

function start(keys: Keys) {
  useLock.setState({ keys })
  if (timer) return
  timer = setInterval(check, CHECK_MS)
  if (typeof window === 'undefined') return
  for (const e of EVENTS) addEventListener(e, onUse, { capture: true, passive: true })
  document.addEventListener('visibilitychange', check)
}
/** What is done in a page after the time is up doesn't keep it open. */
const onUse = () => { check(); if (keysNow()) touch() }

/** Only in this page: when its keys are of a master password that was changed. */
export async function stop() {
  const keys = keysNow()
  if (!keys) return
  clearInterval(timer)
  timer = undefined
  if (typeof window !== 'undefined') {
    for (const e of EVENTS) removeEventListener(e, onUse, { capture: true })
    document.removeEventListener('visibilitychange', check)
  }
  const last = [...before].map(fn => fn(keys))
  useLock.setState({ keys: null })
  await Promise.allSettled(last)
}

export function open(keys: Keys) { touch(); start(keys); tell({ type: 'keys', keys, used }) }
/** In every page at once. */
export function lock() { tell({ type: 'lock' }); return stop() }

const channelName = () => `devflow-passwords@${currentWorkspace()}`
const BORROW_MS = 1000
/** For one question, by the background worker: it keeps no keys, and asking doesn't keep Passwords open. Null while it is locked. */
export async function borrowKeys(): Promise<Keys | null> {
  if (keysNow()) return isLate() ? null : keysNow()
  if (typeof BroadcastChannel === 'undefined') return null
  const asking = new BroadcastChannel(channelName())
  try {
    return await new Promise<Keys | null>(done => {
      asking.onmessage = ({ data }: MessageEvent<Message>) => { if (data.type === 'keys') done(data.keys) }
      asking.postMessage({ type: 'ask' } satisfies Message)
      setTimeout(() => done(null), BORROW_MS)
    })
  } finally { asking.close() }
}

let joined: Promise<void> | null = null
/** Once, before Passwords is shown: if another page has it open, this one has too. */
export const join = () => (joined ??= (async () => {
  minutes = await getLockMinutes()
  if (typeof BroadcastChannel === 'undefined') return
  channel = new BroadcastChannel(channelName())
  await new Promise<void>(done => {
    channel!.onmessage = ({ data }: MessageEvent<Message>) => {
      const keys = keysNow()
      if (data.type === 'ask' && keys && !isLate()) tell({ type: 'keys', keys, used })
      else if (data.type === 'keys') { used = Math.max(used, data.used); if (!isLate()) start(data.keys); done() }
      else if (data.type === 'used') used = Math.max(used, data.used)
      else if (data.type === 'minutes') minutes = data.minutes
      else if (data.type === 'lock') void stop()
    }
    tell({ type: 'ask' })
    setTimeout(done, ASK_MS)
  })
})())
