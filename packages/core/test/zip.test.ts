import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { Zip } from '../src/docs/zip'

const LONG = 'Ein Satz, der oft vorkommt. '.repeat(500)
const made = async (files: Record<string, string>, options: { compression?: 'STORE' | 'DEFLATE'; comment?: string; streamFiles?: boolean } = {}) => {
  const zip = new JSZip()
  for (const [path, text] of Object.entries(files)) zip.file(path, text)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', ...options })
}

describe('files in a zip', () => {
  it.each([{ compression: 'DEFLATE' as const }, { compression: 'STORE' as const }, { streamFiles: true }, { comment: 'made by a test' }])('reads what another program made: %o', async options => {
    const zip = Zip.open(await made({ 'a.xml': LONG, 'folder/größe.xml': 'ä€😀', 'empty.xml': '' }, options))
    expect(await zip.text('a.xml')).toBe(LONG)
    expect(await zip.text('folder/größe.xml')).toBe('ä€😀')
    expect(await zip.text('empty.xml')).toBe('')
    expect(await zip.text('none.xml')).toBeNull()
    expect(zip.has('none.xml')).toBe(false)
  })

  it('what it writes is read by another program, which checks every sum', async () => {
    const zip = Zip.open(await made({ 'a.xml': 'old', 'kept/größe.xml': LONG, 'gone.xml': 'x' }))
    await zip.write('a.xml', `new ${LONG}`)
    await zip.write('added.xml', '😀')
    zip.remove('gone.xml')
    const back = await JSZip.loadAsync(zip.bytes(), { checkCRC32: true }), text = (path: string) => back.file(path)?.async('string')
    expect(Object.values(back.files).filter(f => !f.dir).map(f => f.name).sort()).toEqual(['a.xml', 'added.xml', 'kept/größe.xml'])
    expect(await text('a.xml')).toBe(`new ${LONG}`)
    expect(await text('added.xml')).toBe('😀')
    expect(await text('kept/größe.xml')).toBe(LONG)
  })

  it('reads a zip with something before it, and one that is part of a larger buffer', async () => {
    const bytes = await made({ 'a.xml': LONG }), larger = new Uint8Array(bytes.length + 100)
    larger.set(bytes, 100)
    expect(await Zip.open(larger).text('a.xml')).toBe(LONG)
    expect(await Zip.open(larger.subarray(100)).text('a.xml')).toBe(LONG)
  })

  it('says no to what isn’t a whole zip', async () => {
    const bytes = await made({ 'a.xml': LONG, 'b.xml': LONG })
    for (const bad of [new Uint8Array(), new Uint8Array(500), new TextEncoder().encode('PK, but only a text'), bytes.slice(0, -40), bytes.slice(60)]) expect(() => Zip.open(bad)).toThrow()
  })
})
