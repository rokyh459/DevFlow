import { blankRequest, type RequestDraft } from '@devflow/core/api/request'
import { projectHere } from '@devflow/kit/forms/create'
import { navigate, setParams } from '@devflow/kit/routing/router'
import { openTab, setDraft, setResult, useWork } from './state'

/** Opens something typed or pasted as a new request, beside those that are open. */
export function startRequest(draft: RequestDraft, replace = false) {
  const { tabs, drafts } = useWork.getState()
  let id = 'new'
  // A new one nobody wrote in yet is used.
  for (let n = 2; tabs.includes(id) && drafts[id]?.url; n++) id = `new-${n}`
  setDraft(id, draft); setResult(id, undefined); openTab(id); setParams({ request: id }, replace)
}

/** An empty one, for the project that is open. */
export function newRequest() { const project = projectHere() ?? null; navigate('api'); startRequest(blankRequest(project)) }

/** A password or key written out in a body, and not as a variable. */
export const SECRET = /(password|passwd|secret|token|api_?key)[\w-]*"?\s*[:=]\s*"?(?!\{\{|null|true|false)[^\s",&}]{3,}/i
