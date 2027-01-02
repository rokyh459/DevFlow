import { z } from 'zod'
import { newId } from '../model/ids'
import { readCsv, writeCsv } from './csv'
import { entryOf, type Entry, type EntryInput, type Kind } from './entry'
import { readOtpLink, toBase32 } from './totp'

/*
 * Passwords from somewhere else: a CSV of Chrome, Edge, Brave or 1Password, Bitwarden's JSON, and otpauth:// links, also those
 * Google Authenticator makes when it moves to another phone. What it is, is told from what is in it.
 */
export interface Read { entries: Entry[]; /** What was there and isn't taken over. */ skipped: number }
export class CantRead extends Error {}

const clip = (s: string | null | undefined, most: number) => (s ?? '').slice(0, most)
const totp = (text: string): EntryInput['factors'] => {
  if (!text.trim()) return {}
  const link = readOtpLink(text)
  return { [newId()]: link ? { type: 'totp', secret: link.secret, digits: link.digits, period: link.period, algorithm: link.algorithm, label: clip(link.issuer, 200) } : { type: 'totp', secret: clip(text.trim(), 500) } }
}
const host = (site: string) => { try { return new URL(site).hostname.replace(/^www\./, '') } catch { return site } }
interface Raw extends EntryInput { kind?: Kind }
/** Null when there is nothing to keep, or it is more than an entry can hold. */
function made(raw: Raw): Entry | null {
  const title = clip((raw.title ?? '').trim() || host(raw.sites?.[0] ?? ''), 200)
  if (!title) return null
  try { return entryOf({ ...raw, title }) } catch { return null }
}
const all = (list: (Raw | null)[]): Read => {
  const entries = list.flatMap(r => { const e = r && made(r); return e ? [e] : [] })
  return { entries, skipped: list.length - entries.length }
}

const NAMES = { title: ['name', 'title'], site: ['url', 'website', 'urls', 'login_uri'], user: ['username', 'login', 'login_username', 'user'], password: ['password', 'login_password'],
  notes: ['note', 'notes', 'notesplain'], otp: ['otpauth', 'totp', 'login_totp', 'one-time password'], tags: ['tags'], favorite: ['favorite', 'favourite'] }
function fromCsv(text: string): Read {
  const [head, ...rows] = readCsv(text), names = (head ?? []).map(h => h.trim().toLowerCase())
  const at = Object.fromEntries(Object.entries(NAMES).map(([k, known]) => [k, names.findIndex(n => known.includes(n))])) as Record<keyof typeof NAMES, number>
  if (at.password < 0 || (at.title < 0 && at.site < 0)) throw new CantRead('Its first line has to name the columns, with a password and a name or url.')
  return all(rows.map(r => {
    const of = (k: keyof typeof NAMES) => (at[k] < 0 ? '' : r[at[k]] ?? ''), site = of('site').trim()
    return {
      title: of('title'), sites: site ? [clip(site, 2000)] : [], fields: { user: of('user'), password: of('password') }, notes: of('notes'), factors: totp(of('otp')),
      tags: of('tags').split(/[;,]/).map(t => clip(t.trim(), 60)).filter(Boolean).slice(0, 30), favorite: /^(1|true)$/i.test(of('favorite')),
    }
  }))
}

const s = z.string().nullish(), item = z.looseObject({
  type: z.number(), name: s, notes: s, favorite: z.boolean().nullish(),
  login: z.looseObject({ username: s, password: s, totp: s, uris: z.array(z.looseObject({ uri: s })).nullish() }).nullish(),
  card: z.looseObject({ cardholderName: s, number: s, expMonth: s, expYear: s, code: s }).nullish(),
  identity: z.record(z.string(), z.unknown()).nullish(), sshKey: z.looseObject({ privateKey: s, publicKey: s }).nullish(),
  fields: z.array(z.looseObject({ name: s, value: s, type: z.number().nullish() })).nullish(),
})
const bitwarden = z.looseObject({ encrypted: z.boolean().nullish(), items: z.array(z.unknown()) })
function fromBitwarden(raw: unknown): Read {
  const file = bitwarden.safeParse(raw)
  if (!file.success) throw new CantRead('This JSON isn’t an export of Bitwarden.')
  if (file.data.encrypted) throw new CantRead('This export is encrypted. Export it from Bitwarden as .json, without a password.')
  return all(file.data.items.map((x): Raw | null => {
    const read = item.safeParse(x)
    if (!read.success) return null
    const { type, login, card, identity, sshKey } = read.data
    const base = { title: read.data.name ?? '', notes: read.data.notes ?? '', favorite: !!read.data.favorite,
      own: Object.fromEntries((read.data.fields ?? []).map((f, i) => [newId(), { label: clip(f.name, 100), type: f.type === 1 ? 'hidden' as const : 'text' as const, value: f.value ?? '', order: i }])) }
    const of = (k: string) => { const v = identity?.[k]; return typeof v === 'string' ? v : '' }
    if (type === 1) return { ...base, sites: (login?.uris ?? []).flatMap(u => u.uri || []).slice(0, 30), fields: { user: login?.username ?? '', password: login?.password ?? '' }, factors: totp(login?.totp ?? '') }
    if (type === 2) return { ...base, kind: 'note' }
    if (type === 3) return { ...base, kind: 'card', fields: { holder: card?.cardholderName ?? '', number: card?.number ?? '', cvc: card?.code ?? '',
      until: card?.expMonth && card.expYear ? `${card.expMonth.padStart(2, '0')}/${card.expYear.slice(-2)}` : '' } }
    if (type === 4) return { ...base, kind: 'identity', fields: { name: [of('firstName'), of('middleName'), of('lastName')].filter(Boolean).join(' '), email: of('email'), phone: of('phone'),
      address: [of('address1'), of('address2'), of('postalCode'), of('city'), of('state'), of('country')].filter(Boolean).join('\n'), document: of('passportNumber') || of('ssn') || of('licenseNumber') } }
    if (type === 5) return { ...base, kind: 'ssh', fields: { private: sshKey?.privateKey ?? '', public: sshKey?.publicKey ?? '' } }
    return null
  }))
}

