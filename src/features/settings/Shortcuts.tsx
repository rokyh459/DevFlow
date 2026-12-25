import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, Keyboard, Plus, RotateCcw, TriangleAlert, X } from 'lucide-react'
import { replaceKeys, sharedWith, swapKeys, takenBy, withKeys, type Overrides } from '../../core/shortcuts/bindings'
import { COMMAND, COMMANDS, type Command } from '../../core/shortcuts/commands'
import { caution, clash, refusal, sayKeys, strokeOf, worksInText } from '../../core/shortcuts/keys'
import { plural } from '../../app/format'
import { FIXED, Keys, mac, recording, saveShortcuts, useBindings } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { Button, cx, EmptyState, IconButton, Kbd, SearchField, Segmented, Tooltip } from '../../ui'
import { KeyboardPicture } from './KeyboardPicture'
import { SetGroup, SetNote, SetSection } from './parts'
import './shortcuts.css'

const say = (keys: string) => sayKeys(keys, mac)
const name = (id: string) => COMMAND.get(id)?.label ?? id
/** Where a page's command works, as the end of a sentence. */
const WHERE: Record<Command['scope'], string> = { app: '', project: 'in a project', folder: 'in a project’s folder', repo: 'in a project’s GitHub', doc: 'in an open doc', api: 'in API requests', run: 'while a routine runs', journal: 'in the journal', insights: 'in Insights', mail: 'in Gmail', calendar: 'in Google Calendar', photos: 'in Photos', notifications: 'in Notifications', task: 'in an open task', routine: 'on the Today page', data: 'in a database, cache or storage', files: 'in Google files' }

/** How long after the first key it is taken as the only one. */
const SECOND = 900

/**
 * Takes the next keys that are pressed. Everything is caught before anyone else hears it, except Tab and what is pressed
 * on the buttons beside it, so a keyboard can still get out.
 */
function useRecorder(on: boolean, most: number, done: (keys: string) => string | null, cancel: () => void) {
  const [strokes, setStrokes] = useState<string[]>([]), [no, setNo] = useState<string | null>(null)
  const now = useRef({ done, cancel })
  now.current = { done, cancel }
  useEffect(() => {
    if (!on) return
    let got: string[] = [], timer: ReturnType<typeof setTimeout> | undefined
    const finish = () => { clearTimeout(timer); const keys = got.join(' '); got = []; const why = now.current.done(keys); setStrokes([]); setNo(why) }
    const press = (e: KeyboardEvent) => {
      if (e.key === 'Tab' || ((e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).closest?.('[data-rec-button]'))) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.repeat || e.isComposing) return
      const stroke = strokeOf(e, mac)
      if (!stroke) return
      if (stroke === 'Escape') return now.current.cancel()
      const why = refusal(stroke)
      if (why) { clearTimeout(timer); got = []; setStrokes([]); setNo(`${say(stroke)}: ${why}`); return }
      got.push(stroke)
      setNo(null); setStrokes([...got])
      clearTimeout(timer)
      if (got.length >= most) finish()
      else timer = setTimeout(finish, SECOND)
    }
    recording.on = true
    window.addEventListener('keydown', press, true)
    return () => { recording.on = false; clearTimeout(timer); window.removeEventListener('keydown', press, true); setStrokes([]); setNo(null) }
  }, [on, most])
  return { strokes, no }
}

