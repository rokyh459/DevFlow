import React, { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { autoUpdate, flip, offset, size, useFloating } from '@floating-ui/react-dom'
import { createPortal, flushSync } from 'react-dom'
import { AlignLeft, ChevronRight, Eye, EyeOff, File as FileIcon, Lock, LockOpen, Paperclip, X } from 'lucide-react'
import { keepFile, type RequestFile } from '@devflow/core/api/files'
import { pairsFrom, type Pair } from '@devflow/core/api/params'
import { SECRET } from '@devflow/core/api/request'
import { MADE_UP, type Variable } from '@devflow/core/api/variables'
import { fileSize } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Fold, IconButton, Input, Portal, TextArea } from '@devflow/ui'
import type { InputProps } from '@devflow/ui/fields'
import type { CodeKind, Known } from './CodeBox'

/** The variables that can be used here, for the suggestions of every field below. */
const Vars = createContext<Variable[]>([])
export const VarsProvider = Vars.Provider
export const useKnown = (): Known[] => [...useContext(Vars).map(v => ({ name: v.name, detail: v.secret ? '••••••' : v.value.slice(0, 40) })), ...Object.keys(MADE_UP).map(name => ({ name, detail: 'made up each time' }))]

/** Where the tools of the part that is shown go: the end of the row its tabs are in, so they take no row of their own. */
const Slot = createContext<HTMLElement | null | undefined>(undefined)
export const ToolSlot = Slot.Provider
export function Tools({ children }: { children: ReactNode }) {
  const slot = useContext(Slot)
  return slot === undefined ? <div className="api-tools-row">{children}</div> : slot && createPortal(children, slot)
}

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
  // Drawn at once: moved a frame later, the caret would jump back over what was typed meanwhile.
  const pick = (k: (typeof list)[number]) => {
    flushSync(() => { onValue(k.put); setCaret(null) })
    input.current?.focus(); input.current?.setSelectionRange(k.end, k.end)
  }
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

/** The same for a password or a key: dots, until it is a variable or somebody looks. */
export function SecretInput(p: React.ComponentProps<typeof VarInput>) {
  const [shown, setShown] = useState(false), plain = !p.value || p.value.includes('{{')
  return <VarInput {...p} type={plain || shown ? 'text' : 'password'} trailing={plain ? undefined : <Peek shown={shown} onChange={setShown} />} />
}
const Peek = ({ shown, onChange }: { shown: boolean; onChange: (on: boolean) => void }) => <button type="button" className="control-btn" aria-label={shown ? 'Hide it' : 'Show it'} aria-pressed={shown} onClick={() => onChange(!shown)}>{shown ? <EyeOff size={14} /> : <Eye size={14} />}</button>

export const HEADERS = ['Accept', 'Accept-Encoding', 'Accept-Language', 'Authorization', 'Cache-Control', 'Content-Language', 'Content-Type', 'Cookie', 'ETag', 'Host', 'Idempotency-Key', 'If-Match', 'If-Modified-Since', 'If-None-Match', 'Origin', 'Prefer', 'Range', 'Referer', 'User-Agent', 'X-Api-Key', 'X-CSRF-Token', 'X-Forwarded-For', 'X-Request-Id', 'X-Requested-With']
const TYPES = ['application/json', 'application/x-www-form-urlencoded', 'application/xml', 'application/octet-stream', 'application/pdf', 'text/plain', 'text/html', 'text/csv', 'image/png', 'image/jpeg']
/** What a header usually says. */
const HEADER_VALUES: Record<string, readonly string[]> = { accept: ['*/*', 'application/problem+json', 'text/event-stream', ...TYPES], 'content-type': ['multipart/form-data', ...TYPES], 'accept-encoding': ['gzip', 'br', 'identity'], 'accept-language': ['en', 'en-US,en;q=0.9'], 'cache-control': ['no-cache', 'no-store', 'max-age=0'], authorization: ['Bearer ', 'Basic '], prefer: ['return=representation', 'return=minimal'], range: ['bytes=0-1023'], 'x-requested-with': ['XMLHttpRequest'] }
export const headerValues = (name: string) => HEADER_VALUES[name.trim().toLowerCase()]

const take = (f: File | undefined, onPick: (f: RequestFile) => void) => { if (f) void keepFile(f).then(onPick, (x: Error) => useUi.getState().toast({ text: x.message })) }
export function FilePick({ file, onChange, label, wide }: { file: RequestFile | null | undefined; onChange: (f: RequestFile | undefined) => void; label: string; /** A place of its own, where a file can be dropped. */ wide?: boolean }) {
  const input = useRef<HTMLInputElement>(null), [over, setOver] = useState(false)
  return <span className="api-pick" data-wide={wide || undefined} data-over={over || undefined} {...(wide ? { onDragOver: (e: React.DragEvent) => { e.preventDefault(); setOver(true) }, onDragLeave: () => setOver(false), onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0], onChange) } } : {})}>
    {file ? <><FileIcon size={14} aria-hidden="true" /><span className="api-pick-name">{file.name}</span><span className="faint">{fileSize(file.size)}</span><Button size="s" variant="ghost" onClick={() => input.current?.click()}>Change</Button><IconButton small label={`Take out ${file.name}`} onClick={() => onChange(undefined)}><X size={14} /></IconButton></>
      : <><Button size="s" icon={<Paperclip size={14} />} onClick={() => input.current?.click()}>Choose a file</Button>{wide && <span className="muted">or drop it here, up to 30 MB</span>}</>}
    <input ref={input} type="file" hidden aria-label={label} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; take(f, onChange) }} />
  </span>
}

