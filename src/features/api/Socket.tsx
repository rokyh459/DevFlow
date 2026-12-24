import React, { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Eraser, Send } from 'lucide-react'
import { Button, EmptyState, IconButton, Pill, SearchField } from '../../ui'
import { CodeField } from './fields'

interface Line { id: number; way: 'in' | 'out' | 'note'; at: string; text: string }
const KEEP = 1000

/** A WebSocket: stays open while its tab is on the page. The browser opens it, so it takes no headers of its own. */
export function useSocket(url: string) {
  const socket = useRef<WebSocket | null>(null), [state, setState] = useState<'closed' | 'opening' | 'open'>('closed'), [lines, setLines] = useState<Line[]>([]), n = useRef(0)
  const add = (way: Line['way'], text: string) => setLines(l => [...l.slice(1 - KEEP), { id: ++n.current, way, text, at: new Date().toLocaleTimeString() }])
  useEffect(() => () => { const s = socket.current; socket.current = null; s?.close() }, [])
  const open = () => {
    let s: WebSocket
    try { s = new WebSocket(url) } catch (e) { return add('note', (e as Error).message) }
    socket.current = s; s.binaryType = 'arraybuffer'; setState('opening')
    const mine = (f: () => void) => () => { if (socket.current === s) f() }
    let was = false
    s.onopen = mine(() => { was = true; setState('open'); add('note', `Connected to ${url}`) })
    s.onmessage = e => { if (socket.current === s) add('in', typeof e.data === 'string' ? e.data : `${(e.data as ArrayBuffer).byteLength} bytes`) }
    s.onclose = e => { if (socket.current !== s) return; socket.current = null; setState('closed'); add('note', was ? `Closed${e.code === 1000 || e.code === 1005 ? '' : ` with code ${e.code}`}${e.reason ? `: ${e.reason}` : ''}` : `Nothing answers at ${url}, or it isn’t a WebSocket.`) }
  }
  return { state, lines, open, close: () => socket.current?.close(1000), send: (text: string) => { socket.current?.send(text); add('out', text) }, clear: () => setLines([]) }
}

export function SocketPanel({ socket: s, message, onMessage, fill }: { socket: ReturnType<typeof useSocket>; message: string; onMessage: (v: string) => void; fill: (t: string) => string }) {
  const [find, setFind] = useState(''), end = useRef<HTMLUListElement>(null), shown = s.lines.filter(l => !find.trim() || l.text.toLowerCase().includes(find.trim().toLowerCase()))
  useEffect(() => { end.current?.scrollTo({ top: end.current.scrollHeight }) }, [s.lines.length])
  return <>
    <CodeField kind="json" label="Message" value={message} hint="A message to send" onChange={onMessage} />
    <div><Button size="s" icon={<Send size={14} />} disabled={s.state !== 'open' || !message} onClick={() => s.send(fill(message))}>Send the message</Button></div>
    <section className="api-answer" aria-label="Messages">
      <div className="api-facts"><Pill tone={s.state === 'open' ? 'green' : s.state === 'opening' ? 'amber' : undefined}>{s.state === 'open' ? 'Connected' : s.state === 'opening' ? 'Connecting' : 'Not connected'}</Pill>
        {s.lines.length > 0 && <span className="api-numbers"><SearchField size="s" value={find} onChange={setFind} placeholder="Find" aria-label="Find a message" /><IconButton small label="Clear the messages" onClick={s.clear}><Eraser size={14} /></IconButton></span>}</div>
      {s.lines.length ? <ul ref={end} className="api-lines" tabIndex={0} aria-label="Messages">{shown.map(l => <li key={l.id} data-way={l.way}>{l.way === 'in' ? <ArrowDown size={14} aria-label="Received" /> : l.way === 'out' ? <ArrowUp size={14} aria-label="Sent" /> : <span />}<pre className="mono">{l.text}</pre><time className="faint">{l.at}</time></li>)}</ul>
        : <EmptyState compact art="link" title="No messages yet">Connect, and what is said both ways is listed here.</EmptyState>}
    </section>
  </>
}
