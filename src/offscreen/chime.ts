/**
 * Hidden page the background worker opens to play the end-of-focus chime (a service worker can't play audio).
 * A soft rising three-note bell made with Web Audio, so no sound file ships with the extension.
 */
function chime() {
  const ctx = new AudioContext()
  const notes = [659.25, 783.99, 1046.5] // E5, G5, C6
  notes.forEach((freq, i) => {
    const t = ctx.currentTime + i * 0.22
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.1)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 1.2)
  })
}

chrome.runtime.onMessage.addListener(message => {
  if (message?.type === 'devflow:play-chime') chime()
  return false
})
chime()
