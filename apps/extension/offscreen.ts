import { DRAW, type DrawAnswer } from '@devflow/core/drawing/offscreen'
import { PLAY_SOUND, playSound, type SoundId } from '@devflow/core/notify/sounds'

/** The offscreen document: plays the notification sound the service worker asks for, and draws agents' diagrams. */
chrome.runtime.onMessage.addListener((message, sender, answer: (a: DrawAnswer) => void) => {
  if (sender.id !== chrome.runtime.id) return false
  if (message?.type === PLAY_SOUND) void playSound(message.name as SoundId)
  if (message?.type !== DRAW) return false
  import('@devflow/core/drawing/draw').then(m => m.draw(message.text, message.svg)).then(svg => answer({ svg }), e => answer({ error: (e as Error).message }))
  return true
})
