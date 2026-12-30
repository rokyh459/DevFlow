import type { Person } from '../ics'
import { call, patient, q } from './call'

/* ── Contacts ── */

const PEOPLE = 'https://people.googleapis.com/v1'
export interface Contact { name: string; emails: string[]; phones?: string[]; company?: string }
interface PersonResult { person?: { names?: { displayName?: string }[]; emailAddresses?: { value?: string }[]; phoneNumbers?: { value?: string }[]; organizations?: { name?: string }[] } }
let warm: Promise<unknown> | null = null
/** Saved contacts first, then people written to before. Google matches the start of words in names and addresses. */
export async function contactsSearch(text: string, limit = 10): Promise<Contact[]> {
  const ask = (path: string, query: string, readMask: string) => call<{ results?: PersonResult[] }>('contacts', `${PEOPLE}/${path}?${new URLSearchParams({ query, readMask, pageSize: String(Math.min(30, limit)) })}`).then(r => r.results ?? [])
  const both = (query: string) => Promise.all([ask('people:searchContacts', query, 'names,emailAddresses,phoneNumbers,organizations'), ask('otherContacts:search', query, 'names,emailAddresses,phoneNumbers')])
  // Google wants one empty search first, so that it has the newest contacts at hand.
  await (warm ??= both('').catch(e => { warm = null; throw e }))
  const seen = new Set<string>(), out: Contact[] = []
  for (const { person: p } of (await both(text.trim())).flat()) {
    const of = (list?: { value?: string }[]) => [...new Set((list ?? []).flatMap(x => x.value ?? []))]
    const emails = of(p?.emailAddresses), phones = of(p?.phoneNumbers), name = p?.names?.[0]?.displayName ?? '', company = p?.organizations?.[0]?.name
    const key = emails[0]?.toLowerCase() ?? `${name}|${phones[0] ?? ''}`
    if ((!emails.length && !phones.length) || seen.has(key)) continue
    seen.add(key)
    out.push({ name, emails, ...(phones.length ? { phones } : {}), ...(company ? { company } : {}) })
  }
  return out.slice(0, limit)
}

interface FullPerson { names?: { displayName?: string; givenName?: string; familyName?: string }[]; emailAddresses?: { value?: string }[]; phoneNumbers?: { value?: string }[]; organizations?: { name?: string; title?: string }[]; addresses?: { formattedValue?: string }[]; birthdays?: { date?: { year?: number; month?: number; day?: number } }[]; biographies?: { value?: string }[]; urls?: { value?: string }[] }
function toPerson(p: FullPerson): Person {
  const of = (list?: { value?: string }[]) => [...new Set((list ?? []).flatMap(x => x.value ?? []))], n = p.names?.[0], born = p.birthdays?.map(b => b.date).find(d => d?.year && d.month && d.day)
  return { name: n?.displayName ?? '', given: n?.givenName, family: n?.familyName, emails: of(p.emailAddresses), phones: of(p.phoneNumbers), company: p.organizations?.[0]?.name, role: p.organizations?.[0]?.title,
    addresses: (p.addresses ?? []).flatMap(a => a.formattedValue ?? []), birthday: born && [born.year, String(born.month).padStart(2, '0'), String(born.day).padStart(2, '0')].join('-'), note: p.biographies?.[0]?.value, links: of(p.urls) }
}
/** Every saved contact, and everyone else Google remembers from mail. */
export async function allContacts(signal?: AbortSignal): Promise<{ saved: Person[]; others: Person[] }> {
  const all = async (path: string, params: Record<string, string>, key: 'connections' | 'otherContacts') => {
    const out: Person[] = []
    let page: string | undefined
    do {
      signal?.throwIfAborted()
      const r = await patient(() => call<{ connections?: FullPerson[]; otherContacts?: FullPerson[]; nextPageToken?: string }>('contacts', `${PEOPLE}/${path}?${q({ ...params, pageSize: 1000, pageToken: page })}`))
      out.push(...(r[key] ?? []).map(toPerson))
      page = r.nextPageToken
    } while (page)
    return out.sort((a, b) => (a.name || a.emails[0] || '').localeCompare(b.name || b.emails[0] || ''))
  }
  const [saved, others] = await Promise.all([
    all('people/me/connections', { personFields: 'names,emailAddresses,phoneNumbers,organizations,addresses,birthdays,biographies,urls' }, 'connections'),
    all('otherContacts', { readMask: 'names,emailAddresses,phoneNumbers' }, 'otherContacts'),
  ])
  return { saved, others }
}
