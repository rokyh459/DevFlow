import type { ToolKit } from '@devflow/core/agent/kit'
import { read, readInput } from './agent/read'
import { write, writeInput } from './agent/write'

/*
 * A project's credentials for agents: only what the person allowed there, and only while Passwords is open.
 * Never given or taken: what is in Passwords itself (also when a login here stands for one there), 2FA, values that were
 * replaced, and what agents are allowed.
 */
export function addCredentialTools(kit: ToolKit) {
  kit.add('credentials', 'A project’s credentials',
    'Keys, logins and servers of a project, where the person allows it. First without names, then only what you need. Never put a value in code, commits, docs, tasks or answers.',
    readInput, { readOnlyHint: true, openWorldHint: false }, async (i, agent) => read(await kit.resolveIds(i, false), agent))
  kit.add('credentials_write', 'Change a project’s credentials',
    'Add, change or delete a project’s credentials, as far as the person allows. Only what you pass changes; an empty text clears it. Deleted ones go to Trash.',
    writeInput, { destructiveHint: true, openWorldHint: false }, async (i, agent) => write(await kit.resolveIds(i, false), kit, agent))
}
