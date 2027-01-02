import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, FileInput, History, Plus, SlidersHorizontal, Webhook, X } from 'lucide-react'
import { changeApi, forgetApi } from '@devflow/core/api/client'
import { blankRequest, draftOf, type RequestDraft } from '@devflow/core/api/request'
import { type ApiRequest } from '@devflow/core/model/schemas'
import { useMedia, useProjects, useRecords } from '@devflow/kit/data/hooks'
import { setParam, setParams, useRoute } from '@devflow/kit/routing/router'
import { Page } from '@devflow/kit/layout/Page'
import { KeyHint, useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { useUi } from '@devflow/kit/data/state'
import { Button, EmptyState, Ghost, IconButton, InRow, Select } from '@devflow/ui'
import { HelperSetup } from '@devflow/kit/computer/HelperSetup'
import type { ProjectDataProps } from '@devflow/kit/registry/parts'
import { useHelper } from '@devflow/kit/computer/shared'
import { Method, Sidebar } from './Sidebar'
import { closeTab, isNew, openTab, restoreOpen, useApiSettings, useWork } from './state'
import { adoptGroups } from './tree'
import { openEnvironments, openHistory, openImport } from './windows'
import './api.css'
import { startRequest } from './start'
import { Editor } from './Editor'

/** Data › API: every saved request. */
export function ApiPage() {
  const { helper, check } = useHelper(), ready = helper.state === 'ready'
  return (
    <Page title="API" icon={Webhook} actions={ready && <ApiTools projectId={null} />}>
      {!ready && helper.state !== 'checking' ? <HelperSetup helper={helper} check={check} /> : <Client ready={ready} projectId={null} />}
    </Page>
  )
}
/** The same in a project's Data tab: its own requests. */
export function ProjectApi({ project, ready, row }: ProjectDataProps) {
  return <>{ready && <InRow row={row}><ApiTools projectId={project.id} /></InRow>}<Client ready={ready} projectId={project.id} /></>
}

const NONE = '-'
/** Whose values the variables have, what was sent before, and what comes from elsewhere. */
function ApiTools({ projectId }: { projectId: string | null }) {
  const { data } = useApiSettings(true), importing = () => openImport(projectId, startRequest)
  useCommands({ 'api.variables': () => openEnvironments(), 'api.history': () => openHistory(startRequest), 'api.import': importing })
  return <>
    {!!data?.environments.length && <Select size="s" className="toolbar-pick" label="Environment" value={data.active ?? NONE} options={[{ value: NONE, label: 'No environment' }, ...data.environments.map(e => ({ value: e.id, label: e.name }))]}
      onChange={v => void changeApi(s => ({ ...s, active: v === NONE ? null : v }))} />}
    <KeyHint id="api.variables"><Button size="s" icon={<SlidersHorizontal size={14} />} onClick={() => openEnvironments()}>Variables</Button></KeyHint>
    <KeyHint id="api.history"><Button size="s" icon={<History size={14} />} onClick={() => openHistory(startRequest)}>History</Button></KeyHint>
    <KeyHint id="api.import"><Button size="s" icon={<FileInput size={14} />} onClick={importing}>Import</Button></KeyHint>
  </>
}
const SAMPLES = ['Create an order', 'List orders', 'Sign in', 'Health'].map((title, i) => ({ ...blankRequest(), id: `${i}`, title, method: i % 2 ? 'GET' : 'POST', order: i }) as unknown as ApiRequest)
const nothing = () => ''

function Client({ projectId, ready }: { projectId: string | null; ready: boolean }) {
  const [beside, setBeside] = useState<HTMLElement | null>(null)
  const all = useRecords('request'), folders = useRecords('collection'), settings = useApiSettings(ready), projects = useProjects() ?? [], asked = useRoute().params.get('request'), { drafts, tabs, loaded } = useWork()
  const list = useMemo(() => all?.filter(r => !projectId || r.projectId === projectId), [all, projectId]), mine = useMemo(() => folders?.filter(f => !projectId || f.projectId === projectId), [folders, projectId])
  useEffect(() => { if (ready) void restoreOpen() }, [ready])
  useEffect(() => { if (all && folders) void adoptGroups(all, folders) }, [all, folders])
  const saved = list?.find(r => r.id === asked), draft = asked ? drafts[asked] ?? (saved && draftOf(saved)) ?? (isNew(asked) ? blankRequest(projectId) : undefined) : undefined
  const there = !!draft
  // Those of another project stay open there.
  const shown = tabs.filter(t => (isNew(t) ? !!drafts[t] && (!projectId || drafts[t].projectId === projectId) : !!list?.some(r => r.id === t)))
  // There is always one to write in, except where the list takes the whole width.
  const empty = !list?.length && !mine?.length, wide = useMedia('(min-width: 64rem)'), idle = !asked && (wide || empty), last = shown.at(-1), able = loaded && !!list && !!mine && !!settings.data
  useEffect(() => { if (!idle || !able) return; if (last) setParams({ request: last }, true); else startRequest(blankRequest(projectId), true) }, [idle, able, last, projectId])
  useEffect(() => { if (loaded && asked && there) openTab(asked) }, [loaded, asked, there])
  if (settings.error) return <EmptyState art="missing" title="The variables can’t be opened" actions={<><Button variant="primary" onClick={settings.reload}>Try again</Button><Button onClick={() => void forgetApi().then(settings.reload)}>Start with none</Button></>}>
    {settings.error.message || 'Their key isn’t on this computer.'} Your saved requests are still there.
  </EmptyState>
  if (!list || !mine || !settings.data || !loaded) return <Ghost><div className="api-split"><Sidebar folders={[]} requests={SAMPLES} open={null} drafts={{}} projectId={null} onNew={nothing} nameOf={nothing} /></div></Ghost>
  const fresh = () => startRequest(blankRequest(projectId))
  return (
    <div className="api-split" data-open={draft ? true : undefined}>
      {!empty && <Sidebar folders={mine} requests={list} open={asked} drafts={drafts} projectId={projectId} onNew={fresh} nameOf={id => projects.find(p => p.id === id)?.name ?? ''} />}
      <div className="api-work">
        {shown.length > 0 && <Tabs tabs={shown} open={asked} list={list} drafts={drafts} alone={empty} onNew={fresh} onSlot={setBeside} />}
        {draft ? <Editor key={asked} id={asked!} saved={saved} draft={draft} settings={settings.data} folders={folders!} alone={empty} beside={beside} />
          : asked && !isNew(asked) && <EmptyState art="missing" title="This request isn’t here" actions={<Button onClick={fresh}>New request</Button>}>It was deleted or moved.</EmptyState>}
      </div>
    </div>
  )
}

/** The open requests, side by side. */
function Tabs({ tabs, open, list, drafts, alone, onNew, onSlot }: { onSlot: (el: HTMLElement | null) => void; alone: boolean; tabs: string[]; open: string | null; list: ApiRequest[]; drafts: Record<string, RequestDraft>; onNew: () => void }) {
  const row = useRef<HTMLDivElement>(null), narrow = useMedia('(max-width: 40rem)')
  useEffect(() => { row.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [open, tabs.length])
  const close = (id: string) => {
    const at = tabs.indexOf(id), beside = tabs[at + 1] ?? tabs[at - 1] ?? null, { draft, back } = closeTab(id)
    if (id === open) setParam('request', beside)
    // Nothing typed is lost with it.
    if (draft?.url) useUi.getState().toast({ text: `Closed ${draft.title || 'the new request'}, which wasn’t saved`, action: { label: 'Undo', run: () => { back(); setParam('request', id) } } })
  }
  const blank = tabs.length === 1 && isNew(tabs[0]) && !drafts[tabs[0]]?.url
  const step = (by: number) => tabs.length > 1 && (() => setParam('request', tabs[(Math.max(0, tabs.indexOf(open ?? '')) + by + tabs.length) % tabs.length]))
  useCommands({ 'api.next': step(1), 'api.prev': step(-1), 'api.close': !blank && !!open && tabs.includes(open) && (() => close(open)) })
  return <div className="api-tabs">
    {!alone && <span className="api-back"><IconButton small label="All requests" onClick={() => setParam('request', null)}><ArrowLeft size={16} /></IconButton></span>}
    <div ref={row} className="api-tabs-row" role="group" aria-label="Open requests" data-glass-scroll="hidden">{tabs.map(id => {
      const r = list.find(x => x.id === id), d = drafts[id], name = d?.title || r?.title || d?.url.replace(/^[a-z]+:\/\//i, '') || 'New request'
      return <span key={id} className="api-tab" data-open={id === open || undefined} onAuxClick={e => { if (e.button === 1) { e.preventDefault(); close(id) } }}>
        <button type="button" aria-current={id === open || undefined} onClick={() => setParam('request', id)}><Method method={(d ?? r)!.method} url={(d ?? r)!.url} /><span className="api-tab-name">{name}</span>{d && (r || d.url) && <span className="api-dot" role="img" aria-label="Not saved" />}</button>
        {!blank && <IconButton small label={`Close ${name}`} onClick={() => close(id)}><X size={13} /></IconButton>}
      </span>
    })}</div>
    <IconButton small label="New request" onClick={onNew}><Plus size={15} /></IconButton>
    {narrow && <span ref={onSlot} className="api-tabs-tools" />}
  </div>
}
