import { loadFlags } from '@devflow/core/modules/flags'
import { execute } from '../../../../tests/support/helpers'

export const turn = async (choices: Record<string, boolean>) => { const r = await execute('modules.set', { choices }); await loadFlags(); return r }
export const agent = { name: 'Claude', session: null }
