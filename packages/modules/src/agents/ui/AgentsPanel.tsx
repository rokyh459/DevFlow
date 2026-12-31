import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { getRepoAction } from '@devflow/core/actions/repoActions'
import { listGrants, setGrants, type Grant } from '@devflow/core/actions/repo/grants'
import { useNow } from '@devflow/kit/data/format'
import { useProjects } from '@devflow/kit/data/hooks'
import { Button } from '@devflow/ui'
import { SetGroup, SetNote, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { AgentConnect } from './AgentConnect'

/** Settings › AI agents. */
export function AgentsPanel() {
  const projects = useProjects() ?? []
  const [grants, setList] = useState<Grant[]>([])
  const now = useNow(20_000)
  useEffect(() => { listGrants().then(setList) }, [now])
  const revoke = async (g: Grant) => {
    await setGrants((await listGrants()).filter(x => !(x.projectId === g.projectId && x.repo === g.repo && x.action === g.action)))
    setList(await listGrants())
  }
  return (
    <SetSection id="agents" title="AI agents" description="They ask before changing a GitHub repo.">
      <AgentConnect />
      {grants.length > 0 && <SetGroup title="Allowed without asking">{grants.map(g => (
        <SetRow key={g.projectId + g.action} title={getRepoAction(g.action)?.title ?? g.action} hint={`${projects.find(p => p.id === g.projectId)?.name ?? g.repo} · ${Math.max(1, Math.ceil((g.until - now) / 60_000))} min left`}>
          <Button size="s" icon={<X size={13} />} onClick={() => revoke(g)}>Stop</Button>
        </SetRow>))}
      </SetGroup>}
      <SetNote>Only covers DevFlow’s own tools, not an agent’s <code>git</code>, <code>gh</code> or browser.</SetNote>
    </SetSection>
  )
}