const line = (p: Pair) => `${p.on ? '' : '//'}${p.name}: ${p.value}`
const read = (text: string, was: Pair[]): Pair[] => text.split('\n').filter(l => l.trim()).map(l => {
  const on = !/^\s*\/\//.test(l), t = l.replace(/^\s*\/\//, ''), at = t.indexOf(':'), name = (at < 0 ? t : t.slice(0, at)).trim(), value = at < 0 ? '' : t.slice(at + 1).trim(), old = was.find(p => p.name === name && (p.note || p.file))
  return { ...old, name, value, on }
})
/** Several lines, or a name with its value, pasted where a name goes. */
const pasted = (e: React.ClipboardEvent<HTMLInputElement>) => { if (e.currentTarget.value) return null; const list = pairsFrom(e.clipboardData.getData('text')); if (list) e.preventDefault(); return list }

const BLANK: Pair = { name: '', value: '', on: true }, isBlank = (p?: Pair) => !!p && !p.name && !p.value && !p.file && !p.note
/** Names and values with a tick each, as a table or as lines of text. `fixed`: the names come from elsewhere, and this says from where. `files`: a value can be a file. */
export function Pairs({ noun, list, onChange, words, values, fixed, files, children }: { noun: string; list: Pair[]; onChange: (list: Pair[]) => void; words?: readonly string[]; values?: (name: string) => readonly string[] | undefined; fixed?: string; files?: boolean; /** Rows under them. */ children?: ReactNode }) {
  const [text, setText] = useState<string | null>(null), [over, setOver] = useState(false)
  // An empty one waits at the end, so there is nothing to press before typing.
  const rows = fixed || isBlank(list.at(-1)) ? list : [...list, BLANK], real = list.filter(p => !isBlank(p)), on = real.filter(p => p.on).length
  const at = (i: number, p: Partial<Pair>) => onChange(rows.map((x, n) => (n === i ? { ...x, ...p } : x)).slice(0, Math.max(list.length, i + 1)))
  if (text !== null) return <>
    <Tools><Button size="s" variant="ghost" onClick={() => setText(null)}>Edit as a table</Button></Tools>
    <TextArea className="code-edit" autoFocus autosize rows={4} spellCheck={false} aria-label={`Every ${noun}, one a line`} value={text} placeholder={`name: value\n//off: a line that starts with // isn’t sent`} onChange={e => { setText(e.target.value); onChange(read(e.target.value, list)) }} />
  </>
  const drop = files ? {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }, onDragLeave: () => setOver(false),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); void Promise.all([...e.dataTransfer.files].map(keepFile)).then(all => onChange([...real, ...all.map(file => ({ name: 'file', value: '', on: true, file }))]), (x: Error) => useUi.getState().toast({ text: x.message })) },
  } : {}
  return <>
    <div className="api-pairs" data-over={over || undefined} {...drop}>
      <div className="api-pair api-pair-head" data-fixed={!!fixed || undefined}>
        {!fixed && <Checkbox checked={!!real.length && on === real.length} indeterminate={on > 0 && on < real.length} disabled={!real.length} aria-label={`Every ${noun} on or off`} onChange={() => onChange(real.map(p => ({ ...p, on: on !== real.length })))} />}
        <span>{fixed ?? 'Name'}</span><span>Value</span>{!fixed && <span className="api-note-head">Note</span>}
        {!fixed && !files && <IconButton small label="Edit as text" onClick={() => setText(real.map(line).join('\n'))}><AlignLeft size={14} /></IconButton>}
      </div>
      {rows.map((p, i) => { const name = p.name || `${noun} ${i + 1}`; return <div key={fixed ? p.name : i} className="api-pair" data-blank={(!fixed && isBlank(p)) || undefined} data-off={!p.on || undefined} data-fixed={!!fixed || undefined}>
        {!fixed && <Checkbox checked={p.on && !isBlank(p)} disabled={isBlank(p)} aria-label={`Send ${name}`} onChange={on => at(i, { on })} />}
        {fixed ? <code>{p.name}</code> : <VarInput value={p.name} words={words} aria-label={`Name of ${noun} ${i + 1}`} placeholder={isBlank(p) ? 'Add one, or paste several' : 'Name'} onValue={v => at(i, { name: v })} onPaste={e => { const more = pasted(e); if (more) onChange([...rows.slice(0, i), ...more.map((x, n) => (n ? x : { ...rows[i], ...x, value: x.value || rows[i].value })), ...rows.slice(i + 1)].filter(x => !isBlank(x))) }} />}
        {p.file ? <FilePick file={p.file} label={`File of ${name}`} onChange={file => at(i, { file })} /> : <VarInput value={p.value} words={values?.(p.name)} aria-label={`Value of ${fixed ? p.name : `${noun} ${i + 1}`}`} placeholder={isBlank(p) ? '' : 'Value'} onValue={v => at(i, { value: v })}
          trailing={files && !p.value ? <FileButton label={`Choose a file for ${name}`} onPick={file => at(i, { file })} /> : undefined} />}
        {!fixed && <Input className="api-note" value={p.note ?? ''} aria-label={`Note on ${noun} ${i + 1}`} autoComplete="off" onChange={e => at(i, { note: e.target.value || undefined })} />}
        {!fixed && <IconButton small label={`Remove ${name}`} onClick={() => onChange(list.filter((_, n) => n !== i))}><X size={14} /></IconButton>}
      </div> })}
      {children}
    </div>
  </>
}
function FileButton({ label, onPick }: { label: string; onPick: (f: RequestFile) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return <><button type="button" className="control-btn" aria-label={label} onClick={() => input.current?.click()}><Paperclip size={14} /></button>
    <input ref={input} type="file" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; take(f, onPick) }} /></>
}

