import { isOn } from '@devflow/core/modules/flags'
import React, { useEffect, useMemo, useState } from 'react'
import { Code2, Copy, Download, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { highlightCode } from '@devflow/core/docs/highlight'
import type { Snippet } from '@devflow/core/model/schemas'
import { Page } from '@devflow/kit/layout/Page'
import { act, actMany, useProjects, useRecords } from '@devflow/kit/data/hooks'
import { plural } from '@devflow/kit/data/format'
import { downloadRecords } from '@devflow/kit/downloads/downloads'
import { pickedFormat, recordDownload, recordFormats } from '@devflow/kit/downloads/formats'
import { projectHere } from '@devflow/kit/forms/create'
import { useUi } from '@devflow/kit/data/state'
import { Button, EmptyState, Field, Ghost, IconButton, Input, Menu, SearchField, Select, TagInput, TextArea, WindowForm, windowKind, useTicks, Paged } from '@devflow/ui'
import { projectOptions } from '@devflow/kit/forms/options'
import { STAND_IN } from '@devflow/kit/data/samples'

const LANGUAGES = ['text', 'bash', 'css', 'go', 'html', 'java', 'javascript', 'json', 'kotlin', 'markdown', 'php', 'python', 'ruby', 'rust', 'sql', 'swift', 'typescript', 'yaml']

/** What a card shows of its code before “Show all”. */
const LINES = 8
/** The code, coloured as its language once that has loaded; plain until then, and for plain text. */
function Code({ body, language }: { body: string; language: string }) {
  const lines = useMemo(() => body.split('\n'), [body])
  const [all, setAll] = useState(false)
  const shown = all ? body : lines.slice(0, LINES).join('\n')
  const [html, setHtml] = useState<{ of: string; html: string } | null>(null)
  useEffect(() => {
    let live = true
    if (language !== 'text' && shown.length < 100_000) highlightCode(shown, language).then(h => { if (live) setHtml(h === null ? null : { of: `${language}:${shown}`, html: h }) }, () => {})
    return () => { live = false }
  }, [shown, language])
  return <>
    <pre data-all={all || undefined}>{html?.of === `${language}:${shown}` ? <code className="hl" dangerouslySetInnerHTML={{ __html: html.html }} /> : <code>{shown}</code>}</pre>
    {lines.length > LINES && <button type="button" className="link-btn snippet-all" aria-expanded={all} onClick={() => setAll(a => !a)}>{all ? 'Show less' : `Show all ${lines.length} lines`}</button>}
  </>
}

export function Snippets() {
  const snippets = useRecords('snippet')
  const projects = useProjects() ?? []
  const [search, setSearch] = useState('')
  const [language, setLanguage] = useState<string | null>(null), [tag, setTag] = useState<string | null>(null), [projectId, setProjectId] = useState<string | null>(null)
  const words = search.trim().toLowerCase()
  const languages = [...new Set(snippets?.map(s => s.language))].sort(), tags = [...new Set(snippets?.flatMap(s => s.tags))].sort()
  const used = projects.filter(p => snippets?.some(s => s.projectId === p.id))
  const narrowed = !!(words || language || tag || projectId)
  const shown = snippets?.filter(s => (!language || s.language === language) && (!tag || s.tags.includes(tag)) && (!projectId || s.projectId === projectId)).filter(s => !words || `${s.title} ${s.language} ${s.tags.join(' ')} ${s.body}`.toLowerCase().includes(words)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const copy = (s: Snippet) => navigator.clipboard.writeText(s.body).then(() => useUi.getState().toast({ text: `Copied “${s.title}”` }))
  const ticks = useTicks<Snippet>({ items: shown ?? [], loading: !shown, idOf: s => s.id, noun: ['snippet', 'snippets'], actions: rows => [
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: recordFormats({ type: 'snippet', items: rows }), run: async (some, clear, as) => { if (await downloadRecords({ type: 'snippet', items: some }, as)) clear() } },
    { id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: async (some, clear) => { if (await actMany('snippet.delete', some.map(s => ({ id: s.id })), n => `Moved ${plural(n, 'snippet')} to Trash`)) clear() } },
  ], table: { Title: s => s.title, Language: s => s.language, Tags: s => s.tags.join(', '), Project: s => projects.find(p => p.id === s.projectId)?.name ?? '', Code: s => s.body } })
  return (
    <Page title="Snippets" icon={Code2} count={snippets?.length} actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => openSnippet()}>New snippet</Button>}>
      {(!snippets || snippets.length > 0) && <div className="toolbar">{ticks.all}<SearchField size="s" wrapperClassName="toolbar-search" value={search} onChange={setSearch} placeholder="Find code…" aria-label="Find a snippet" />
        {(languages.length > 1 || language) && <Select size="s" variant="ghost" className="dt-filter" label="Language" prefix="Language" allowEmpty="Any" value={language} options={languages} onChange={setLanguage} />}
        {(tags.length > 0 || tag) && <Select size="s" variant="ghost" className="dt-filter" label="Tag" prefix="Tag" allowEmpty="Any" value={tag} options={tags} onChange={setTag} />}
        {(used.length > 0 || projectId) && <Select size="s" variant="ghost" className="dt-filter" label="Project" prefix="Project" allowEmpty="Any" value={projectId} options={projectOptions(used)} onChange={setProjectId} />}
        {(language || tag || projectId) && <Button small variant="ghost" onClick={() => { setLanguage(null); setTag(null); setProjectId(null) }}>Clear</Button>}
        <span className="page-spacer" />
        {!!shown?.length && <Menu label={narrowed ? 'Download the snippets shown' : 'Download all snippets'} placement="bottom-end" items={recordFormats({ type: 'snippet', items: shown })} onPick={as => void downloadRecords({ type: 'snippet', items: shown }, as)}
        trigger={p => <Button size="s" variant="ghost" icon={<Download size={14} />} {...p}>{narrowed ? `Download ${shown.length}` : 'Download all'}</Button>} />}
      </div>}
      <Ghost on={!shown}>{!shown || shown.length ? (
        <div className="stack"><Paged items={shown ?? STAND_IN.snippet} size={12} noun={['snippet', 'snippets']}>{page => <div className="snippet-grid">
          {page.map(s => (
            <article key={s.id} className="item-card snippet-card">
              <header>
                {ticks.box(s)}
                <h3>{s.title}</h3>
                <IconButton small label={`Copy ${s.title}`} onClick={() => copy(s)}><Copy size={14} /></IconButton>
                <Menu label="Snippet actions" placement="bottom-end" onPick={(v: string) => (v === 'edit' ? openSnippet(s) : pickedFormat(v) !== null ? void downloadRecords({ type: 'snippet', items: [s] }, pickedFormat(v)!) : act('snippet.delete', { id: s.id }))}
                  items={[{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }, recordDownload({ type: 'snippet', items: [s] }), { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]}
                  trigger={p => <IconButton small label={`Actions for ${s.title}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
              </header>
              <div className="snippet-code"><Code body={s.body} language={s.language} /></div>
              <p className="faint">{[s.language, ...s.tags, projects.find(p => p.id === s.projectId)?.name].filter(Boolean).join(' · ')}</p>
            </article>
          ))}
        </div>}</Paged>{ticks.dock}</div>
      ) : narrowed ? <EmptyState art="search" title="No snippet matches">Try other words.</EmptyState>
        : <EmptyState art="snippets" title="No snippets yet">Save code you use often.</EmptyState>}</Ghost>
    </Page>
  )
}

/** A new snippet, or a change to one, in a window. */
const snippetWindow = windowKind('snippet', (snippet: Partial<Snippet>) =>
  ({ content: close => <SnippetForm snippet={snippet} onClose={close} />, icon: <Code2 size={16} />, ...(snippet.id ? { id: `snippet:${snippet.id}` } : {}) }))
/** In the project that is open. */
export const newSnippet = () => openSnippet({ projectId: projectHere() ?? null })
export const openSnippet = (snippet: Partial<Snippet> = {}) => snippetWindow(snippet)

function SnippetForm({ snippet, onClose }: { snippet: Partial<Snippet>; onClose: () => void }) {
  const projects = useProjects() ?? []
  const [v, setV] = useState({ title: snippet.title ?? '', body: snippet.body ?? '', language: snippet.language ?? 'text', tags: snippet.tags ?? [], projectId: snippet.projectId ?? null })
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (await act(snippet.id ? 'snippet.update' : 'snippet.create', { ...(snippet.id ? { id: snippet.id } : {}), ...v }, { quiet: true })) onClose()
  }
  return (
    <WindowForm size="l" name={v.title} title={snippet.id ? 'Edit snippet' : 'New snippet'} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" disabled={!v.title.trim()}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Title" required><Input autoFocus value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
        <Field label="Code"><TextArea className="code-edit" rows={10} spellCheck={false} value={v.body} onChange={e => set({ body: e.target.value })} /></Field>
        <Field label="Language" className="half"><Select label="Language" value={v.language} options={[...new Set([...LANGUAGES, v.language])]} onChange={x => x && set({ language: x })} /></Field>
        {isOn('projects') && <Field label="Project" className="half"><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => set({ projectId })} /></Field>}
        <Field label="Tags"><TagInput value={v.tags} onChange={tags => set({ tags })} /></Field>
      </div>
    </WindowForm>
  )
}
