import type { BrowserContext, Page, Route } from '@playwright/test'

/** Enough of Google's APIs, in memory, for the Google pages: what is changed through them is there on the next read. */

const G = 'application/vnd.google-apps.'
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url')
const at = (days: number, h = 9, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d }
const day = (days: number) => { const d = at(days, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const SCOPES = ['drive.file', 'calendar.events', 'calendar.calendarlist.readonly', 'gmail.modify', 'photospicker.mediaitems.readonly']

interface File { id: string; name: string; mimeType: string; parents: string[]; size?: string; thumbnailLink?: string; starred?: boolean; trashed?: boolean; modifiedTime: string; ownedByMe: boolean; owners: { displayName: string }[]; text?: string; appProperties?: Record<string, string> }
interface Msg { id: string; threadId: string; labelIds: string[]; internalDate: string; from: string; to: string; cc?: string; subject: string; text: string; html?: string; file?: { name: string; size: number } }

export class FakeGoogle {
  n = 0
  /** Every change asked for, as "METHOD /path". */
  log: string[] = []
  files: File[] = []
  mails: Msg[] = []
  drafts: { id: string; message: string }[] = []
  events: any[] = []
  cells: Record<string, string[][]> = {}
  /** Where the bytes of an upload to Drive go, and what they wait for before they are taken. */
  uploadBase = 'https://www.googleapis.com/upload/session/'
  hold: Promise<unknown> | null = null
  /** Tabs of the Sheets DevFlow fills (an export): title → rows. */
  tabs: Record<string, Record<string, unknown[][]>> = {}
  calendars: { id: string; summary: string }[] = []
  labels: { id: string; name: string; type: 'user' }[] = [{ id: 'Label_1', name: 'Customers', type: 'user' }, { id: 'Label_2', name: 'Receipts', type: 'user' }]
  id = (p: string) => `${p}${++this.n}`

  constructor() {
    const file = (name: string, mimeType: string, days: number, more: Partial<File> = {}) => { const f: File = { id: this.id('f'), name, mimeType, parents: ['root'], modifiedTime: at(-days).toISOString(), ownedByMe: true, owners: [{ displayName: 'Ana Reyes' }], ...more }; this.files.push(f); return f }
    const work = file('Relay', `${G}folder`, 2)
    file('Invoices 2026', `${G}folder`, 20)
    file('Personal', `${G}folder`, 40)
    file('Relay launch plan', `${G}document`, 0, { text: '# Goal\n\nRelay 1.0 is out on the 20th, and the first three customers have moved their webhooks to it.\n\n## Before launch\n\n- Retries with backoff are **on by default**\n- The status page shows failed deliveries\n- Signing keys can be rotated\n\n## Who does what\n\n| Part | Who | By |\n| --- | --- | --- |\n| Retry schedule | Marisol | Dec 18 |\n| Docs | Tunde | Dec 19 |\n| Announcement | Ana | Dec 20 |\n' })
    const sheet = file('Delivery costs', `${G}spreadsheet`, 1, { starred: true })
    this.cells[sheet.id] = [['Month', 'Deliveries', 'Failed', 'Cost', 'Per 1,000'], ['September', '184,200', '1.9%', '$212.40', '$1.15'], ['October', '240,918', '1.2%', '$251.07', '$1.04'], ['November', '311,075', '0.8%', '$288.90', '$0.93'], ['Total', '736,193', '', '$752.37', '$1.02']]
    file('Customer interviews', `${G}document`, 5, { text: 'Notes' })
    file('Roadmap review', `${G}presentation`, 8)
    file('signature-spec.md', 'text/markdown', 3, { size: '8120', text: '# Signatures\n\nEvery delivery carries `X-Relay-Signature`.' })
    file('receiver-logs.csv', 'text/csv', 6, { size: '48211', text: 'time,status\n09:14,200\n09:15,504' })
    file('Contract Norrland AB.pdf', 'application/pdf', 12, { size: '284113', ownedByMe: false, owners: [{ displayName: 'Marisol Keane' }] })
    file('Architecture.png', 'image/png', 15, { size: '912004', parents: [work.id], thumbnailLink: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"%3E%3Crect width="4" height="3" fill="teal"/%3E%3C/svg%3E' })
    file('Old pricing', `${G}spreadsheet`, 60, { trashed: true })

    const mail = (thread: string, days: number, h: number, m: Partial<Msg> & Pick<Msg, 'from' | 'subject' | 'text'>) => this.mails.push({ id: this.id('m'), threadId: thread, labelIds: ['INBOX'], internalDate: String(at(-days, h).getTime()), to: 'Ana Reyes <ana@example.com>', ...m })
    mail('t1', 1, 16, { from: 'Ana Reyes <ana@example.com>', to: 'Marisol Keane <marisol@norrland.example>', subject: 'Moving your webhooks to Relay', text: 'Hi Marisol,\n\nRelay is ready for your endpoints. Shall we move them this week?\n\nAna', labelIds: ['SENT'] })
    mail('t1', 0, 8, { from: 'Marisol Keane <marisol@norrland.example>', subject: 'Re: Moving your webhooks to Relay', labelIds: ['INBOX', 'UNREAD'], text: 'Thursday works.', file: { name: 'endpoints.csv', size: 18_400 },
      html: '<div style="font-family:Arial;color:#222"><p>Hi Ana,</p><p>Thursday works for us. Two things first:</p><ul><li>We have <b>14 endpoints</b>, the list is attached</li><li>Can retries go to <a href="https://norrland.example/hooks">our second receiver</a>?</li></ul><p>Best,<br>Marisol</p><img src="https://track.example/o.gif" width="1" height="1"><img src="https://norrland.example/logo.png" alt="Norrland AB"></div><div class="gmail_quote"><div>On Tue, Ana Reyes wrote:</div><blockquote type="cite">Relay is ready for your endpoints. Shall we move them this week?</blockquote></div>' })
    mail('t2', 0, 7, { from: 'GitHub <notifications@github.com>', subject: '[octo/relay] Retry failed deliveries with backoff (#3)', labelIds: ['INBOX', 'UNREAD'], text: 'tundeo approved this pull request.\n\nLooks good. One question about the last delay.\n\nhttps://github.com/octo/relay/pull/3' })
    mail('t3', 2, 11, { from: 'Tunde Okafor <tunde@example.com>', subject: 'Docs for signature checks', labelIds: ['INBOX', 'STARRED'], text: 'The Go example is done. Could you read it before Friday?' })
    mail('t4', 4, 9, { from: '"Fly Receipts" <billing@host.example>', subject: 'Your receipt for November', text: 'Total: $28.90' })
    mail('t5', 9, 14, { from: 'Ines Duarte <ines@example.com>', subject: 'Lunch when you are in Porto?', text: 'I am around all week.' })
    mail('t6', 1, 18, { from: 'Ana Reyes <ana@example.com>', to: 'team@example.com', subject: 'What ships on the 20th', labelIds: ['DRAFT'], text: 'Hi all,\n\nthree things ship on the 20th:' })
    this.drafts.push({ id: 'd1', message: this.mails[this.mails.length - 1].id })

    const event = (summary: string, days: number, from: number, to: number, more = {}) => this.events.push({ id: this.id('e'), cal: 'ana@example.com', status: 'confirmed', summary, start: { dateTime: at(days, Math.floor(from), (from % 1) * 60).toISOString() }, end: { dateTime: at(days, Math.floor(to), (to % 1) * 60).toISOString() }, htmlLink: 'https://calendar.google.com/', organizer: { email: 'ana@example.com', self: true }, ...more })
    event('Stand-up', 0, 9.5, 9.75, { recurringEventId: 'r1' }); event('Stand-up', 1, 9.5, 9.75, { recurringEventId: 'r1' }); event('Stand-up', 2, 9.5, 9.75, { recurringEventId: 'r1' })
    event('Move Norrland’s webhooks', 1, 14, 15.5, { location: 'Google Meet', hangoutLink: 'https://meet.google.com/abc', description: 'Their 14 endpoints, one by one.\nList: https://norrland.example/hooks', organizer: { email: 'marisol@norrland.example', displayName: 'Marisol Keane' }, attendees: [{ email: 'marisol@norrland.example', displayName: 'Marisol Keane', organizer: true, responseStatus: 'accepted' }, { email: 'ana@example.com', self: true, responseStatus: 'needsAction' }, { email: 'tunde@example.com', displayName: 'Tunde Okafor', responseStatus: 'tentative' }] })
    event('Pricing review', 1, 14.5, 15.5); event('Dentist', 3, 8, 9, { location: 'Rua do Almada 12' }); event('Launch call', 4, 16, 17); event('1:1 with Tunde', 0, 13, 13.5); event('Write the announcement', 0, 15, 17)
    this.events.push({ id: this.id('e'), cal: 'team', status: 'confirmed', summary: 'Relay 1.0', start: { date: day(4) }, end: { date: day(5) }, organizer: { self: true } }, { id: this.id('e'), cal: 'team', status: 'confirmed', summary: 'Tunde away', start: { date: day(-2) }, end: { date: day(1) }, organizer: { self: true } })
  }

  async connect(context: BrowserContext, page: Page, opts: { services?: string[]; scopes?: string[] } = {}) {
    await context.route(/https:\/\/(www|gmail|docs|sheets|oauth2|people)\.googleapis\.com\//, r => this.handle(r))
    const scopes = (opts.scopes ?? [...SCOPES, 'drive']).map(s => `https://www.googleapis.com/auth/${s}`)
    await page.evaluate(([services, scopes]) => Promise.all([
      chrome.storage.session.set({ google_token: { value: 'ya29.fake', until: Date.now() + 3_000_000, scopes } }),
      chrome.storage.local.set({ devflow_google: { email: 'ana@example.com', name: 'Ana Reyes', picture: null, services, agents: {}, scopes } }),
    ]), [opts.services ?? ['drive', 'docs', 'calendar', 'gmail', 'photos'], scopes] as const)
  }

  message(m: Msg, full: boolean) {
    const headers = [['From', m.from], ['To', m.to], ...(m.cc ? [['Cc', m.cc]] : []), ['Subject', m.subject], ['Date', new Date(Number(m.internalDate)).toUTCString()], ['Message-ID', `<${m.id}@example.com>`]].map(([name, value]) => ({ name, value }))
    const parts = [{ mimeType: 'text/plain', body: { data: b64(m.text) } }, ...(m.html ? [{ mimeType: 'text/html', body: { data: b64(m.html) } }] : []), ...(m.file ? [{ mimeType: 'text/csv', filename: m.file.name, body: { attachmentId: 'a1', size: m.file.size } }] : [])]
    return { id: m.id, threadId: m.threadId, labelIds: m.labelIds, internalDate: m.internalDate, snippet: m.text.replace(/\s+/g, ' ').slice(0, 120), payload: { headers, ...(full ? { mimeType: 'multipart/mixed', parts } : {}) } }
  }

  async handle(route: Route) {
    const req = route.request(), url = new URL(req.url()), p = decodeURIComponent(url.pathname), method = req.method()
    const json = () => JSON.parse(req.postData() || '{}')
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Location' }
    const ok = (body: unknown) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(body) })
    const raw = (body: string, contentType: string) => route.fulfill({ status: 200, headers: cors, contentType, body })
    const no = (status = 404, message = 'Not found') => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { message } }) })
    if (method !== 'GET') this.log.push(`${method} ${p}`)
    let m: RegExpExecArray | null
    const now = new Date().toISOString()

    /* Contacts */
    if (p === '/v1/people/me/connections') return ok({ connections: [{ names: [{ displayName: 'Marisol Keane' }], emailAddresses: [{ value: 'marisol@norrland.example' }] }] })
    if (p === '/v1/otherContacts') return ok({ otherContacts: [{ emailAddresses: [{ value: 'marta@example.com' }] }] })
    if (p === '/v1/people:searchContacts' || p === '/v1/otherContacts:search') {
      const word = url.searchParams.get('query')!.toLowerCase(), saved = p.includes('people:')
      const people = saved ? [['Marisol Keane', 'marisol@norrland.example'], ['Marek Novak', 'marek@example.com']] : [['', 'marta@example.com']]
      return ok({ results: word ? people.filter(x => x.some(v => v.toLowerCase().startsWith(word))).map(([name, value]) => ({ person: { ...(name ? { names: [{ displayName: name }] } : {}), emailAddresses: [{ value }] } })) : [] })
    }
    /* Drive */
    if (p === '/drive/v3/about') return ok({ storageQuota: { limit: String(15 * 1024 ** 3), usage: '6657199308', usageInDrive: '4509715660', usageInDriveTrash: '322122547' } })
    if (p === '/drive/v3/files' && method === 'GET') {
      const q = url.searchParams.get('q') ?? ''
      const mark = /appProperties has \{ key='([^']+)' and value='([^']+)' \}/.exec(q)
      if (mark) return ok({ files: this.files.filter(f => !f.trashed && f.appProperties?.[mark[1]] === mark[2]) })
      const parent = /'([^']+)' in parents/.exec(q)?.[1], named = /name='([^']+)'/.exec(q)?.[1], word = /name contains '([^']+)'/.exec(q)?.[1]?.toLowerCase(), types = [...q.matchAll(/mimeType='([^']+)'/g)].map(x => x[1]), not = /mimeType!='([^']+)'/.exec(q)?.[1], media = /mimeType contains '([^']+)'/.exec(q)?.[1]
      const files = this.files.filter(f => !!f.trashed === q.includes('trashed=true') && (!parent || f.parents.includes(parent)) && (!named || f.name === named) && (!word || f.name.toLowerCase().includes(word)) && (!types.length && !media || types.includes(f.mimeType) || !!media && f.mimeType.startsWith(media)) && f.mimeType !== not && (!q.includes('starred=true') || f.starred) && (!q.includes('sharedWithMe') || !f.ownedByMe))
        .sort((a, b) => (parent ? Number(b.mimeType.endsWith('folder')) - Number(a.mimeType.endsWith('folder')) || a.name.localeCompare(b.name) : b.modifiedTime.localeCompare(a.modifiedTime)))
      // As Google does it: a token for the next page, and no total.
      const at = Number(url.searchParams.get('pageToken') ?? 0), end = at + Number(url.searchParams.get('pageSize') ?? 100)
      return ok({ files: files.slice(at, end), ...(end < files.length ? { nextPageToken: String(end) } : {}) })
    }
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'Access-Control-Allow-Headers': '*, Authorization', 'Access-Control-Allow-Methods': '*' } })
    if (p === '/upload/drive/v3/files' && method === 'POST' && url.searchParams.get('uploadType') === 'resumable') {
      const f: File = { id: this.id('f'), parents: ['root'], modifiedTime: now, ownedByMe: true, owners: [], size: req.headers()['x-upload-content-length'], ...json() }
      this.files.push(f)
      return route.fulfill({ status: 200, headers: { ...cors, Location: this.uploadBase + f.id } })
    }
    if ((m = /^\/upload\/session\/(.+)$/.exec(p))) { await this.hold; const f = this.files.find(x => x.id === m![1])!; return ok(f).catch(() => {}) }
    if (p === '/upload/drive/v3/files' && method === 'POST') {
      // A multipart upload: the file's details, then its text (Markdown becomes a Doc).
      const [, metaPart, bodyPart] = (req.postData() ?? '').split(/--devflow[a-z0-9]+\r\n/)
      const meta = JSON.parse(metaPart.split('\r\n\r\n')[1])
      const f: File = { id: this.id('f'), parents: ['root'], modifiedTime: now, ownedByMe: true, owners: [], ...meta, text: bodyPart?.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n--devflow[a-z0-9]+--$/, '') }
      this.files.push(f)
      return ok(f)
    }
    if (p === '/drive/v3/files' && method === 'POST') { const f: File = { id: this.id('f'), parents: ['root'], modifiedTime: now, ownedByMe: true, owners: [], ...json() }; this.files.push(f); return ok(f) }
    if ((m = /^\/(?:upload\/)?drive\/v3\/files\/([^/]+)(\/export)?$/.exec(p))) {
      const f = this.files.find(x => x.id === m![1])
      if (!f) return no()
      if (m[2]) return raw(f.text ?? '', url.searchParams.get('mimeType')!)
      if (method === 'PATCH') {
        if (p.startsWith('/upload')) f.text = req.postData() ?? ''
        else { const { appProperties, ...rest } = json(); Object.assign(f, rest); if (appProperties) f.appProperties = { ...f.appProperties, ...appProperties }; const to = url.searchParams.get('addParents'); if (to) f.parents = [to] }
        f.modifiedTime = now
      }
      return url.searchParams.get('alt') === 'media' ? raw(f.text ?? '', f.mimeType) : ok(f)
    }
    /* Docs and Sheets */
    if (p === '/v1/documents') { const f: File = { id: this.id('f'), name: json().title, mimeType: `${G}document`, parents: ['root'], modifiedTime: now, ownedByMe: true, owners: [], text: '' }; this.files.push(f); return ok({ documentId: f.id }) }
    if (p === '/v4/spreadsheets') {
      const body = json(), f: File = { id: this.id('f'), name: body.properties.title, mimeType: `${G}spreadsheet`, parents: ['root'], modifiedTime: now, ownedByMe: true, owners: [] }
      this.files.push(f); this.cells[f.id] = []
      if (body.sheets) this.tabs[f.id] = Object.fromEntries(body.sheets.map((s: any) => [s.properties.title, []]))
      return ok({ spreadsheetId: f.id })
    }
    if ((m = /^\/v4\/spreadsheets\/([^/:]+):batchUpdate$/.exec(p))) {
      const tabs = this.tabs[m[1]] ??= {}
      for (const r of json().requests ?? []) if (r.addSheet) tabs[r.addSheet.properties.title] = []
      return ok({ replies: [] })
    }
    if ((m = /^\/v4\/spreadsheets\/([^/]+)\/values:batchClear$/.exec(p))) { const tabs = this.tabs[m[1]] ??= {}; for (const r of json().ranges) tabs[/^'?([^'!]+)'?!/.exec(r)![1]] = []; return ok({}) }
    if ((m = /^\/v4\/spreadsheets\/([^/]+)\/values:batchUpdate$/.exec(p))) { const tabs = this.tabs[m[1]] ??= {}; for (const d of json().data) tabs[/^'?([^'!]+)'?!/.exec(d.range)![1]] = d.values; return ok({}) }
    if ((m = /^\/v4\/spreadsheets\/([^/]+)$/.exec(p)) && this.tabs[m[1]]) return ok({ properties: { title: this.files.find(f => f.id === m![1])?.name }, sheets: Object.keys(this.tabs[m[1]]).map((title, sheetId) => ({ properties: { sheetId, title, gridProperties: { rowCount: 1000, columnCount: 26 } } })) })
    if ((m = /^\/v4\/spreadsheets\/([^/]+)\/values\/'([^']+)'!/.exec(p)) && this.tabs[m[1]]?.[m[2]] && method === 'GET') return ok({ values: this.tabs[m[1]][m[2]] })
    if ((m = /^\/v4\/spreadsheets\/([^/]+)$/.exec(p))) return ok({ properties: { title: 'x' }, sheets: ['Costs', 'Plan'].map((title, sheetId) => ({ properties: { sheetId, title, gridProperties: { rowCount: 1000, columnCount: 26 } } })) })
    if ((m = /^\/v4\/spreadsheets\/([^/]+)\/values\/'([^']+)'!([A-Z])(\d+)/.exec(p))) {
      const cells = this.cells[m[1]] ??= []
      if (method === 'PUT') { const r = Number(m[4]) - 1, c = m[3].charCodeAt(0) - 65; while (cells.length <= r) cells.push([]); while (cells[r].length < c) cells[r].push(''); cells[r][c] = json().values[0][0]; return ok({}) }
      return ok({ values: m[2] === 'Plan' ? [] : cells })
    }
    /* Calendar */
    if (p === '/calendar/v3/calendars' && method === 'POST') { const c = { id: `devflow-${this.id('c')}@group.calendar.google.com`, summary: json().summary, description: json().description }; this.calendars.push(c); return ok(c) }
    if ((m = /^\/calendar\/v3\/calendars\/([^/]+)$/.exec(p))) { const c = this.calendars.find(x => x.id === m![1]); return c ? ok(c) : no() }
    if (p === '/calendar/v3/users/me/calendarList') return ok({ items: [...this.calendars.map(c => ({ ...c, selected: true, accessRole: 'owner', backgroundColor: '#5b7fd6' })), { id: 'ana@example.com', summary: 'ana@example.com', summaryOverride: 'Ana Reyes', primary: true, selected: true, accessRole: 'owner', backgroundColor: '#7986cb' }, { id: 'team', summary: 'Relay team', selected: true, accessRole: 'writer', backgroundColor: '#0b8043' }, { id: 'holidays', summary: 'Holidays in Portugal', accessRole: 'reader', backgroundColor: '#f6bf26' }] })
    if ((m = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/(.+))?$/.exec(p))) {
      const cal = m[1] === 'primary' ? 'ana@example.com' : m[1]
      if (!m[2] && method === 'POST') { const e = { id: this.id('e'), cal, status: 'confirmed', organizer: { self: true }, updated: now, ...json() }; this.events.push(e); return ok(e) }
      if (!m[2]) {
        const t = (x: any) => Date.parse(x.dateTime ?? `${x.date}T00:00:00`)
        const min = Date.parse(url.searchParams.get('timeMin') ?? '1970-01-01T00:00:00Z'), max = Date.parse(url.searchParams.get('timeMax') ?? '2999-01-01T00:00:00Z')
        const [key, value] = (url.searchParams.get('privateExtendedProperty') ?? '').split('=')
        // Like Google: the filter is name=value, nothing else.
        if (key && value === undefined) return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: { code: 400, message: 'Invalid value for: privateExtendedProperty' } }) })
        const text = url.searchParams.get('q')?.toLowerCase()
        return ok({ items: this.events.filter(e => e.cal === cal && t(e.end) > min && t(e.start) < max && (!key || (value === undefined ? key in (e.extendedProperties?.private ?? {}) : e.extendedProperties?.private?.[key] === value)) && (!text || `${e.summary} ${e.description ?? ''}`.toLowerCase().includes(text))) })
      }
      const e = this.events.find(x => x.id === m![2])
      if (!e) return no()
      if (method === 'DELETE') { this.events = this.events.filter(x => x !== e); return route.fulfill({ status: 204, headers: cors }) }
      if (method === 'PATCH') { const { extendedProperties, ...rest } = json(); Object.assign(e, rest, { updated: now }); if (extendedProperties?.private) e.extendedProperties = { private: { ...e.extendedProperties?.private, ...extendedProperties.private } } }
      return ok(e)
    }
    /* Gmail */
    const g = p.replace('/gmail/v1/users/me', '')
    const thread = (id: string, full: boolean) => ({ id, messages: this.mails.filter(x => x.threadId === id).map(x => this.message(x, full)) })
    if (g === '/labels' && method === 'POST') { const l = { id: this.id('Label_'), name: json().name, type: 'user' as const }; this.labels.push(l); return ok(l) }
    if ((m = /^\/labels\/([^/]+)$/.exec(g)) && method === 'PATCH') { const l = this.labels.find(x => x.id === m![1]); if (!l) return no(); l.name = json().name; return ok(l) }
    if (g === '/labels') return ok({ labels: [{ id: 'INBOX', name: 'INBOX', type: 'system', threadsUnread: new Set(this.mails.filter(x => x.labelIds.includes('INBOX') && x.labelIds.includes('UNREAD')).map(x => x.threadId)).size }, ...this.labels] })
    if (g === '/threads') {
      const label = url.searchParams.get('labelIds'), all = (url.searchParams.get('q') ?? '').toLowerCase(), unread = all.includes('is:unread'), q = all.replace('is:unread', '').trim()
      const hit = this.mails.filter(x => (label ? x.labelIds.includes(label) : !x.labelIds.includes('TRASH')) && (!unread || x.labelIds.includes('UNREAD')) && (!q || `${x.from} ${x.subject} ${x.text}`.toLowerCase().includes(q))).sort((a, b) => Number(b.internalDate) - Number(a.internalDate))
      return ok({ threads: [...new Set(hit.map(x => x.threadId))].map(id => ({ id })) })
    }
    if ((m = /^\/threads\/([^/]+)(?:\/(modify|trash|untrash))?$/.exec(g))) {
      const mine = this.mails.filter(x => x.threadId === m![1])
      const change = m[2] === 'modify' ? json() : m[2] === 'trash' ? { addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] } : m[2] === 'untrash' ? { removeLabelIds: ['TRASH'] } : null
      if (change) for (const x of mine) x.labelIds = [...new Set([...x.labelIds.filter(l => !change.removeLabelIds?.includes(l)), ...(change.addLabelIds ?? [])])]
      return ok(thread(m[1], url.searchParams.get('format') === 'full'))
    }
    if (g === '/drafts' && method === 'GET') return ok({ drafts: this.drafts.map(d => ({ id: d.id, message: { id: d.message } })) })
    if (g === '/drafts/send') { const d = this.drafts.find(x => x.id === json().id)!, x = this.mails.find(y => y.id === d.message)!; x.labelIds = ['SENT']; this.drafts = this.drafts.filter(y => y !== d); return ok({ id: x.id, threadId: x.threadId }) }
    if ((m = /^\/drafts(?:\/([^/]+))?$/.exec(g))) {
      const known = this.drafts.find(d => d.id === m![1])
      if (method === 'DELETE') { this.drafts = this.drafts.filter(d => d !== known); this.mails = this.mails.filter(x => x.id !== known!.message); return route.fulfill({ status: 204, headers: cors }) }
      if (method === 'GET') return ok({ id: known!.id, message: this.message(this.mails.find(x => x.id === known!.message)!, true) })
      const { raw: text, threadId } = json().message
      const [head, body] = Buffer.from(text, 'base64url').toString('utf8').split('\r\n\r\n')
      const h = (n: string) => new RegExp(`^${n}: (.*)$`, 'm').exec(head)?.[1]?.trim() ?? ''
      if (known) this.mails = this.mails.filter(x => x.id !== known.message)
      const id = this.id('m')
      this.mails.push({ id, threadId: threadId ?? this.id('t'), labelIds: ['DRAFT'], internalDate: String(Date.now()), from: 'Ana Reyes <ana@example.com>', to: h('To'), subject: h('Subject'), text: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8') })
      const d = known ?? { id: this.id('d'), message: id }
      d.message = id
      if (!known) this.drafts.push(d)
      return ok({ id: d.id, message: { id } })
    }
    if ((m = /^\/messages\/([^/]+)$/.exec(g))) { const x = this.mails.find(y => y.id === m![1]); return !x ? no() : url.searchParams.get('format') === 'raw' ? ok({ id: x.id, raw: b64(`From: ${x.from}\r\nSubject: ${x.subject}\r\n\r\n${x.text}`) }) : ok(this.message(x, true)) }
    if (/\/attachments\//.test(g)) return ok({ data: b64('url\nhttps://norrland.example/hooks/1\n') })
    return no(501, `The fake has no ${method} ${p}`)
  }
}
