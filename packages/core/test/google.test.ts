import { beforeEach, describe, expect, it } from 'vitest'
import { agentTools, runTool } from '../../../tests/support/agentTools'
import { driveQuery, rawMail, toThread } from '@devflow/core/google/api'
import { SERVICES } from '@devflow/core/google/config'
import { agentAccess, needsMoreAccess, seesWholeDrive, splitGranted, type GoogleAccount } from '@devflow/core/google/auth'
import { listGoogleActions } from '@devflow/core/google/actions'
import { decideApproval } from '@devflow/core/actions/repoActions'
import { setLocal } from '@devflow/core/session'
import { db } from '../../../tests/support/helpers'

const tools = agentTools({ openPage: () => {} })
const call = async (tool: string, input: unknown = {}) => {
  const r = await runTool(tools, tool, input, { name: 'Claude Code', session: 's1' })
  const text = r.content[0].text
  if ('isError' in r) throw new Error(text)
  try { return JSON.parse(text) } catch { return text }
}
const connect = (account: Partial<GoogleAccount>) => setLocal('devflow_google', { email: 'ana@example.com', name: 'Ana', picture: null, services: [], agents: {}, ...account })

describe('Google connections', () => {
  beforeEach(() => setLocal('devflow_google', null))

  it('asks Google only for each service’s own permissions; Drive and Docs stay inside DevFlow’s files', () => {
    expect(SERVICES.drive.scopes).toEqual(['https://www.googleapis.com/auth/drive.file'])
    expect(SERVICES.docs.scopes).toEqual(['https://www.googleapis.com/auth/drive.file'])
    expect(Object.values(SERVICES).flatMap(s => s.scopes).some(s => /auth\/drive$|drive\.readonly/.test(s))).toBe(false)
  })

  it('gives agents nothing for a service that isn’t connected, and reads plus asking once it is', () => {
    const a: GoogleAccount = { email: 'a', name: null, picture: null, services: ['calendar'], agents: { gmail: 'ask' } }
    expect(agentAccess(a, 'calendar')).toBe('ask')
    expect(agentAccess(a, 'gmail')).toBe('off')
    expect(agentAccess(null, 'drive')).toBe('off')
  })

  it('connects what was allowed when several are asked for at once, and says what was not', () => {
    const granted = [...SERVICES.drive.scopes, SERVICES.calendar.scopes[0], ...SERVICES.gmail.scopes]
    expect(splitGranted(['drive', 'docs', 'calendar', 'gmail', 'photos'], granted)).toEqual({ connected: ['drive', 'docs', 'gmail'], missing: ['calendar', 'photos'] })
  })

  it('writes mail Gmail can read, in UTF-8, with the subject encoded', () => {
    const raw = rawMail({ to: 'bo@example.com', subject: 'Plan für morgen', text: 'Hallo – see you.' })
    const mail = atob(raw.replace(/-/g, '+').replace(/_/g, '/'))
    expect(mail).toContain('To: bo@example.com')
    expect(mail).toMatch(/Subject: =\?UTF-8\?B\?.+\?=/)
    const body = mail.split('\r\n\r\n')[1].replace(/\r\n/g, '')
    expect(new TextDecoder().decode(Uint8Array.from(atob(body), c => c.charCodeAt(0)))).toBe('Hallo – see you.')
  })

  it('sends a change through the gate: refused when not connected or read-only, waiting for the person otherwise', async () => {
    const draft = { changes: [{ action: 'gmail.draft', input: { to: 'bo@example.com', subject: 'Hi', text: 'Hello' } }] }
    await expect(call('google_write', draft)).rejects.toThrow(/isn’t connected/)
    await connect({ services: ['gmail'], agents: { gmail: 'read' } })
    await expect(call('google_write', draft)).rejects.toThrow(/hasn’t allowed agents/)
    await connect({ services: ['gmail'], agents: { gmail: 'ask' } })
    const pending = call('google_write', draft)
    let a: any
    while (!(a = (await db.approvals.toArray())[0])) await new Promise(r => setTimeout(r, 5))
    expect(a.status).toBe('waiting')
    expect(a.repo).toBe('Gmail')
    expect(a.items[0].title).toBe('Save a draft to bo@example.com: “Hi”')
    expect(a.always).toBe(false)
    await decideApproval(a.id, 'deny')
    expect((await pending).status).toBe('denied')
  })

  it('always asks to send mail, delete, or invite guests', () => {
    const always = Object.fromEntries(listGoogleActions().map(d => [d.name, d.always]))
    expect(always['gmail.send']?.({ draftId: 'x' })).toBe(true)
    expect(always['calendar.event.delete']?.({})).toBe(true)
    expect(always['drive.trash']?.({})).toBe(true)
    expect(always['calendar.event.create']?.({ attendees: ['a@b.c'] })).toBe(true)
    expect(always['calendar.event.create']?.({ attendees: [] })).toBe(false)
    for (const name of ['calendar.event.respond', 'gmail.trash', 'gmail.draft.delete']) expect(always[name]?.({})).toBe(true)
  })

  it('knows an account from before Gmail could sort mail needs one more yes, and that the whole Drive is off until chosen', () => {
    const before: GoogleAccount = { email: 'a', name: null, picture: null, services: ['drive', 'calendar', 'gmail'], agents: {} }
    expect(needsMoreAccess(before, 'gmail')).toBe(true)
    expect(needsMoreAccess(before, 'calendar')).toBe(false)
    expect(seesWholeDrive(before)).toBe(false)
    expect(seesWholeDrive({ ...before, scopes: ['https://www.googleapis.com/auth/drive'] })).toBe(true)
  })

  it('asks Drive for one folder, and can’t be broken out of by a quote in a search', () => {
    expect(driveQuery({ view: 'folder', folder: 'abc' })).toContain("'abc' in parents")
    expect(driveQuery({ media: 'video' })).toContain("mimeType contains 'video/'")
    expect(driveQuery({ view: 'shared', media: 'image', folders: true })).toBe("trashed=false and sharedWithMe=true and (mimeType contains 'image/' or mimeType='application/vnd.google-apps.folder')")
    expect(driveQuery({ text: "ana's plan" })).toContain("ana\\'s plan")
  })

  it('reads a conversation as one line: unread and starred when any message is', () => {
    const m = (id: string, labelIds: string[], from: string) => ({ id, threadId: 't', labelIds, internalDate: '1000', snippet: 'Hi', payload: { headers: [{ name: 'From', value: from }, { name: 'Subject', value: 'Plan' }] } })
    const t = toThread({ id: 't', messages: [m('1', ['INBOX', 'STARRED'], 'Ana <ana@example.com>'), m('2', ['INBOX', 'UNREAD'], 'Bo <bo@example.com>')] })
    expect(t).toMatchObject({ id: 't', subject: 'Plan', count: 2, unread: true, starred: true })
  })

  it('only lets agents use Google tools that exist', async () => {
    await connect({ services: ['calendar'] })
    await expect(call('google_write', { changes: [{ action: 'gmail.everything', input: {} }] })).rejects.toThrow(/no Google action/)
  })
})
