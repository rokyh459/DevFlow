import { describe, expect, it } from 'vitest'
import { fitSize, isMediaFile } from '../src/core/media/compress'
import { clock } from '../src/features/docs/MediaPlayer'

describe('audio and video', () => {
  it('scales a video so its long side is at most 1280, in even numbers', () => {
    expect(fitSize(1920, 1080)).toEqual({ width: 1280, height: 720 })
    expect(fitSize(1080, 1920)).toEqual({ width: 720, height: 1280 })
    expect(fitSize(640, 360)).toEqual({ width: 640, height: 360 })
    expect(fitSize(1001, 563).width % 2).toBe(0)
  })

  it('knows audio and video by type or by name', () => {
    expect(isMediaFile({ name: 'a.bin', type: 'video/mp4' })).toBe(true)
    expect(isMediaFile({ name: 'memo.m4a', type: '' })).toBe(true)
    expect(isMediaFile({ name: 'notes.pdf', type: 'application/pdf' })).toBe(false)
  })

  it('shows times as m:ss, and h:mm:ss past an hour', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(65.4)).toBe('1:05')
    expect(clock(3725)).toBe('1:02:05')
    expect(clock(Infinity)).toBe('0:00')
  })
})
