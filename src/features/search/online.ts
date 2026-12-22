import { useEffect, useState } from 'react'

/** Something found. `body` is text it was found by that its label doesn't show. */
export interface Found { id: string; label: string; hint?: string; body?: string; /** A small marker after the label, such as where a file is kept. */ mark?: React.ReactNode; icon: React.ReactNode; group: string; open: () => void }
/** A service that is asked over the network. */
export interface Source { name: string; find: (term: string) => Promise<Found[]> }

const WAIT = 350
/**
 * Asks each source once the text has settled. Answers are added in the order they come, so nothing already shown moves;
 * one to an older text is dropped.
 */
export function useOnline(sources: Source[], text: string) {
  const [state, setState] = useState<{ term: string; found: Found[]; waiting: string[]; failed: string[] }>({ term: '', found: [], waiting: [], failed: [] })
  const term = text.trim(), names = sources.map(s => s.name).join()
  useEffect(() => {
    const asked = term.length < 3 ? [] : sources
    let live = true
    setState({ term, found: [], waiting: asked.map(s => s.name), failed: [] })
    const t = asked.length ? setTimeout(() => asked.forEach(({ name, find }) => {
      const done = (found: Found[], failed = false) => live && setState(s => ({ ...s, found: [...s.found, ...found], waiting: s.waiting.filter(n => n !== name), failed: failed ? [...s.failed, name] : s.failed }))
      find(term).then(f => done(f), () => done([], true))
    }), WAIT) : undefined
    return () => { live = false; clearTimeout(t) }
  }, [term, names])
  return state.term === term ? state : { term, found: [], waiting: [], failed: [] }
}
