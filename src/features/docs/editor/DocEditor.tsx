import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { useLiveQuery } from 'dexie-react-hooks'
import type { EditorView } from '@tiptap/pm/view'
import type { Transaction } from '@tiptap/pm/state'
import { liveData } from '../../../core/docs/load'
import { followToc } from '../../../core/docs/followToc'
import { readerCss } from '../../../core/docs/readerAssets'
import { docProblems } from '../../../core/docs/validate'
import type { LiveData } from '../../../core/docs/render'
import { bytesToBase64 } from '../../../core/github/client'
import { MAX_FILE_BYTES } from '../../../core/actions/entities'
import type { Doc } from '../../../core/model/schemas'
import { embeddedFiles } from '../../../core/docs/embedded'
import { db } from '../../../database/db'
import { act } from '../../../app/hooks'
import { useUi } from '../../../app/state'
import { fileSize } from '../../../app/format'
import { docToMarkdown, markdownToDoc } from './convert'
import { docExtensions, LiveContext } from './nodes'
import { DocContext, DrawnContext } from './media'
import { takeIn } from './takeIn'
import { attachFiles } from '../Docs'
import { BlockHandle, blockItems, SelectionBar, SlashCommand, SlashMenu, slash, TableBar } from './menus'
import editorCss from './editor.css?raw'
import menusCss from './menus.css?raw'

/**
 * A Markdown doc, written where it is read: the reader's look, with the text editable in place, as in Notion. It saves by
 * itself a moment after you stop; what can't be saved yet (a section the template needs is gone) waits here, and on this
 * device, until it can.
 */

export type SaveState = { state: 'saved' | 'saving' | 'waiting' | 'failed'; problems?: string[] }

const draftKey = (id: string) => `devflow-draft-${id}`
const SAVE_AFTER = 1200

export function DocEditor({ doc, onState }: { doc: Doc; onState?: (s: SaveState) => void }) {
  const live = useLiveQuery(() => liveData(doc.projectId), [doc.projectId])
  return <ShadowFrame css={`${readerCss}\n${editorCss}\n${menusCss}`}><EditorBody doc={doc} live={live ?? null} onState={onState} /></ShadowFrame>
}

/**
 * The doc's own styles and the app's can't touch each other, so it is drawn in a shadow root, with a React root of its own
 * there: events inside it then reach React as they should.
 */
function ShadowFrame({ css, children }: { css: string; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null)
  const root = useRef<Root | null>(null)
  useLayoutEffect(() => {
    const el = host.current!
    const shadow = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
    shadow.innerHTML = `<style>${css}</style><div class="ed-root"></div>`
    root.current = createRoot(shadow.lastElementChild!)
    // Typing here is typing: the app's single-key shortcuts outside don't hear it.
    const stop = (e: KeyboardEvent) => { if (!e.metaKey && !e.ctrlKey) e.stopPropagation() }
    el.addEventListener('keydown', stop)
    const theme = () => { el.dataset.theme = document.documentElement.dataset.theme }
    theme()
    const mo = new MutationObserver(theme)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => { el.removeEventListener('keydown', stop); mo.disconnect(); const r = root.current; root.current = null; setTimeout(() => r?.unmount()) }
  }, [css])
  useLayoutEffect(() => { root.current?.render(children) })
  return <div ref={host} className="doc-host doc-edit-host" data-testid="doc" />
}

