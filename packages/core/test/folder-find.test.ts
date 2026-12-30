import { expect, test } from 'vitest'
import { findFolders, readPath } from '@devflow/core/local/find'

test('what is written is a folder and what to find in it', () => {
  const at = '/home/sami/code'
  expect(readPath(at, at)).toEqual({ dir: at, find: '' })
  expect(readPath(`${at}/`, at)).toEqual({ dir: at, find: '' })
  expect(readPath(`${at}/dev`, at)).toEqual({ dir: at, find: 'dev' })
  expect(readPath('dev', at)).toEqual({ dir: at, find: 'dev' })
  expect(readPath('', at)).toEqual({ dir: at, find: '' })
  expect(readPath('/home/sami/cod', at)).toEqual({ dir: '/home/sami', find: 'cod' })
  expect(readPath(`${at}/shop/s`, at)).toEqual({ dir: `${at}/shop`, find: 's' })
  expect(readPath('/ho', at)).toEqual({ dir: '/', find: 'ho' })
  expect(readPath('~/co', at)).toEqual({ dir: '~', find: 'co' })
  expect(readPath('C:\\Us', 'C:\\Users')).toEqual({ dir: 'C:\\', find: 'Us' })
  expect(readPath('C:\\Users\\me\\sh', 'C:\\Users')).toEqual({ dir: 'C:\\Users\\me', find: 'sh' })
})

test('the best match is first, whatever its case and accents', () => {
  const list = ['adventure-devil', 'dev-flow', 'my-dev', 'undevised', 'Dev', 'shop', 'Dévoué'].map(name => ({ name }))
  expect(findFolders(list, 'dev').map(f => f.name)).toEqual(['Dev', 'dev-flow', 'Dévoué', 'adventure-devil', 'my-dev', 'undevised'])
  expect(findFolders(list, '')).toBe(list)
  expect(findFolders(list, 'zzz')).toEqual([])
})
