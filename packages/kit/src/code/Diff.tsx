import React, { useMemo, useState } from 'react'
import { ChevronRight, FileMinus, FilePen, FilePlus, FileSearch, FileSymlink, MessageSquarePlus } from 'lucide-react'
import { isPicture } from '@devflow/core/media/thumb'
import { RepoImage } from './RepoPicture'
import { parsePatch, splitRows, type DiffLine } from '@devflow/core/github/diff'
import type { DiffFile } from '@devflow/core/github/reads'
import { plural } from '../data/format'
import { Button, Dropdown, ScrollArea, Segmented } from '@devflow/ui'
import './diff.css'

const ICON = { added: FilePlus, removed: FileMinus, renamed: FileSymlink, copied: FileSymlink, modified: FilePen, changed: FilePen, unchanged: FilePen }
const TONE = { added: 'add', removed: 'del', renamed: 'move', copied: 'move', modified: '', changed: '', unchanged: '' }
/** A file this long opens folded: unfolding it is one click, scrolling past it is many. */
const LONG = 400
const fileId = (name: string) => `diff-${name.replace(/[^\w-]/g, '_')}`
/** Files shown at once: a big compare renders a page at a time, not all at once. */
const PAGE = 20
/** In a big change, files longer than this start folded too. */
const LONG_IN_BIG = 120
const LAYOUT_KEY = 'devflow:diff-layout'

/** Where a comment on a line goes: the file, the line on its side, and the patch position. */
export interface LineRef { path: string; line: number; side: 'LEFT' | 'RIGHT'; position: number }
export interface LineNote { id: string | number; path: string; line: number | null; side: 'LEFT' | 'RIGHT'; render: React.ReactNode }

/**
 * The changes of a commit, a compare or a pull request: each file with its hunks, removed and added lines in red
 * and green with the numbers on both sides; unified, or side by side. With `onComment`, a line can be commented on.
 */
