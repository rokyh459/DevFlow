import { describe, expect, it } from 'vitest'
import { hexToHsv, hsvToHex, readHex } from '@devflow/ui/ColorPicker'

describe('colour picker', () => {
  it('reads hex codes the way people write them', () => {
    expect(readHex('ABC')).toBe('#aabbcc')
    expect(readHex(' #1F93AA ')).toBe('#1f93aa')
    expect(readHex('#12')).toBeNull()
    expect(readHex('teal')).toBeNull()
  })
  it('keeps a colour through hue and shade and back', () => {
    for (const hex of ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#1f93aa', '#4f6ef7', '#d946a0']) expect(hsvToHex(hexToHsv(hex))).toBe(hex)
  })
})
