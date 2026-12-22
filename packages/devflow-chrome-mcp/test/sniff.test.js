import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sniff } from '../src/db/s3.js'

test('a file without an extension is known by its first bytes', () => {
  const of = (...bytes) => sniff(Buffer.from(bytes)), text = s => sniff(Buffer.from(s, 'latin1'))
  assert.equal(of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a), 'image/png')
  assert.equal(of(0xff, 0xd8, 0xff, 0xe0), 'image/jpeg')
  assert.equal(text('%PDF-1.7'), 'application/pdf')
  assert.equal(text('RIFF....WEBPVP8 '), 'image/webp')
  assert.equal(text('\0\0\0\x18ftypisom'), 'video/mp4')
  assert.equal(text('just words'), undefined)
  assert.equal(text(''), undefined)
})
