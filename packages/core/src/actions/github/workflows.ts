import { z } from 'zod'
import { base, define, path, text } from './kit'

define({
  name: 'run.rerun', title: 'Re-run a workflow run', description: 'Run a workflow run again: all its jobs, or only those that failed (failedOnly), or one job (jobId).',
  input: z.object({ ...base, id: z.number().int(), failedOnly: z.boolean().default(false), jobId: z.number().int().optional(), debug: z.boolean().default(false) }).strict(),
  preview: i => ({ title: i.jobId ? `Re-run a job of run ${i.id}` : `Re-run ${i.failedOnly ? 'the failed jobs of ' : ''}run ${i.id}`, details: i.debug ? text('Logs', 'With debug logging') : [] }),
  async run(i, env) {
    const at = i.jobId ? `${path(env)}/actions/jobs/${i.jobId}/rerun` : `${path(env)}/actions/runs/${i.id}/${i.failedOnly ? 'rerun-failed-jobs' : 'rerun'}`
    await env.gh.call('POST', at, { enable_debug_logging: i.debug })
    return { result: { id: i.id }, summary: `Started run ${i.id} again` }
  },
})

define({
  name: 'run.cancel', title: 'Cancel a workflow run', description: 'Stop a workflow run that is queued or running.',
  input: z.object({ ...base, id: z.number().int() }).strict(),
  preview: i => ({ title: `Cancel run ${i.id}`, details: [] }),
  async run(i, env) {
    await env.gh.call('POST', `${path(env)}/actions/runs/${i.id}/cancel`)
    return { result: { id: i.id }, summary: `Cancelled run ${i.id}` }
  },
})

define({
  name: 'run.delete', title: 'Delete a workflow run', description: 'Delete a finished workflow run and its logs. Always asks.',
  input: z.object({ ...base, id: z.number().int() }).strict(),
  always: () => true,
  preview: i => ({ title: `Delete run ${i.id} and its logs`, details: [] }),
  async run(i, env) {
    await env.gh.call('DELETE', `${path(env)}/actions/runs/${i.id}`)
    return { result: { id: i.id }, summary: `Deleted run ${i.id}` }
  },
})

define({
  name: 'workflow.dispatch', title: 'Run a workflow', description: 'Start a workflow that can be run by hand (workflow_dispatch), on a branch or tag, with its inputs.',
  input: z.object({ ...base, workflow: z.union([z.number().int(), z.string().min(1)]).describe('Its id or file name (ci.yml)'), ref: z.string().min(1), inputs: z.record(z.string(), z.string()).default({}) }).strict(),
  preview: i => ({ title: `Run workflow ${i.workflow} on ${i.ref}`, details: Object.entries(i.inputs).map(([k, v]) => ({ label: k, text: v || '(empty)' })) }),
  async run(i, env) {
    await env.gh.call('POST', `${path(env)}/actions/workflows/${encodeURIComponent(String(i.workflow))}/dispatches`, { ref: i.ref, inputs: i.inputs })
    return { result: { workflow: i.workflow }, summary: `Started workflow ${i.workflow} on ${i.ref}` }
  },
})

define({
  name: 'workflow.enable', title: 'Turn a workflow on or off', description: 'Turn a workflow off (enabled: false) so nothing starts it, or on again.',
  input: z.object({ ...base, workflow: z.union([z.number().int(), z.string().min(1)]), enabled: z.boolean(), name: z.string().optional() }).strict(),
  preview: i => ({ title: `Turn ${i.enabled ? 'on' : 'off'} workflow ${i.name ?? i.workflow}`, details: [] }),
  async run(i, env) {
    await env.gh.call('PUT', `${path(env)}/actions/workflows/${encodeURIComponent(String(i.workflow))}/${i.enabled ? 'enable' : 'disable'}`)
    return { result: { workflow: i.workflow }, summary: `Turned ${i.enabled ? 'on' : 'off'} workflow ${i.name ?? i.workflow}` }
  },
})
