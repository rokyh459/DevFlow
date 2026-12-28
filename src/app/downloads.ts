import { create } from 'zustand'

/*
 * The downloads there are to press, and those that are running. Writing Word files, tables and pages and reading from
 * Google is a lot of code that most visits don't need: downloadWork.ts, loaded with the first download.
 */

export interface Download { id: number; name: string; done: number; /** null until it is known. */ total: number | null; packing: boolean; abort: AbortController }
export const useDownloads = create<{ list: Download[] }>(() => ({ list: [] }))
type Work = typeof import('./downloadWork')
const late = <K extends keyof Work>(name: K) => ((...args: unknown[]) => import('./downloadWork').then(m => (m[name] as (...a: unknown[]) => unknown)(...args))) as unknown as Work[K]

export const downloadFiles = late('downloadFiles')
export const downloadPdf = late('downloadPdf')
export const downloadRecords = late('downloadRecords')
export const downloadFolder = late('downloadFolder')
export const downloadProjects = late('downloadProjects')
export const downloadPlaced = late('downloadPlaced')
export const downloadJournal = late('downloadJournal')
export const downloadDrive = late('downloadDrive')
export const downloadDriveList = late('downloadDriveList')
export const downloadMail = late('downloadMail')
export const downloadMailbox = late('downloadMailbox')
export const downloadCalendars = late('downloadCalendars')
export const downloadEvents = late('downloadEvents')
export const downloadContacts = late('downloadContacts')
export const downloadPhotos = late('downloadPhotos')
export const downloadGoogle = late('downloadGoogle')
