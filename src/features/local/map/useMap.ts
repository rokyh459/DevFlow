import { useCallback, useEffect, useRef, useState } from 'react'
import { local, type LocalMap } from '../../../core/local/client'
import { codeMap, type CodeMap } from './model'

export interface Known { map: CodeMap; stamp: string | null; at: string }
/** The map of each folder looked at, so coming back to it shows it at once. Only in memory. */
const known = new Map<string, Known>()
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** A folder's map. Opening it reads the code again when files changed; the map from before shows meanwhile. */
export function useMap(folder: string) {
  const [has, setHas] = useState(known.get(folder)), [scan, setScan] = useState<{ read?: number; total?: number } | null>(null), [error, setError] = useState<string | null>(null)
  const live = useRef(true), busy = useRef(false)
  const run = useCallback(async (again: boolean) => {
    if (busy.current) return
    busy.current = true
    setError(null)
    const take = (r: LocalMap) => {
      if (r.map) known.set(folder, { map: codeMap(r.map), stamp: r.stamp, at: r.scannedAt! })
      if (live.current) { setHas(known.get(folder)); setScan(r.scanning ? { read: r.read, total: r.total } : null); setError(r.scanning ? null : r.error) }
      return r
    }
    const ask = (quick: boolean) => local.map(folder, { quick, have: known.get(folder)?.stamp })
    try {
      let r = take(await ask(false))
      // One that failed isn't tried again by itself: it would fail again.
      if (!r.scanning && (again || (r.stale && !r.error))) r = take(await local.mapScan(folder))
      while (r.scanning && live.current) { await wait(500); r = take(await ask(true)) }
    } catch (e) { if (live.current) { setScan(null); setError((e as Error).message) } } finally { busy.current = false }
  }, [folder])
  useEffect(() => { live.current = true; void run(false); return () => { live.current = false } }, [run])
  return { ...has, scan, error, rescan: () => void run(true) }
}