/** Pictures dropped or pasted in, or picked: attached to the project like any file, and shown where they were put. */
async function attachPictures(doc: Doc, files: File[]): Promise<string[]> {
  const ids: string[] = []
  for (const f of files.filter(f => /^image\//.test(f.type))) {
    if (f.size > MAX_FILE_BYTES) { useUi.getState().toast({ text: `${f.name} is ${fileSize(f.size)}. Pictures can be up to 5 MB.`, tone: 'error' }); continue }
    const made = await act<Doc>('doc.attach', { projectId: doc.projectId, folderId: doc.folderId ?? null, name: f.name, mime: f.type, data: bytesToBase64(new Uint8Array(await f.arrayBuffer())) }, { quiet: true })
    if (made) ids.push(made.id)
  }
  return ids
}

function EditorBody({ doc, live, onState }: { doc: Doc; live: LiveData | null; onState?: (s: SaveState) => void }) {
  // What is saved: the doc's text as it came, and the same text as the editor writes it, to tell a change from a reformat.
  const savedBody = useRef(doc.body)
  const savedMd = useRef('')
  const [problems, setProblems] = useState<string[]>([])
  const [conflict, setConflict] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const report = useRef(onState)
  report.current = onState
  const items = useMemo(() => blockItems(), [])

  // What this editor wrote last, and is writing now: seeing it come back is no change made somewhere else.
  const wrote = useRef({ sending: new Set<string>(), all: new Set<string>(), at: '' })
  // New drawings made here, by their files.
  const made = useRef(new Set<string>())
  const saveNow = useCallback(async (editor: Editor, md = docToMarkdown(editor.getJSON())) => {
    clearTimeout(timer.current)
    if (md === savedMd.current) { localStorage.removeItem(draftKey(doc.id)); setProblems([]); report.current?.({ state: 'saved' }); return }
    const found = docProblems({ format: 'md', template: doc.template, body: md })
    setProblems(found)
    localStorage.setItem(draftKey(doc.id), md)
    if (found.length) { report.current?.({ state: 'waiting', problems: found }); return }
    report.current?.({ state: 'saving' })
    wrote.current.sending.add(md); wrote.current.all.add(md)
    const ok = await act<Doc>('doc.update', { id: doc.id, body: md }, { quiet: true })
    if (!ok) { wrote.current.sending.delete(md); report.current?.({ state: 'failed' }); return }
    savedBody.current = md; savedMd.current = md
    wrote.current.at = ok.updatedAt ?? ''
    wrote.current.sending.delete(md)
    setConflict(false)
    if (docToMarkdown(editor.getJSON()) === md) { localStorage.removeItem(draftKey(doc.id)); report.current?.({ state: 'saved' }) }
  }, [doc.id, doc.template])
  // One at a time, each with what the doc says when its turn comes.
  const turn = useRef<Promise<void>>(Promise.resolve())
  const save = useCallback((editor: Editor) => { clearTimeout(timer.current); return (turn.current = turn.current.then(() => saveNow(editor)).catch(() => report.current?.({ state: 'failed' }))) }, [saveNow])

  const drawn = useCallback(async (id: string) => {
    made.current.add(id)
    const editor = editorRef.current
    if (!editor) return
    if (!editor.isDestroyed) {
      // The block was moved or made again meanwhile: it is the one still waiting for its drawing. Gone, and so is the drawing.
      if (!embeddedFiles([{ body: docToMarkdown(editor.getJSON()) }]).has(id)) {
        let at: number | null = null
        editor.state.doc.descendants((n, pos) => { if (at === null && n.type.name === 'image' && n.attrs.drawing && !n.attrs.src) at = pos })
        if (at === null) { made.current.delete(id); await act('doc.delete', { id }, { quiet: true }); return }
        editor.view.dispatch(editor.state.tr.setNodeAttribute(at, 'src', `file:${id}`).setNodeAttribute(at, 'drawing', false).setMeta('addToHistory', false))
      }
      return save(editor)
    }
    // The doc was left before the drawing was kept: it goes where it was drawn, or at the end if the doc was changed since.
    const put = turn.current.then(async () => {
      const now = (await db.docs.get(doc.id))?.body ?? '', left = editor.getJSON()
      const mine = docToMarkdown(left)
      let found = false
      const fill = (n: any): any => {
        if (!found && n.type === 'image' && n.attrs?.drawing && !n.attrs.src) { found = true; return { ...n, attrs: { ...n.attrs, src: `file:${id}`, drawing: false } } }
        return n.content ? { ...n, content: n.content.map(fill) } : n
      }
      const filled = fill(left)
      await saveNow(editor, found && (now === savedBody.current || mine !== savedMd.current) ? docToMarkdown(filled) : `${now.trimEnd()}\n\n![](file:${id})\n`)
    })
    turn.current = put.catch(() => {})
    await put
  }, [doc.id, save, saveNow])

  /** Pictures go in as they are; videos are compressed first and kept in the GitHub backup (the video block offers Drive). */
  const insertPictures = async (view: EditorView, files: File[], at: number) => {
    const ids = await attachPictures(doc, files)
    const videos = files.filter(f => /^video\//.test(f.type))
    const clips = videos.length ? await attachFiles({ projectId: doc.projectId, folderId: doc.folderId ?? null }, videos, 'github') : []
    if (!ids.length && !clips.length) return
    const { tr, schema } = view.state
    view.dispatch(tr.insert(Math.min(at, tr.doc.content.size), [
      ...ids.map(id => schema.nodes.image.create({ src: `file:${id}`, alt: '' })),
      ...clips.map(c => schema.nodes.video.create({ src: `file:${c.id}` })),
    ]))
  }

  const editor = useEditor({
    extensions: [...docExtensions(doc.template), SlashCommand.configure({ items: () => items })],
    content: markdownToDoc(localStorage.getItem(draftKey(doc.id)) ?? doc.body),
    immediatelyRender: true,
    editorProps: {
      attributes: { class: 'prose ed-prose', 'aria-label': `${doc.title}, text` },
      handleDrop: (view, event, _slice, moved) => {
        const files = [...(event.dataTransfer?.files ?? [])].filter(f => /^(image|video)\//.test(f.type))
        if (moved || !files.length) return false
        event.preventDefault()
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos ?? view.state.selection.to
        void insertPictures(view, files, at)
        return true
      },
      handlePaste: (view, event) => {
        const files = [...(event.clipboardData?.files ?? [])].filter(f => /^(image|video)\//.test(f.type))
        if (!files.length) return false
        void insertPictures(view, files, view.state.selection.to)
        return true
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === 's') { event.preventDefault(); if (editorRef.current) void save(editorRef.current); return true }
        return false
      },
    },
    onUpdate: ({ editor }) => {
      report.current?.({ state: 'saving' })
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void save(editor), SAVE_AFTER)
    },
    onBlur: ({ editor }) => { if (timer.current) void save(editor) },
  }, [doc.id])
  const editorRef = useRef<Editor | null>(editor)
  editorRef.current = editor

  // What it is saved as, once: opening a doc never rewrites it. A draft from before is saved as soon as it can be.
  useEffect(() => {
    savedMd.current = docToMarkdown(markdownToDoc(doc.body))
    if (localStorage.getItem(draftKey(doc.id))) void save(editor)
    return () => {
      clearTimeout(timer.current); slash.set(null)
      // A drawing made here whose block was taken out again belongs to nothing: it goes to Trash with the undo that could bring it back.
      const left = docToMarkdown(editor.getJSON()), mine = [...made.current]
      void save(editor).then(async () => {
        const used = embeddedFiles([{ body: left }, ...await db.docs.filter(d => !d.deletedAt).toArray()])
        for (const id of mine) if (!used.has(id)) { made.current.delete(id); await act('doc.delete', { id }, { quiet: true }) }
      })
    }
  }, [editor])

  // Changed somewhere else (an agent, another device): taken in when nothing here is waiting to be saved.
  useEffect(() => {
    if (doc.body === savedBody.current || wrote.current.sending.has(doc.body) || (wrote.current.all.has(doc.body) && doc.updatedAt < wrote.current.at)) return
    // Only the blocks that were changed there are replaced, also while something here is waiting to be saved.
    const pending = docToMarkdown(editor.getJSON()) !== savedMd.current
    const tr = takeIn(editor.state, savedBody.current, doc.body)
    if (tr) editor.view.dispatch(tr)
    else if (pending) { setConflict(true); return }
    else editor.commands.setContent(markdownToDoc(doc.body), { emitUpdate: false })
    savedBody.current = doc.body
    savedMd.current = docToMarkdown(markdownToDoc(doc.body))
    if (pending) { clearTimeout(timer.current); timer.current = setTimeout(() => void save(editor), SAVE_AFTER) }
  }, [doc.body])
  const takeTheirs = () => {
    localStorage.removeItem(draftKey(doc.id))
    savedBody.current = doc.body
    savedMd.current = docToMarkdown(markdownToDoc(doc.body))
    editor.commands.setContent(markdownToDoc(doc.body), { emitUpdate: false })
    setConflict(false); setProblems([])
    report.current?.({ state: 'saved' })
  }

  const [surface, setSurface] = useState<HTMLDivElement | null>(null)
  const toc = useToc(editor)
  return (
    <LiveContext.Provider value={live}><DocContext.Provider value={doc}><DrawnContext.Provider value={drawn}>
      <div className="reader-wrap"><div className={`reader${toc.length > 1 ? ' has-toc' : ''}`}>
        <article className="reader-main">
          <Header doc={doc} onEnter={() => editor.commands.focus('start')} />
          {conflict && <p className="ed-notice">This doc was changed somewhere else while you were writing. Your version is saved over it unless you <button type="button" onClick={takeTheirs}>take that version</button>.</p>}
          {problems.length > 0 && <div className="ed-notice" role="status"><strong>Not saved yet.</strong> {problems.join(' ')} It is kept on this device until then.</div>}
          <div className="ed-surface" ref={setSurface}>
            <BlockHandle editor={editor} surface={surface} items={items} />
            <EditorContent editor={editor} />
          </div>
        </article>
        {toc.length > 1 && <aside className="reader-aside"><OnThisPage editor={editor} toc={toc} /></aside>}
      </div></div>
      <SlashMenu editor={editor} />
      <SelectionBar editor={editor} />
      <TableBar editor={editor} />
    </DrawnContext.Provider></DocContext.Provider></LiveContext.Provider>
  )
}

interface Section { pos: number; text: string; depth: number }

/** “On this page”: the sections beside a line that fills as the doc is read. */
function OnThisPage({ editor, toc }: { editor: Editor; toc: Section[] }) {
  const nav = useRef<HTMLElement>(null), line = useRef<ReturnType<typeof followToc> | null>(null)
  const sections = useRef(toc)
  sections.current = toc
  const heading = (i: number) => {
    const at = sections.current[i]
    // While typing, the list is a moment behind the text: what is there now may not be a heading.
    const el = at && !editor.isDestroyed ? editor.view.nodeDOM(at.pos) : null
    return el instanceof HTMLElement ? el : null
  }
  useEffect(() => {
    line.current = followToc(nav.current!, heading)
    return () => { line.current?.undo(); line.current = null }
  }, [editor])
  useEffect(() => { line.current?.layout() }, [toc])
  return (
    <nav ref={nav} className="toc" aria-label="On this page"><p className="toc-title">On this page</p><ul>{toc.map((t, i) => (
      <li key={i} data-depth={t.depth - 2}><a href={`#h-${t.pos}`} onClick={e => { e.preventDefault(); heading(i)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }}>{t.text}</a></li>
    ))}</ul></nav>
  )
}

/** The doc's sections as they are typed, for “On this page”. */
function useToc(editor: Editor) {
  const read = () => {
    const out: Section[] = []
    editor.state.doc.forEach((node, pos) => { if (node.type.name === 'heading' && (node.attrs.level === 2 || node.attrs.level === 3) && node.textContent.trim()) out.push({ pos, text: node.textContent, depth: node.attrs.level }) })
    return out
  }
  const [toc, setToc] = useState(read)
  useEffect(() => {
    const on = ({ transaction: t }: { transaction: Transaction }) => t.docChanged && setToc(prev => { const next = read(); return JSON.stringify(next) === JSON.stringify(prev) ? prev : next })
    // Also a change that came from somewhere else, which isn't an "update" made here.
    editor.on('transaction', on)
    return () => { editor.off('transaction', on) }
  }, [editor])
  return toc
}

/** The title and the line under it, written in place. They save on their own, a moment after you stop. */
function Header({ doc, onEnter }: { doc: Doc; onEnter: () => void }) {
  const [title, setTitle] = useState(doc.title)
  const [description, setDescription] = useState(doc.description ?? '')
  const focused = useRef<string | null>(null)
  useEffect(() => { if (focused.current !== 'title') setTitle(doc.title) }, [doc.title])
  useEffect(() => { if (focused.current !== 'desc') setDescription(doc.description ?? '') }, [doc.description])
  useEffect(() => {
    const t = setTimeout(() => {
      const patch: Record<string, string> = {}
      if (title.trim() && title.trim() !== doc.title) patch.title = title.trim()
      if (description.trim() !== (doc.description ?? '')) patch.description = description.trim().slice(0, 300)
      if (Object.keys(patch).length) void act('doc.update', { id: doc.id, ...patch }, { quiet: true })
    }, 700)
    return () => clearTimeout(t)
  }, [title, description])
  const grow = (el: HTMLTextAreaElement | null) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` } }
  return (
    <header className="reader-header ed-header">
      <textarea ref={grow} rows={1} className="reader-title ed-doc-title" value={title} placeholder="Untitled" aria-label="Title"
        onFocus={() => { focused.current = 'title' }} onBlur={() => { focused.current = null; if (!title.trim()) setTitle(doc.title) }}
        onChange={e => { setTitle(e.target.value.replace(/\n/g, '')); grow(e.target) }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter() } }} />
      <textarea rows={1} className="reader-desc ed-doc-desc" value={description} placeholder="Add a line about what this doc is for" aria-label="Description" maxLength={300}
        onFocus={() => { focused.current = 'desc' }} onBlur={() => { focused.current = null }}
        onChange={e => setDescription(e.target.value.replace(/\n/g, ''))} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onEnter() } }} />
    </header>
  )
}
