import React, { createContext, useCallback, useContext, useRef, useState } from 'react'
import { autoUpdate, flip, offset, size, useFloating } from '@floating-ui/react-dom'
import { File as FileIcon, Paperclip, X } from 'lucide-react'
import { keepFile, type RequestFile } from '../../core/api/files'
import type { Pair } from '../../core/api/params'
import { MADE_UP, type Variable } from '../../core/api/variables'
import { fileSize } from '../../app/format'
import { useUi } from '../../app/state'
import { Button, Checkbox, IconButton, Input, Portal, TextArea } from '../../ui'
import type { InputProps } from '../../ui/fields'
import type { CodeKind, Known } from './CodeBox'

/** The variables that can be used here, for the suggestions of every field below. */
const Vars = createContext<Variable[]>([])
export const VarsProvider = Vars.Provider
export const useKnown = (): Known[] => [...useContext(Vars).map(v => ({ name: v.name, detail: v.secret ? '••••••' : v.value.slice(0, 40) })), ...Object.keys(MADE_UP).map(name => ({ name, detail: 'made up each time' }))]

const Editor = React.lazy(() => import('./CodeBox'))
export function CodeField(p: { value: string; onChange: (v: string) => void; kind: CodeKind; label: string; hint?: string }) {
  const known = useKnown()
  return <React.Suspense fallback={<div className="api-editor" aria-busy="true" />}><Editor {...p} known={known} /></React.Suspense>
}

/** A field that suggests: variables after `{{`, and `words` for the whole of it (the names of headers). */
export function VarInput({ value, onValue, words, ...rest }: Omit<InputProps, 'value' | 'onChange'> & { value: string; onValue: (v: string) => void; words?: readonly string[] }) {
  const known = useKnown(), input = useRef<HTMLInputElement>(null), [caret, setCaret] = useState<number | null>(null), [at, setAt] = useState(0)
  const start = caret === null ? null : /\{\{\s*(\$?[\w.-]*)$/.exec(value.slice(0, caret)), typed = value.trim().toLowerCase()
  const list: (Known & { put: string; end: number })[] = start
    ? known.filter(k => k.name.toLowerCase().includes(start[1].toLowerCase())).slice(0, 50).map(k => { const put = `${value.slice(0, start.index)}{{${k.name}}}`; return { ...k, put: put + value.slice(caret!).replace(/^\s*\}\}/, ''), end: put.length } })
    : caret !== null && typed && words ? words.filter(w => w.toLowerCase().includes(typed) && w.toLowerCase() !== typed).slice(0, 8).map(w => ({ name: w, put: w, end: w.length })) : []
  const open = list.length > 0, on = Math.min(at, list.length - 1), id = React.useId()
  const { refs, floatingStyles } = useFloating({ open, placement: 'bottom-start', strategy: 'fixed', transform: false, whileElementsMounted: autoUpdate, middleware: [offset(4), flip({ padding: 8 }), size({ padding: 8, apply: ({ availableHeight, rects, elements }) => { Object.assign(elements.floating.style, { maxHeight: `${Math.min(256, availableHeight)}px`, minWidth: `${Math.min(rects.reference.width, 320)}px` }) } })] })
  // The list goes under the whole box, not under the text in it.
  const place = useCallback((el: HTMLInputElement | null) => { input.current = el; refs.setReference(el?.closest('.control') ?? null) }, [refs])
  const pick = (k: (typeof list)[number]) => { onValue(k.put); setCaret(null); requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(k.end, k.end) }) }
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (open && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((on + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length); return }
      if ((e.key === 'Enter' && (start || at > 0)) || (e.key === 'Tab' && start)) { e.preventDefault(); pick(list[on]); return }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setCaret(null); return }
    }
    rest.onKeyDown?.(e)
  }
  return <>
      <Input {...rest} ref={place} value={value} className="mono" spellCheck={false} autoComplete="off" role="combobox" aria-expanded={open} aria-controls={open ? id : undefined} aria-activedescendant={open ? `${id}-${on}` : undefined} aria-autocomplete="list"
        onChange={e => { onValue(e.target.value); setCaret(e.target.selectionStart); setAt(0) }} onKeyDown={key} onBlur={e => { setCaret(null); rest.onBlur?.(e) }} />
    {open && <Portal><ul ref={refs.setFloating} id={id} role="listbox" aria-label="Suggestions" className="api-suggest" style={floatingStyles}>{list.map((k, i) => (
      <li key={k.name} id={`${id}-${i}`} role="option" aria-selected={i === on} ref={i === on ? el => el?.scrollIntoView({ block: 'nearest' }) : undefined} onPointerDown={e => { e.preventDefault(); pick(k) }}><span className="mono">{k.name}</span>{k.detail && <span className="faint">{k.detail}</span>}</li>
    ))}</ul></Portal>}
  </>
}

