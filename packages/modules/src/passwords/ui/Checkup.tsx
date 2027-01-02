import { useEffect, useState } from 'react'
import { KeyRound, ShieldAlert } from 'lucide-react'
import { checkup, leaksOf, passwordOf, PROBLEMS, type Problem } from '@devflow/core/secrets/checkup'
import { plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Page } from '@devflow/kit/layout/Page'
import { Button, Card, CardHeader, EmptyState, Ghost } from '@devflow/ui'
import { usePasswords, type PasswordData } from './data'
import { Row } from './List'
import { Views } from './Views'

const SAID: Record<Problem, string> = { leaked: 'In a known leak', reused: 'Used more than once', weak: 'Easy to guess', ending: 'Ending soon', old: 'Older than a year', single: 'Without 2FA' }
/** Looked up when it was asked for, and forgotten with the page. */
const kept: { leaks?: Map<string, number> } = {}

/** #/passwords/checkup: what could be better, the worst first. */
export function Checkup() {
  const data = usePasswords()
  return <Page title="Passwords" icon={KeyRound} views={<Views now="checkup" />}><Ghost on={!data}>{data && <Found data={data} />}</Ghost></Page>
}

function Found({ data }: { data: PasswordData }) {
  const [found, setFound] = useState<Record<Problem, string[]> | null>(null), [leaks, setLeaks] = useState(kept.leaks), [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    void checkup(data.own, leaks).then(f => { if (live) setFound(f) })
    return () => { live = false }
  }, [data, leaks])
  const look = async () => {
    setBusy(true)
    try { kept.leaks = await leaksOf(data.own.map(i => passwordOf(i.entry))); setLeaks(kept.leaks) }
    catch (e) { useUi.getState().toast({ text: `The leaks couldn’t be looked up: ${(e as Error).message}`, tone: 'error' }) } finally { setBusy(false) }
  }
  if (!found) return null
  const some = PROBLEMS.filter(p => found[p].length)
  return (
    <div className="stack">
      <Card><CardHeader level={2} title={leaks ? found.leaked.length ? `${plural(found.leaked.length, 'password')} in a known leak` : 'None in a known leak' : 'Known leaks'}
        description="Asks Have I Been Pwned with 5 characters of a hash, never a password."
        actions={<Button size="s" icon={<ShieldAlert size={14} />} loading={busy} onClick={() => void look()}>{leaks ? 'Look again' : 'Look them up'}</Button>} /></Card>
      {some.map(p => (
        <Card key={p}><CardHeader title={SAID[p]} actions={<span className="page-count">{found[p].length}</span>} />
          <div className="rows">{found[p].map(id => { const item = data.byId.get(id); return item && <Row key={id} item={item} category={data.byId.get(item.entry.category ?? '')} /> })}</div></Card>
      ))}
      {!some.length && <EmptyState art="done" title="Nothing to improve" />}
    </div>
  )
}
