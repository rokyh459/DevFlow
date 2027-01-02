import React from 'react'
import { Copy, FileCode, FileText, ListPlus, Repeat } from 'lucide-react'
import { lighthouse } from '@devflow/core/inspect/lighthouse/client'
import { problemsOf } from '@devflow/core/inspect/lighthouse/results'
import { lighthouseReport } from '@devflow/core/inspect/lighthouse/report'
import type { LighthouseResult } from '@devflow/core/inspect/lighthouse/schema'
import { isOn } from '@devflow/core/modules/flags'
import { download } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { navigate, useRoute } from '@devflow/kit/routing/router'
import type { MenuEntry } from '@devflow/ui'
import { hostOf } from '../address'
import { keep } from '../keep'
import { copyFound } from '../save'
import { useWatch } from '../watch'
import { run, useLighthouse } from './running'

const day = (at: string) => new Date(at).toLocaleDateString(undefined, { dateStyle: 'long' })
async function saveWhole(r: LighthouseResult) {
  try { download(`Lighthouse ${hostOf(r.url).replace(/[^\w.-]/g, '-')} ${r.at.slice(0, 10)}.html`, await lighthouse.report(r.id), 'text/html') } catch (e) {
    useUi.getState().toast({ text: (e as Error).message, tone: 'error' })
  }
}

/** What the page's menu has while Lighthouse is open, and what each does. */
export function useLighthouseMenu(): { items: MenuEntry<string>[]; pick: (what: string) => void } {
  const { state, result: r } = useLighthouse(), url = useWatch(s => s.url), { params } = useRoute(), tab = params.get('tab')
  if (!state?.installed) return { items: [], pick: () => {} }
  return {
    items: [
      { value: 'three', label: 'Run three times', hint: 'Steadier scores', icon: <Repeat size={14} />, disabled: state.job?.running },
      { value: 'pages', label: 'Several pages', icon: <ListPlus size={14} /> },
      'divider',
      ...(isOn('docs') ? [{ value: 'doc', label: 'Save as doc', icon: <FileText size={14} />, disabled: !r }] : []),
      { value: 'whole', label: 'Save Lighthouse’s report', icon: <FileCode size={14} />, disabled: !r },
      { value: 'copy', label: 'Copy all problems', icon: <Copy size={14} />, disabled: !r || !problemsOf(r).length },
    ],
    pick: what => {
      if (what === 'pages') navigate('inspect/lighthouse/pages', { tab })
      else if (what === 'three') { navigate('inspect/lighthouse', { tab }); void run([url], 3) }
      else if (!r) return
      else if (what === 'doc') void keep('doc', { title: `Lighthouse of ${hostOf(r.url)}`, text: lighthouseReport(r, day(r.at)), url: r.url })
      else if (what === 'whole') void saveWhole(r)
      else if (what === 'copy') copyFound(problemsOf(r), r.url)
    },
  }
}
