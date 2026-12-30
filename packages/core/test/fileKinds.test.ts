import { gzipSync } from 'node:zlib'
import { randomBytes } from 'node:crypto'
import { expect, it } from 'vitest'
import { gunzip, hexOf, looksEncrypted, looksLikeText, typeOfFile } from '@devflow/core/docs/fileKinds'

const of = (s: string) => new TextEncoder().encode(s), none = new Uint8Array()
it('knows a file by its type, its name, or its first bytes', () => {
  expect(typeOfFile('a', 'image/png; charset=x', none)).toBe('image/png')
  expect(typeOfFile('main.ts', 'video/mp2t', none)).toBe('text/plain')
  expect(typeOfFile('a.PDF', 'application/octet-stream', none)).toBe('application/pdf')
  expect(typeOfFile('8f3a', 'application/octet-stream', of('%PDF-1.7'))).toBe('application/pdf')
  expect(typeOfFile('8f3a', 'image/png', of('%PDF-1.7'))).toBe('application/pdf')
  expect(typeOfFile('notes.txt', 'text/plain', of('GIF89a is a format'))).toBe('text/plain')
  expect(typeOfFile('8f3a', null, none)).toBe('')
})
it('tells words, encrypted and other files apart', () => {
  expect(looksLikeText(of('héllo\n'))).toBe(true)
  expect(looksLikeText(new Uint8Array([1, 0, 2]))).toBe(false)
  for (let i = 0; i < 50; i++) expect(looksEncrypted(new Uint8Array(randomBytes(4096)))).toBe(true)
  expect(looksEncrypted(of('some words, again and again. '.repeat(200)))).toBe(false)
  expect(looksEncrypted(of(`%PDF-1.4${'x'.repeat(500)}`))).toBe(false)
})
it('unpacks up to a limit, and shows bytes', async () => {
  const packed = new Uint8Array(gzipSync('a'.repeat(100_000)))
  expect((await gunzip(packed)).length).toBe(100_000)
  expect((await gunzip(packed, 1000)).length).toBe(1000)
  expect(hexOf(of('Hi!'))).toBe(`00000000  ${'48 69 21'.padEnd(47)}  Hi!`)
})
