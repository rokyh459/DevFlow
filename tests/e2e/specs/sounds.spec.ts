import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '../support/fixtures'

/** A WAV of a tone, `s` seconds long. */
function wav(s: number, freq = 440) {
  const rate = 8000, n = Math.round(rate * s), b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i / rate) * freq * 2 * Math.PI) * 9000), 44 + i * 2)
  return b
}

test('a folder of sounds is added at once, folders inside it too, and can be taken back', async ({ app }) => {
  const dir = mkdtempSync(join(tmpdir(), 'devflow-sounds-'))
  mkdirSync(join(dir, 'more'))
  for (let i = 1; i <= 12; i++) writeFileSync(join(dir, i > 8 ? 'more' : '', `Tone ${i}.wav`), wav(0.3, 200 + i * 20))
  writeFileSync(join(dir, 'broken.mp3'), 'not a sound')
  writeFileSync(join(dir, 'notes.txt'), 'hello')
  await app.evaluate(() => { location.hash = '#/settings/notifications' })
  const select = app.getByRole('combobox', { name: 'Which sound' }).or(app.getByRole('button', { name: 'Which sound' })).first()
  const open = async () => { await select.click(); await app.getByRole('option', { name: 'Add many or a folder…' }).click() }
  await open()
  const win = app.getByRole('dialog', { name: 'Add many sounds' })
  await expect(win).toBeVisible()
  if (process.env.SHOT) await app.screenshot({ path: join(process.env.SHOT, 'pick.png') })
  await win.getByLabel('Folder of sounds').setInputFiles(dir)
  await expect(win.getByText('12 sounds added.')).toBeVisible()
  await expect(win.getByText('broken.mp3')).toBeVisible()
  await expect(win.getByText('notes.txt')).toHaveCount(0)
  if (process.env.SHOT) await app.screenshot({ path: join(process.env.SHOT, 'done.png') })
  // The same folder again adds nothing.
  await win.getByRole('button', { name: 'Add more' }).click()
  await win.getByLabel('Folder of sounds').setInputFiles(dir)
  await expect(win.getByText('12 sounds were already here.')).toBeVisible()
  await win.getByRole('button', { name: 'Done' }).click()
  await expect(win).toHaveCount(0)
  await select.click()
  await expect(app.getByRole('option', { name: /^Tone 12/ })).toBeAttached()
  await app.keyboard.press('Escape')
  // Undo takes back what this import added.
  await open()
  await win.getByLabel('Sound files').setInputFiles({ name: 'Extra.wav', mimeType: 'audio/wav', buffer: wav(0.5, 700) })
  await expect(win.getByText('1 sound added.')).toBeVisible()
  await win.getByRole('button', { name: 'Undo' }).click()
  await expect(win.getByRole('button', { name: 'Choose a folder' })).toBeVisible()
  await win.getByRole('button', { name: 'Cancel' }).click()
  await select.click()
  await expect(app.getByRole('option', { name: /^Extra/ })).toHaveCount(0)
  await expect(app.getByRole('option', { name: /^Tone 12/ })).toBeAttached()
})
