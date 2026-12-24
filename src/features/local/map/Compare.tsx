import React, { useEffect, useMemo, useState } from 'react'
import { ArrowRight, FileMinus2, FilePlus2, GitBranch, GitCommitHorizontal, RefreshCcwDot, Route as RouteIcon } from 'lucide-react'
import { GraphDiff, type GraphDocument } from '../../../../packages/code-map/src/graph'
import { folderName, local, type LocalBranch, type LocalGit } from '../../../core/local/client'
import { ago, plural } from '../../../app/format'
import { openForm } from '../../../app/FormDialog'
import { setParam, useRoute } from '../../../app/router'
import { Section } from '../../../app/Shell'
import { Button, Card, Dropdown, EmptyState, InRow, Paged } from '../../../ui'
import { ListItem } from '../../home/cards'
import { showFile } from './MapPage'
import { dirOf, nameOf, type CodeMap } from './model'

/** No branch can be called this. */
const COMMIT = '..commit'
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

/** The folder as it is now beside another branch or commit: which files, imports, routes and cycles came and went. */
export function Compare({ folder, git, map, row }: { folder: string; git: LocalGit | null; map: CodeMap; row: HTMLElement | null }) {
  const asked = useRoute().params.get('with'), [branches, setBranches] = useState<LocalBranch[] | null>(null)
  const [got, setGot] = useState<{ ref: string; doc?: GraphDocument; commit?: string; error?: string; read?: number; total?: number } | null>(null), [again, setAgain] = useState(0)
  useEffect(() => { let live = true; if (git) void local.branches(folder).then(all => { if (live) setBranches(all) }, () => { if (live) setBranches([]) }); return () => { live = false } }, [folder, git])
  // As it was last committed says what isn't committed yet, when this is the main branch itself.
  const main = git?.defaultBranch ?? branches?.find(b => b.name === 'main' || b.name === 'master')?.name ?? null
  const ref = asked ?? (!branches ? null : main && main !== git?.branch ? main : 'HEAD')
  useEffect(() => {
    if (!git?.head || !ref) return
    let live = true
    setGot(g => (g?.ref === ref && g.doc ? g : { ref }))
    void (async () => {
      try {
        for (;;) {
          // A branch that is only on the remote goes by its name there.
          const r = await local.mapAt(folder, branches?.find(b => b.name === ref)?.remote ?? ref)
          if (!live) return
          if (r.error) return setGot({ ref, error: r.error })
          if (r.map) return setGot({ ref, doc: r.map, commit: r.commit })
          setGot({ ref, read: r.read, total: r.total })
          await wait(600)
        }
      } catch (e) { if (live) setGot({ ref, error: (e as Error).message }) }
    })()
    return () => { live = false }
  }, [folder, ref, git?.head, again, branches === null]) // eslint-disable-line react-hooks/exhaustive-deps
  const diff = useMemo(() => (got?.doc ? GraphDiff.between(got.doc, map.doc) : null), [got?.doc, map])
  if (!git) return <EmptyState compact art="repo" title="Git doesn’t follow this folder">Comparing needs an earlier version, and git is what keeps those.</EmptyState>
  if (!git.head) return <EmptyState compact art="repo" title="No commits yet">There is nothing to compare with until the first one.</EmptyState>
  const pick = (v: string | null) => (v === COMMIT ? openForm({ title: 'Compare with a commit', icon: <GitCommitHorizontal size={16} />, submitLabel: 'Compare', fields: [{ key: 'ref', label: 'Commit or tag', required: true, placeholder: '3ffd1b3' }], onSubmit: async v => { setParam('with', v.ref.trim()) } }) : v && setParam('with', v))
  const listed = branches?.some(b => b.name === ref) || ref === 'HEAD'
  return (
    <div className="stack">
      <InRow row={row}><span className="muted">with</span>
        <Dropdown size="s" className="map-ref" label="Compare with" icon={<GitBranch size={13} />} value={ref} disabled={!branches} searchPlaceholder="Find a branch" onChange={pick} options={[
          { value: 'HEAD', label: 'The last commit', description: git.branch ?? git.head.slice(0, 7) }, ...(ref && !listed ? [{ value: ref, label: ref }] : []),
          ...(branches ?? []).map(b => ({ value: b.name, label: b.name, description: ago(b.date) })), { value: COMMIT, label: 'A commit…', icon: <GitCommitHorizontal size={14} />, divided: true }]} />
      </InRow>
      {got?.error ? <EmptyState compact art="missing" title="That version can’t be read" actions={<Button onClick={() => { setGot(null); setAgain(n => n + 1) }}>Try again</Button>}>{got.error}</EmptyState>
        : !diff ? <div className="map-first" role="status"><strong>Reading {ref === 'HEAD' ? 'the last commit' : ref ?? 'the branches'}</strong><span className="muted">{got?.total ? `${(got.read ?? 0).toLocaleString()} of ${plural(got.total, 'file')}. ` : ''}It is read from git: your files and branch stay as they are.</span><progress max={got?.total || 1} value={got?.total ? got.read ?? 0 : undefined} aria-label="Files read" /></div>
        : <Changes diff={diff} name={ref === 'HEAD' ? 'the last commit' : ref!} folder={folderName(folder)} />}
    </div>
  )
}

