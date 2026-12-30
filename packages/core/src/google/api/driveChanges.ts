import type { GoogleService } from '../config'
import { call, q } from './call'
import { DRIVE } from './drive'

export interface DriveChange { fileId: string; removed?: boolean; file?: { id: string; name: string; webViewLink?: string; ownedByMe?: boolean; sharedWithMeTime?: string; sharingUser?: { displayName?: string; me?: boolean }; modifiedTime?: string; trashed?: boolean } }
export const driveStartToken = (service: GoogleService) => call<{ startPageToken: string }>(service, `${DRIVE}/changes/startPageToken`).then(r => r.startPageToken)
/** Changes since `token`, a few pages at most, and the token to ask from next time. */
export async function driveChanges(service: GoogleService, token: string): Promise<{ changes: DriveChange[]; token: string }> {
  const changes: DriveChange[] = []
  let page = token
  for (let n = 0; n < 5; n++) {
    const r = await call<{ changes?: DriveChange[]; nextPageToken?: string; newStartPageToken?: string }>(service, `${DRIVE}/changes?${q({ pageToken: page, pageSize: 100, spaces: 'drive', fields: 'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,webViewLink,ownedByMe,sharedWithMeTime,sharingUser(displayName,me),modifiedTime,trashed))' })}`)
    changes.push(...(r.changes ?? []))
    if (r.newStartPageToken) return { changes, token: r.newStartPageToken }
    if (!r.nextPageToken) break
    page = r.nextPageToken
  }
  return { changes, token: page }
}
export interface DriveComment { id: string; content: string; createdTime: string; author?: { displayName?: string; me?: boolean }; replies?: { id: string; content: string; createdTime: string; author?: { displayName?: string; me?: boolean } }[] }
export const driveComments = (service: GoogleService, fileId: string, since: string) =>
  call<{ comments?: DriveComment[] }>(service, `${DRIVE}/files/${fileId}/comments?${q({ startModifiedTime: since, pageSize: 50, fields: 'comments(id,content,createdTime,author(displayName,me),replies(id,content,createdTime,author(displayName,me)))' })}`).then(r => r.comments ?? [])
