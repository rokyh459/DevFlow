import { reportBug } from './bug'
import type { WorkerPart } from '@devflow/core/modules/worker'

export const captureWorker: WorkerPart = {
  menu: [{
    module: 'capture', id: 'bug', title: 'Report a bug on this page',
    contexts: ['page', 'selection', 'link', 'image'], documentUrlPatterns: ['http://*/*', 'https://*/*', 'file:///*'],
    chosen: (info, tab) => reportBug(tab, info.pageUrl),
  }],
}
