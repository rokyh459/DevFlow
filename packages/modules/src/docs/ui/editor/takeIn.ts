import type { JSONContent } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { docToMarkdown, markdownToDoc } from '@devflow/kit/editor/convert'

/*
 * A change made somewhere else, put into a doc that is open here: only the blocks it changed are replaced. The rest stay
 * the very same blocks, so a drawing being worked on stays open, and the caret stays where it was.
 */

/** Which of `a` and `b` are the same, in order: pairs of indexes. */
function same(a: string[], b: string[]): [number, number][] {
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && start < endB && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  const n = endA - start, m = endB - start
  const long = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) long[i][j] = a[start + i] === b[start + j] ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1])
  const out: [number, number][] = Array.from({ length: start }, (_, i) => [i, i])
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[start + i] === b[start + j]) out.push([start + i++, start + j++])
    else if (long[i + 1][j] >= long[i][j + 1]) i++
    else j++
  }
  for (let i = endA, j = endB; i < a.length; i++, j++) out.push([i, j])
  return out
}

export interface Change { /** Blocks of mine that go. */ from: number; to: number; /** Blocks of theirs that come in their place. */ put: [number, number] }
/**
 * What was changed from `base` to `theirs`, as places in `mine`. Null when a block they changed was changed here too, so
 * there is no telling which to keep.
 */
export function changesFor(base: string[], mine: string[], theirs: string[]): Change[] | null {
  const at = new Map(same(base, mine)), out: Change[] = []
  let b = 0, t = 0
  for (const [nb, nt] of [...same(base, theirs), [base.length, theirs.length] as [number, number]]) {
    if (nb > b || nt > t) {
      const put: [number, number] = [t, nt]
      if (nb > b) {
        const from = at.get(b)
        if (from === undefined) return null
        for (let i = b; i < nb; i++) if (at.get(i) !== from + i - b) return null
        out.push({ from, to: from + nb - b, put })
      } else {
        // Only new blocks: after the one they follow, or before the one they precede.
        const after = b > 0 ? at.get(b - 1) : undefined, before = b < base.length ? at.get(b) : undefined
        const from = after !== undefined ? after + 1 : before ?? (mine.length ? null : 0)
        if (from === null) return null
        out.push({ from, to: from, put })
      }
    }
    b = nb + 1; t = nt + 1
  }
  return out
}

const textOf = (block: JSONContent) => docToMarkdown({ type: 'doc', content: [block] } as never).trim()
const blocksOf = (body: string) => ((markdownToDoc(body) as JSONContent).content ?? []).map(json => ({ json, text: textOf(json) })).filter(b => b.text)

/** The transaction that takes in what changed from `base` to `theirs`, or null when the same blocks were changed here. */
export function takeIn(state: EditorState, base: string, theirs: string): Transaction | null {
  // What isn't in the text (an empty line, a drawing nothing is drawn in yet) takes no part, so it is left alone.
  const mine: { from: number; to: number; text: string }[] = []
  state.doc.forEach((node: PMNode, from: number) => { const text = textOf(node.toJSON()); if (text) mine.push({ from, to: from + node.nodeSize, text }) })
  const now = blocksOf(theirs)
  const changes = changesFor(blocksOf(base).map(b => b.text), mine.map(b => b.text), now.map(b => b.text))
  if (!changes) return null
  const tr = state.tr
  try {
    // From the end, so the places before stay right.
    for (const { from, to, put } of changes.reverse()) {
      const nodes = now.slice(...put).map(b => state.schema.nodeFromJSON(b.json))
      for (let i = to - 1; i > from; i--) tr.delete(mine[i].from, mine[i].to)
      const at = from < mine.length ? mine[from].from : mine.length ? mine[mine.length - 1].to : 0
      if (to > from) { if (nodes.length) tr.replaceWith(at, mine[from].to, nodes); else tr.delete(at, mine[from].to) }
      else tr.insert(from > 0 ? mine[from - 1].to : at, nodes)
    }
    tr.doc.check()
  } catch { return null }
  return tr.setMeta('addToHistory', false).setMeta('preventUpdate', true)
}
