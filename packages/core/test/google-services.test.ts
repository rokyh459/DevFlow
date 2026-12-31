import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentTools, runTool } from '../../../tests/support/agentTools'
import { decideApproval } from '@devflow/core/actions/repoActions'
import { agentAccess } from '@devflow/core/google/auth'
import { PHOTOS_ADD } from '@devflow/core/google/config'
import { OFFICE_TYPE, address, lastPerson } from '@devflow/core/google/api'
import { listGoogleActions } from '@devflow/core/google/actions'
import { readExcel } from '@devflow/core/docs/office'
import { setLocal } from '@devflow/core/session'
import { db } from '../../../tests/support/helpers'

vi.mock('@devflow/core/google/auth', async original => ({ ...(await original<object>()), googleToken: async () => 'token' }))

const tools = agentTools({ openPage: () => {} })
const call = async (tool: string, input: unknown = {}) => {
  const r = await runTool(tools, tool, input, { name: 'Claude Code', session: 's1' })
  if ('isError' in r) throw new Error(r.content[0].text)
  try { return JSON.parse(r.content[0].text) } catch { return r.content[0].text }
}
/** Ask for a change and answer it; gives what the person was shown and how it ended. */
const change = async (action: string, input: unknown, answer: 'once' | 'deny' = 'once') => {
  const pending = call(tools.find(t => !t.hidden && t.covers?.includes(action))!.name, { changes: [{ action, input }] })
  let a: any
  await Promise.race([pending, (async () => { while (!(a = (await db.approvals.toArray()).find(x => x.status === 'waiting'))) await new Promise(r => setTimeout(r, 5)) })()])
  await decideApproval(a.id, answer as never)
  return { asked: a, out: await pending }
}
const connect = (services: string[]) => setLocal('devflow_google', { email: 'ana@example.com', name: null, picture: null, services, agents: {} })

