import { expect, test } from 'vitest'
import { contrastOf, cssOf, pickedText, sides, type Picked } from '@devflow/core/inspect/picked'

const P: Picked = {
  label: 'button.pay', at: ['#pay'], width: 120, height: 44, padding: [8, 16, 8, 16], margin: [0, 0, 0, 0], font: { family: 'Inter', size: 14, weight: 500, line: '20px' },
  color: '#999999', background: '#ffffff', role: 'button', name: 'Pay', named: true, hasText: true, css: [['color', '#999999'], ['padding', '8px 16px']],
}
test('spacing is written as in CSS', () => {
  expect([sides([8, 8, 8, 8]), sides([8, 16, 8, 16]), sides([1, 2, 3, 4])]).toEqual(['8', '8 16', '1 2 3 4'])
})
test('contrast knows large text, gives a colour that works, and claims nothing it can’t see', () => {
  expect(contrastOf(P)).toMatchObject({ ratio: 2.84, need: 4.5 })
  expect(contrastOf({ ...P, color: contrastOf(P)!.better! })!.better).toBeNull()
  expect(contrastOf({ ...P, font: { ...P.font, size: 24 } })!.need).toBe(3)
  expect(contrastOf({ ...P, font: { ...P.font, size: 19, weight: 700 } })!.need).toBe(3)
  expect([contrastOf({ ...P, background: null }), contrastOf({ ...P, hasText: false })]).toEqual([null, null])
})
test('a task says where it is and what it looks like; the page can’t break out of its block', () => {
  const text = pickedText({ ...P, name: '', css: [...P.css, ['content', '"```\n# no"']] }, 'https://shop.test/?token=abc')
  expect(text).toContain('- Element: `#pay`\n- Size: `120 × 44`\n- Padding: `8 16`')
  expect(text).toContain('Contrast: 2.84, it needs 4.5.')
  expect(text).toContain('Name for screen readers: none')
  expect(text).not.toContain('abc')
  expect(text.match(/```/g)).toHaveLength(2)
  expect(cssOf(P)).toBe('button.pay {\n  color: #999999;\n  padding: 8px 16px;\n}\n')
})
