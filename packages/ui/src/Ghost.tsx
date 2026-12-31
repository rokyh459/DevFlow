import React, { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { locked } from './locked'

/** An answer this quick shows no skeleton at all (ui.css waits as long before painting it). */
const DELAY = 120
/** A skeleton that was seen stays at least this long, so it never flickers by. */
const HOLD = 450

/** When a skeleton was last on screen: one that takes over from it starts right away, so there is no gap between them. */
let lastSeen = -Infinity

/** How many skeletons deep this is. Deeper than this, a stand-in that is still missing something draws nothing. */
const Depth = createContext(0)
const DEEPEST = 3
/**
 * True inside a skeleton. There the data hooks (useRecords, useTasks, usePlan, useRead, usePages, useGoogleData…) answer
 * at once with stand-ins and read nothing, so a component can be its own skeleton:
 *
 *   if (!data) return <Ghost><TheComponent {...props} /></Ghost>
 *   return <Ghost on={false}>…</Ghost>
 *
 * Both are a Ghost at the same place, so the hold and the fade work. Anything that reads by itself asks this first.
 */
export const useGhosted = () => useContext(Depth) > 0

/**
 * A skeleton in exactly the shape of what is coming: the real component, given stand-in data, with its text, icons and
 * controls painted as grey bars (ui.css). Sizes, gaps and breakpoints are the component's own, so nothing moves when
 * the answer arrives, and changing the component changes its skeleton. `on` is whether it's still loading; then the
 * content fades in. Keep what comes instead of the content (an empty state) inside it too, so that waits its turn.
 */
export function Ghost({ on = true, quiet, children }: { on?: boolean; /** One of many at once: says nothing to a screen reader. */ quiet?: boolean; children: ReactNode }) {
  const depth = useContext(Depth)
  const [soon] = useState(() => performance.now() - lastSeen < 200), delay = soon ? 0 : DELAY
  const [ghost, setGhost] = useState(on), since = useRef(0), last = useRef(children), faded = useRef(false)
  // When the answer came, not when it was drawn: drawing a long page takes time too, and that is no reason to show a
  // skeleton (on a tab switch, both the stand-in and the page can take 100 ms or more to draw).
  const came = useRef(0)
  if (on) { last.current = children; came.current = 0 } else if (ghost && !came.current) came.current = performance.now()
  if (on && !ghost) setGhost(true)
  useLayoutEffect(() => {
    if (on) { since.current = performance.now(); return }
    if (!ghost) return
    const gone = (came.current || performance.now()) - since.current
    // Only what took long enough to show a skeleton fades in; anything quicker just appears.
    const end = () => { faded.current = gone >= DELAY; if (gone >= delay) lastSeen = performance.now(); setGhost(false) }
    const wait = gone < DELAY || !last.current ? 0 : delay + HOLD - gone
    if (wait <= 0) return end()
    const t = setTimeout(end, wait)
    return () => clearTimeout(t)
  }, [on, ghost])
  // Its own key, so nothing the stand-ins set up (what is unfolded, a scroll position) is left in the content.
  return <Depth.Provider value={ghost ? depth + 1 : depth}>
    <div key={ghost ? 'ghost' : 'content'} className={ghost ? soon ? 'load skel soon' : 'load skel' : 'load'} data-came={(!ghost && faded.current) || undefined} {...locked(ghost)} aria-hidden={ghost || undefined}>{!ghost ? children : depth < DEEPEST ? last.current : null}</div>
    {ghost && !depth && !quiet && <span className="visually-hidden" role="status">Loading…</span>}
  </Depth.Provider>
}

const PREFIX = 'devflow-seen:'
const ROWS = 25

/**
 * What a ghost is drawn from: the answer itself once it's here, until then what was there last time (its first rows),
 * so the ghost also has the right number of rows and lines. `sample` stands in the first time, and for a list that was
 * empty: it may have something by now, and a page must not look empty before the answer is in.
 */
export function readSeen<T>(key: string, sample: T): T {
  try {
    const was = JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null') as T | null
    return was === null || (Array.isArray(was) && !was.length) ? sample : was
  } catch { return sample }
}
export function writeSeen(key: string, data: unknown) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(Array.isArray(data) ? data.slice(0, ROWS) : data)) } catch { /* storage is a convenience */ }
}
