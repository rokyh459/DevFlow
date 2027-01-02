import type { RequestDraft } from '@devflow/core/api/request'
import { navigate } from '@devflow/kit/routing/router'

/** For other modules: opens a request on the API page, not saved yet. */
export const openRequest = (draft: RequestDraft) => import('./ui/start').then(m => { navigate('api'); m.startRequest(draft) })
/** The same as code, in the language that is picked. */
export const showAsCode = (draft: RequestDraft) => import('./ui/windows/code').then(m => m.openCode(draft, [], draft.auth))
