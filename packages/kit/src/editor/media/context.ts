import { createContext } from 'react'
import type { Doc } from '@devflow/core/model/schemas'
import { useUi } from '../../data/state'

/** The doc being written, for where its files go. */
export const DocContext = createContext<Pick<Doc, 'id' | 'title' | 'projectId' | 'folderId'> | null>(null)
/** Says that a new drawing was kept as this file, so the doc is saved with it at once, also when the doc was left already. */
export const DrawnContext = createContext<(id: string) => Promise<void>>(async () => {})

export const toast = (text: string) => useUi.getState().toast({ text, tone: 'error' })
