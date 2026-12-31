import { useState } from 'react'
import { History } from 'lucide-react'
import { clearHistory } from '@devflow/core/api/client'
import { draftOf, type RequestDraft } from '@devflow/core/api/request'
import { ago } from '@devflow/kit/data/format'
import { Button, EmptyState, Ghost, Pill, SearchField, WindowPanel, openWindow } from '@devflow/ui'
import { toneOf } from '../Answer'
import { Method } from '../Sidebar'
import { useHistory } from '../state'

/* ── History ── */

export const openHistory = (open: (d: RequestDraft) => void) => openWindow(close => <Past open={d => { open(d); close() }} />, { id: 'api-history', icon: <History size={16} /> })
function Past({ open }: { open: (d: RequestDraft) => void }) {
  const { data, error } = useHistory(true), [text, setText] = useState(''), words = text.trim().toLowerCase(), list = (data ?? []).filter(s => !words || `${s.request.method} ${s.request.url} ${s.request.title} ${s.status ?? 'failed'}`.toLowerCase().includes(words))
  return (
    <WindowPanel label="History" tools={!!data?.length && <Button size="s" variant="ghost" onClick={() => void clearHistory()}>Clear</Button>}>
      {error ? <EmptyState compact art="missing" title="The history can’t be opened" actions={<Button size="s" onClick={() => void clearHistory()}>Clear it</Button>}>{error.message}</EmptyState>
        : data && !data.length ? <EmptyState compact art="clear" title="Nothing sent yet">Last 100 requests, on this computer only.</EmptyState>
        : <Ghost on={!data}>{(data?.length ?? 0) > 6 && <SearchField size="s" value={text} onChange={setText} placeholder="Find a request" aria-label="Find in the history" />}{words && !list.length && <p className="muted">No request matches.</p>}<ul className="api-past">{list.map(s => <li key={s.id}><button type="button" onClick={() => open(draftOf(s.request))}>
          <Method method={s.request.method} url={s.request.url} /><span className="mono">{s.request.url}</span>
          <Pill tone={s.status === null ? 'red' : toneOf(s.status)}>{s.status ?? 'Failed'}</Pill><span className="faint">{ago(s.at)}</span>
        </button></li>)}</ul></Ghost>}
    </WindowPanel>
  )
}
