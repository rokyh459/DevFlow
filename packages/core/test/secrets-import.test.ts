import { expect, it, vi } from 'vitest'
import { readCsv, writeCsv } from '../src/secrets/csv'
import { entryOf } from '../src/secrets/entry'
import { isSealedFile, openFile, sealFile } from '../src/secrets/file'
import { readImport, toCsv } from '../src/secrets/import'
import { toBase32 } from '../src/secrets/totp'

vi.setConfig({ testTimeout: 30_000 }) // Argon2 is slow on purpose
const one = (text: string) => readImport(text).entries[0]
const factor = (text: string) => Object.values(one(text).factors)[0]

it('CSV with quotes, commas and line breaks comes back as it was', () => {
  const rows = [['a', 'b "q"', 'c,d'], ['line\nbreak', '', ' =1+1']]
  expect(readCsv(writeCsv(rows))).toEqual(rows)
  expect(readCsv('\uFEFFa,b\r\n\r\n1,2')).toEqual([['a', 'b'], ['1', '2']])
})

it('reads the CSV of Chrome, Edge and Brave, and of 1Password', () => {
  expect(one('name,url,username,password,note\nGitHub,https://github.com/login,octo,"p,1",hi')).toMatchObject(
    { kind: 'login', title: 'GitHub', sites: ['https://github.com/login'], fields: { user: 'octo', password: 'p,1' }, notes: 'hi' })
  const agile = one('Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nBank,https://bank.test,me,p,otpauth://totp/x?secret=JBSWY3DPEHPK3PXP,true,false,home;money,n')
  expect(agile).toMatchObject({ title: 'Bank', tags: ['home', 'money'], favorite: true })
  expect(Object.values(agile.factors)[0]).toMatchObject({ type: 'totp', secret: 'JBSWY3DPEHPK3PXP' })
  // Without a name, the site is it; with neither, it is counted as left out.
  expect(one('name,url,username,password\n,https://www.shop.test/x,me,p').title).toBe('shop.test')
  expect(readImport('name,url,username,password\n,,me,p')).toEqual({ entries: [], skipped: 1 })
  for (const bad of ['', 'just text', 'a,b\n1,2']) expect(() => readImport(bad)).toThrow()
})

it('reads Bitwarden’s JSON: logins, cards, identities, notes and own fields', () => {
  const read = readImport(JSON.stringify({ encrypted: false, items: [
    { type: 1, name: 'Mail', favorite: true, login: { username: 'me', password: 'p', totp: 'jbsw y3dp', uris: [{ uri: 'https://mail.test' }] }, fields: [{ name: 'PIN', value: '12', type: 1 }] },
    { type: 2, name: 'Note', notes: 'text' }, { type: 3, name: 'Visa', card: { cardholderName: 'Me', number: '4111', expMonth: '4', expYear: '2030', code: '123' } },
    { type: 4, name: 'Me', identity: { firstName: 'Ada', lastName: 'L', email: 'a@b.c' } }, { type: 9, name: 'New kind' }, 'broken',
  ] }))
  expect(read.skipped).toBe(2)
  expect(read.entries.map(e => [e.kind, e.title])).toEqual([['login', 'Mail'], ['note', 'Note'], ['card', 'Visa'], ['identity', 'Me']])
  expect(Object.values(read.entries[0].own)).toMatchObject([{ label: 'PIN', type: 'hidden', value: '12' }])
  expect(read.entries[2].fields).toMatchObject({ number: '4111', until: '04/30' })
  expect(() => readImport('{"encrypted":true,"items":[]}')).toThrow('encrypted')
  expect(() => readImport('{"a":1}')).toThrow('Bitwarden')
  expect(() => readImport('{"a":')).toThrow('damaged')
})

it('reads setup links, and what Google Authenticator exports', () => {
  expect(factor('otpauth://totp/GitHub:octo?secret=JBSWY3DPEHPK3PXP&issuer=GitHub')).toMatchObject({ secret: 'JBSWY3DPEHPK3PXP' })
  const bytes = (field: number, b: number[]) => [(field << 3) | 2, b.length, ...b], text = (s: string) => [...new TextEncoder().encode(s)], secret = [72, 101, 108, 108, 111, 33, 222, 173]
  const account = (name: string, issuer: string, type: number) => bytes(1, [...bytes(1, secret), ...bytes(2, text(name)), ...bytes(3, text(issuer)), 4 << 3, 1, 5 << 3, 1, 6 << 3, type])
  const link = (b: number[]) => `otpauth-migration://offline?data=${encodeURIComponent(btoa(String.fromCharCode(...b)))}`
  const read = readImport(link([...account('Hush:me@x.y', 'Hush', 2), ...account('old', 'Counter', 1)]))
  expect(read.skipped).toBe(1)
  expect(read.entries[0]).toMatchObject({ title: 'Hush', fields: { user: 'me@x.y' } })
  expect(Object.values(read.entries[0].factors)[0]).toMatchObject({ secret: toBase32(new Uint8Array(secret)), digits: 6, algorithm: 'SHA-1' })
  expect(() => readImport(link(account('a', 'b', 2).slice(0, 9)))).toThrow('cut off')
})

it('a CSV made here can be read here', () => {
  const entry = entryOf({ title: 'A "b", c', sites: ['https://a.test'], fields: { user: 'me', password: '=p,"q' }, notes: 'x\ny', factors: { f: { type: 'totp', secret: 'JBSW Y3DP EHPK 3PXP', digits: 8 } } })
  const back = one(toCsv([entry, entryOf({ kind: 'note', title: 'No password' })]))
  expect(back).toMatchObject({ title: entry.title, sites: entry.sites, fields: entry.fields, notes: entry.notes })
  expect(Object.values(back.factors)[0]).toMatchObject({ secret: 'JBSWY3DPEHPK3PXP', digits: 8 })
})

it('a file with a password of its own opens with that one only, and says nothing', async () => {
  const list = [{ id: 'c1', entry: entryOf({ type: 'category', title: 'Hush group' }) }, { id: 'e1', entry: entryOf({ title: 'Hushmail', category: 'c1', fields: { password: 'p' } }) }]
  const file = await sealFile(list, 'velvet otter juggles nine lamps')
  expect(isSealedFile(file)).toBe(true)
  expect(isSealedFile('{"items":[]}')).toBe(false)
  expect(file.toLowerCase()).not.toContain('hush')
  expect(await openFile(file, 'velvet otter juggles nine lamps')).toEqual(list)
  await expect(openFile(file, 'another one entirely')).rejects.toThrow()
})
