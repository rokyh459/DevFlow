import { openInspect } from '@devflow/core/inspect/open'
import { SCRIPT, stillOpen } from '@devflow/core/inspect/scripts'
import type { WorkerPart } from '@devflow/core/modules/worker'

/** A panel takes its scripts out as it closes. One that couldn't, because Chrome ended it, is seen here. */
async function tidy() {
  const left = (await globalThis.chrome?.scripting?.getRegisteredContentScripts() ?? []).map(s => s.id).filter(id => id.startsWith(SCRIPT))
  for (const id of left) if (!await stillOpen(Number(id.split(':')[2]))) await chrome.scripting.unregisterContentScripts({ ids: [id] })
}

export const inspectWorker: WorkerPart = {
  menu: [{
    module: 'inspect', id: 'inspect', title: 'Inspect this page',
    contexts: ['page', 'selection', 'link', 'image'], documentUrlPatterns: ['http://*/*', 'https://*/*'],
    first: tab => { if (tab.id !== undefined) void openInspect(tab.id).catch(e => console.warn('[DevFlow] inspect:', (e as Error).message)) },
  }],
  tick: [{ module: 'inspect', name: 'inspect', run: tidy }],
}
