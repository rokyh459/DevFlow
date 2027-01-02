import React, { useState } from 'react'
import { ListPlus } from 'lucide-react'
import { toneOf } from '@devflow/core/inspect/lighthouse/results'
import { CATEGORIES, CATEGORY, type Category } from '@devflow/core/inspect/lighthouse/schema'
import { MOST_PAGES, pagesIn } from '@devflow/core/inspect/lighthouse/sitemap'
import { ago, plural } from '@devflow/kit/data/format'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { Button, EmptyState } from '@devflow/ui'
import { useWatch } from '../watch'
import { sitemapPages, usePagesRun, type PageRow } from './pagesRun'
import { run, useLighthouse } from './running'

/** Asks which, with those of the site's sitemap filled in. */
async function choose() {
  const { url } = useWatch.getState(), known = await sitemapPages(url)
  openForm({
    title: 'Check several pages', icon: <ListPlus size={16} />, submitLabel: 'Run',
    fields: [{
      key: 'pages', label: 'Addresses', type: 'textarea', required: true, initial: (known.length ? known : [url]).join('\n'),
      hint: known.length ? `From the site’s sitemap. ${MOST_PAGES} at most.` : `One on each line, ${MOST_PAGES} at most.`,
    }],
    onSubmit: async v => {
      const { urls, wrong } = pagesIn(v.pages, url)
      if (wrong.length) throw new Error(`Not an address: ${wrong.slice(0, 3).join(', ')}`)
      if (!urls.length || urls.length > MOST_PAGES) throw new Error(`Give 1 to ${MOST_PAGES} addresses. These are ${urls.length}.`)
      await run(urls)
    },
  })
}

type Order = { by: Category | 'url'; up: boolean }
const NAME: Record<Category, string> = { performance: 'Speed', accessibility: 'Access', 'best-practices': 'Best', seo: 'SEO' }
/** Short, unless they are of several sites. */
function path(url: string, all: PageRow[]) {
  const u = new URL(url), one = all.every(r => new URL(r.url).host === u.host)
  return `${one ? '' : u.host}${u.pathname}${u.search}`
}
/** A page without a score comes last, whichever way it goes. */
function sorted(rows: PageRow[], { by, up }: Order) {
  const way = up ? 1 : -1
  if (by === 'url') return [...rows].sort((a, b) => way * a.url.localeCompare(b.url))
  const score = (r: PageRow) => r.scores?.[by] ?? null
  return [...rows].sort((a, b) => { const x = score(a), y = score(b); return x === null || y === null ? Number(x === null) - Number(y === null) : way * (x - y) })
}

/** Several pages, each with its four scores. */
export function Pages({ to, children }: { to: (id: string) => string; /** What it is at now. */ children: React.ReactNode }) {
  const last = usePagesRun(), job = useLighthouse(s => s.state?.job), [order, setOrder] = useState<Order | null>(null), [asking, setAsking] = useState(false)
  if (last === undefined) return null
  const running = !!job?.running, going = running && job.id === last?.job
  const ask = <Button variant="primary" size={last ? 's' : 'm'} loading={asking} disabled={running} onClick={() => { setAsking(true); void choose().finally(() => setAsking(false)) }}>Choose pages</Button>
  if (!last) return <>{children}{!running && <EmptyState art="approvals" title="Check several pages" actions={ask} />}</>
  const rows = order ? sorted(last.rows, order) : last.rows
  // The worst first, as that is what a person looks for; a second press turns it round.
  const head = (by: Order['by'], label: string, full: string) => (
    <th key={by} scope="col" aria-sort={order?.by === by ? (order.up ? 'ascending' : 'descending') : undefined}>
      <button type="button" aria-label={full} onClick={() => setOrder({ by, up: order?.by === by ? !order.up : true })}>
        {label}</button>
    </th>
  )
  return <>
    <div className="lh-top"><strong>{plural(rows.length, 'page')}</strong><span className="ins-note">{last.device === 'phone' ? 'Phone' : 'Computer'} · {ago(last.at)}</span>{ask}</div>
    {children}
    <div className="ins-list">
      <table className="lh-pages">
        <thead><tr>{head('url', 'Page', 'Page')}{CATEGORIES.map(c => head(c, NAME[c], CATEGORY[c]))}</tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.url}>
            <td colSpan={r.error ? 5 : 1}>
              {r.id ? <a href={to(r.id)}>{path(r.url, rows)}</a> : <span>{path(r.url, rows)}</span>}
              {r.error ? <span className="lh-bad">{r.error}</span> : !r.id && <span className="ins-note">{going ? 'Waiting' : 'Not run'}</span>}
            </td>
            {!r.error && CATEGORIES.map(c => <td key={c} data-tone={toneOf(r.scores?.[c] ?? null)}>{r.scores ? r.scores[c] ?? '—' : ''}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  </>
}
