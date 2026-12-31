import { dropToken, googleToken, GoogleError } from '../auth'
import type { GoogleService } from '../config'

/** For an upload: told how much is sent (0 to 1), and able to stop it. */
export interface Watch { onProgress?: (share: number) => void; signal?: AbortSignal }
/** fetch can't say how far an upload is, so a watched one goes by XMLHttpRequest. The service worker has none; nobody watches there. */
export function send(url: string, init: RequestInit, watch?: Watch): Promise<Response> {
  if (!watch || typeof XMLHttpRequest === 'undefined') return fetch(url, { ...init, ...(watch?.signal ? { signal: watch.signal } : {}) })
  return new Promise((ok, fail) => {
    const { signal, onProgress } = watch
    const stopped = () => fail(new DOMException('Cancelled', 'AbortError'))
    if (signal?.aborted) return stopped()
    const x = new XMLHttpRequest(), stop = () => x.abort()
    x.open(init.method ?? 'GET', url)
    x.responseType = 'arraybuffer'
    new Headers(init.headers).forEach((v, k) => x.setRequestHeader(k, v))
    x.upload.onprogress = e => { if (e.lengthComputable && e.total) onProgress?.(e.loaded / e.total) }
    x.onload = () => ok(new Response(x.status === 204 ? null : x.response, { status: x.status, statusText: x.statusText }))
    x.onerror = () => fail(new GoogleError('The connection to Google was lost.'))
    x.onabort = stopped
    x.onloadend = () => signal?.removeEventListener('abort', stop)
    signal?.addEventListener('abort', stop)
    x.send(init.body as XMLHttpRequestBodyInit)
  })
}

export async function call<T = unknown>(service: GoogleService, url: string, init: RequestInit & { json?: unknown; raw?: boolean; watch?: Watch } = {}): Promise<T> {
  const go = async () => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${await googleToken(service)}`)
    if (init.json !== undefined) headers.set('Content-Type', 'application/json')
    const { json, raw: _raw, watch, ...rest } = init
    return send(url, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : init.body }, watch)
  }
  let res = await go()
  if (res.status === 401) { await dropToken(); res = await go() }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const msg = body?.error?.message ?? body?.message ?? (res.statusText || 'it gave no reason')
    if (res.status === 403 && /insufficient|scope/i.test(msg)) throw new GoogleError('Google didn’t give DevFlow that access. Reconnect the service in Settings → Connections.', 'reconnect', 403)
    throw new GoogleError(`Google: ${msg} (${res.status})`, 'api', res.status)
  }
  if (init.raw) return res as unknown as T
  const text = await res.text() // some answers are empty (a delete)
  return (text ? JSON.parse(text) : undefined) as T
}
/** For many requests in a row: when Google says it is too much, waits a little longer each time and asks again. */
export async function patient<T>(ask: () => Promise<T>): Promise<T> {
  for (let wait = 1000; ; wait *= 2) {
    try { return await ask() } catch (e) {
      const { status = 0, message } = e as GoogleError
      if (wait > 16_000 || !(status === 429 || status >= 500 || (status === 403 && /rate|quota/i.test(message)))) throw e
      await new Promise(r => setTimeout(r, wait + Math.random() * 500))
    }
  }
}
export const q = (params: Record<string, string | number | boolean | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString()

/** A few at a time, in order: Google slows down an account that asks for everything at once. */
export async function eachOf<A, B>(list: A[], fn: (a: A) => Promise<B>, width = 8): Promise<B[]> {
  const out: B[] = new Array(list.length)
  let at = 0
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => { while (at < list.length) { const i = at++; out[i] = await fn(list[i]) } }))
  return out
}
export const quoted = (v: string) => `'${v.replace(/['\\]/g, '\\$&')}'`