/** What goes out besides what is typed, folded away under the headers. */
export function AddedHeaders({ list }: { list: { name: string; value: string; from: string }[] }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className="api-added" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronRight size={14} className="api-chevron" />{list.length} more {list.length === 1 ? 'is' : 'are'} added when it is sent</button>
    <Fold open={open}>{list.map(h => <div key={h.name} className="api-pair api-pair-still"><span /><span className="mono">{h.name}</span><span className="mono">{h.value}</span><span className="faint">{h.from}</span></div>)}</Fold>
  </>
}

/** Variables by name. `secrets`: a value can be kept out of sight and out of exports. */
export function VarRows({ list, onChange, secrets, focus, find = '', bad }: { focus?: string; list: Variable[]; onChange: (l: Variable[]) => void; secrets?: boolean; find?: string; /** One with a name that can't be. */ bad?: Variable }) {
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set()), end = list.at(-1), rows = end && !end.name && !end.value ? list : [...list, { name: '', value: '' }], words = find.trim().toLowerCase()
  const edit = (i: number, p: Partial<Variable>) => onChange(rows.map((x, n) => (n === i ? { ...x, ...p } : x)).slice(0, Math.max(list.length, i + 1)))
  const paste = (e: React.ClipboardEvent<HTMLInputElement>, i: number) => {
    const more = pasted(e)
    if (more) onChange([...rows.slice(0, i), ...more.map(x => ({ name: x.name, value: x.value, ...(secrets && SECRET.test(x.name) ? { secret: true } : {}) })), ...rows.slice(i + 1)].filter(x => x.name || x.value))
  }
  const peek = (i: number) => setShown(s => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n })
  return <div className="api-pairs">
    <div className="api-pair api-pair-head api-variable" data-plain={!secrets || undefined}><span>Name</span><span>Value</span></div>
    {rows.map((x, i) => {
      const blank = !x.name && !x.value, name = x.name || `variable ${i + 1}`
      if (words && !blank && !`${x.name} ${x.secret ? '' : x.value}`.toLowerCase().includes(words)) return null
      return <div key={i} className="api-pair api-variable" data-blank={blank || undefined} data-plain={!secrets || undefined}>
        <Input className="mono" value={x.name} invalid={!!bad && x === bad} aria-label={`Name of variable ${i + 1}`} placeholder={blank ? 'Add one, or paste a .env' : 'Name'} spellCheck={false} autoComplete="off" onPaste={e => paste(e, i)} onChange={e => edit(i, { name: e.target.value })} />
        <Input className="mono" type={x.secret && !shown.has(i) ? 'password' : 'text'} value={x.value} aria-label={`Value of ${name}`} placeholder={blank ? '' : 'Value'} autoFocus={!!focus && x.name === focus} spellCheck={false} autoComplete="off" onChange={e => edit(i, { value: e.target.value })}
          trailing={x.secret && x.value ? <Peek shown={shown.has(i)} onChange={() => peek(i)} /> : undefined} />
        {secrets && <IconButton small label={x.secret ? `Stop hiding ${name}` : `Hide ${name}`} data-on={x.secret || undefined} onClick={() => edit(i, { secret: !x.secret })}>{x.secret ? <Lock size={14} /> : <LockOpen size={14} />}</IconButton>}
        <IconButton small label={`Remove ${name}`} onClick={() => { setShown(new Set()); onChange(list.filter((_, n) => n !== i)) }}><X size={14} /></IconButton>
      </div>
    })}
  </div>
}

/** Nothing is chosen yet: the kinds to choose from, a press each. The list beside the tabs has them too. */
export const Starts = <T extends string>({ label, options, onPick }: { label: string; options: { value: T; label: string }[]; onPick: (v: T) => void }) =>
  <div className="api-starts" role="group" aria-label={label}>{options.map(o => <Button key={o.value} size="s" onClick={() => onPick(o.value)}>{o.label}</Button>)}</div>
