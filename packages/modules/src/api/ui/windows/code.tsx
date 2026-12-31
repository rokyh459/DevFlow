import React, { useEffect, useMemo, useState } from 'react'
import { Code as CodeIcon, Cookie as CookieIcon, Copy, X } from 'lucide-react'
import { changeApi, type Cookie } from '@devflow/core/api/client'
import { LANGUAGES, toCode, type Language } from '@devflow/core/api/codegen'
import type { Auth, RequestDraft } from '@devflow/core/api/request'
import type { Variable } from '@devflow/core/api/variables'
import { highlightCode } from '@devflow/core/docs/highlight'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, EmptyState, IconButton, Input, Select, WindowPanel, openWindow } from '@devflow/ui'
import { useApiSettings } from '../state'

/* ── As code ── */

export const openCode = (draft: RequestDraft, vars: Variable[], auth: Auth) => openWindow(<Code draft={draft} vars={vars} auth={auth} />, { icon: <CodeIcon size={16} /> })
const LANG = 'devflow_api_language'
function Code({ draft, vars, auth }: { draft: RequestDraft; vars: Variable[]; auth: Auth }) {
  const [lang, setLang] = useState<Language>(() => { const v = localStorage.getItem(LANG); return LANGUAGES.find(l => l.value === v)?.value ?? 'curl' }), [filled, setFilled] = useState(false), [html, setHtml] = useState<string | null>(null)
  const text = useMemo(() => toCode(lang, draft, filled ? vars : [], auth), [lang, filled])
  useEffect(() => { let live = true; setHtml(null); highlightCode(text, LANGUAGES.find(l => l.value === lang)!.colour).then(h => { if (live) setHtml(h) }, () => {}); return () => { live = false } }, [text])
  return <WindowPanel label="The request as code" width={680}>
    <div className="form-grid">
      <div className="api-body-kind"><Select size="s" className="api-kind" label="Language" value={lang} options={LANGUAGES.map(l => ({ value: l.value, label: l.label }))} onChange={v => { if (v) { setLang(v); localStorage.setItem(LANG, v) } }} /><Button size="s" icon={<Copy size={14} />} onClick={() => void navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'Copied the code' }))}>Copy</Button></div>
      <Checkbox label="Fill in the variables" description="Passwords and tokens too" checked={filled} onChange={setFilled} />
      <pre className="api-code mono" tabIndex={0} aria-label="Code">{html ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>}</pre>
    </div>
  </WindowPanel>
}

/* ── Cookies ── */

export const openCookies = () => openWindow(<Cookies />, { id: 'api-cookies', icon: <CookieIcon size={16} /> })
function Cookies() {
  const { data } = useApiSettings(true), [v, setV] = useState({ domain: '', name: '', value: '' }), jar = (data?.cookies ?? []).filter(c => c.expires === null || c.expires > Date.now()), sites = [...new Set(jar.map(c => c.domain))].sort()
  const change = (f: (c: Cookie[]) => Cookie[]) => void changeApi(s => ({ ...s, cookies: f(s.cookies ?? []) })), same = (a: Cookie, b: Cookie) => a.name === b.name && a.domain === b.domain && a.path === b.path
  const add = (e: React.FormEvent) => { e.preventDefault(); const c: Cookie = { domain: v.domain.trim().toLowerCase().replace(/^https?:\/\/|[/:].*$/g, ''), name: v.name.trim(), value: v.value, path: '/', expires: null, secure: false, httpOnly: false, hostOnly: true }; if (!c.domain || !c.name) return; change(l => [...l.filter(x => !same(x, c)), c]); setV({ ...v, name: '', value: '' }) }
  return <WindowPanel label="Cookies" tools={jar.length > 0 && <Button size="s" variant="ghost" onClick={() => change(() => [])}>Clear</Button>}>
    <div className="stack">
      {!jar.length ? <EmptyState compact art="clear" title="No cookies">Encrypted, on this computer only.</EmptyState>
        : sites.map(d => <section key={d} className="api-jar"><h3>{d}</h3><ul>{jar.filter(c => c.domain === d).map(c => <li key={`${c.name}${c.path}`}><span className="mono">{c.name}</span><span className="mono" title={c.value}>{c.value}</span><span className="faint">{c.path === '/' ? '' : `${c.path} · `}{c.expires ? new Date(c.expires).toLocaleDateString() : 'Session'}</span><IconButton small label={`Remove ${c.name}`} onClick={() => change(l => l.filter(x => !same(x, c)))}><X size={14} /></IconButton></li>)}</ul></section>)}
      <form className="api-cookie-add" onSubmit={add}><Input size="s" value={v.domain} aria-label="Site" placeholder="localhost" onChange={e => setV({ ...v, domain: e.target.value })} /><Input size="s" value={v.name} aria-label="Name of the cookie" placeholder="Name" onChange={e => setV({ ...v, name: e.target.value })} /><Input size="s" value={v.value} aria-label="Value of the cookie" placeholder="Value" onChange={e => setV({ ...v, value: e.target.value })} /><Button size="s" type="submit" disabled={!v.domain.trim() || !v.name.trim()}>Add</Button></form>
    </div>
  </WindowPanel>
}