/** The parts of a protobuf message: numbers and bytes, by field. */
function* parts(b: Uint8Array): Generator<[field: number, value: number | Uint8Array]> {
  let at = 0
  const number = () => { let n = 0, by = 1; for (;;) { if (at >= b.length) throw new CantRead('This link is cut off.'); const x = b[at++]; n += (x & 127) * by; if (x < 128) return n; by *= 128 } }
  while (at < b.length) {
    const tag = number(), kind = tag & 7
    if (kind === 0) yield [tag >>> 3, number()]
    else if (kind === 2) { const n = number(); if (at + n > b.length) throw new CantRead('This link is cut off.'); yield [tag >>> 3, b.subarray(at, at += n)] }
    else throw new CantRead('This link can’t be read.')
  }
}
const utf8 = (v: unknown) => (v instanceof Uint8Array ? new TextDecoder().decode(v) : '')
/** Google Authenticator's export: several accounts in one link. Counter-based ones can't be used here. */
function fromMigration(link: string): (Raw | null)[] {
  let bytes: Uint8Array
  try { bytes = Uint8Array.from(atob(new URL(link).searchParams.get('data')!.replace(/ /g, '+')), c => c.charCodeAt(0)) } catch { throw new CantRead('This link can’t be read.') }
  return [...parts(bytes)].filter(([field]) => field === 1).map(([, account]) => {
    if (!(account instanceof Uint8Array)) return null
    const f = new Map(parts(account)), secret = f.get(1), algorithm = ({ 0: 'SHA-1', 1: 'SHA-1', 2: 'SHA-256', 3: 'SHA-512' } as const)[Number(f.get(4) ?? 1)]
    if (!(secret instanceof Uint8Array) || !algorithm || f.get(6) === 1) return null
    const name = utf8(f.get(2)), issuer = utf8(f.get(3)) || (name.includes(':') ? name.split(':')[0] : '')
    return { title: issuer || name, fields: { user: name.replace(/^[^:]*:\s*/, '') }, factors: { [newId()]: { type: 'totp', secret: toBase32(secret), algorithm, digits: f.get(5) === 2 ? 8 : 6 } } }
  })
}
const fromLinks = (lines: string[]) => all(lines.flatMap((l): (Raw | null)[] => {
  if (/^otpauth-migration:/i.test(l)) return fromMigration(l)
  const link = readOtpLink(l)
  return [link && { title: link.issuer || link.account, fields: { user: link.account }, factors: totp(l) }]
}))

export function readImport(text: string): Read {
  const trimmed = text.replace(/^\uFEFF/, '').trim()
  if (!trimmed) throw new CantRead('There is nothing in it.')
  if (/^otpauth(-migration)?:/i.test(trimmed)) return fromLinks(trimmed.split(/\s+/))
  if (/^[{[]/.test(trimmed)) {
    let raw: unknown
    try { raw = JSON.parse(trimmed) } catch { throw new CantRead('This JSON is damaged or cut off.') }
    return fromBitwarden(raw)
  }
  return fromCsv(trimmed)
}

/** For another password manager, in the clear: the columns most of them read. Only what has a password. */
export function toCsv(list: Entry[]): string {
  const rows = list.filter(e => e.fields.password).map(e => {
    const f = Object.values(e.factors).find(x => x.type === 'totp' && x.secret)
    const link = f ? `otpauth://totp/${encodeURIComponent(e.title)}?secret=${f.secret.replace(/[\s-]/g, '')}&digits=${f.digits}&period=${f.period}&algorithm=${f.algorithm.replace('-', '')}` : ''
    return [e.title, e.sites[0] ?? '', e.fields.user ?? '', e.fields.password, e.notes, link]
  })
  return writeCsv([['name', 'url', 'username', 'password', 'notes', 'otpauth'], ...rows])
}
