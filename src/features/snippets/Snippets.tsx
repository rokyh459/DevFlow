import React, { useState } from 'react'
import { Code2, Copy, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Snippet } from '../../core/model/schemas'
import { Page } from '../../app/Shell'
import { act, useProjects, useRecords } from '../../app/hooks'
import { useUi } from '../../app/state'
import { Button, EmptyState, Field, Ghost, IconButton, Input, Menu, SearchField, Select, TagInput, TextArea, WindowForm, windowKind } from '../../ui'
import { projectOptions } from '../../app/options'
import { STAND_IN } from '../../app/samples'

const LANGUAGES = ['text', 'bash', 'css', 'go', 'html', 'java', 'javascript', 'json', 'kotlin', 'markdown', 'php', 'python', 'ruby', 'rust', 'sql', 'swift', 'typescript', 'yaml']

export function Snippets() {
  const snippets = useRecords('snippet')
  const projects = useProjects() ?? []
  const [search, setSearch] = useState('')
  const words = search.trim().toLowerCase()
  const shown = snippets?.filter(s => !words || `${s.title} ${s.language} ${s.tags.join(' ')} ${s.body}`.toLowerCase().includes(words)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const copy = (s: Snippet) => navigator.clipboard.writeText(s.body).then(() => useUi.getState().toast({ text: `Copied “${s.title}”` }))
  return (
    <Page title="Snippets" icon={Code2} count={snippets?.length} actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => openSnippet()}>New snippet</Button>}>
      {(!snippets || snippets.length > 0) && <div className="toolbar"><SearchField wrapperClassName="toolbar-search" value={search} onChange={setSearch} placeholder="Find code…" aria-label="Find a snippet" /></div>}
      <Ghost on={!shown}>{!shown || shown.length ? (
        <div className="snippet-grid">
          {(shown ?? STAND_IN.snippet).map(s => (
            <article key={s.id} className="item-card snippet-card">
              <header>
                <h3>{s.title}</h3>
                <IconButton small label={`Copy ${s.title}`} onClick={() => copy(s)}><Copy size={14} /></IconButton>
                <Menu label="Snippet actions" placement="bottom-end" onPick={(v: string) => (v === 'edit' ? openSnippet(s) : act('snippet.delete', { id: s.id }))}
                  items={[{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }, { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]}
                  trigger={p => <IconButton small label={`Actions for ${s.title}`} {...p}><MoreHorizontal size={15} /></IconButton>} />
              </header>
              <pre><code>{s.body.split('\n').slice(0, 8).join('\n')}</code></pre>
              <p className="faint">{[s.language, ...s.tags, projects.find(p => p.id === s.projectId)?.name].filter(Boolean).join(' · ')}</p>
            </article>
          ))}
        </div>
      ) : words ? <EmptyState art="search" title="No snippet matches">Search looks at titles, tags, languages and the code itself.</EmptyState>
        : <EmptyState art="snippets" title="No snippets yet">Keep commands and bits of code you look up again and again. Copying one takes a click.</EmptyState>}</Ghost>
    </Page>
  )
}

/** A new snippet, or a change to one, in a window. */
const snippetWindow = windowKind('snippet', (snippet: Partial<Snippet>) =>
  ({ content: close => <SnippetForm snippet={snippet} onClose={close} />, icon: <Code2 size={16} />, ...(snippet.id ? { id: `snippet:${snippet.id}` } : {}) }))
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
        <Field label="Project" className="half"><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => set({ projectId })} /></Field>
        <Field label="Tags"><TagInput value={v.tags} onChange={tags => set({ tags })} /></Field>
      </div>
    </WindowForm>
  )
}
