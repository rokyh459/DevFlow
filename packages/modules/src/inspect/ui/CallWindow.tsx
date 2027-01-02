import { useState } from 'react'
import { ArrowRightLeft, Code, Copy, ExternalLink, MoreHorizontal, SquareTerminal, Webhook } from 'lucide-react'
import { toCurl } from '@devflow/core/api/request'
import { failed, groupCalls, time, type Call } from '@devflow/core/inspect/calls'
import { draftOfCall } from '@devflow/core/inspect/draft'
import { callsText } from '@devflow/core/inspect/report'
import { isOn } from '@devflow/core/modules/flags'
import { fileSize } from '@devflow/kit/data/format'
import { copyText } from '@devflow/kit/notes/HandoffBrief'
import { Button, IconButton, Menu, openWindow, Pill, Segmented, useWindow, WindowPanel } from '@devflow/ui'
import { openRequest, showAsCode } from '../../api'
import { AnswerPart, SentPart } from './CallParts'
import { keep, kindsNow, type Kind } from './keep'
import { copyCalls } from './save'
import { useWatch } from './watch'

/** One request: its answer may still come, so it is read from the list, and kept once the list is cleared. */
export const showCall = (call: Call) => openWindow(() => <CallWindow call={call} />, { icon: <ArrowRightLeft size={16} />, big: true })

type View = 'answer' | 'sent'
const VIEWS: { value: View; label: string }[] = [{ value: 'answer', label: 'Answer' }, { value: 'sent', label: 'Sent' }]

function CallWindow({ call }: { call: Call }) {
  const { close } = useWindow(), c = useWatch(s => s.calls.find(x => x.id === call.id)) ?? call
  const [view, setView] = useState<View>('answer'), [slot, setSlot] = useState<HTMLElement | null>(null)
  const [group] = groupCalls([c], 'endpoint', 'count')
  const page = useWatch.getState().url
  const make = (kind: Kind) => { close(); void keep(kind, { title: `Look at ${group.label}`, text: callsText([group], page), url: page }) }
  const pick = (v: string) => {
    if (v === 'curl') void copyText(toCurl(draftOfCall(c)), 'Copied as cURL')
    else if (v === 'code') void showAsCode(draftOfCall(c))
    else window.open(c.url, '_blank', 'noopener')
  }
  return (
    <WindowPanel label={group.label} width={680} bare footer={<>
      <Menu label="More for this request" placement="top-start" onPick={pick} items={[
        { value: 'curl', label: 'Copy as cURL', icon: <SquareTerminal size={14} /> },
        { value: 'code', label: 'Show as code…', icon: <Code size={14} /> },
        // Without what was hidden in the address it would ask for something else.
        ...(c.method === 'GET' && !c.url.includes('=…') ? [{ value: 'open', label: 'Open in a new tab', icon: <ExternalLink size={14} /> }] : [])]}
        trigger={p => <IconButton label="More for this request" {...p}><MoreHorizontal size={16} /></IconButton>} />
      <IconButton label="Copy" onClick={() => copyCalls([group], page)}><Copy size={14} /></IconButton>
      {kindsNow().filter(k => k.id !== 'doc').map(k => <Button key={k.id} icon={k.icon} onClick={() => make(k.id)}>{k.label}</Button>)}
      {isOn('api') && <Button variant="primary" icon={<Webhook size={14} />} onClick={() => { close(); void openRequest(draftOfCall(c)) }}>Open in API</Button>}
    </>}>
      <div className="ins-call">
        <div className="ins-url"><code>{c.url}</code><IconButton small label="Copy the address" onClick={() => void copyText(c.url, 'Address copied')}><Copy size={14} /></IconButton></div>
        {c.error && <p className="notice red">{c.error}</p>}
        <div className="ins-call-bar">
          {c.sent && c.got && <Segmented<View> size="s" label="Part of the request" value={view} onChange={setView} options={VIEWS} />}
          <div className="ins-facts">
            <Pill tone={failed(c) ? 'red' : c.status === null ? undefined : 'green'}>{c.error ? 'No answer' : c.status ?? 'Status not known'}</Pill>
            <span>{time(c.ms)}</span>{c.size !== null && <span>{fileSize(c.size)}</span>}
            <span>{new Date(c.at).toLocaleTimeString()}</span>
          </div>
          <div ref={setSlot} className="ins-call-tools" />
        </div>
        {!c.sent && !c.got && <p className="muted">Reload the page to see what is sent and answered.</p>}
        {c.got && (view === 'answer' || !c.sent) ? <AnswerPart got={c.got} url={c.url} slot={slot} /> : c.sent && <SentPart sent={c.sent} url={c.url} />}
      </div>
    </WindowPanel>
  )
}
