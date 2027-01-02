/*
 * Amounts are whole numbers of a currency's smallest unit (cents, paisa). Everything that turns them into text, or into
 * another currency, is here.
 */

const digits = new Map<string, number>()
/** How many decimals a currency has: 2 for USD, none for JPY, 3 for KWD. */
export function digitsOf(currency: string): number {
  let n = digits.get(currency)
  if (n === undefined) {
    try { n = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2 } catch { n = 2 }
    digits.set(currency, n)
  }
  return n
}

/** An amount as it is typed, in the smallest unit. Null when it isn't one, or has more decimals than the currency. */
export function readAmount(text: string, currency: string): number | null {
  let t = text.replace(/[\s'’_\u00a0\u202f]/g, '')
  // The last sign is the decimal one when both are there: 1,250.50 and 1.250,50.
  if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replaceAll('.', '').replace(',', '.') : t.replaceAll(',', '')
  // A comma alone: 12,50 is a fraction, 1,250 is a thousand.
  else if (/^[-+]?\d+,\d{1,2}$/.test(t) && digitsOf(currency) > 0) t = t.replace(',', '.')
  else if (t.includes(',')) { if (!/^[-+]?\d{1,3}(,\d{2,3})*$/.test(t)) return null; t = t.replaceAll(',', '') }
  const m = /^([-+]?)(\d*)(?:\.(\d*))?$/.exec(t), places = digitsOf(currency)
  if (!m || (!m[2] && !m[3])) return null
  const fraction = (m[3] ?? '').replace(/0+$/, '')
  if (fraction.length > places) return null
  const n = Number(`${m[2] || '0'}${fraction.padEnd(places, '0')}`)
  return Number.isSafeInteger(n) ? (m[1] === '-' && n ? -n : n) : null
}

/** For a field: 1250.50, without a sign or groups. */
export function plainAmount(minor: number, currency: string): string {
  const places = digitsOf(currency), s = String(Math.abs(minor)).padStart(places + 1, '0'), sign = minor < 0 ? '-' : ''
  const whole = s.slice(0, s.length - places), fraction = places ? s.slice(-places) : ''
  return `${sign}${whole}${/[1-9]/.test(fraction) ? `.${fraction}` : ''}`
}

const formats = new Map<string, Intl.NumberFormat>()
/** For people: ৳1,250.50. Whole amounts go without decimals, unless `exact`. */
export function moneyText(minor: number, currency: string, { exact = false, sign = false } = {}): string {
  const places = digitsOf(currency), whole = !exact && minor % 10 ** places === 0, key = `${currency}${whole}${sign}`
  let f = formats.get(key)
  if (!f) {
    const how = { minimumFractionDigits: whole ? 0 : places, maximumFractionDigits: places, signDisplay: sign ? 'exceptZero' as const : 'auto' as const }
    try { f = new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol', ...how }) } catch { f = new Intl.NumberFormat(undefined, how) }
    formats.set(key, f)
  }
  return f.format(minor / 10 ** places)
}

/** In another currency, rounded once, half away from zero. `rate`: one unit of `from` in `to`. Counted in whole numbers, as a fraction isn't exact. */
export function convert(minor: number, from: string, to: string, rate: string): number {
  const [whole, fraction = ''] = rate.split('.')
  const up = BigInt(Math.abs(minor)) * BigInt(whole + fraction) * 10n ** BigInt(digitsOf(to)), down = 10n ** BigInt(fraction.length + digitsOf(from))
  const n = Number((up * 2n + down) / (down * 2n))
  return minor < 0 && n ? -n : n
}

/** `total` over as many parts, in the same shares, with nothing lost to rounding: what is left goes to those cut off most. */
export function shareOut(total: number, shares: readonly number[]): number[] {
  const all = shares.reduce((n, s) => n + BigInt(s), 0n)
  if (!all) return shares.map(() => 0)
  const cut = shares.map((s, i) => { const x = BigInt(total) * BigInt(s); return { i, n: Number(x / all), rest: x % all } })
  let left = total - cut.reduce((n, c) => n + c.n, 0)
  for (const c of [...cut].sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1))) { if (left <= 0) break; c.n++; left-- }
  return cut.map(c => c.n)
}

/** Every currency there is, by code, with its name. */
export function currencies(): { code: string; name: string }[] {
  const names = new Intl.DisplayNames(undefined, { type: 'currency' })
  return Intl.supportedValuesOf('currency').map(code => ({ code, name: names.of(code) ?? code }))
}
