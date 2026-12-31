import type { Doc } from './schemas'

/** Where a doc or an attached file is kept: the GitHub backup, as every doc, the person's Google Drive (linked files too) or their Google Photos. */
export type Store = 'github' | 'drive' | 'photos'
type Kept = Pick<Doc, 'file'>

export const STORE_LABEL: Record<Store, string> = { github: 'GitHub backup', drive: 'Google Drive', photos: 'Google Photos' }
export const storeOf = (doc: Kept): Store => (doc.file?.linked ? 'drive' : doc.file?.store ?? 'github')
/** Said the same way on every marker. */
export const keptIn = (doc: Kept) => `${doc.file?.linked ? 'Linked from' : 'Kept in'} ${doc.file?.linked || storeOf(doc) !== 'github' ? '' : 'the '}${STORE_LABEL[storeOf(doc)]}`
