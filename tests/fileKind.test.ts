import { expect, it } from 'vitest'
import { kindOfFile } from '../src/features/databases/fileKind'

it('says what a file in storage is: by its name first, then by its type', () => {
  const of = (key: string, type?: string | null) => kindOfFile(key, type).label
  expect(of('a/invoice.PDF')).toBe('PDF document')
  expect(of('photo.jpeg')).toBe('JPEG image')
  expect(of('main.ts', 'video/mp2t')).toBe('TypeScript')
  expect(of('8f3a9c1e', 'image/png')).toBe('PNG image')
  expect(of('8f3a9c1e', 'application/pdf; charset=binary')).toBe('PDF document')
  expect(of('8f3a9c1e', 'application/octet-stream')).toBe('File')
  expect(of('thing.xyz', null)).toBe('XYZ file')
  expect(of('v1.2/readme')).toBe('File')
  expect(of('.env')).toBe('File')
})
