import type { Entry, Kind } from '@devflow/core/secrets/entry'
import { KIND, type FieldDef } from '@devflow/core/secrets/kinds'

/** Short ones that go together: two in a row. */
const PAIRS: Partial<Record<Kind, string[]>> = {
  apiKey: ['scopes', 'expires'], card: ['until', 'cvc'], bank: ['bank', 'holder', 'bic', 'pin'], identity: ['name', 'born', 'email', 'phone', 'document', 'expires'], wifi: ['network', 'security'],
  licence: ['version', 'expires'], service: ['account', 'plan', 'price', 'currency', 'cycle', 'renews', 'owner', 'payer'],
  key: ['open', 'expires', 'scopes', 'used', 'rotateDays', 'rotated'], server: ['host', 'port'], database: ['host', 'port'],
  domain: ['registrar', 'dns', 'expires', 'renewal'], signing: ['app', 'alias', 'fingerprint', 'expires'],
}
/** Seldom filled in: under More. */
const SELDOM: Partial<Record<Kind, string[]>> = {
  service: ['dashboard', 'docs', 'status', 'support', 'owner', 'payer'], key: ['scopes', 'used', 'rotateDays', 'rotated', 'rotateHow'],
  server: ['private', 'passphrase'], domain: ['private'], signing: ['where', 'fingerprint', 'expires'],
}
const seldom = (kind: Kind, f: FieldDef) => !!SELDOM[kind]?.includes(f.id)

export const inPair = (kind: Kind, id: string) => !!PAIRS[kind]?.includes(id)
export const mainFields = (kind: Kind) => KIND[kind].fields.filter(f => !seldom(kind, f))
export const moreFields = (kind: Kind) => KIND[kind].fields.filter(f => seldom(kind, f))
/** What is filled in under More, by name: never what is in it. */
export const saidMore = (e: Entry) => [...moreFields(e.kind).filter(f => e.fields[f.id]).map(f => f.label), ...(e.tags.length ? ['Tags'] : [])].join(' · ')
