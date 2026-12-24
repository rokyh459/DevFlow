import React, { useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { forgetToken, GRANTS, JWT_ALG, redirectUrl, tokenKey, tokenOf } from '../../core/api/auth'
import type { ApiSettings, Token } from '../../core/api/client'
import type { Auth } from '../../core/api/request'
import type { Variable } from '../../core/api/variables'
import { Button, Field, Segmented, Select } from '../../ui'
import { CodeField, SecretInput, Tools, VarInput } from './fields'

const KINDS: { value: Auth['kind']; label: string }[] = [
  { value: 'none', label: 'No auth' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Basic auth' }, { value: 'apikey', label: 'API key' }, { value: 'oauth2', label: 'OAuth 2.0' },
  { value: 'jwt', label: 'JWT' }, { value: 'digest', label: 'Digest auth' }, { value: 'aws', label: 'AWS Signature' },
]
const ABOUT: Partial<Record<Auth['kind'], string>> = {
  basic: 'Sent with every request, only encoded. Use it over https.', digest: 'The server asks first, and the password itself is never sent.', jwt: 'A new token is signed for each request, and sent as a bearer token.',
  aws: 'Each request is signed with the keys, which aren’t sent.',
}
export const kindName = (k: Auth['kind']) => KINDS.find(x => x.value === k)?.label ?? 'No auth'

/** How a request signs in; for a folder, how all in it do. `from`: the folder whose sign-in is used, when it is that one's. */
export function AuthForm({ auth: a, onChange, inherit, from, vars, settings }: { auth: Auth; onChange: (a: Auth) => void; inherit: boolean; from?: { title: string; auth: Auth }; vars: Variable[]; settings: ApiSettings | undefined }) {
  const m = a.more ?? {}, more = (p: Record<string, string>) => onChange({ ...a, more: { ...m, ...p } })
  const text = (label: string, value: string, onValue: (v: string) => void, o: { secret?: boolean; whole?: boolean; hint?: string; place?: string } = {}) =>
    <Field label={label} className={o.whole ? undefined : 'half'} hint={o.hint}>{o.secret ? <SecretInput value={value} onValue={onValue} placeholder={o.place} /> : <VarInput value={value} onValue={onValue} placeholder={o.place} />}</Field>
  const secret = (label: string, whole = false) => text(label, a.secret, v => onChange({ ...a, secret: v }), { secret: true, whole })
  const user = (label: string, place?: string) => text(label, a.user, v => onChange({ ...a, user: v }), { place })
  return (
    <div className="form-grid">
      <Tools><Select size="s" className="api-kind" label="Type" value={a.kind} options={[...(inherit ? [{ value: 'inherit' as const, label: 'Same as its folder' }] : []), ...KINDS]} onChange={kind => kind && onChange({ kind, user: '', secret: '' })} /></Tools>
      {a.kind === 'none' && <p className="muted">It is sent without signing in.</p>}
      {a.kind === 'inherit' && <p className="muted">{from ? <>{kindName(from.auth.kind)}, from {from.title}.</> : 'No folder it is in has one, so it goes without.'}</p>}
      {a.kind === 'bearer' && <>{secret('Token')}{text('Word before it', m.prefix ?? '', v => more({ prefix: v }), { place: 'Bearer' })}</>}
      {(a.kind === 'basic' || a.kind === 'digest') && <>{user('Name')}{secret('Password')}</>}
      {a.kind === 'apikey' && <>{user('Key', 'X-Api-Key')}{secret('Value')}<Segmented size="s" label="Send it in" value={m.in === 'query' ? 'query' : 'header'} onChange={v => more({ in: v })} options={[{ value: 'header', label: 'In a header' }, { value: 'query', label: 'In the address' }]} /></>}
      {a.kind === 'aws' && <>{user('Access key')}{secret('Secret key')}{text('Region', m.region ?? '', v => more({ region: v }), { place: 'us-east-1' })}{text('Service', m.service ?? '', v => more({ service: v }), { place: 'execute-api' })}{text('Session token', m.session ?? '', v => more({ session: v }), { secret: true, whole: true })}</>}
      {a.kind === 'jwt' && <>
        <Field label="Algorithm" className="half"><Select label="Algorithm" value={m.alg || 'HS256'} options={[...JWT_ALG]} onChange={v => v && more({ alg: v })} /></Field>
        {secret(/^HS/.test(m.alg || 'HS256') ? 'Secret' : 'Private key')}
        <Field label="Payload"><CodeField kind="json" label="Payload" value={m.payload ?? ''} hint={'{ "sub": "{{user_id}}" }'} onChange={v => more({ payload: v })} /></Field>
      </>}
      {a.kind === 'oauth2' && <>
        <Field label="Grant"><Select label="Grant" value={m.grant || 'client_credentials'} options={[...GRANTS]} onChange={v => v && more({ grant: v })} /></Field>
        {m.grant === 'authorization_code' && text('Sign-in address', m.authUrl ?? '', v => more({ authUrl: v }), { whole: true, place: 'https://…/authorize', hint: redirectUrl().startsWith('https') ? `Allow this address to come back to: ${redirectUrl()}` : undefined })}
        {text('Token address', m.tokenUrl ?? '', v => more({ tokenUrl: v }), { whole: true, place: 'https://…/token' })}
        {user('Client ID')}{secret('Client secret')}
        {m.grant === 'password' && <>{text('Name', m.username ?? '', v => more({ username: v }))}{text('Password', m.password ?? '', v => more({ password: v }), { secret: true })}</>}
        {text('Scope', m.scope ?? '', v => more({ scope: v }))}{text('Audience', m.audience ?? '', v => more({ audience: v }))}
        <Segmented size="s" label="Send the client in" value={m.as === 'basic' ? 'basic' : 'body'} onChange={v => more({ as: v })} options={[{ value: 'body', label: 'Client in the body' }, { value: 'basic', label: 'Client in a header' }]} />
        <TokenLine auth={a} vars={vars} settings={settings} />
      </>}
      {ABOUT[a.kind] && <p className="field-hint">{ABOUT[a.kind]}</p>}
    </div>
  )
}

function TokenLine({ auth, vars, settings }: { auth: Auth; vars: Variable[]; settings: ApiSettings | undefined }) {
  const [token, setToken] = useState<Token | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const sign = JSON.stringify([auth, vars])
  useEffect(() => { let live = true; void tokenKey(auth, vars).then(k => { if (live) setToken(settings?.tokens?.[k] ?? null) }); return () => { live = false } }, [sign, settings]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setError(''), [sign, token])
  const get = async () => { setBusy(true); setError(''); try { await tokenOf(auth, vars, true) } catch (e) { setError((e as Error).message) } finally { setBusy(false) } }
  const left = token?.expires ? Math.round((token.expires - Date.now()) / 60_000) : null
  return <div className="api-token">
    <Button size="s" icon={<KeyRound size={14} />} loading={busy} onClick={() => void get()}>{token ? 'Get a new token' : 'Get a token'}</Button>
    <span className="muted">{!token ? 'Send gets one by itself.' : left === null ? 'There is a token.' : left > 0 ? `The token works for ${left} more min.` : token.refresh ? 'The token is renewed with the next request.' : 'The token has run out.'}</span>
    {token && <Button size="s" variant="ghost" onClick={() => void forgetToken(auth, vars)}>Forget it</Button>}
    {error && <p className="notice red" role="alert"><span>{error}</span></p>}
  </div>
}
