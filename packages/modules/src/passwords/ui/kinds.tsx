import { Award, CreditCard, Database, FileKey2, Globe, IdCard, Key, KeyRound, Landmark, LifeBuoy, Plug, Server, ShieldCheck, StickyNote, Terminal, Webhook, Wifi,
  type LucideIcon } from 'lucide-react'
import type { Entry, Kind } from '@devflow/core/secrets/entry'
import { isHidden, KIND } from '@devflow/core/secrets/kinds'
import { hostOf, type Item } from './data'

export const KIND_ICON: Record<Kind, LucideIcon> = {
  login: KeyRound, apiKey: Key, card: CreditCard, bank: Landmark, identity: IdCard, note: StickyNote, wifi: Wifi, ssh: Terminal, licence: Award, codes: LifeBuoy,
  service: Plug, key: Key, server: Server, database: Database, domain: Globe, oauth: ShieldCheck, webhook: Webhook, signing: FileKey2,
}

/** The icon of its kind, in the colour of its category. */
export function Mark({ entry, category }: { entry: Entry; category?: Item }) {
  const Icon = KIND_ICON[entry.kind], color = category?.entry.color
  return <span className="pw-mark" style={color ? { '--tone': color } as React.CSSProperties
    : undefined} aria-hidden="true">{entry.kind === 'login' && category?.entry.icon || <Icon size={15} />}</span>
}

const inKind = (e: Entry, test: (type: string) => boolean) => KIND[e.kind].fields.find(f => test(f.type) && e.fields[f.id])
/** What stands under its name in a list. */
export const underName = (e: Entry) => { const f = e.kind === 'service' ? KIND.service.fields.find(x => x.id === 'about' && e.fields.about) : inKind(e, t => t === 'text' || t === 'user')
  return (f && e.fields[f.id]) || (e.sites[0] && hostOf(e.sites[0])) || '' }
/** What is copied most: its user name, and its password, key or number. */
export const userOf = (e: Entry) => { const f = inKind(e, t => t === 'user'); return f ? { label: f.label, value: e.fields[f.id] } : null }
export const secretOf = (e: Entry) => { const f = inKind(e, t => isHidden(t as never)); return f ? { label: f.label, value: e.fields[f.id] } : null }
