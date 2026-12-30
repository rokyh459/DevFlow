import React from 'react'
import { ArrowRightLeft, Webhook } from 'lucide-react'
import { failed, groupCalls, time, type Call } from '@devflow/core/inspect/calls'
import { draftOfCall } from '@devflow/core/inspect/draft'
import { callsText } from '@devflow/core/inspect/report'
import { isOn } from '@devflow/core/modules/flags'
import { fileSize } from '@devflow/kit/data/format'
import { Button, openWindow, Pill, useWindow, WindowPanel } from '@devflow/ui'
import { openRequest } from '../../api'
import { keep, kindsNow, type Kind } from './keep'
import { useWatch } from './watch'

/** One request: its answer may still come, so it is read from the list, and kept once the list is cleared. */
export const showCall = (call: Call) => openWindow(() => <CallWindow call={call} />, { icon: <ArrowRightLeft size={16} /> })

function CallWindow({ call }: { call: Call }) {
  const { close } = useWindow(), c = useWatch(s => s.calls.find(x => x.id === call.id)) ?? call
  const [group] = groupCalls([c], 'endpoint', 'count')
  const page = useWatch.getState().url
  const make = (kind: Kind) => { close(); void keep(kind, { title: `Look at ${group.label}`, text: callsText([group], page), url: page }) }
  return (
    <WindowPanel label={group.label} width={560} footer={<>
      {kindsNow().filter(k => k.id !== 'doc').map(k => <Button key={k.id} icon={k.icon} onClick={() => make(k.id)}>{k.label}</Button>)}
      {isOn('api') && <Button variant="primary" icon={<Webhook size={14} />} onClick={() => { close(); void openRequest(draftOfCall(c)) }}>Open in API</Button>}
    </>}>
      <div className="ins-call">
        <p className="ins-address">{c.url}</p>
        <div className="ins-facts">
          <Pill tone={failed(c) ? 'red' : c.status === null ? undefined : 'green'}>{c.error ? 'No answer' : c.status ?? 'Status not known'}</Pill>
          <span>{time(c.ms)}</span>{c.size !== null && <span>{fileSize(c.size)}</span>}
          <span>{new Date(c.at).toLocaleTimeString()}</span>
        </div>
        {c.error && <p className="notice red">{c.error}</p>}
        {!c.sent && <p className="muted">Reload the page to see what is sent and answered.</p>}
        {c.sent && c.sent.headers.length > 0 && <Part title="Headers">
          <dl className="ins-heads">{c.sent.headers.map(([k, v], i) => <React.Fragment key={i}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
        </Part>}
        {c.sent && c.sent.body !== '' && <Part title="Sent"><Body text={c.sent.body} /></Part>}
        {c.got && <Part title="Answer"><Body text={c.got.body} /></Part>}
      </div>
    </WindowPanel>
  )
}
const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section aria-label={title}><h3>{title}</h3>{children}</section>
const Body = ({ text }: { text: string | null }) => (text === null ? <p className="muted">A file, too long, or private.</p> : <pre className="ins-body" tabIndex={0}>{text}</pre>)
