import { create } from 'zustand'
import type { Problem } from '@devflow/core/bug/report'
import type { Group, Show, Sort } from '@devflow/core/inspect/calls'
import type { Area } from '@devflow/core/inspect/found'

/** How each tab is looked at. It lives as long as the panel, so going to another tab and back changes nothing. */
interface View { show: Show; find: string; by: Group; sort: Sort; area: 'all' | Area; kind: 'all' | Problem['kind'] }
export const useView = create<View>(() => ({ show: 'all', find: '', by: 'domain', sort: 'count', area: 'all', kind: 'all' }))
export const setView = useView.setState
