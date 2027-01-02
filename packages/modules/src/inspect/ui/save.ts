import { bugText } from '@devflow/core/bug/report'
import { checkReport, foundText, type Found, type Problem } from '@devflow/core/inspect/found'
import { groupCalls, type Call, type CallGroup } from '@devflow/core/inspect/calls'
import type { Broke } from '@devflow/core/inspect/problems'
import { callsText, reportText } from '@devflow/core/inspect/report'
import { plural } from '@devflow/kit/data/format'
import { copyText } from '@devflow/kit/notes/HandoffBrief'
import { keep } from './keep'
import { hostOf } from './watch'

const today = () => new Date().toLocaleDateString(undefined, { dateStyle: 'long' })

/** What broke, whole, with the page and the browser it was in. */
export const errorsText = (broke: Broke[], url: string) =>
  bugText({ url, page: null, agent: navigator.userAgent, at: new Date(broke[0].last).toISOString() }, { what: '', problems: broke })
export const copyErrors = (broke: Broke[], url: string) =>
  void copyText(errorsText(broke, url), broke.length === 1 ? 'Error copied' : `${broke.length} errors copied`)
export const copyCalls = (groups: CallGroup[], url: string) =>
  void copyText(callsText(groups, url), `${plural(groups.reduce((n, g) => n + g.calls.length, 0), 'request')} copied`)
export const copyAllCalls = (calls: Call[], url: string) => copyCalls(groupCalls(calls, 'endpoint', 'count'), url)
export const copyFound = (list: Problem[], url: string) => void copyText(foundText(list, url), `${plural(list.length, 'problem')} copied`)

/** A doc about these requests, with the day it was. */
export const saveReport = (calls: Call[], url: string) =>
  void keep('doc', { title: `Requests of ${hostOf(url)}`, text: reportText(calls, { page: url, on: today() }), url })

/** The same about what a check found. */
export const saveCheck = (found: Found[], url: string, byHand: string[]) =>
  void keep('doc', { title: `Check of ${hostOf(url)}`, text: checkReport(found, { page: url, on: today(), byHand }), url })
