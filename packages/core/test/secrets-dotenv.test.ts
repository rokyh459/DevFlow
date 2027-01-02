import { describe, expect, it } from 'vitest'
import { envValue, readDotenv, writeDotenv } from '../src/secrets/dotenv'
import { isPublicName, serviceOfName } from '../src/secrets/services'
import { entryOf } from '../src/secrets/entry'
import { ENVS, isProduction } from '../src/model/environments'
import { envsOf } from '../src/secrets/envs'

const read = (text: string) => Object.fromEntries(readDotenv(text).lines.map(l => [l.name, l.value]))
const PEM = '-----BEGIN PRIVATE KEY-----\nMIIEvQ=\nabcDEF==\n-----END PRIVATE KEY-----'

describe('a .env', () => {
  it('is read as dotenv reads it', () => {
    expect(read('\uFEFFA=1\r\n# B=2\nexport C = "x" # note\n\nD=\nE=\'it # is\'\nno name\nF=a b # said\nG=a#b\nA=again')).toEqual({ A: 'again', C: 'x', D: '', E: 'it # is', F: 'a b', G: 'a#b' })
    expect(read('A="one\\ntwo \\"x\\" \\\\d"\nB=\'one\\ntwo\'')).toEqual({ A: 'one\ntwo "x" \\\\d', B: 'one\\ntwo' })
  })
  it('has values of more lines, and what is in them is no name', () => {
    for (const q of ['"', "'", '`', '']) expect(read(`KEY=${q}${PEM}${q}\nB=1`)).toEqual({ KEY: PEM, B: '1' })
    expect(readDotenv('A=1\nKEY="never\nB=2')).toEqual({ lines: [{ name: 'A', value: '1' }], broken: 'KEY' })
  })
  it('gives every value back as it was, or says that it can’t', () => {
    const values = ['plain', '', 'a b', 'it’s', "it's", 'say "hi"', `both ' and "`, '$HOME', '#start', 'a #b', 'C:\\dir', 'https://u:p@h/x?a=1&b=2', PEM, 'a\r\nb', 'x`y', '  spaces  ', '{"a":1}']
    const { text, left } = writeDotenv(values.map((value, i) => ({ name: `V${i}`, value })))
    expect(left).toEqual([])
    expect(readDotenv(text).lines.map(l => l.value)).toEqual(values)
    for (const no of [`all ' " \``, 'line\n"quoted"', 'back slash\\']) expect(envValue(no), no).toBeNull()
    // A name can't bring a line of its own.
    expect(writeDotenv([{ name: 'A=1\nB', value: 'x' }, { name: 'My key', value: 'x' }, { name: 'OK', value: '1' }])).toEqual({ set: { OK: '1' }, text: 'OK=1\n', left: ['A=1\nB', 'My key'] })
  })
})

it('a name says which service it is of, and whether everyone may see it', () => {
  expect(serviceOfName('STRIPE_SECRET_KEY')?.name).toBe('Stripe')
  expect(serviceOfName('NEXT_PUBLIC_SUPABASE_URL')?.name).toBe('Supabase')
  expect(serviceOfName('STRIPED_SHIRT')).toBeUndefined()
  expect([isPublicName('VITE_KEY'), isPublicName('MY_VITE_KEY')]).toEqual([true, false])
})

it('a project has three environments until it has its own', () => {
  const own = entryOf({ type: 'environments', names: [{ id: 'x', name: 'Live EU' }] })
  expect(envsOf(undefined, [])).toBe(ENVS)
  expect(envsOf(undefined, [{ id: 'b', entry: entryOf({ type: 'environments', names: [{ id: 'y', name: 'Later' }] }) }, { id: 'a', entry: own }])).toEqual(own.names)
  // The project's own list goes first.
  expect(envsOf({ environments: [{ id: 'z', name: 'Preview' }] }, [{ id: 'a', entry: own }])).toEqual([{ id: 'z', name: 'Preview' }])
  expect(isProduction(own.names[0])).toBe(true)
  const value = { value: 'v', before: '', until: null }
})
