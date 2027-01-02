import { requestRepoActions, waitForApproval } from '../../actions/repoActions'
import { WAIT_MS } from './ids'
import { answer } from './tell'
import type { Agent } from './types'

/** Asks the person for what an agent may not do by itself, and waits a while for the answer. */
export async function askPerson(changes: { action: string; input: unknown }[], agent: Agent) {
  const out = await requestRepoActions(changes, { agent: agent.name, session: agent.session })
  return out.state === 'done' ? { status: 'done', results: out.results, summary: out.summary } : answer(await waitForApproval(out.approvalId, WAIT_MS))
}