function Changes({ diff: d, name, folder }: { diff: ReturnType<typeof GraphDiff.between>; name: string; folder: string }) {
  const fresh = new Set(d.files.added), gone = new Set(d.files.removed)
  // An import of a file that came or went is said by the file.
  const edges = [...d.edges.added.filter(e => !fresh.has(e.from) && !fresh.has(e.to)).map(e => ({ ...e, added: true })), ...d.edges.removed.filter(e => !gone.has(e.from) && !gone.has(e.to)).map(e => ({ ...e, added: false }))]
  if (!d.files.added.length && !d.files.removed.length && !edges.length && !d.routes.added.length && !d.routes.removed.length && !d.cycles.introduced.length && !d.cycles.fixed.length)
    return <EmptyState compact art="clear" title="Nothing hangs together differently">{folder} has the same files, imports and routes as {name}. What is inside the files may differ.</EmptyState>
  const both = <T,>(added: readonly T[], removed: readonly T[]) => [...added.map(x => ({ x, added: true })), ...removed.map(x => ({ x, added: false }))]
  const Part = <T,>({ title, items, noun, row }: { title: string; items: T[]; noun: readonly [string, string]; row: (x: T) => React.ReactNode }) => (items.length ? <Section title={title} count={items.length}><Card className="home-list"><Paged items={items} size={10} noun={noun}>{page => <div className="rows">{page.map(row)}</div>}</Paged></Card></Section> : null)
  const word = (added: boolean, yes = 'New', no = 'Gone') => <span className="map-change" data-added={added}>{added ? yes : no}</span>
  return (
    <>
      <Part title="Cycles" noun={['cycle', 'cycles']} items={both(d.cycles.introduced, d.cycles.fixed)} row={({ x, added }) => <ListItem key={x.join()} tone={added ? 'amber' : undefined} sign={<RefreshCcwDot size={16} />} title={`${x.slice(0, 4).map(nameOf).join(' ↔ ')}${x.length > 4 ? ` and ${x.length - 4} more` : ''}`} sub={dirOf(x[0]) || 'Top folder'} end={word(added, 'New', 'Solved')} label={`Show ${x[0]} on the map`} onOpen={added ? () => showFile(x[0]) : undefined} />} />
      <Part title="Routes" noun={['route', 'routes']} items={both(d.routes.added, d.routes.removed)} row={({ x, added }) => <ListItem key={`${added}${x}`} sign={<RouteIcon size={16} />} title={<span className="mono">{x}</span>} end={word(added)} />} />
      <Part title="Files" noun={['file', 'files']} items={both(d.files.added, d.files.removed)} row={({ x, added }) => <ListItem key={x} sign={added ? <FilePlus2 size={16} /> : <FileMinus2 size={16} />} title={nameOf(x)} sub={dirOf(x) || 'Top folder'} end={word(added)} label={`Show ${x} on the map`} onOpen={added ? () => showFile(x) : undefined} />} />
      <Part title="Imports between files that were there before" noun={['import', 'imports']} items={edges} row={e => <ListItem key={`${e.added}${e.kind}${e.from}${e.to}`} sign={<ArrowRight size={16} />} title={`${nameOf(e.from)} → ${nameOf(e.to)}`} sub={`${dirOf(e.from) || 'Top folder'} → ${dirOf(e.to) || 'Top folder'}`} end={word(e.added)} label={`Show ${e.from} on the map`} onOpen={() => showFile(e.from)} />} />
    </>
  )
}
