import { cleanUrl } from '@devflow/core/bug/report'

/** A page is the same one wherever it was scrolled to. */
export const pageOf = (url: string) => cleanUrl(url).split('#')[0]
export const hostOf = (url: string) => { try { return new URL(url).host } catch { return '' } }
