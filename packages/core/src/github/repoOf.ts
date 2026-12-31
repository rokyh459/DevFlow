import { isOn } from '../modules/flags'
import type { Project } from '../model/schemas'

/** The repo of a project, for what shows it or reads it. None while Project repos is off; the project keeps it. */
export const repoOf = (project: Pick<Project, 'repo'> | null | undefined) => (project?.repo && isOn('github.repos') ? project.repo : null)