/** The box that listens. `more`: what else can be done with the keys it stands in for. */
function Recorder({ most = 2, done, cancel, more }: { most?: number; done: (keys: string) => string | null; cancel: () => void; more?: React.ReactNode }) {
  const { strokes, no } = useRecorder(true, most, done, cancel), box = useRef<HTMLDivElement>(null)
  const leave = useRef(cancel)
  leave.current = cancel
  useEffect(() => {
    box.current?.focus({ preventScroll: true })
    const away = (e: PointerEvent) => { if (!box.current?.closest('.rec-row')?.contains(e.target as Node)) leave.current() }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [])
  return (
    <div className="rec">
      <div className="rec-line">
        <div ref={box} className="rec-box" tabIndex={-1} role="status" aria-label={strokes.length ? undefined : 'Press the new keys'}>{strokes.length ? <><Keys keys={strokes.join(' ')} />{strokes.length < most && <span className="faint">or one more key</span>}</> : <span>Press the new keys</span>}</div>
        {more}<Button size="s" variant="ghost" data-rec-button onClick={cancel}>Cancel</Button>
      </div>
      {no && <p className="rec-no" role="alert">{no}</p>}
    </div>
  )
}

/** Keys that are taken: what can be done about it. */
interface Taken { id: string; keys: string; others: { id: string; keys: string }[]; replace: Overrides; swap: Overrides | null; said: string }
type Editing = { id: string; was: string | null } | null
type Show = 'all' | 'changed' | 'none'

export function ShortcutsPanel() {
  const { bindings, overrides, lost } = useBindings()
  const [q, setQ] = useState(''), [pressed, setPressed] = useState<string | null>(null), [asking, setAsking] = useState(false)
  const [show, setShow] = useState<Show>('all')
  const [editing, setEditing] = useState<Editing>(null), [taken, setTaken] = useState<Taken | null>(null)
  const start = (id: string, was: string | null) => { setTaken(null); setAsking(false); setEditing({ id, was }) }

  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const fits = (c: Command) => {
    const keys = bindings.get(c.id)!
    if (show === 'changed' && !Object.hasOwn(overrides, c.id)) return false
    if (show === 'none' && keys.length) return false
    if (pressed) return keys.some(k => clash(k, pressed))
    const text = `${c.label} ${c.group} ${c.find ?? ''} ${keys.map(k => `${k} ${say(k)}`).join(' ')}`.toLowerCase()
    return words.every(w => text.includes(w))
  }
  const shown = COMMANDS.filter(c => fits(c) || c.id === editing?.id || c.id === taken?.id)
  const groups = [...new Set(shown.map(c => c.group))]
  const changed = COMMANDS.filter(c => Object.hasOwn(overrides, c.id)).length, none = COMMANDS.filter(c => !bindings.get(c.id)!.length).length

  /** New keys for a command: saved when they are free, else the row asks. Returns why they can't be, if they can't. */
  const give = (id: string, was: string | null, keys: string): string | null => {
    const own = bindings.get(id)!
    if (own.includes(keys)) { setEditing(null); return null }
    const others = takenBy(bindings, id, keys), change = { id, was, keys }, next = replaceKeys(overrides, bindings, change)
    const said = `“${name(id)}” is now ${say(keys)}`
    setEditing(null)
    if (others.length) setTaken({ id, keys, others, replace: next, swap: swapKeys(overrides, bindings, change), said })
    else void saveShortcuts(next, said)
    return null
  }
  const drop = (id: string, keys: string) => { setEditing(null); void saveShortcuts(withKeys(overrides, { [id]: bindings.get(id)!.filter(k => k !== keys) }), `“${name(id)}” is no longer ${say(keys)}`) }
  /** Back to the keys it came with; asks when someone else has them now. */
  const reset = (c: Command) => {
    const { [c.id]: _, ...rest } = overrides, said = `“${c.label}” has its own keys again`
    const others = c.keys.flatMap(k => takenBy(bindings, c.id, k))
    if (!others.length) return void saveShortcuts(rest, said)
    const free: Overrides = {}
    for (const o of others) free[o.id] = (free[o.id] ?? bindings.get(o.id)!).filter(k => k !== o.keys)
    setEditing(null)
    setTaken({ id: c.id, keys: c.keys.join(', '), others, replace: withKeys(rest, free), swap: null, said })
  }
  const settle = (next: Overrides) => { const { said } = taken!; setTaken(null); void saveShortcuts(next, said) }

  return (
    <SetSection id="shortcuts" title="Shortcuts" description="Click a shortcut and press the keys you want instead. They are the same in every workspace, and go with your backup.">
      {lost.length > 0 && <div className="notice amber"><TriangleAlert size={15} /><div><strong>{lost.length === 1 ? 'A shortcut gave way to one you chose.' : `${lost.length} shortcuts gave way to ones you chose.`}</strong>
        <ul className="sc-lost">{lost.map(l => <li key={`${l.id} ${l.keys}`}>“{name(l.id)}” had {say(l.keys)}, which is “{name(l.to)}” now. <button type="button" className="link-btn" onClick={() => { setShow('all'); setPressed(null); setQ(name(l.id)); start(l.id, null) }}>Choose other keys</button></li>)}</ul>
        <div className="notice-actions"><Button size="s" onClick={() => void saveShortcuts(withKeys(overrides, Object.fromEntries(lost.map(l => [l.id, bindings.get(l.id)!]))), 'Left as they are')}>Leave them so</Button></div></div></div>}
      <KeyboardPicture bindings={bindings} pick={keys => { setPressed(keys); setQ(''); setShow('all'); setEditing(null); setTaken(null) }} picked={pressed} />
      <div className="sc-bar">
        {asking ? <div className="rec-row sc-ask"><Recorder done={keys => { setPressed(keys); setQ(''); setAsking(false); return null }} cancel={() => setAsking(false)} /></div>
          : pressed ? <div className="sc-pressed"><Keys keys={pressed} /><span>{shown.length ? plural(shown.length, 'shortcut') : 'Free'}</span><IconButton small label="Show all" onClick={() => setPressed(null)}><X size={14} /></IconButton></div>
            : <SearchField size="s" aria-label="Search shortcuts" placeholder="Search by name or keys" value={q} onChange={setQ} />}
        {!asking && !pressed && <Tooltip content="Press keys to see what they do"><Button size="s" icon={<Keyboard size={14} />} onClick={() => { setEditing(null); setAsking(true) }}>Press keys</Button></Tooltip>}
        <span className="page-spacer" />
        <Segmented<Show> size="s" label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'changed', label: changed ? `Changed ${changed}` : 'Changed' }, { value: 'none', label: none ? `Not set ${none}` : 'Not set' }]} />
      </div>
      {!shown.length && <EmptyState art="search" compact title={pressed ? `${say(pressed)} is free` : show === 'changed' && !q ? 'Nothing changed yet' : show === 'none' && !q ? 'Everything has a shortcut' : 'No shortcut like that'}>
        {pressed ? 'No command uses these keys.' : show === 'changed' && !q ? 'Every shortcut is the one DevFlow came with.' : undefined}</EmptyState>}
      {groups.map(g => (
        <SetGroup key={g} title={g} label={g}>
          {shown.filter(c => c.group === g).map(c => (
            <Row key={c.id} command={c} keys={bindings.get(c.id)!} changed={Object.hasOwn(overrides, c.id)} editing={editing?.id === c.id ? editing : null} taken={taken?.id === c.id ? taken : null}
              start={was => start(c.id, was)} cancel={() => { setEditing(null); setTaken(null) }} give={(was, keys) => give(c.id, was, keys)} drop={keys => drop(c.id, keys)} reset={() => reset(c)} settle={settle} />
          ))}
        </SetGroup>
      ))}
      {show === 'all' && !pressed && !q && <>
        <Everywhere />
        {FIXED.map(f => <SetGroup key={f.title} title={f.title} label={f.title}>{f.keys.map(([keys, what]) => <div className="sc-row" key={what}><div className="sc-name">{what}</div><div className="sc-keys"><span className="keys">{keys.map(k => <Kbd key={k}>{k}</Kbd>)}</span></div></div>)}</SetGroup>)}
        <SetNote>The last three lists can’t be changed: those keys belong to the lists, menus and text they work in.</SetNote>
      </>}
      {changed > 0 && <div><Button icon={<RotateCcw size={14} />} onClick={() => { setEditing(null); setTaken(null); void saveShortcuts({}, 'All shortcuts are the ones DevFlow came with') }}>Reset all shortcuts</Button></div>}
    </SetSection>
  )
}

