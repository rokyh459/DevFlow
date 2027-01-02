import { expect, it } from 'vitest'
import { codeAt, readBase32, readOtpLink, secondsLeft, toBase32 } from '../src/secrets/totp'

const text = (s: string) => toBase32(new TextEncoder().encode(s))
// RFC 6238, appendix B: a secret as long as each hash.
const DIGITS = '1234567890'
const SECRET = { 'SHA-1': text(DIGITS.repeat(2)), 'SHA-256': text(DIGITS.repeat(4).slice(0, 32)), 'SHA-512': text(DIGITS.repeat(7).slice(0, 64)) }

it('makes the codes of RFC 6238', async () => {
  for (const [at, one, two, three] of [
    [59, '94287082', '46119246', '90693936'], [1111111109, '07081804', '68084774', '25091201'], [1111111111, '14050471', '67062674', '99943326'],
    [1234567890, '89005924', '91819424', '93441116'], [2000000000, '69279037', '90698825', '38618901'], [20000000000, '65353130', '77737706', '47863826'],
  ] as const) {
    const code = (algorithm: keyof typeof SECRET) => codeAt({ secret: SECRET[algorithm], digits: 8, period: 30, algorithm }, at * 1000)
    expect([await code('SHA-1'), await code('SHA-256'), await code('SHA-512')]).toEqual([one, two, three])
  }
})

it('reads a secret as people copy it, and says when it can’t be one', async () => {
  expect(readBase32('jbsw y3dp-ehpk 3pxp=')).toEqual(readBase32('JBSWY3DPEHPK3PXP'))
  for (const bad of ['', 'JBSW1', 'not base32!', '=']) expect(readBase32(bad)).toBeNull()
  expect(await codeAt({ secret: '018', digits: 6, period: 30, algorithm: 'SHA-1' })).toBeNull()
  expect(secondsLeft(30, 59_000)).toBe(1)
  expect(secondsLeft(30, 60_000)).toBe(30)
})

it('reads the link in a QR code', () => {
  expect(readOtpLink('otpauth://totp/GitHub:octo%40example.com?secret=jbswy3dpehpk3pxp&issuer=GitHub')).toEqual(
    { secret: 'JBSWY3DPEHPK3PXP', digits: 6, period: 30, algorithm: 'SHA-1', issuer: 'GitHub', account: 'octo@example.com' })
  expect(readOtpLink('otpauth://totp/me?secret=JBSWY3DPEHPK3PXP&digits=8&period=60&algorithm=SHA256')).toMatchObject({ digits: 8, period: 60, algorithm: 'SHA-256', issuer: '', account: 'me' })
  for (const bad of ['', 'https://example.com', 'otpauth://hotp/a?secret=JBSWY3DPEHPK3PXP&counter=1', 'otpauth://totp/a', 'otpauth://totp/a?secret=JBSWY3DPEHPK3PXP&digits=99',
    'otpauth://totp/a?secret=1']) {
    expect(readOtpLink(bad), bad).toBeNull()
  }
})
