import React, { useEffect } from 'react'
import { Copy, Ellipsis, FileText, RotateCw, ScanSearch, ShieldOff } from 'lucide-react'
import { isOn } from '@devflow/core/modules/flags'
import { Button, EmptyState, IconButton, Menu, TabNav } from '@devflow/ui'
import { useUi } from '@devflow/kit/data/state'
import { Page } from '@devflow/kit/layout/Page'
import { href, useRoute } from '@devflow/kit/routing/router'
import { Check, sum } from './Check'
import { openResult, useCheck } from './checking'
import { Errors } from './Errors'
import { Lighthouse } from './lighthouse/Lighthouse'
import { useLighthouseMenu } from './lighthouse/menu'
import { Pick } from './Pick'
import { Requests } from './Requests'
import { pageOf } from './results'
import { copyAllCalls, copyErrors, copyFound, saveCheck, saveReport } from './save'
import { allowSite, forgetSite, hostOf, look, reload, useWatch, watch } from './watch'
import './inspect.css'

const How = () => <EmptyState art="link" title="Open it on a page">Right-click a page and choose “Inspect this page”, or use the DevFlow icon there.</EmptyState>

/** Beside one browser tab, whose number is in the address (core/inspect/open.ts). */
export function InspectPage() {
  const { path, params } = useRoute(), asked = Number(params.get('tab')) || null, view = path[1] ?? 'requests', checks = view === 'check', errors = view === 'errors', scores = view === 'lighthouse'
  useEffect(() => { if (asked !== null) watch(asked) }, [asked])
  const { tabId, place, url, calls, broke } = useWatch(), host = hostOf(url), { found, hand, page } = useCheck(), whole = useLighthouseMenu()
  if (tabId === null) return <Page title="Inspect" icon={ScanSearch}><How /></Page>
  const forget = async () => {
    // One that DevFlow needs for itself, such as api.github.com, can't be given back.
    await forgetSite().catch(e => useUi.getState().toast({ text: `Its results are gone, but Chrome keeps the permission. ${(e as Error).message}`, tone: 'error' }))
    useCheck.setState({ page: '' })
    await openResult(url)
  }
  const pick = (what: string) => {
    if (what === 'forget') void forget()
    else if (scores) whole.pick(what)
    else if (what === 'copy') { if (errors) copyErrors(broke, url); else if (checks) copyFound(found ?? [], url); else copyAllCalls(calls, url) }
    else if (checks) saveCheck(found ?? [], url, hand)
    else saveReport(calls, url)
  }
  const menu = (
    <Menu label="More" placement="bottom-end" onPick={pick}
      items={[
        ...(scores ? whole.items : []),
        ...(isOn('docs') && (checks || view === 'requests') ? [{ value: 'doc', label: 'Save as doc', icon: <FileText size={14} />, disabled: checks ? !found : !calls.length }] : []),
        ...(view === 'pick' || scores ? [] : [{ value: 'copy', label: errors ? 'Copy all errors' : checks ? 'Copy all problems' : 'Copy all requests', icon: <Copy size={14} />,
          disabled: !(errors ? broke : checks ? found ?? [] : calls).length }]),
        { value: 'forget', label: `Forget ${host}`, icon: <ShieldOff size={14} />, danger: true },
      ]}
      trigger={p => <IconButton small label="More" {...p}><Ellipsis size={16} /></IconButton>} />
  )
  const to = (label: string, at: string, current: boolean, count = 0) => ({ label, href: href(at, { tab: String(tabId) }), current, count })
  const wrong = found && page === pageOf(url) ? sum(found) : 0
  const tabs = [to('Requests', 'inspect', view === 'requests'), to('Check', 'inspect/check', checks, wrong),
    to('Lighthouse', 'inspect/lighthouse', scores), to('Errors', 'inspect/errors', errors, broke.length), to('Pick', 'inspect/pick', view === 'pick')]
  return (
    <Page title="Inspect" icon={ScanSearch} meta={host}
      tabs={place === 'on' && <TabNav label="Inspect" items={tabs} />}
      actions={place === 'on' && <><IconButton small label="Reload the page" onClick={reload}><RotateCw size={14} /></IconButton>{menu}</>}>
      {place === 'on' ? (checks ? <Check /> : scores ? <Lighthouse /> : errors ? <Errors /> : view === 'pick' ? <Pick /> : <Requests />)
        : place === 'ask' ? <EmptyState art="link" title={`Look at ${host}?`}
          actions={<Button variant="primary" onClick={() => void allowSite().then(look)}>Allow {host}</Button>}>DevFlow only looks while this panel is open.</EmptyState>
        : place === 'gone' ? <EmptyState art="missing" title="That tab was closed" />
        : place === 'other' ? <EmptyState art="missing" title="Only websites can be inspected" />
        : place === 'hidden' ? <How /> : null}
    </Page>
  )
}
