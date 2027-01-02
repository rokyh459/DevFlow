import type { ComponentType } from 'react'
import type { Doc, Project, Task } from '@devflow/core/model/schemas'
import type { RepoSnapshot } from '@devflow/core/github/repo'
import type { Scope } from '../data/hooks'
import type { Entry, Source } from './search'
import type { SettingFind } from '../settings/find'

/*
 * What a module gives to the pages. Every entry says which module or part it belongs to, and is only used while that is
 * on. Types only: the list is in modules/system/ui.ts, and registry.ts holds it. For the worker: core/modules/worker.ts.
 */

type Of<T> = { module: string } & T
type Load<P = object> = () => Promise<ComponentType<P>>

export interface HomeProps { projects: Project[]; repos: RepoSnapshot[] }
export interface ProjectCode { where: 'existing' | 'new' | 'none'; repo: string | null }
export interface ProjectCodeProps { value: ProjectCode; slug: string; onChange(code: ProjectCode): void }
export interface ProjectFolderProps { value: string; error?: string; onChange(path: string): void }
export interface ProjectDataProps { project: Project; ready: boolean; row: HTMLElement | null }

/** For the pages. Everything heavy is behind an import(), so a module costs a page nothing until it is used. */
export interface UiPart {
  /** The page of `#/<section>` and what is under it. */
  pages?: Record<string, Load>
  /** The page of one thing in such a section, `#/<section>/<id>`. `slots`: places on it whose code comes along. */
  onePage?: Record<string, { load: Load<{ id: string }>; slots?: ('projectHead' | 'projectAside')[] }>
  /** What the phone shows instead: `<section>`, and `<section>/*` for one thing in it. */
  phonePages?: Record<string, Load<{ id: string }>>
  /** What its commands do. Which there are, and whose: core/shortcuts/commands.ts and the catalog. */
  commands?: Record<string, (about?: string) => unknown>
  /** Its section of Settings. */
  settings?: Record<string, Load>
  /** Its settings, for the search: each says which section, and which tab of it, it is on. */
  settingsFind?: Of<{ items: SettingFind[] }>[]
  /** A card on Home, under the four numbers. */
  home?: Of<{ load: Load }>[]
  /** Something in the bottom right corner of every page. */
  corner?: Of<{ load: Load }>[]
  /** In the menu of a task that is still open. `value` is also the command's: `task.<value>`. */
  taskActions?: Of<{ value: string; label: string; icon: ComponentType<{ size?: number }>; run(task: Pick<Task, 'id' | 'title'>): unknown }>[]
  /** What the search finds of it on this device. The code first, so that what is read after it can be followed. */
  search?: Of<{ load(): Promise<() => Promise<Entry[]>> }>[]
  /** What the search asks over the network, once there are words. */
  online?: Of<{ load(): Promise<Source[]> }>[]
  /** Offered under the results: the same words, looked for in more of it. */
  searchMore?: Of<{ id: string; label(term: string): string; icon: ComponentType<{ size?: number }>; open(term: string): unknown }>[]
  /** Home, beside what is late; at the end of its first column; and across the page under all of it. */
  homeSide?: Of<{ load: Load<HomeProps> }>[]
  homeMore?: Of<{ load: Load<HomeProps> }>[]
  homeWide?: Of<{ load: Load<HomeProps> }>[]
  /** In a project's page header. */
  projectHead?: Of<{ load: Load<{ project: Project }> }>[]
  /** Beside a project's Overview. `shown`: it has something to say about this one. */
  projectAside?: Of<{ shown(project: Project): boolean; load: Load<{ project: Project }> }>[]
  /** In a project's menu. `offer`: also a button on its Overview. */
  projectActions?: Of<{ value: string; label(project: Project): string; icon(project: Project): ComponentType<{ size?: number }>; offer(project: Project): boolean; run(project: Project): unknown }>[]
  /** Where a new project's code is: asked in its form, and seen to once the project is made. */
  projectCode?: Of<{ load: Load<ProjectCodeProps>; made(project: Project, code: ProjectCode, slug: string): Promise<unknown> }>[]
  /** The folder a new project may have on this computer. `check` fails with why it can't be that one, before the project is made. */
  projectFolder?: Of<{ load: Load<ProjectFolderProps>; check(path: string): Promise<unknown>; link(project: Project, path: string): Promise<unknown> }>[]
  /** On a project's Overview, under its milestones. */
  overview?: Of<{ load: Load<{ project: Project }> }>[]
  /** Under what runs in one environment of a project (`env`: its id). */
  deployment?: Of<{ load: Load<{ project: Project; env: string }> }>[]
  /** Which of a project's environments something of it is in: those can't be removed. 'unknown' while it can't be seen: see `removed` in core/model/environments.ts. */
  environmentUse?: Of<{ used(projectId: string): Promise<string[] | 'unknown'> }>[]
  /** In a task's menu, whether it is open or not. */
  taskMenu?: Of<{ items(task: Task, project: Project | null): { value: string; label: string; icon: ComponentType<{ size?: number }>; disabled?: boolean }[]; run(value: string, task: Task, project: Project | null): unknown }>[]
  /** Among the facts of a task: a <dt> and a <dd>. */
  taskFacts?: Of<{ load: Load<{ task: Task }> }>[]
  /** A doc that is only a link to a file kept somewhere else. */
  linkedFile?: Of<{ load: Load<{ doc: Doc }> }>[]
  /** A window at the side of any page, opened by the address (`?<param>=<id>`). `also`: what else of the address it needs, and what that is when it isn't there. */
  details?: Of<{ param: string; label: string; icon: ComponentType<{ size?: number }>; also?: Record<string, string>; /** Only means something on its project's pages. */ project?: true; /** Opened so often that its code is fetched with the page. */ ahead?: true; /** The phone has it too. */ phone?: true; load: Load<{ id: string; address: Record<string, string>; projectId: string }> }>[]
  /** What a project's tab shows. Which tabs there are and in what order: ProjectPage.tsx; whose: the catalog's `project.<path>` command. */
  projectTabs?: Of<{ path: string; load: Load<{ project: Project }>; /** The number beside its name. */ count?(projectId: string): Promise<number>; /** One of what is in it, a page of its own: `<tab>/<id>`. */ open?: Load<{ project: Project; id: string }> }>[]
  /** The page of all there is of something, in a project or not: `#/inbox/<path>`. Which there are: UNSORTED in app/nav.ts. */
  allPages?: Of<{ path: string; load: Load<{ scope: Scope }>; open?: Load<{ id: string; scope: Scope }> }>[]
  /** In the menu of a task whose project has a folder on this computer. */
  folderActions?: Of<{ value: string; label: string; icon: ComponentType<{ size?: number }>; run(folder: string, branch: string, task: Task): Promise<unknown> }>[]
  /** A view in a project's Data tab. `ready`: the helper answers. Its buttons go in `row` (InRow), beside the choice of views. */
  projectData?: Of<{ value: string; label: string; load: Load<ProjectDataProps>; /** One of what is in it, in place of the views: `data/<id>`. */ open?: Load<{ project: Project; id: string; ready: boolean }> }>[]
  /** Where the code of its windows is, for those that were open before a reload. */
  windows?: Record<string, () => Promise<unknown>>
}
