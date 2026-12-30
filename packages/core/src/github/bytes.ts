import { bytesToBase64 } from '../b64'

export function base64ToBytes(b64: string) {
  const text = atob(b64.replace(/\s/g, '')), bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) // many times faster than Uint8Array.from, and files are megabytes
  return bytes
}
export const textToBase64 = (text: string) => bytesToBase64(new TextEncoder().encode(text))
export const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/')
