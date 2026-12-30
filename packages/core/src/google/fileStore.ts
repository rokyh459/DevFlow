import { getLocal, setLocal } from '../session'
import { wsKey } from '../workspace/scope'
import { getGoogle } from './auth'

/* Where the person wants attached files (files.ts puts them there). By itself, as every page asks it and few move a file. */

export type FileStore = 'github' | 'drive'
const KEY = 'devflow_file_store'
export const getFileStore = async (): Promise<FileStore> => ((await getGoogle())?.services.includes('drive') ? await getLocal<FileStore>(wsKey(KEY), 'github') : 'github')
export const setFileStore = (s: FileStore) => setLocal(wsKey(KEY), s)
