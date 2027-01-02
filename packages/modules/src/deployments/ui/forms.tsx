import { Rocket, Server } from 'lucide-react'
import { envFor, platformFor, PLATFORMS } from '@devflow/core/deployments/places'
import type { GhDeploy } from '@devflow/core/deployments/github'
import { environmentsOf } from '@devflow/core/model/environments'
import type { Deploy, Place, Project } from '@devflow/core/model/schemas'
import { act } from '@devflow/kit/data/hooks'
import { openForm } from '@devflow/kit/forms/FormDialog'

/** What GitHub says of one of its environments, for a place that is made from it. */
export const fromGitHub = (project: Project, github: string, last?: GhDeploy): Partial<Place> => ({
  name: project.name, github, environment: envFor(github, environmentsOf(project))?.id, platform: platformFor(last?.who ?? null, github), url: last?.site ?? '', branch: last?.branch ?? '',
})

/** `onGitHub`: the names of the repo's environments there. */
export function placeForm(project: Project, onGitHub: readonly string[], given: Partial<Place>) {
  const envs = environmentsOf(project), there = given.id, platforms = given.platform && !PLATFORMS.some(p => p === given.platform) ? [given.platform, ...PLATFORMS] : PLATFORMS
  const names = given.github && !onGitHub.includes(given.github) ? [given.github, ...onGitHub] : onGitHub
  openForm({
    title: there ? 'Edit place' : 'New place', icon: <Server size={16} />, submitLabel: there ? 'Save' : 'Add',
    fields: [
      { key: 'name', label: 'Name', required: true, initial: given.name, placeholder: 'Website' },
      { key: 'environment', label: 'Environment', type: 'select', required: true, half: true, initial: given.environment, options: envs.map(e => ({ value: e.id, label: e.name })) },
      { key: 'platform', label: 'Platform', type: 'select', half: true, initial: given.platform, options: platforms },
      { key: 'url', label: 'Address', initial: given.url, placeholder: 'example.com' },
      { key: 'repo', label: 'Repo', half: true, initial: given.repo, placeholder: project.repo || 'owner/name' },
      { key: 'branch', label: 'Branch', half: true, initial: given.branch, placeholder: 'main' },
      ...(names.length ? [{ key: 'github', label: 'Deploys on GitHub', type: 'select' as const, initial: given.github, options: names }] : []),
      { key: 'how', label: 'How to deploy', type: 'textarea', initial: given.how, info: 'Markdown works.' },
    ],
    onSubmit: async v => { await (there ? act('place.update', { id: there, ...v }, { throws: true }) : act('place.create', { projectId: project.id, ...v }, { quiet: true, throws: true })) },
  })
}

const pad = (n: number) => String(n).padStart(2, '0')
/** One that nobody else knows of, or that was written down wrong. */
export function deployForm(project: Project, places: readonly Place[], given: Partial<Deploy> = {}) {
  const at = given.at ? new Date(given.at) : new Date(), envs = environmentsOf(project), there = given.id
  openForm({
    title: there ? 'Edit deploy' : 'New deploy', icon: <Rocket size={16} />, submitLabel: there ? 'Save' : 'Add',
    fields: [
      { key: 'version', label: 'Version', required: true, initial: given.version, placeholder: '1.4.0', half: true },
      { key: 'result', label: 'Result', type: 'select', required: true, half: true, initial: given.result ?? 'succeeded',
        options: [{ value: 'succeeded', label: 'Succeeded' }, { value: 'failed', label: 'Failed' }] },
      { key: 'placeId', label: 'Place', type: 'select', required: true, half: true, initial: given.placeId ?? places[0]?.id,
        options: places.map(p => ({ value: p.id, label: p.name, description: envs.find(e => e.id === p.environment)?.name })) },
      { key: 'day', label: 'When', type: 'date', half: true, timeKey: 'time',
        initial: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`, initialTime: `${pad(at.getHours())}:${pad(at.getMinutes())}` },
      { key: 'url', label: 'Link', initial: given.url, placeholder: 'example.com/release' },
      { key: 'note', label: 'Note', type: 'textarea', initial: given.note },
    ],
    onSubmit: async ({ day, time, ...v }) => {
      const input = { ...v, at: (day ? new Date(`${day}T${time || '00:00'}`) : new Date()).toISOString() }
      await (there ? act('deploy.update', { id: there, ...input }, { throws: true }) : act('deploy.create', { projectId: project.id, ...input }, { quiet: true, throws: true }))
    },
  })
}
