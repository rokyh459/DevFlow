import { execute } from '@devflow/core/actions/registry'
import { isOn } from '@devflow/core/modules/flags'
import type { WorkerPart } from '@devflow/core/modules/worker'
import { dated } from './actions/passwords'
import { dueAhead, dueSource } from './notify'

/** It has no key. Only what an agent asks for is opened here, with one borrowed from an open page (agent.ts). */
export const passwordsWorker: WorkerPart = { notices: [{ module: 'passwords.reminders', name: 'passwords', now: () => dueSource(), ahead: dueAhead }] }

/** Turned off here or on another device, also while locked, and with all of Passwords: the days that are readable go. */
export async function noDates() {
  if (!isOn('passwords.reminders') && await dated().count()) await execute('passwords.undated', {}, { via: 'system' })
}
