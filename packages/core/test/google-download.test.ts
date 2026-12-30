import { beforeEach, expect, test, vi } from 'vitest'
import { Bundle } from '@devflow/core/export/bundle'
import { addCalendars, addContacts, addDrive, addMail, findMail, googleFiles, MOST_MAIL } from '@devflow/core/export/google'
import { fold, toIcs, toVcf } from '@devflow/core/google/ics'
import { setLocal } from '@devflow/core/session'
import '../../../tests/support/helpers'

vi.mock('@devflow/core/google/auth', async original => ({ ...(await original<object>()), googleToken: async () => 'token' }))

type Handler = (url: URL) => unknown
let handlers: [RegExp, Handler][] = [], asked: string[] = []
const on = (path: RegExp, h: Handler) => handlers.unshift([path, h])
beforeEach(() => {
  handlers = []; asked = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input), path = `${url.host}${decodeURIComponent(url.pathname)}`
    asked.push(path + url.search)
    const r = await handlers.find(([p]) => p.test(path))?.[1](url)
    return r instanceof Response ? r : r === undefined ? new Response(JSON.stringify({ error: { message: `nothing at ${path}` } }), { status: 404 }) : new Response(typeof r === 'string' ? r : JSON.stringify(r))
  })
})
const go = new AbortController().signal
const paths = (b: { path: string }[]) => b.map(f => f.path)
const read = async (files: { path: string; read: () => unknown }[], path: string) => { const c = await files.find(f => f.path === path)!.read(); return typeof c === 'string' ? c : new TextDecoder().decode(c as Uint8Array) }
const G = 'application/vnd.google-apps.'

