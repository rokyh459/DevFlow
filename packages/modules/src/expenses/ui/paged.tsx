import { useEffect, useRef, useState } from 'react'
import { Pager } from '@devflow/ui'

const ROWS = 5
/** A few of a list at a time, for a card (`money-paged`). What is added shows itself, on whichever page it is. */
export function usePaged<T>(items: readonly T[], idOf: (item: T) => string, noun: readonly [string, string]) {
  const [page, setPage] = useState(1), pages = Math.max(1, Math.ceil(items.length / ROWS)), at = Math.min(page, pages)
  const ids = items.map(idOf), key = ids.join(), known = useRef(ids)
  useEffect(() => {
    const before = new Set(known.current), added = ids.filter(id => !before.has(id))
    known.current = ids
    if (added.length) setPage(added.length === 1 ? Math.floor(ids.indexOf(added[0]) / ROWS) + 1 : 1)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return {
    shown: items.slice((at - 1) * ROWS, at * ROWS), paged: pages > 1 || undefined,
    pager: pages > 1 && <Pager page={at} pageCount={pages} pageSize={ROWS} pageSizes={[ROWS]} total={items.length} noun={noun} onPage={setPage} detached />,
  }
}