type Handler = (url: URL, init: RequestInit) => unknown
let handlers: [RegExp, Handler][] = [], sent: { method: string; path: string; body: any }[] = []
const on = (path: RegExp, h: Handler) => handlers.unshift([path, h])
beforeEach(() => {
  handlers = []; sent = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input), path = `${url.host}${decodeURIComponent(url.pathname)}`
    if (init.method && init.method !== 'GET') sent.push({ method: init.method, path: path + url.search, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body })
    const h = handlers.find(([p]) => p.test(path))
    if (!h) return new Response(JSON.stringify({ error: { message: `nothing at ${path}` } }), { status: 404 })
    const out = h[1](url, init)
    return out instanceof Response ? out : new Response(out instanceof Uint8Array ? out as BodyInit : JSON.stringify(out))
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('Excel files in Drive', () => {
  let bytes: Uint8Array, version: string
  beforeEach(async () => {
    await connect(['docs'])
    const z = new JSZip()
    z.file('xl/workbook.xml', '<workbook><sheets><sheet name="Day" sheetId="1" r:id="a"/></sheets></workbook>')
    z.file('xl/_rels/workbook.xml.rels', '<R><Relationship Id="a" Target="worksheets/sheet1.xml"/></R>')
    z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Sami</t></is></c><c r="B1" t="inlineStr"><is><t>NO</t></is></c></row></sheetData></worksheet>')
    bytes = await z.generateAsync({ type: 'uint8array' }); version = 'r1'
    on(/sheets\.googleapis\.com/, () => new Response(JSON.stringify({ error: { message: 'This operation is not supported for this document' } }), { status: 400 }))
    on(/www\.googleapis\.com\/drive\/v3\/files\/x1$/, url => (url.searchParams.get('alt') ? bytes : { id: 'x1', name: 'Log.xlsx', mimeType: OFFICE_TYPE.sheet[0], headRevisionId: version }))
    on(/upload\/drive\/v3\/files\/x1$/, (_, init) => { bytes = init.body as Uint8Array; return { id: 'x1' } })
  })

  it('reads one with the same tool as a Google Sheet', async () => {
    expect(await call('sheets_read', { spreadsheetId: 'x1' })).toEqual({ sheet: 'Day', sheets: ['Day'], rows: { 1: ['Sami', 'NO'] } })
    expect(await call('drive_read', { fileId: 'x1' })).toBe('# Day\nSami,NO')
  })
  it('shows each cell before and after, always asks, and leaves the cells between alone', async () => {
    const { asked, out } = await change('excel.write', { fileId: 'x1', writes: [{ range: 'Day!A1', rows: [['Sami K']] }, { range: 'Day!C1', rows: [['Dashboard chart']] }] })
    expect(asked.always).toBe(true)
    expect(asked.items[0].title).toBe('Write 2 cells on “Day” in “Log.xlsx”')
    expect(asked.items[0].details[0].text).toBe('A1: Sami → Sami K\nC1: (empty) → Dashboard chart')
    expect(out.status).toBe('done')
    // What the cells hold now, so nobody has to read them again.
    expect(out.results[0]).toEqual({ fileId: 'x1', now: { 'Day!A1': 'Sami K', 'Day!C1': 'Dashboard chart' } })
    expect((await readExcel(bytes)).rows).toEqual([['Sami K', 'NO', 'Dashboard chart']])
  })
  it('changes nothing when the person says no', async () => {
    expect((await change('excel.write', { fileId: 'x1', writes: [{ range: 'A1', rows: [['x']] }] }, 'deny')).out.status).toBe('denied')
    expect(sent).toEqual([])
  })
  it('starts over from the newest file when somebody saved while it was working', async () => {
    const z = await JSZip.loadAsync(bytes)
    z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Theirs</t></is></c></row></sheetData></worksheet>')
    const theirs = await z.generateAsync({ type: 'uint8array' })
    let reads = 0
    on(/www\.googleapis\.com\/drive\/v3\/files\/x1$/, url => {
      if (!url.searchParams.get('alt')) return { id: 'x1', name: 'Log.xlsx', mimeType: OFFICE_TYPE.sheet[0], headRevisionId: version }
      const now = bytes
      if (++reads === 2) { bytes = theirs; version = 'r2' } // the first read is for the preview
      return now
    })
    await change('excel.write', { fileId: 'x1', writes: [{ range: 'C1', rows: [['Mine']] }] })
    expect((await readExcel(bytes)).rows).toEqual([['Theirs', '', 'Mine']])
    expect(sent).toHaveLength(1)
  })
})

describe('Contacts and Forms', () => {
  it('can only be read, whatever an older setting says', () => {
    const a = { email: 'a', name: null, picture: null, services: ['contacts' as const, 'docs' as const], agents: {} }
    expect(agentAccess(a, 'contacts')).toBe('read')
    expect(agentAccess(a, 'docs')).toBe('ask')
    expect(agentAccess(a, 'forms')).toBe('off')
    expect(listGoogleActions().some(d => d.service === 'contacts' || d.service === 'forms')).toBe(false)
  })
  it('finds people, saved contacts first, each address once', async () => {
    await expect(call('contacts_search', { text: 'an' })).rejects.toThrow(/isn’t connected/)
    await connect(['contacts'])
    const person = (name: string, value: string) => ({ person: { names: [{ displayName: name }], emailAddresses: [{ value }] } })
    on(/people:searchContacts$/, url => (url.searchParams.get('query') ? { results: [person('Ana Reyes', 'ana@example.com')] } : {}))
    on(/otherContacts:search$/, url => (url.searchParams.get('query') ? { results: [person('ana', 'ANA@example.com'), person('Anton', 'anton@example.com'), { person: { names: [{ displayName: 'No address' }] } }] } : {}))
    expect(await call('contacts_search', { text: 'an' })).toEqual([{ name: 'Ana Reyes', emails: ['ana@example.com'] }, { name: 'Anton', emails: ['anton@example.com'] }])
  })
  it('gives a form’s answers by question, newest first', async () => {
    await connect(['forms'])
    on(/forms\/f1$/, () => ({ info: { title: 'Survey' }, items: [{ title: 'Name', questionItem: { question: { questionId: 'q1', required: true, textQuestion: {} } } }, { title: 'A picture' }, { title: 'Rate', questionGroupItem: { questions: [{ questionId: 'q2', rowQuestion: { title: 'Speed' } }], grid: { columns: { options: [{ value: '1' }, { value: '2' }] } } } }] }))
    on(/forms\/f1\/responses$/, url => (url.searchParams.get('pageToken') ? { responses: [{ lastSubmittedTime: '2026-12-03', answers: { q1: { textAnswers: { answers: [{ value: 'Bo' }] } } } }] } : { responses: [{ lastSubmittedTime: '2026-12-01', answers: { q2: { textAnswers: { answers: [{ value: '2' }] } } } }], nextPageToken: 'n' }))
    const f = await call('form_read', { formId: 'f1', responses: 5 })
    expect(f.questions.map((x: any) => [x.question, x.kind])).toEqual([['Name', 'text'], ['Rate: Speed', 'grid']])
    expect(f.responseCount).toBe(2)
    expect(f.responses).toEqual([{ at: '2026-12-03', Name: 'Bo' }, { at: '2026-12-01', 'Rate: Speed': '2' }])
  })
  it('tells people in a list apart, and quotes a name with a comma in it', () => {
    expect(lastPerson('ana@example.com, bo')).toBe(16)
    expect(lastPerson('"Reyes, Ana" <a')).toBe(0)
    expect(address({ name: 'Reyes, Ana', email: 'a@b.c' })).toBe('"Reyes, Ana" <a@b.c>')
    expect(address({ name: '', email: 'a@b.c' })).toBe('a@b.c')
  })
})

describe('Slides', () => {
  const text = (content: string) => ({ textElements: [{ textRun: { content: `${content}\n` } }] })
  beforeEach(async () => {
    await connect(['docs'])
    on(/presentations\/p1$/, () => ({ title: 'Launch', slides: [{ objectId: 's1', pageElements: [{ objectId: 't1', shape: { placeholder: { type: 'TITLE' }, text: text('Hello') } }, { objectId: 'b1', shape: { placeholder: { type: 'BODY' } } }], slideProperties: { notesPage: { notesProperties: { speakerNotesObjectId: 'n' }, pageElements: [{ objectId: 'n', shape: { placeholder: { type: 'BODY' }, text: text('Say hi') } }] } } }] }))
    on(/presentations\/p1:batchUpdate$/, () => ({ replies: [] }))
  })
  it('reads boxes with their ids, and the notes', async () => {
    expect(await call('slides_read', { presentationId: 'p1' })).toEqual({ title: 'Launch', slides: [{ id: 's1', number: 1, boxes: [{ id: 't1', kind: 'title', text: 'Hello' }, { id: 'b1', kind: 'body' }], notes: 'Say hi' }] })
  })
  it('empties a box before writing only when there is something in it', async () => {
    const { asked } = await change('slides.write', { presentationId: 'p1', boxId: 't1', text: 'Hi' })
    expect(asked.items[0].title).toBe('Change the title on slide 1 of “Launch”')
    await change('slides.write', { presentationId: 'p1', boxId: 'b1', text: 'One' })
    expect(sent.map(s => s.body.requests.map((r: object) => Object.keys(r)[0]))).toEqual([['deleteText', 'insertText'], ['insertText']])
  })
  it('adds slides in order where asked', async () => {
    await change('slides.add', { presentationId: 'p1', after: 1, slides: [{ title: 'A', body: 'x\ny' }, { title: 'B' }] })
    const made = sent[0].body.requests.filter((r: any) => r.createSlide).map((r: any) => r.createSlide)
    expect(made.map((s: any) => [s.insertionIndex, s.slideLayoutReference.predefinedLayout])).toEqual([[1, 'TITLE_AND_BODY'], [2, 'TITLE_ONLY']])
    expect(made[0].objectId.length).toBeLessThanOrEqual(48)
  })
})

describe('Google Meet', () => {
  beforeEach(() => connect(['calendar']))
  const event = { title: 'Call', start: '2026-12-20T15:00:00Z', end: '2026-12-20T16:00:00Z' }
  it('adds a link only when asked', async () => {
    on(/calendars\/primary\/events$/, () => ({ id: 'e1', hangoutLink: 'https://meet.google.com/abc' }))
    expect((await change('calendar.event.create', { ...event, meet: true })).out.results[0]).toMatchObject({ meet: 'https://meet.google.com/abc' })
    await change('calendar.event.create', event)
    expect(sent[0].path).toContain('conferenceDataVersion=1')
    expect(sent[0].body.conferenceData.createRequest.conferenceSolutionKey.type).toBe('hangoutsMeet')
    expect(sent[1].path).not.toContain('conferenceDataVersion')
  })
  it('keeps the link people already have', async () => {
    on(/events\/e1$/, () => ({ id: 'e1', summary: 'Call', start: {}, end: {}, hangoutLink: 'https://meet.google.com/abc' }))
    await change('calendar.event.update', { eventId: 'e1', meet: true, location: 'Here' })
    await change('calendar.event.update', { eventId: 'e1', meet: false })
    expect(sent[0].body).toEqual({ location: 'Here' })
    expect(sent[1].body).toEqual({ conferenceData: null })
  })
})

describe('Google Photos', () => {
  const png = 'AQID' // three bytes
  const allowAdding = () => setLocal('devflow_google', { email: 'ana@example.com', name: null, picture: null, services: ['photos'], agents: {}, scopes: PHOTOS_ADD })
  beforeEach(() => {
    on(/photoslibrary\.googleapis\.com\/v1\/uploads$/, () => new Response('upload-token'))
    on(/photoslibrary\.googleapis\.com\/v1\/mediaItems:batchCreate$/, () => ({ newMediaItemResults: [{ mediaItem: { id: 'p1', productUrl: 'https://photos.google.com/lr/photo/p1' } }] }))
  })

  it('shows where the file came from, then adds it', async () => {
    await allowAdding()
    const { asked, out } = await change('photos.add', { localPath: '/home/ana/shot.png', data: png, name: 'shot.png', mime: 'image/png' })
    expect(asked.items[0].title).toBe('Add “shot.png” to Google Photos')
    expect(asked.items[0].details).toEqual([{ label: 'From', text: '/home/ana/shot.png' }, { label: 'Type', text: 'image/png' }, { label: 'Size', text: '1 KB' }])
    expect(out.results[0]).toEqual({ photosId: 'p1', url: 'https://photos.google.com/lr/photo/p1' })
    expect(sent.find(r => r.path.endsWith('batchCreate'))!.body).toEqual({ newMediaItems: [{ simpleMediaItem: { fileName: 'shot.png', uploadToken: 'upload-token' } }] })
  })
  it('forgets a big file’s contents once it is added', async () => {
    await allowAdding()
    const big = btoa('x'.repeat(30_000))
    expect((await change('photos.add', { data: big, name: 'big.png', mime: 'image/png' })).out.status).toBe('done')
    expect(((await db.approvals.toArray()).find(a => a.status === 'done')!.items[0].input as { data: string }).data).toBe('')
  })
  it('takes only photos and videos', async () => {
    await allowAdding()
    await expect(call('photos_write', { changes: [{ action: 'photos.add', input: { data: png, name: 'notes.pdf', mime: 'application/pdf' } }] })).rejects.toThrow(/only photos and videos/)
  })
  it('asks the person to allow adding photos first', async () => {
    await connect(['photos'])
    await expect(call('photos_write', { changes: [{ action: 'photos.add', input: { data: png, name: 'shot.png', mime: 'image/png' } }] })).rejects.toThrow(/add one photo in DevFlow once/)
    expect(await db.approvals.count()).toBe(0)
  })
  it('says what to do when a localPath wasn’t read', async () => {
    await allowAdding()
    await expect(call('photos_write', { changes: [{ action: 'photos.add', input: { localPath: '/home/ana/shot.png', mime: 'image/png' } }] })).rejects.toThrow(/update it/)
  })
})