export const HEADERS = ['Accept', 'Accept-Encoding', 'Accept-Language', 'Authorization', 'Cache-Control', 'Content-Language', 'Content-Type', 'Cookie', 'ETag', 'Host', 'Idempotency-Key', 'If-Match', 'If-Modified-Since', 'If-None-Match', 'Origin', 'Prefer', 'Range', 'Referer', 'User-Agent', 'X-Api-Key', 'X-CSRF-Token', 'X-Forwarded-For', 'X-Request-Id', 'X-Requested-With']

export function FilePick({ file, onChange, label }: { file: RequestFile | null | undefined; onChange: (f: RequestFile | undefined) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null)
  return <span className="api-pick">
    {file ? <><FileIcon size={14} aria-hidden="true" /><span className="api-pick-name">{file.name}</span><span className="faint">{fileSize(file.size)}</span><Button size="s" variant="ghost" onClick={() => input.current?.click()}>Change</Button></>
      : <Button size="s" icon={<Paperclip size={14} />} onClick={() => input.current?.click()}>Choose a file</Button>}
    <input ref={input} type="file" hidden aria-label={label} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void keepFile(f).then(onChange, (x: Error) => useUi.getState().toast({ text: x.message })) }} />
  </span>
}

const line = (p: Pair) => `${p.on ? '' : '//'}${p.name}: ${p.value}`
const read = (text: string, was: Pair[]): Pair[] => text.split('\n').filter(l => l.trim()).map(l => {
  const on = !/^\s*\/\//.test(l), t = l.replace(/^\s*\/\//, ''), at = t.indexOf(':'), name = (at < 0 ? t : t.slice(0, at)).trim(), value = at < 0 ? '' : t.slice(at + 1).trim(), old = was.find(p => p.name === name && (p.note || p.file))
  return { ...old, name, value, on }
})

const BLANK: Pair = { name: '', value: '', on: true }, isBlank = (p?: Pair) => !!p && !p.name && !p.value && !p.file && !p.note
/** Names and values with a tick each, as a table or as lines of text. `fixed`: the names come from elsewhere. `files`: a value can be a file. */
export function Pairs({ noun, list, onChange, words, fixed, files }: { noun: string; list: Pair[]; onChange: (list: Pair[]) => void; words?: readonly string[]; fixed?: boolean; files?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  // An empty one waits at the end, so there is nothing to press before typing.
  const rows = fixed || isBlank(list.at(-1)) ? list : [...list, BLANK]
  const at = (i: number, p: Partial<Pair>) => onChange(rows.map((x, n) => (n === i ? { ...x, ...p } : x)).slice(0, Math.max(list.length, i + 1)))
  if (text !== null) return <div className="api-pairs">
    <TextArea className="code-edit" autoFocus rows={Math.max(6, list.length + 1)} spellCheck={false} aria-label={`Every ${noun}, one a line`} value={text} placeholder={`name: value\n//off: a line that starts with // isn’t sent`} onChange={e => { setText(e.target.value); onChange(read(e.target.value, list)) }} />
    <div><Button size="s" onClick={() => setText(null)}>Edit as a table</Button></div>
  </div>
  return (
    <div className="api-pairs">
      {rows.map((p, i) => { const name = p.name || `${noun} ${i + 1}`; return <div key={fixed ? p.name : i} className="api-pair" data-blank={(!fixed && isBlank(p)) || undefined} data-off={!p.on || undefined} data-fixed={fixed || undefined}>
        {!fixed && <Checkbox checked={p.on && !isBlank(p)} disabled={isBlank(p)} aria-label={`Send ${name}`} onChange={on => at(i, { on })} />}
        {fixed ? <code>{p.name}</code> : <VarInput value={p.name} words={words} aria-label={`Name of ${noun} ${i + 1}`} placeholder="Name" onValue={v => at(i, { name: v })} />}
        {p.file ? <FilePick file={p.file} label={`File of ${name}`} onChange={file => at(i, { file })} /> : <VarInput value={p.value} aria-label={`Value of ${fixed ? p.name : `${noun} ${i + 1}`}`} placeholder="Value" onValue={v => at(i, { value: v })}
          trailing={files && !p.value ? <FileButton label={`Choose a file for ${name}`} onPick={file => at(i, { file })} /> : undefined} />}
        {!fixed && <Input className="api-note" ghost value={p.note ?? ''} aria-label={`Note on ${noun} ${i + 1}`} placeholder="Note" autoComplete="off" onChange={e => at(i, { note: e.target.value || undefined })} />}
        {!fixed && <IconButton small label={`Remove ${name}`} onClick={() => onChange(list.filter((_, n) => n !== i))}><X size={14} /></IconButton>}
      </div> })}
      {!fixed && !files && <div className="api-pairs-end"><Button size="s" variant="ghost" onClick={() => setText(list.map(line).join('\n'))}>Edit as text</Button></div>}
    </div>
  )
}
function FileButton({ label, onPick }: { label: string; onPick: (f: RequestFile) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return <><button type="button" className="control-btn" aria-label={label} onClick={() => input.current?.click()}><Paperclip size={14} /></button>
    <input ref={input} type="file" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void keepFile(f).then(onPick, (x: Error) => useUi.getState().toast({ text: x.message })) }} /></>
}
