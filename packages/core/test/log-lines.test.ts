import { describe, expect, it } from 'vitest'
import { addText, kindOf, MAX_LINES, piecesOf } from '@devflow/core/local/lines'

describe('the lines of a log', () => {
  it('goes on with a line that wasn’t whole, and keeps the last look of a bar', () => {
    const a = addText(null, 'one\ntw'), b = addText(a, 'o\r\nthree\n')
    expect(b).toEqual({ first: 0, list: ['one', 'two', 'three', ''] })
    expect(addText(null, '10%\r50%\r100%\ndone').list).toEqual(['100%', 'done'])
    expect(addText(addText(null, 'a\r'), '\nb').list).toEqual(['a', 'b'])
  })
  it('lets go of the oldest and says how many went', () => {
    const l = addText(null, Array.from({ length: MAX_LINES + 10 }, (_, i) => `${i}`).join('\n'))
    expect([l.first, l.list.length, l.list[0]]).toEqual([10, MAX_LINES, '10']); expect(addText(l, '\nx').first).toBe(11)
  })
  it('tells errors, warnings and commands apart', () => {
    expect(['TypeError: x is not a function', 'npm ERR! code 1', 'Build failed', 'Error: listen EADDRINUSE'].map(kindOf)).toEqual(Array(4).fill('error'))
    expect(['(!) warning: big', 'DeprecationWarning: x is deprecated'].map(kindOf)).toEqual(['warning', 'warning'])
    expect(['> npm run dev', 'Found 0 errors. Watching', 'GET /mirrors 200', ''].map(kindOf)).toEqual(['command', undefined, undefined, undefined])
  })
  it('finds the time and the addresses', () => {
    expect(piecesOf('3:53:03 PM [vite] ready')).toEqual([{ text: '3:53:03 PM', time: true }, { text: ' [vite] ready' }])
    expect(piecesOf('on http://0.0.0.0:3000/a (see https://x.test).')).toEqual([{ text: 'on ' }, { text: 'http://0.0.0.0:3000/a', href: 'http://localhost:3000/a' }, { text: ' (see ' }, { text: 'https://x.test', href: 'https://x.test' }, { text: ').' }])
    expect(piecesOf('12:30 plain')).toEqual([{ text: '12:30 plain' }]); expect(piecesOf('')).toEqual([])
  })
})
