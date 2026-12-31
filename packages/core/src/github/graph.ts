/*
 * A commit graph like `git log --graph`: each commit sits in a lane, and lines join it to the commits it was made
 * on. Laid out row by row from newest to oldest, so a page more of commits only adds rows.
 */

export interface Edge { from: number; to: number }
export interface GraphRow {
  /** The lane the commit sits in. */
  lane: number
  /** The top half of the row: from lanes at the top edge to the commit or straight down. */
  top: Edge[]
  /** The bottom half: from the commit (or straight down) to lanes at the bottom edge. */
  bottom: Edge[]
  /** A merge: made on more than one commit. */
  merge: boolean
}

export function layoutGraph(commits: { sha: string; parents?: string[] }[]): { rows: GraphRow[]; lanes: number } {
  let lanes: (string | null)[] = []
  let widest = 1
  const rows = commits.map(c => {
    let lane = lanes.indexOf(c.sha)
    const expected = lane !== -1
    if (!expected) { lane = lanes.indexOf(null); if (lane === -1) lane = lanes.length; lanes[lane] = c.sha }
    const before = lanes.slice()
    const top: Edge[] = []
    before.forEach((s, j) => {
      if (!s) return
      if (s !== c.sha) top.push({ from: j, to: j })
      else if (j !== lane || expected) top.push({ from: j, to: lane })
    })
    const after = before.map(s => (s === c.sha ? null : s))
    const bottom: Edge[] = []
    const parents = c.parents ?? []
    parents.forEach((p, i) => {
      let k = after.indexOf(p)
      if (k === -1) {
        k = i === 0 && after[lane] === null ? lane : after.indexOf(null)
        if (k === -1) k = after.length
        after[k] = p
      }
      bottom.push({ from: lane, to: k })
    })
    after.forEach((s, j) => { if (s && before[j] === s) bottom.push({ from: j, to: j }) })
    while (after.length && after[after.length - 1] === null) after.pop()
    widest = Math.max(widest, before.length, after.length, lane + 1)
    lanes = after
    return { lane, top, bottom, merge: parents.length > 1 }
  })
  return { rows, lanes: widest }
}
