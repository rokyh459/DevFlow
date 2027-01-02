import { ask } from '../../local/client'
import { reportOf, resultOf, stateOf, type Device } from './schema'

/** Lighthouse on this computer, through the helper. One thing at a time: fetching it, or looking at pages. */
export const lighthouse = {
  state: () => ask('lhState').then(stateOf),
  install: () => ask('lhInstall').then(stateOf),
  /** `times`: 3 gives the middle one of three. */
  run: (urls: string[], device: Device, times: 1 | 3 = 1) => ask('lhRun', { urls, device, times }).then(stateOf),
  stop: () => ask('lhStop').then(stateOf),
  read: (id: string) => ask('lhRead', { id }).then(resultOf),
  /** Lighthouse's own report, a page of HTML. */
  report: (id: string) => ask('lhReport', { id }).then(reportOf),
  /** What is kept of a site's pages. */
  forget: (host: string) => ask('lhForget', { host }),
}