function Row({ command: c, keys, changed, editing, taken, start, cancel, give, drop, reset, settle }: {
  command: Command; keys: string[]; changed: boolean; editing: Editing; taken: Taken | null
  start: (was: string | null) => void; cancel: () => void; give: (was: string | null, keys: string) => string | null; drop: (keys: string) => void; reset: () => void; settle: (next: Overrides) => void
}) {
  const bindings = useBindings(s => s.bindings), row = useRef<HTMLDivElement>(null), question = useRef<HTMLDivElement>(null)
  // Back to where it began, for whoever does this with the keyboard.
  const was = useRef(false), open = !!editing || !!taken
  useEffect(() => { if (was.current && !open && (document.activeElement === document.body || !document.activeElement)) row.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }); was.current = open }, [open])
  useEffect(() => { if (taken) question.current?.querySelector<HTMLElement>('button')?.focus() }, [taken])
  const notes = keys.flatMap(k => {
    const shared = sharedWith(bindings, c.id, k), warn = changed && caution(k)
    return [...(shared.length ? [c.scope === 'app' ? `${say(k)} does something else ${shared.map(s => `${WHERE[s.scope]} (“${s.label}”)`).join(' and ')}.` : `${say(k)} does this ${WHERE[c.scope]}, and “${shared[0].label}” elsewhere.`] : []), ...(warn ? [`${say(k)}: ${warn}`] : [])]
  })
  return (
    <div ref={row} className={cx('sc-row', 'rec-row')} data-command={c.id} data-open={open || undefined}>
      <div className="sc-name">{c.label}{notes.map(n => <p key={n}>{n}</p>)}</div>
      {!editing && <div className="sc-keys">
        {changed && <IconButton small label={`Reset “${c.label}”`} className="sc-quiet" onClick={reset}><RotateCcw size={13} /></IconButton>}
        {keys.length > 0 && keys.length < 3 && <IconButton small label={`Another shortcut for “${c.label}”`} className="sc-quiet" onClick={() => start(null)}><Plus size={14} /></IconButton>}
        {keys.map((k, i) => <React.Fragment key={k}>{i > 0 && <span className="sc-or">or</span>}<button type="button" className="sc-set" aria-label={`Change ${say(k)} for “${c.label}”`} onClick={() => start(k)}><Keys keys={k} /></button></React.Fragment>)}
        {!keys.length && <button type="button" className="sc-set sc-none" aria-label={`Set a shortcut for “${c.label}”`} onClick={() => start(null)}>Not set</button>}
      </div>}
      {editing && <Recorder key={editing.was ?? '+'} done={k => give(editing.was, k)} cancel={cancel} more={editing.was && <Button size="s" variant="ghost" data-rec-button onClick={() => drop(editing.was!)}>Remove</Button>} />}
      {taken && <div ref={question} className="sc-taken" role="alertdialog" aria-label="These keys are taken" onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() } }}>
        <p><TriangleAlert size={14} aria-hidden="true" /><span>{reason(taken)}</span></p>
        <div><Button size="s" variant="primary" onClick={() => settle(taken.replace)}>Replace</Button>{taken.swap && <Button size="s" onClick={() => settle(taken.swap!)}>Swap</Button>}<Button size="s" variant="ghost" onClick={cancel}>Cancel</Button></div>
      </div>}
    </div>
  )
}

