import { emitChange } from '../events'
import { newId, nowIso } from '../model/ids'
import { ActionError, formatIssues, logActivity } from '../actions/registry'
import { addGateSource, type GateItem } from '../actions/repoActions'
import { agentAccess, getGoogle } from './auth'
import { SERVICES } from './config'
import './actions/calendar'
import './actions/mail'
import './actions/drive'
import './actions/docs'
import './actions/sheets'
import './actions/slides'
import './actions/photos'
import { defs } from './actions/define'

/*
 * Changes in a connected Google service. Like repo changes they can't be undone from DevFlow, so an agent's
 * go through the gate: what will happen is shown word for word, a person allows it (once, or this kind for
 * an hour), then it runs. Sending mail, deleting and inviting people always ask.
 */

/* ── Into the gate ── */

export const listGoogleActions = () => [...defs.values()]

addGateSource({
  owns: name => defs.has(name),
  names: () => [...defs.keys()],
  async prepare(name, raw, via, actor): Promise<GateItem> {
    const def = defs.get(name)!
    const account = await getGoogle()
    const service = def.anyFile && !account?.services.includes(def.service) ? 'docs' : def.service
    if (!account?.services.includes(service)) throw new ActionError(`${SERVICES[def.service].label} isn’t connected. The person can connect it in Settings → Connections.`, 'conflict')
    if (via === 'agent' && agentAccess(account, service) !== 'ask') throw new ActionError(`The person hasn’t allowed agents to change ${SERVICES[service].label}.`, 'conflict')
    const parsed = def.input.safeParse(raw ?? {})
    if (!parsed.success) throw new ActionError(`${name}: ${formatIssues(parsed.error)}`)
    // The person sees what they click on; only an agent's change has to be described first.
    const { title, details } = via === 'agent' ? await def.preview(parsed.data) : { title: def.title, details: [] }
    const scope = SERVICES[service].label
    return {
      name, input: parsed.data, title, details, always: def.always?.(parsed.data) ?? false, projectId: null, scope,
      async perform() {
        const out = await def.run(parsed.data)
        if (via === 'agent' || !def.minor) {
          await logActivity({ id: newId(), at: nowIso(), actor, via, action: `google:${name}`, summary: out.summary, projectId: null, targets: [] })
          emitChange('activity')
        }
        return out
      },
    }
  },
})
