import { expect, it } from 'vitest'
import { KIND } from '@devflow/core/secrets/kinds'
import type { Kind } from '@devflow/core/secrets/entry'
import { entryOf } from '@devflow/core/secrets/entry'
import { inPair, mainFields, moreFields, saidMore } from '../src/passwords/ui/layout'

const kinds = Object.keys(KIND) as Kind[]

it('every field of a kind is in its form once, and short ones stand two in a row', () => {
  for (const kind of kinds) {
    const parts = [mainFields(kind), moreFields(kind)]
    expect(parts.flat().map(f => f.id).sort(), kind).toEqual(KIND[kind].fields.map(f => f.id).sort())
    for (const part of parts) {
      let alone = false
      for (const f of part) {
        if (inPair(kind, f.id)) alone = !alone
        else expect(alone, `${kind}: the one before ${f.id}`).toBe(false)
      }
      expect(alone, `${kind}: the last one`).toBe(false)
    }
  }
})

it('More says what is filled in by name, never what is in it', () => {
  const entry = entryOf({ kind: 'server', fields: { private: 'the-key-itself' }, tags: ['live'] })
  expect(saidMore(entry)).toBe('SSH key · Tags')
})