/** Which other command has the keys, and what each answer does. */
function reason({ keys, others, swap }: Taken) {
  const ids = [...new Set(others.map(o => o.id))]
  if (ids.length === 1 && others[0].keys === keys) return <><strong>{say(keys)} is “{name(ids[0])}”.</strong> Replace takes it from there{swap ? '; Swap gives it your old keys.' : '.'}</>
  if (ids.length === 1) return <><strong>{say(others[0].keys)} is “{name(ids[0])}”,</strong> and both can’t start the same way. Replace takes it from there{swap ? '; Swap gives it your old keys.' : '.'}</>
  return <><strong>{ids.length} shortcuts use these keys:</strong> {ids.slice(0, 3).map(i => `“${name(i)}”`).join(', ')}{ids.length > 3 ? ` and ${ids.length - 3} more` : ''}. Replace takes them from all of those.</>
}

/* ── Keys that work outside DevFlow ── */

interface Outside { name: string; shortcut: string }
const OUTSIDE: Record<string, [title: string, hint: string]> = {
  'quick-capture': ['Open quick capture', 'DevFlow’s small window, to write something down.'],
  'new-task': ['New task', 'The small window, with the form for a task open.'],
}
/** The browser sets these on a page of its own; the desktop app takes them from here. */
function Everywhere() {
  const api = chrome.commands as unknown as { getAll?: () => Promise<Outside[]>; update?: (c: Outside) => Promise<void> }
  const [all, setAll] = useState<Outside[] | null>(null), [editing, setEditing] = useState<string | null>(null)
  const read = useMemo(() => async () => { setAll((await api.getAll?.() ?? []).filter(c => OUTSIDE[c.name!])) }, [])
  // Back from the browser's page, they may be others.
  useEffect(() => { void read(); window.addEventListener('focus', read); return () => window.removeEventListener('focus', read) }, [read])
  if (!all?.length) return null
  const set = async (c: Outside, shortcut: string) => {
    setEditing(null)
    try { await api.update!({ name: c.name, shortcut }); useUi.getState().toast({ text: shortcut ? `“${OUTSIDE[c.name][0]}” is now ${say(shortcut)}` : `“${OUTSIDE[c.name][0]}” has no shortcut` }) }
    catch (e) { useUi.getState().toast({ text: String((e as Error).message ?? e), tone: 'error' }) }
    await read()
  }
  const check = (c: Outside, keys: string): string | null => {
    if (!worksInText(keys)) return `${say(keys)}: every program would lose this key. Add ${mac ? '⌘, ⌃ or ⌥' : 'Ctrl or Alt'}.`
    if (all.some(o => o.name !== c.name && o.shortcut === keys)) return `${say(keys)} is the other one already.`
    void set(c, keys)
    return null
  }
  return (
    <SetGroup title={api.update ? 'From any program' : 'Anywhere in the browser'} label="Outside DevFlow" actions={!api.update && <Button size="s" iconRight={<ExternalLink size={13} />} onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Change in the browser</Button>}>
      {all.map(c => <div className="sc-row rec-row" key={c.name}>
        <div className="sc-name">{OUTSIDE[c.name][0]}<p>{OUTSIDE[c.name][1]}</p></div>
        {editing === c.name ? <Recorder most={1} done={k => check(c, k)} cancel={() => setEditing(null)} more={c.shortcut && <Button size="s" variant="ghost" data-rec-button onClick={() => void set(c, '')}>Remove</Button>} />
          : <div className="sc-keys">{api.update ? <button type="button" className={cx('sc-set', !c.shortcut && 'sc-none')} aria-label={`Change the shortcut for “${OUTSIDE[c.name][0]}”`} onClick={() => setEditing(c.name)}>{c.shortcut ? <Keys keys={c.shortcut} /> : 'Not set'}</button>
            : c.shortcut ? <span className="keys">{(mac && !c.shortcut.includes('+') ? [...c.shortcut] : c.shortcut.split('+')).map(k => <Kbd key={k}>{k}</Kbd>)}</span> : <span className="sc-none">Not set</span>}</div>}
      </div>)}
    </SetGroup>
  )
}
