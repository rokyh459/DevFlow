import { checkReport, type Found } from '@devflow/core/inspect/found'
import type { Call } from '@devflow/core/inspect/calls'
import { reportText } from '@devflow/core/inspect/report'
import { keep } from './keep'
import { hostOf } from './watch'

const today = () => new Date().toLocaleDateString(undefined, { dateStyle: 'long' })

/** A doc about these requests, with the day it was. */
export const saveReport = (calls: Call[], url: string) =>
  void keep('doc', { title: `Requests of ${hostOf(url)}`, text: reportText(calls, { page: url, on: today() }), url })

/** The same about what a check found. */
export const saveCheck = (found: Found[], url: string, byHand: string[]) =>
  void keep('doc', { title: `Check of ${hostOf(url)}`, text: checkReport(found, { page: url, on: today(), byHand }), url })
