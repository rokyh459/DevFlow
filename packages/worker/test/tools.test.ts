import { expect, it, vi } from 'vitest'
import { agentTools, runTool } from '@devflow/core/agent/tools'
import { addModuleTools } from '@devflow/modules/system/agent'
import '../../../tests/support/helpers'

it('an agent’s tools hold the modules’ tools, and backing up runs the sync it was given', async () => {
  const sync = vi.fn(async () => ({ pulled: 0, pushed: 1, conflicts: 0, rejected: 0 }))
  const bare = agentTools({ openPage: () => {}, sync, addTools: () => {} }), tools = agentTools({ openPage: () => {}, sync, addTools: addModuleTools })
  const names = tools.map(t => t.name)
  expect(names).toEqual(expect.arrayContaining(['routine_get', 'routine_write', 'expenses_get', 'expenses_write', 'backup_now']))
  const ofModules = ['file_sources', 'file_link', 'file_changes', 'doc_file', 'page_audit', 'credentials', 'credentials_write', 'deployments', 'deployment_place_write', 'deployment_add']
  expect(bare.map(t => t.name)).toEqual(names.filter(n => !/^(routine|expenses)_/.test(n) && !ofModules.includes(n)))
  await runTool(tools, 'backup_now', {}, { name: 'Claude Code', session: 's' })
  expect(sync).toHaveBeenCalledOnce()
})
