import type { Kind } from './entry'

/** What each kind of entry has. The first field that isn't hidden is shown under its name in a list. */
export type FieldType = 'text' | 'user' | 'password' | 'hidden' | 'long' | 'hiddenLong' | 'link' | 'date' | 'number' | 'choice' | 'environment'
export interface FieldDef { id: string; label: string; type: FieldType; options?: readonly string[]; /** What may be written there. */ hint?: string }
export interface KindDef { label: string; many: string; fields: FieldDef[]; /** Has sites. */ sites?: true; /** Has 2FA. */ factors?: true; /** Has a value for each environment. */ envs?: true }

const f = (id: string, label: string, type: FieldType = 'text', more: Partial<FieldDef> = {}): FieldDef => ({ id, label, type, ...more })
const user = f('user', 'Username or email', 'user'), password = f('password', 'Password', 'password')
const expires = f('expires', 'Ends', 'date'), environment = f('environment', 'Environments', 'environment')
const rotate = [f('rotateDays', 'Replace every (days)', 'number'), f('rotated', 'Last replaced', 'date'), f('rotateHow', 'How to replace it', 'long')]

export const KIND: Record<Kind, KindDef> = {
  login: { label: 'Login', many: 'Logins', fields: [user, password, environment], sites: true, factors: true },
  apiKey: { label: 'API key', many: 'API keys', fields: [user, f('secret', 'Key', 'hidden'), f('scopes', 'What it may do'), expires], sites: true },
  card: {
    label: 'Card', many: 'Cards',
    fields: [f('holder', 'Name on the card'), f('number', 'Number', 'hidden'), f('until', 'Valid until', 'text', { hint: 'MM/YY' }), f('cvc', 'Security code', 'hidden'), f('pin', 'PIN', 'hidden')],
  },
  bank: {
    label: 'Bank account', many: 'Bank accounts',
    fields: [f('bank', 'Bank'), f('holder', 'Holder'), f('iban', 'IBAN or account number', 'hidden'), f('bic', 'BIC or routing number'), f('pin', 'PIN', 'hidden')],
  },
  identity: {
    label: 'Identity', many: 'Identities',
    fields: [f('name', 'Full name'), f('born', 'Date of birth', 'date'), f('email', 'Email'), f('phone', 'Phone'), f('address', 'Address', 'long'), f('document', 'Document number',
      'hidden'), f('expires', 'Document ends', 'date')],
  },
  note: { label: 'Secure note', many: 'Secure notes', fields: [] },
  wifi: { label: 'Wi-Fi', many: 'Wi-Fi', fields: [f('network', 'Network'), f('security', 'Security', 'choice', { options: ['WPA2', 'WPA3', 'WEP', 'None'] }), password] },
  ssh: { label: 'SSH key', many: 'SSH keys', fields: [user, f('public', 'Public key', 'long'), f('private', 'Private key', 'hiddenLong'), f('passphrase', 'Passphrase', 'hidden')] },
  licence: { label: 'Licence', many: 'Licences', fields: [f('to', 'Licensed to'), f('key', 'Licence key', 'hidden'), f('version', 'Version'), expires], sites: true },
  codes: { label: 'Recovery codes', many: 'Recovery codes', fields: [f('codes', 'Codes', 'hiddenLong')] },

  service: {
    label: 'Service', many: 'Services', sites: true,
    fields: [
      f('about', 'What it is for'), f('dashboard', 'Dashboard', 'link'), f('docs', 'Docs', 'link'), f('status', 'Status page', 'link'), f('support', 'Support', 'link'),
      f('account', 'Account', 'user'), f('owner', 'Who looks after it'), f('plan', 'Plan'), f('price', 'Price', 'number'), f('currency', 'Currency', 'text', { hint: 'USD' }),
      f('cycle', 'Paid', 'choice', { options: ['Monthly', 'Yearly', 'Once', 'By use', 'Free'] }), f('renews', 'Renews', 'date'), f('payer', 'Who pays'), environment,
    ],
  },
  key: { label: 'Key', many: 'Keys', envs: true, fields: [f('open', 'Seen by', 'choice', { options: ['Server only', 'Public'] }), expires, f('scopes', 'What it may do'), f('used',
    'Where it is used'), ...rotate] },
  server: {
    label: 'Server', many: 'Servers',
    fields: [f('host', 'Host'), f('port', 'Port', 'number'), user, environment, password, f('private', 'SSH key', 'hiddenLong'), f('passphrase', 'Passphrase', 'hidden')],
  },
  database: {
    label: 'Database', many: 'Databases',
    fields: [f('host', 'Host'), f('port', 'Port', 'number'), f('name', 'Database'), environment, user, password, f('url', 'Connection URL', 'hidden')],
  },
  domain: {
    label: 'Domain or certificate', many: 'Domains and certificates',
    fields: [f('domain', 'Domain'), f('registrar', 'Registrar'), f('dns', 'DNS'), expires, f('renewal', 'Renewal', 'choice', { options: ['By itself', 'By hand'] }), f('private',
      'Private key', 'hiddenLong'), environment],
  },
  oauth: { label: 'OAuth app', many: 'OAuth apps', fields: [f('client', 'Client ID'), f('secret', 'Client secret', 'hidden'), f('redirects', 'Redirect URLs', 'long'), f('scopes',
    'Scopes'), expires, environment] },
  webhook: { label: 'Webhook', many: 'Webhooks', fields: [f('url', 'URL', 'link'), f('secret', 'Signing secret', 'hidden'), f('events', 'Events'), environment] },
  signing: {
    label: 'App signing', many: 'App signing',
    fields: [f('app', 'App ID'), f('alias', 'Key alias'), f('storePassword', 'Keystore password', 'hidden'), f('keyPassword', 'Key password', 'hidden'), f('where', 'Where the file is'),
      f('fingerprint', 'Fingerprint'), expires, environment],
  },
}
export const PERSONAL: readonly Kind[] = ['login', 'apiKey', 'card', 'bank', 'identity', 'note', 'wifi', 'ssh', 'licence', 'codes']
export const OF_PROJECT: readonly Kind[] = ['service', 'key', 'login', 'server', 'database', 'domain', 'oauth', 'webhook', 'signing']

export const isHidden = (type: FieldType) => type === 'password' || type === 'hidden' || type === 'hiddenLong'
const hidden = Object.fromEntries(Object.entries(KIND).map(([kind, def]) => [kind, new Set(def.fields.filter(x => isHidden(x.type)).map(x => x.id))])) as unknown as Record<Kind, ReadonlySet<string>>
export const hiddenFields = (kind: Kind) => hidden[kind]
