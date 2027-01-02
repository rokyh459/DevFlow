import type { Asked } from './argon'

/*
 * From a password to a key. Argon2id needs a lot of memory for each guess, which is what makes guessing slow for whoever
 * gets the encrypted copy: the backup's history keeps every one there ever was.
 */
export interface KdfParams { /** KiB */ memory: number; passes: number }
export const KDF: KdfParams = { memory: 65_536, passes: 3 }
/** What a keyring from the backup may ask for: weaker ones aren't used, and stronger ones would only stop the page. */
const LEAST: KdfParams = { memory: 65_536, passes: 3 }, MOST: KdfParams = { memory: 1_048_576, passes: 20 }
const within = (n: number, least: number, most: number) => Number.isInteger(n) && n >= least && n <= most
export const allowed = (p: KdfParams) => within(p.memory, LEAST.memory, MOST.memory) && within(p.passes, LEAST.passes, MOST.passes)

/** In a worker, as it takes about half a second. The worker's memory goes with it. */
function apart(asked: Asked): Promise<Uint8Array<ArrayBuffer>> {
  const worker = new Worker(new URL('./kdf.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Uint8Array<ArrayBuffer>>((ok, no) => {
    worker.onmessage = ({ data }: MessageEvent<{ key?: Uint8Array<ArrayBuffer>; error?: string }>) => (data.key ? ok(data.key) : no(new Error(data.error)))
    worker.onerror = e => no(new Error(e.message || 'The password couldn’t be checked. Reload DevFlow and try again.'))
    worker.postMessage(asked)
  }).finally(() => worker.terminate())
}

/** The same characters whichever keyboard they come from (é is one character or two). */
export const passwordBytes = (password: string) => new TextEncoder().encode(password.normalize('NFKC'))

export async function stretch(password: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array<ArrayBuffer>> {
  if (!allowed(params)) throw new Error('These keys were made with settings DevFlow doesn’t accept. They may have been changed in the backup.')
  const asked: Asked = { password: passwordBytes(password), salt, ...params }
  return typeof Worker === 'undefined' ? (await import('./argon')).argon(asked) : apart(asked)
}
