import type { Bytes } from './crypto'
import type { Factor } from './entry'

/* The codes of an authenticator app (RFC 6238), and the links that set one up. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
type Settings = Pick<Factor, 'secret' | 'digits' | 'period' | 'algorithm'>

/** Null when it isn't base32: spaces, dashes and small letters are how people copy them. */
export function readBase32(text: string): Bytes | null {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '')
  if (!clean || [...clean].some(c => !LETTERS.includes(c))) return null
  const out = new Uint8Array(Math.floor(clean.length * 5 / 8))
  let bits = 0, value = 0, at = 0
  for (const c of clean) {
    value = ((value << 5) | LETTERS.indexOf(c)) & 0xfff
    bits += 5
    if (bits >= 8) { bits -= 8; out[at++] = (value >> bits) & 255 }
  }
  return out.length ? out : null
}
export function toBase32(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = ''
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff
    bits += 8
    while (bits >= 5) { bits -= 5; out += LETTERS[(value >> bits) & 31] }
  }
  return bits ? out + LETTERS[(value << (5 - bits)) & 31] : out
}

/** The code at that time, or null when the secret can't be one. */
export async function codeAt({ secret, digits, period, algorithm }: Settings, now = Date.now()): Promise<string | null> {
  const raw = readBase32(secret)
  if (!raw) return null
  const counter = new DataView(new ArrayBuffer(8))
  counter.setBigUint64(0, BigInt(Math.floor(now / 1000 / period)))
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: algorithm }, false, ['sign'])
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, counter.buffer)), from = mac.getUint8(mac.byteLength - 1) & 15
  return String((mac.getUint32(from) & 0x7fffffff) % 10 ** digits).padStart(digits, '0')
}
/** Seconds until the next one. */
export const secondsLeft = (period: number, now = Date.now()) => period - Math.floor(now / 1000) % period

export interface Otp extends Settings { issuer: string; account: string }
const ALGORITHMS: Record<string, Settings['algorithm']> = { SHA1: 'SHA-1', SHA256: 'SHA-256', SHA512: 'SHA-512' }
const within = (text: string | null, usual: number, least: number, most: number) => { const n = Number(text ?? usual); return Number.isInteger(n) && n >= least && n <= most ? n : null }

/** An otpauth:// link, as a QR code has it. Null when it isn't one, or asks for what this can't make (counter-based codes). */
export function readOtpLink(text: string): Otp | null {
  let url: URL
  try { url = new URL(text.trim()) } catch { return null }
  if (url.protocol !== 'otpauth:' || !/^otpauth:\/\/totp\//i.test(text.trim())) return null
  const q = url.searchParams, secret = (q.get('secret') ?? '').replace(/[\s-]/g, '').toUpperCase()
  const algorithm = ALGORITHMS[(q.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '')], digits = within(q.get('digits'), 6, 4, 10), period = within(q.get('period'), 30, 5, 300)
  if (!readBase32(secret) || !algorithm || !digits || !period) return null
  let label = url.pathname.split('/').pop() ?? ''
  try { label = decodeURIComponent(label) } catch { /* as it is */ }
  const colon = label.indexOf(':')
  return { secret, digits, period, algorithm, issuer: q.get('issuer') ?? (colon < 0 ? '' : label.slice(0, colon).trim()), account: label.slice(colon + 1).trim() }
}
