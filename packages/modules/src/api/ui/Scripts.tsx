import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { Collection } from '@devflow/core/model/schemas'
import { Button, Menu, Segmented } from '@devflow/ui'
import { CodeField, Tools } from './fields'

const SNIPPETS: { when: 'pre' | 'post'; label: string; code: string }[] = [
  { when: 'post', label: 'The status is 200', code: "pm.test('Status is 200', () => {\n  pm.response.to.have.status(200)\n})" }, { when: 'post', label: 'The body has a value', code: "pm.test('Has the right value', () => {\n  pm.expect(pm.response.json().id).to.eql(1)\n})" },
  { when: 'post', label: 'It answers within 500 ms', code: "pm.test('Is quick', () => {\n  pm.expect(pm.response.responseTime).to.be.below(500)\n})" }, { when: 'post', label: 'It has a header', code: "pm.test('Has Content-Type', () => {\n  pm.response.to.have.header('Content-Type')\n})" },
  { when: 'post', label: 'Keep a value in a variable', code: "pm.environment.set('token', pm.response.json().token)" }, { when: 'post', label: 'Go on with another request', code: "pm.execution.setNextRequest('Name of the request')" },
  { when: 'pre', label: 'Set a variable', code: "pm.environment.set('started', new Date().toISOString())" }, { when: 'pre', label: 'Add a header', code: "pm.request.headers.upsert({ key: 'X-Request-Id', value: pm.variables.replaceIn('{{$guid}}') })" },
  { when: 'pre', label: 'Send another request first', code: "const answer = await pm.sendRequest('https://example.com/token')\npm.variables.set('token', answer.json().token)" },
]
/** What runs before and after, in Postman's words. The same for a request and a folder. `above`: the folders it is in, the outermost first. */
export function Scripts({ pre, post, onChange, above = [] }: { pre: string; post: string; onChange: (p: { pre?: string; post?: string }) => void; above?: Collection[] }) {
  const [when, setWhen] = useState<'pre' | 'post'>(pre.trim() && !post.trim() ? 'pre' : 'post'), text = when === 'pre' ? pre : post, first = above.filter(f => f[when].trim()).map(f => f.title)
  const dot = (code: string) => !!code.trim() && <span className="api-dot" role="img" aria-label="Set" />
  return <>
    <Tools>
      <Menu label="Snippets" placement="bottom-end" onPick={(code: string) => onChange({ [when]: text.trim() ? `${text.trimEnd()}\n\n${code}\n` : `${code}\n` })} items={SNIPPETS.filter(s => s.when === when).map(s => ({ value: s.code, label: s.label }))} trigger={p => <Button size="s" variant="ghost" icon={<Plus size={14} />} {...p}>Snippet</Button>} />
      <Segmented size="s" label="When it runs" value={when} onChange={setWhen} options={[{ value: 'pre', label: <>Before {dot(pre)}</> }, { value: 'post', label: <>After, tests {dot(post)}</> }]} />
    </Tools>
    {first.length > 0 && <p className="field-hint">{first.length === 1 ? `The script of ${first[0]} runs first.` : `The scripts of ${first.join(', then ')} run first.`}</p>}
    <CodeField key={when} kind="javascript" label={when === 'pre' ? 'Script before the request' : 'Script after the request'} value={text} hint={when === 'pre' ? 'JavaScript, runs before sending' : "pm.test('Status is 200', () => pm.response.to.have.status(200))"} onChange={v => onChange({ [when]: v })} />
  </>
}

/** Where the browser's own words say it goes wrong. */
function lineOf(message: string, body: string) {
  const line = /line (\d+)/.exec(message)?.[1] ?? (/end of JSON/.test(message) ? body.trimEnd().split('\n').length : null), at = /position (\d+)/.exec(message)?.[1]
  return line ? `: look at line ${line}` : at ? `: look at line ${body.slice(0, Number(at)).split('\n').length}` : ''
}
/** With its variables filled in: `{"id": {{id}}}` is right once it is sent. */
export function wrongJson(body?: string) {
  if (!body?.trim()) return undefined
  try { JSON.parse(body) } catch (e) { return `Not valid JSON${lineOf((e as Error).message, body)}.` }
}
/** Also with a variable in the place of a value: it stands in as a text for a moment. */
export function tidyJson(body: string) {
  const mark = 'devflow-variable-', held: string[] = []
  let inside = false
  const safe = body.replace(/\\.|"|\{\{\s*\$?[\w.-]+\s*\}\}/g, m => { if (m === '"') { inside = !inside; return m } if (!m.startsWith('{{') || inside) return m; held.push(m); return `"${mark}${held.length - 1}"` })
  return JSON.stringify(JSON.parse(safe), null, 2).replace(new RegExp(`"${mark}(\\d+)"`, 'g'), (_, i: string) => held[Number(i)])
}