export function Diff({ files, onComment, notes = [], fileUrl }: {
  files: DiffFile[]
  onComment?: (at: LineRef) => void
  /** Comments already on lines, shown under them. */
  notes?: LineNote[]
  /** Where a file at this version is on github.com (for files too large to show). */
  fileUrl?: (f: DiffFile) => string
}) {
  const [layout, setLayout] = useState<'unified' | 'split'>(() => (localStorage.getItem(LAYOUT_KEY) as 'split') ?? 'unified')
  const big = files.length > PAGE
  const [folded, setFolded] = useState<Set<string>>(() => new Set(files.filter(f => f.additions + f.deletions > (big ? LONG_IN_BIG : LONG) || f.status === 'removed').map(f => f.filename)))
  const [shown, setShown] = useState(PAGE)
  const totals = useMemo(() => files.reduce((t, f) => ({ add: t.add + f.additions, del: t.del + f.deletions }), { add: 0, del: 0 }), [files])
  const toggle = (name: string) => setFolded(s => { const n = new Set(s); if (n.has(name)) n.delete(name); else n.add(name); return n })
  if (!files.length) return <p className="muted">No changed files.</p>
  return (
    <div className="diff" data-layout={layout}>
      <div className="diff-bar">
        <span className="diff-total">{plural(files.length, 'file')} changed <span className="add">+{totals.add.toLocaleString()}</span> <span className="del">−{totals.del.toLocaleString()}</span></span>
        <span className="page-spacer" />
        <button type="button" className="link-btn" onClick={() => setFolded(folded.size === files.length ? new Set() : new Set(files.map(f => f.filename)))}>{folded.size === files.length ? 'Unfold all' : 'Fold all'}</button>
        <Segmented size="s" label="Layout" value={layout} onChange={v => { setLayout(v); localStorage.setItem(LAYOUT_KEY, v) }} options={[{ value: 'unified', label: 'Unified' }, { value: 'split', label: 'Split' }]} />
      </div>
      {big && <Dropdown size="s" label="Go to a file" placeholder={`Go to a file (${files.length})`} value={null} searchable icon={<FileSearch size={14} />}
        options={files.map(f => ({ value: f.filename, label: f.filename, description: `+${f.additions} −${f.deletions}` }))}
        onChange={name => {
          if (!name) return
          const at = files.findIndex(f => f.filename === name)
          setShown(n => Math.max(n, at + 1))
          setFolded(x => { const n = new Set(x); n.delete(name); return n })
          requestAnimationFrame(() => document.getElementById(fileId(name))?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
        }} />}
      {files.slice(0, shown).map(f => <FileDiff key={f.filename} file={f} layout={layout} open={!folded.has(f.filename)} onToggle={() => toggle(f.filename)} onComment={onComment}
        notes={notes.filter(n => n.path === f.filename)} url={fileUrl?.(f)} />)}
      {shown < files.length && <Button onClick={() => setShown(n => n + PAGE)}>Show {Math.min(PAGE, files.length - shown)} more files <span className="faint">({files.length - shown} left)</span></Button>}
    </div>
  )
}

function FileDiff({ file: f, layout, open, onToggle, onComment, notes, url }: { file: DiffFile; layout: 'unified' | 'split'; open: boolean; onToggle: () => void; onComment?: (at: LineRef) => void; notes: LineNote[]; url?: string }) {
  const hunks = useMemo(() => (open ? parsePatch(f.patch) : []), [open, f.patch])
  const Icon = ICON[f.status] ?? FilePen
  const notesAt = (line: DiffLine, side: 'LEFT' | 'RIGHT') => notes.filter(n => n.side === side && n.line === (side === 'LEFT' ? line.old : line.new))
  const comment = (line: DiffLine, side: 'LEFT' | 'RIGHT') => onComment && (
    <button type="button" className="diff-comment" aria-label={`Comment on line ${side === 'LEFT' ? line.old : line.new}`}
      onClick={() => onComment({ path: f.filename, line: (side === 'LEFT' ? line.old : line.new)!, side, position: line.position })}><MessageSquarePlus size={12} /></button>
  )
  const cells = (line: DiffLine | null, side: 'LEFT' | 'RIGHT') => line
    ? <><td className="diff-num">{side === 'LEFT' ? line.old : line.new}{comment(line, side)}</td><td className={`diff-code ${line.kind}`}><span className="diff-sign" aria-hidden="true">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>{line.text || ' '}</td></>
    : <><td className="diff-num empty" /><td className="diff-code empty" /></>
  const noteRow = (list: LineNote[], span: number) => list.length > 0 && <tr className="diff-notes" data-no-drag><td colSpan={span}>{list.map(n => <div key={n.id}>{n.render}</div>)}</td></tr>
  const fileNotes = notes.filter(n => n.line === null)
  const none = <p className="diff-none muted">{f.status === 'renamed' && !f.additions && !f.deletions ? 'Renamed without changes.' : <>A binary file, or too big a change to show here.{url && <> <a href={url} target="_blank" rel="noreferrer">See it on GitHub</a></>}</>}</p>
  const repo = url && /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/blob\//.exec(url)?.[1]
  const picture = repo && f.sha && !f.patch && isPicture(f.filename) ? { repo, sha: f.sha, name: f.filename } : null
  return (
    <section className="diff-file" id={fileId(f.filename)} data-open={open || undefined}>
      <header className="sticky-head">
        <button type="button" className="diff-file-head" aria-expanded={open} onClick={onToggle}>
          <ChevronRight size={14} className="diff-chevron" />
          <Icon size={14} className={`diff-status ${TONE[f.status] ?? ''}`} aria-label={f.status} />
          <span className="diff-name">{f.previous && f.previous !== f.filename ? <><span className="faint">{f.previous} → </span>{f.filename}</> : f.filename}</span>
          <span className="diff-count"><span className="add">+{f.additions}</span> <span className="del">−{f.deletions}</span></span>
        </button>
      </header>
      {open && (picture ? <RepoImage {...picture}>{none}</RepoImage> : !f.patch ? none : (
        <ScrollArea axis="both" draggable className="diff-scroll-area" innerClassName="diff-scroll" role="region" aria-label={`Changes in ${f.filename}`}>
          <table className="diff-table">
            {/* Fixed columns take their widths from here: the first row is a hunk line across all of them. */}
            {layout === 'split' && <colgroup><col className="diff-num-col" /><col /><col className="diff-num-col" /><col /></colgroup>}
            <tbody>
              {hunks.map((h, i) => (
                <React.Fragment key={i}>
                  <tr className="diff-hunk"><td colSpan={layout === 'split' ? 4 : 3}><div className="fade-end">@@ −{h.oldStart} +{h.newStart} @@ {h.header}</div></td></tr>
                  {layout === 'split'
                    ? splitRows(h.lines).map((r, k) => (
                      <React.Fragment key={k}>
                        <tr>{cells(r.left, 'LEFT')}{cells(r.right, 'RIGHT')}</tr>
                        {noteRow([...(r.left?.kind === 'del' ? notesAt(r.left, 'LEFT') : []), ...(r.right ? notesAt(r.right, 'RIGHT') : [])], 4)}
                      </React.Fragment>))
                    : h.lines.map((l, k) => (
                      <React.Fragment key={k}>
                        <tr>
                          <td className="diff-num">{l.old}</td>
                          <td className="diff-num">{l.new}{comment(l, l.kind === 'del' ? 'LEFT' : 'RIGHT')}</td>
                          <td className={`diff-code ${l.kind}`}><span className="diff-sign" aria-hidden="true">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}</span>{l.text || ' '}</td>
                        </tr>
                        {noteRow(notesAt(l, l.kind === 'del' ? 'LEFT' : 'RIGHT'), 3)}
                      </React.Fragment>))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      ))}
      {open && fileNotes.length > 0 && <div className="diff-file-notes">{fileNotes.map(n => <div key={n.id}>{n.render}</div>)}</div>}
    </section>
  )
}