test('mail: one message is one .eml as it was sent, a conversation is a folder', async () => {
  const at = String(new Date(2026, 11, 3, 9).getTime()), m = (id: string, subject: string, labelIds: string[] = []) => ({ id, internalDate: at, sizeEstimate: 10, labelIds, payload: { headers: [{ name: 'Subject', value: subject }] } })
  on(/threads$/, u => (u.searchParams.get('pageToken') ? { threads: [{ id: 't2' }] } : { threads: [{ id: 't1' }], nextPageToken: 'p2' }))
  on(/threads\/t1$/, () => ({ messages: [m('a', 'Plan: Q1/Q2'), m('b', 'Re: Plan', ['DRAFT'])] }))
  on(/threads\/t2$/, () => ({ messages: [m('c', '')] }))
  on(/messages\/a$/, () => ({ raw: btoa('Subject: Plan\r\n\r\n\xff').replace(/\+/g, '-').replace(/\//g, '_') }))
  const found = await findMail({ label: 'INBOX' }, go), out = new Bundle()
  expect(found).toEqual({ ids: ['t1', 't2'], cut: false })
  await addMail(out, '', found.ids, go)
  expect(paths(out.files)).toEqual(['2026-12-03 Plan- Q1-Q2/2026-12-03 Plan- Q1-Q2.eml', '2026-12-03 Plan- Q1-Q2/2026-12-03 Draft Re- Plan.eml', '2026-12-03 (no subject).eml'])
  expect([...(await out.files[0].read()) as Uint8Array].at(-1)).toBe(0xff)
})

test('mail: the newest are taken when there are too many, and that is said', async () => {
  on(/threads$/, u => { const n = Number(u.searchParams.get('pageToken') ?? 0); return { threads: Array.from({ length: 500 }, (_, i) => ({ id: `t${n + i}` })), nextPageToken: String(n + 500) } })
  const r = await findMail({}, go)
  expect([r.ids.length, r.cut, asked.length]).toEqual([MOST_MAIL, true, 2])
})

test('a request too many waits and is asked again', async () => {
  vi.useFakeTimers()
  let n = 0
  on(/threads$/, () => (n++ ? { threads: [{ id: 't1' }] } : new Response(JSON.stringify({ error: { message: 'Rate Limit Exceeded' } }), { status: 429 })))
  const found = findMail({}, go)
  await vi.advanceTimersByTimeAsync(2000)
  vi.useRealTimers()
  expect((await found).ids).toEqual(['t1'])
})

test('calendar: what repeats keeps its rule and its hour, its changed day, and the day taken out', () => {
  const zone = 'Europe/Lisbon', at = (dateTime: string) => ({ dateTime, timeZone: zone })
  const ics = toIcs([
    { id: 'r', iCalUID: 'r@google.com', summary: 'Stand-up; daily, short', recurrence: ['RRULE:FREQ=WEEKLY'], start: at('2026-03-02T09:30:00Z'), end: at('2026-03-02T09:45:00Z') },
    { id: 'r_1', recurringEventId: 'r', originalStartTime: at('2026-04-06T08:30:00Z'), summary: 'Later', start: at('2026-04-06T10:00:00Z'), end: at('2026-04-06T10:15:00Z') },
    { id: 'r_2', recurringEventId: 'r', originalStartTime: at('2026-03-09T09:30:00Z'), status: 'cancelled' } as never,
    { id: 'd', summary: 'Away', start: { date: '2026-05-01' }, end: { date: '2026-05-03' }, description: '<b>Hi</b><br>there' },
  ], 'Work', Date.UTC(2026, 0, 1))
  expect(ics).toContain('DTSTART;TZID=Europe/Lisbon:20260302T093000')
  expect(ics).toContain('RRULE:FREQ=WEEKLY')
  expect(ics).toContain('EXDATE;TZID=Europe/Lisbon:20260309T093000')
  // In April Lisbon is an hour ahead of UTC.
  expect(ics).toContain('RECURRENCE-ID;TZID=Europe/Lisbon:20260406T093000')
  expect(ics).toContain('SUMMARY:Stand-up\\; daily\\, short')
  expect(ics).toContain('DTSTART;VALUE=DATE:20260501')
  expect(ics).toContain('DESCRIPTION:Hi\\nthere')
  expect(ics.match(/UID:r@google\.com/g)).toHaveLength(2)
  // Summer time 2026 begins on 29 March at 01:00.
  expect(ics).toContain('BEGIN:DAYLIGHT\r\nDTSTART:20260329T010000\r\nTZOFFSETFROM:+0000\r\nTZOFFSETTO:+0100')
  expect(ics).toContain('BEGIN:STANDARD\r\nDTSTART:20261025T020000\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0000')
  expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
})

test('days of a repeating event by themselves are events of their own', () => {
  const day = (id: string, d: string) => ({ id, iCalUID: 'r@google.com', recurringEventId: 'r', summary: 'S', start: { dateTime: `${d}T09:00:00Z` }, end: { dateTime: `${d}T10:00:00Z` } })
  const ics = toIcs([day('r_1', '2026-03-02'), day('r_2', '2026-03-03')], 'Work')
  expect(ics.match(/^UID:.*$/gm)).toEqual(['UID:r_1@google.com', 'UID:r_2@google.com'])
  expect(ics).toContain('DTSTART:20260302T090000Z'); expect(ics).not.toContain('VTIMEZONE')
})

test('long lines are folded by bytes without cutting a letter', () => {
  const line = `SUMMARY:${'é'.repeat(100)}🚀`, folded = fold(line)
  for (const l of folded.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75)
  expect(folded.replace(/\r\n /g, '')).toBe(line)
})

test('a calendar that can’t be read doesn’t take the others with it; an empty one has no file', async () => {
  on(/calendars\/ok\/events/, () => ({ items: [{ id: 'e', summary: 'X', start: { date: '2026-01-01' }, end: { date: '2026-01-02' } }] })); on(/calendars\/empty\/events/, () => ({ items: [] }))
  const out = new Bundle(), cal = (id: string) => ({ id, summary: id, accessRole: 'owner' })
  await addCalendars(out, '', ['ok', 'bad', 'empty'].map(cal), go)
  expect(paths(out.files)).toEqual(['ok.ics', 'bad.ics'])
  await expect((async () => out.files[1].read())()).rejects.toThrow(/nothing at/)
})

test('contacts: a card and a row for each, and those only written to apart', async () => {
  on(/people\/me\/connections/, () => ({ connections: [{ names: [{ displayName: 'Ana Reyes', givenName: 'Ana', familyName: 'Reyes' }], emailAddresses: [{ value: 'ana@example.com' }], phoneNumbers: [{ value: '+351 912' }], organizations: [{ name: 'Relay, Lda', title: 'Lead' }], birthdays: [{ date: { year: 1990, month: 2, day: 3 } }] }] }))
  on(/otherContacts/, () => ({ otherContacts: [{ emailAddresses: [{ value: 'x@example.com' }] }] }))
  const out = new Bundle()
  await addContacts(out, 'Contacts/', go)
  expect(paths(out.files)).toEqual(['Contacts/Contacts.vcf', 'Contacts/Contacts.csv', 'Contacts/People you have written to.csv'])
  const vcf = await read(out.files, 'Contacts/Contacts.vcf')
  for (const l of ['FN:Ana Reyes', 'N:Reyes;Ana;;;', 'EMAIL;TYPE=INTERNET:ana@example.com', 'ORG:Relay\\, Lda', 'TITLE:Lead', 'BDAY:1990-02-03']) expect(vcf).toContain(`${l}\r\n`)
  expect(await read(out.files, 'Contacts/Contacts.csv')).toContain('Ana Reyes,ana@example.com,\'+351 912,"Relay, Lda",Lead')
  expect(toVcf([{ name: '', emails: ['a@b.c'], phones: [], addresses: [], links: [] }])).toContain('FN:a@b.c\r\n')
})

test('a form becomes a table of its answers', async () => {
  on(/forms\/F$/, () => ({ items: [{ title: 'Name?', questionItem: { question: { questionId: 'q1', textQuestion: {} } } }] }))
  on(/forms\/F\/responses/, () => ({ responses: [{ lastSubmittedTime: '2026-01-02T00:00:00Z', respondentEmail: 'a@b.c', answers: { q1: { textAnswers: { answers: [{ value: '=1+1' }] } } } }] }))
  const out = new Bundle()
  await addDrive(out, '', 'drive', [{ id: 'F', name: 'Survey', mimeType: `${G}form` }], go)
  expect(paths(out.files)).toEqual(['Survey.csv'])
  expect(await read(out.files, 'Survey.csv')).toContain("Answered,Email,Name?\r\n2026-01-02T00:00:00Z,a@b.c,'=1+1")
})

test('everything from Google: a folder for each service, no file twice, and one that fails is named', async () => {
  await setLocal('devflow_google', { email: 'ana@example.com', name: null, picture: null, services: ['drive', 'docs', 'calendar', 'contacts'], agents: {} })
  const file = (id: string, name: string, mimeType: string) => ({ id, name, mimeType })
  on(/drive\/v3\/files$/, u => { const q = u.searchParams.get('q')!; return { files: q.includes("'root' in parents") ? [file('d', 'Work', `${G}folder`), file('a', 'a.pdf', 'application/pdf')] : q.includes("'d' in parents") ? [file('s', 'Costs', `${G}spreadsheet`), file('d', 'Work', `${G}folder`)] : [file('s', 'Costs', `${G}spreadsheet`), file('z', 'Shared', `${G}document`)] } })
  on(/users\/me\/calendarList/, () => ({ items: [{ id: 'c', summary: 'Work', accessRole: 'owner' }] })); on(/calendars\/c\/events/, () => ({ items: [{ id: 'e', start: { date: '2026-01-01' }, end: { date: '2026-01-02' } }] }))
  const files = await googleFiles(['drive', 'docs', 'calendar', 'contacts'], go)
  expect(paths(files).sort()).toEqual(['Calendar/Work.ics', 'Contacts', 'Docs, Sheets and Slides/Shared.docx', 'Drive/Work/Costs.xlsx', 'Drive/a.pdf'])
  await expect((async () => files.find(f => f.path === 'Contacts')!.read())()).rejects.toThrow()
})
