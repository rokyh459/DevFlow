import type { ApiRequest, Collection } from '../../core/model/schemas'
import type { FolderDraft } from '../../core/api/postman'
import { draftOf } from '../../core/api/request'
import { act } from '../../app/hooks'

/** Collections, the folders in them and their requests, as a tree. */
export const inOrder = <T extends { order: number; title: string }>(list: T[]) => [...list].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
export type Item = { kind: 'folder'; at: Collection } | { kind: 'request'; at: ApiRequest }
/** What is in a folder (null: at the top), folders and requests in one order. */
export const childrenOf = (id: string | null, folders: Collection[], requests: ApiRequest[]): Item[] => {
  const here = new Set(folders.map(f => f.id))
  // What was in a folder that is gone is still shown, at the top.
  return [...folders.filter(f => (f.parentId && here.has(f.parentId) ? f.parentId : null) === id).map(at => ({ kind: 'folder' as const, at })), ...requests.filter(r => (r.collectionId && here.has(r.collectionId) ? r.collectionId : null) === id).map(at => ({ kind: 'request' as const, at }))]
    .sort((a, b) => a.at.order - b.at.order || a.at.title.localeCompare(b.at.title))
}
/** Every request in a folder, in the order they are listed. */
export const allIn = (id: string, folders: Collection[], requests: ApiRequest[]): ApiRequest[] => childrenOf(id, folders, requests).flatMap(i => (i.kind === 'folder' ? allIn(i.at.id, folders, requests) : [i.at]))
export const foldersIn = (id: string, folders: Collection[]): Collection[] => folders.filter(f => f.parentId === id).flatMap(f => [f, ...foldersIn(f.id, folders)])
export const pathOf = (f: Collection, folders: Collection[]): string => { const up = f.parentId && folders.find(x => x.id === f.parentId); return up ? `${pathOf(up, folders)} / ${f.title}` : f.title }
export const draftOfFolder = (f: Collection, folders: Collection[], requests: ApiRequest[]): FolderDraft => { const c = childrenOf(f.id, folders, requests); return { order: f.order, title: f.title, about: f.about, auth: f.auth, vars: f.vars, pre: f.pre, post: f.post, folders: c.flatMap(i => (i.kind === 'folder' ? [draftOfFolder(i.at, folders, requests)] : [])), requests: c.flatMap(i => (i.kind === 'request' ? [{ ...draftOf(i.at), order: i.at.order }] : [])) } }

/** Saves a whole tree, folders first. Stops at the first that fails. Gives the id of the outermost. */
export async function createTree(f: FolderDraft, projectId: string | null, parentId: string | null = null): Promise<string | null> {
  const made = await act<Collection>('collection.create', { title: f.title, about: f.about, auth: f.auth, vars: f.vars, pre: f.pre, post: f.post, projectId, parentId, ...(parentId && f.order ? { order: f.order } : {}) }, { quiet: true })
  if (!made) return null
  for (const x of f.folders) if (!await createTree(x, projectId, made.id)) return null
  for (const r of f.requests) if (!await act('request.create', { ...draftOf(r), title: r.title.trim() || `${r.method} ${r.url}`.slice(0, 200), projectId, collectionId: made.id, group: '', ...(r.order ? { order: r.order } : {}) }, { quiet: true })) return null
  return made.id
}

let adopting = false
/** Requests from before there were collections named a group: it becomes one. */
export async function adoptGroups(requests: ApiRequest[], folders: Collection[]) {
  const old = requests.filter(r => r.group && !r.collectionId)
  if (adopting || !old.length) return
  adopting = true
  try {
    const known = folders.filter(f => !f.parentId).map(f => ({ id: f.id, title: f.title, projectId: f.projectId }))
    for (const r of inOrder(old)) {
      let c = known.find(k => k.title === r.group && k.projectId === r.projectId)
      if (!c) { const made = await act<Collection>('collection.create', { title: r.group, projectId: r.projectId }, { quiet: true, undo: false }); if (!made) return; known.push(c = made) }
      if (!await act('request.update', { id: r.id, collectionId: c.id, group: '' }, { quiet: true, undo: false })) return
    }
  } finally { adopting = false }
}
