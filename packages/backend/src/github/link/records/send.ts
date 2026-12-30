import { type Peer, type Item, BATCH } from './types'

export function sendRows(peer: Peer, ws: string, rows: Item[]) {
  let batch: Item[] = [], size = 0
  for (const r of rows) {
    const n = JSON.stringify(r.row)?.length ?? 4
    if (batch.length && size + n > BATCH) { peer.send({ type: 'rec', ws, op: 'rows', rows: batch }); batch = []; size = 0 }
    batch.push(r); size += n
  }
  if (batch.length) peer.send({ type: 'rec', ws, op: 'rows', rows: batch })
}
