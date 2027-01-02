import { KeyRound } from 'lucide-react'
import { Page } from '@devflow/kit/layout/Page'
import { useRoute } from '@devflow/kit/routing/router'
import { EmptyState, Ghost } from '@devflow/ui'
import { Checkup } from './Checkup'
import { useGate } from './data'
import { List } from './List'
import { Locked } from './Locked'
import { SetUp } from './SetUp'
import './passwords.css'

/** #/passwords. Nothing in it goes in the picture that is kept for a reload. */
export function PasswordsPage() {
  const gate = useGate(), { path } = useRoute()
  return <div className="pw" data-private>{gate === 'open' ? path[1] === 'checkup' ? <Checkup /> : <List /> : (
    <Page title="Passwords" icon={KeyRound}>{gate === 'loading' ? <Ghost on><EmptyState art="locked" title="Passwords" /></Ghost> : gate === 'new' ? <SetUp /> : <Locked />}</Page>
  )}</div>
}
