import { create } from 'zustand'
import { db } from '../database/db'
import type { Doc } from '../core/model/schemas'
import { requestBackup } from '../core/sync/backup'
import { filePath } from '../core/sync/files'
import { useUi } from './state'

/*
 * Files on their way somewhere, from the moment they're picked: listed with their progress in the
 * bottom right corner (Corner.tsx), whatever page is open.
 */

export type UploadStep = 'waiting' | 'fetching' | 'compressing' | 'drive' | 'photos' | 'saving' | 'backup'
export interface Upload { id: number; name: string; size: number; step: UploadStep; /** 0 to 1; null when there is no telling. */ progress: number | null; abort: AbortController }

export const useUploads = create<{ list: Upload[] }>(() => ({ list: [] }))
let lastId = 0

/** One file's way through: say what is happening to it, and `done` whatever the end is. */
export class Sending {
  private id = ++lastId
  private abort = new AbortController()
  constructor(name: string, size = 0) {
    useUploads.setState(s => ({ list: [...s.list, { id: this.id, name, size, step: 'waiting', progress: null, abort: this.abort }] }))
  }
  get signal() { return this.abort.signal }
  /** Moves on to a step; throws when the person cancelled in the meantime. `size` when it changed (compressed). */
  to(step: UploadStep, size?: number) {
    this.signal.throwIfAborted()
    this.patch({ step, progress: null, ...(size === undefined ? {} : { size }) })
  }
  progress = (share: number) => this.patch({ progress: share })
  /** For an upload to Google: how far it is, and the way to stop it. */
  get watch() { return { onProgress: this.progress, signal: this.signal } }
  done() { useUploads.setState(s => ({ list: s.list.filter(u => u.id !== this.id) })) }
  private patch(p: Partial<Upload>) { useUploads.setState(s => ({ list: s.list.map(u => (u.id === this.id ? { ...u, ...p } : u)) })) }
}

/** How long a file's row waits for the backup. The file is safe here by then, and the sidebar says how the backup is doing. */
const PATIENCE_MS = 3 * 60_000

/** Files just attached to the GitHub backup: sent there now rather than with the next backup, their rows staying until they are. */
export async function backUpFiles(sent: { doc: Doc; row: Sending }[]) {
  if (!sent.length) return
  try {
    const config = await db.backup.get('backup')
    if (!config || config.paused) return // the sidebar says so
    for (const { row } of sent) row.to('backup')
    const missing = async () => (await db.syncBase.bulkGet(sent.map(s => filePath(s.doc)))).some(b => !b)
    // A backup that was already running may have started before these were here: then once more.
    for (let n = 0; n < 2 && await missing(); n++) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const r = await Promise.race([requestBackup(), new Promise<null>(ok => { timer = setTimeout(ok, PATIENCE_MS, null) })]).finally(() => clearTimeout(timer))
      if (!r) { useUi.getState().toast({ text: `${sent.length === 1 ? `${sent[0].doc.title} is` : `${sent.length} files are`} saved on this computer. The backup is taking long and goes on by itself: Settings → Backup says when it is done.` }); return }
      if (!r.ok) { useUi.getState().toast({ text: `${sent.length === 1 ? `${sent[0].doc.title} is` : `${sent.length} files are`} saved on this computer, but not backed up yet: ${r.error}`, tone: 'error' }); return }
    }
  } finally { for (const { row } of sent) row.done() }
}
