import type { WorkerPart } from '@devflow/core/modules/worker'
import { watchDeployments } from './watch'

export const deploymentsWorker: WorkerPart = {
  tick: [{ module: 'deployments.watch', name: 'deployments', run: watchDeployments }],
}
