import React from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { isOn } from '@devflow/core/modules/flags'
import { AGENTS_MAY, entryOf, type AgentMay } from '@devflow/core/secrets/entry'
import { envsEntry } from '@devflow/core/secrets/envs'
import { Button, Popover, Switch } from '@devflow/ui'
import { saveEntry } from '../../store/entries'
import { saving, type PasswordData } from '../data'
import { askMaster } from '../MasterForms'
import { ofProject } from './data'

const SAYS: Record<AgentMay, string> = { read: 'Read values', add: 'Add', change: 'Change', delete: 'Delete' }

/** What agents may do with this project's credentials (agent.ts). Allowing more asks for the master password: an agent that works in this browser hasn't got that. */
export function AgentsSwitch({ data, projectId }: { data: PasswordData; projectId: string }) {
  const mine = data.items.filter(i => i.projectId === projectId), there = envsEntry(mine), may = there?.entry.agentsMay ?? []
  if (!isOn('agents')) return null
  // From what is saved by then, not from what this was drawn with.
  const save = (next: (now: readonly AgentMay[]) => readonly AgentMay[]) => saving(() => saveEntry(there?.id ?? null, projectId, now => {
    const entry = now ?? entryOf({ type: 'environments', title: 'Environments', names: [...ofProject(data, projectId).envs] }), on = next(entry.agentsMay)
    return { ...entry, agentsMay: AGENTS_MAY.filter(m => on.includes(m)) }
  }))
  const allow = (more: readonly AgentMay[]) => askMaster('Let agents use these', () => save(now => [...now, ...more]))
  return (
    <div className="pw-agents">
      <Switch label="Agents can use these" checked={may.length > 0} onChange={on => { if (on) allow(AGENTS_MAY); else void save(() => []) }}>Agents can use these</Switch>
      {/* Always there and as wide, also when it is off: or the switch moves under the pointer. */}
      <Popover label="What agents can do" width="14rem" trigger={p => <Button size="s" className="pw-agents-what" icon={<SlidersHorizontal size={14} />} aria-label="What agents can do" {...p}>
        {!may.length ? 'None' : may.length === AGENTS_MAY.length ? 'All' : `${may.length} of ${AGENTS_MAY.length}`}</Button>}>
        {close => <div className="pw-agents-may">{AGENTS_MAY.map(m => (
          <Switch key={m} label={SAYS[m]} checked={may.includes(m)} onChange={on => { if (on) { close(); allow([m]) } else void save(now => now.filter(x => x !== m)) }}>{SAYS[m]}</Switch>
        ))}</div>}
      </Popover>
    </div>
  )
}
