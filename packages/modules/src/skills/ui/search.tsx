import { GraduationCap } from 'lucide-react'
import { cachedLibrary } from '@devflow/core/skills/library'
import { connectedRepos } from '@devflow/core/skills/prefs'
import { navigate } from '@devflow/kit/routing/router'
import type { Entry } from '@devflow/kit/registry/search'
import { skillPath } from './shared'

/** Of the connected skills repos, as they were read last. */
export async function skillEntries(): Promise<Entry[]> {
  const libraries = await Promise.all((await connectedRepos()).map(r => cachedLibrary(r.fullName, r.branch)))
  return libraries.flatMap(lib => (lib?.skills ?? []).map((s): Entry => ({ id: `skill-${lib!.repo}:${s.name}`, label: s.name, body: s.description, keys: ['skill'], hint: lib!.repo, icon: <GraduationCap size={15} />, group: 'Skills', open: () => navigate(skillPath(lib!.repo, s.name)) })))
}
