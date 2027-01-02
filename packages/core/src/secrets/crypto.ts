import { bytesToBase64 } from '../b64'

/* AES-256-GCM and HKDF, all of it the browser's own. What is sealed says what it is for (`about`), and opens as nothing else. */

export type Bytes = Uint8Array<ArrayBuffer>
export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n))
export const toText = bytesToBase64
export const fromText = (b64: string): Bytes => Uint8Array.from(atob(b64), c => c.charCodeAt(0))
const encode = (text: string): Bytes => new TextEncoder().encode(text)

/** A key that only makes others, and that no code can read again. */
export const baseKey = (raw: Bytes) => crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveKey'])
export const keyFor = (base: CryptoKey, purpose: string, salt: Bytes = new Uint8Array(32)) =>
  crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: encode(`devflow/${purpose}`) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])

export async function seal(key: CryptoKey, about: string, plain: Bytes): Promise<string> {
  const iv = random(12)
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encode(about) }, key, plain)
  return `${toText(iv)}.${toText(new Uint8Array(body))}`
}
/** Throws when the key is another one, or anything of it was changed. */
export async function unseal(key: CryptoKey, about: string, sealed: string): Promise<Bytes> {
  const [iv, body] = sealed.split('.')
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromText(iv), additionalData: encode(about) }, key, fromText(body)))
}

/** Filled up to steps of 256 bytes, so that its size says little about what is in it. */
const STEP = 256
export function pad(text: string): Bytes {
  const body = encode(text), out = new Uint8Array(Math.ceil((body.length + 4) / STEP) * STEP)
  new DataView(out.buffer).setUint32(0, body.length)
  out.set(body, 4)
  return out
}
export function unpad(bytes: Bytes): string {
  const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0)
  if (size > bytes.length - 4) throw new Error('This entry is damaged.')
  return new TextDecoder().decode(bytes.subarray(4, 4 + size))
}
