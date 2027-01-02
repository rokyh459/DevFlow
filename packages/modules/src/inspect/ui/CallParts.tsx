import React, { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Download, WrapText } from 'lucide-react'
import type { Got, Sent } from '@devflow/core/inspect/hide'
import { CodeText, FindBox, languageFor, useColours, useMarks } from '@devflow/kit/code/CodeText'
import { download } from '@devflow/kit/data/format'
import { copyText } from '@devflow/kit/notes/HandoffBrief'
import { IconButton } from '@devflow/ui'

const HIDDEN = 'A file, too long, or private.'

/** What came back. Its tools go in `slot`, beside the numbers. */
export function AnswerPart({ got, url, slot }: { got: Got; url: string; slot: HTMLElement | null }) {
  const pre = useRef<HTMLPreElement>(null), [find, setFind] = useState(''), [wrap, setWrap] = useState(true)
  const text = got.body ?? '', html = useColours(text, languageFor(got.type, text)), marks = useMarks(pre, find.trim(), html?.length)
  const save = () => {
    const name = new URL(url).pathname.split('/').pop() || 'answer'
    download(name.includes('.') ? name : `${name}${/json/.test(got.type) ? '.json' : /html/.test(got.type) ? '.html' : '.txt'}`, text, 'application/octet-stream')
  }
  if (!text) return <section aria-label="Answer"><p className="muted">{got.body === null ? HIDDEN : 'It has no body.'}</p></section>
  return (
    <section aria-label="Answer" className="ins-answer">
      {slot && createPortal(<>
        <FindBox value={find} onChange={setFind} marks={marks} label="Find in the answer" />
        <IconButton small label="Wrap long lines" aria-pressed={wrap} onClick={() => setWrap(!wrap)}><WrapText size={14} /></IconButton>
        <IconButton small label="Copy the answer" onClick={() => void copyText(text, 'Answer copied')}><Copy size={14} /></IconButton>
        <IconButton small label="Download the answer" onClick={save}><Download size={14} /></IconButton>
      </>, slot)}
      <pre ref={pre} className="code-text mono" data-wrap={wrap} tabIndex={0} aria-label="Answer body">
        {html ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>}
      </pre>
    </section>
  )
}

/** What went out: what the address asks for, the headers and the body. */
export function SentPart({ sent, url }: { sent: Sent; url: string }) {
  const asked = [...new URL(url).searchParams], body = sent.body
  return (
    <section aria-label="Sent" className="ins-sent">
      {asked.length > 0 && <Pairs title="Params" list={asked} />}
      {sent.headers.length > 0 && <Pairs title="Headers" list={sent.headers} />}
      {body !== '' && <Block title="Body" text={body}>{body === null ? <p className="muted">{HIDDEN}</p> : <CodeText text={body} language={languageFor('', body)} label="Sent body" />}</Block>}
      {!asked.length && !sent.headers.length && body === '' && <p className="muted">Nothing but the address.</p>}
    </section>
  )
}

const Pairs = ({ title, list }: { title: string; list: [string, string][] }) => (
  <Block title={title} text={list.map(([k, v]) => `${k}: ${v}`).join('\n')}>
    <dl className="ins-heads">{list.map(([k, v], i) => <React.Fragment key={i}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
  </Block>
)
const Block = ({ title, text, children }: { title: string; text: string | null; children: ReactNode }) => (
  <div>
    <div className="ins-block-top">
      <h3>{title}</h3>
      {text !== null && <IconButton small label={`Copy the ${title.toLowerCase()}`} onClick={() => void copyText(text, `${title} copied`)}><Copy size={14} /></IconButton>}
    </div>
    {children}
  </div>
)
