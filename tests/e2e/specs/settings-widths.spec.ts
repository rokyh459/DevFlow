import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'
import { makeWide, squashed } from '../support/squashed'

const PLACES = [
  'account', 'appearance', 'notifications', 'shortcuts', 'workspace', 'modules', 'routine/day', 'routine/planning', 'routine/journal', 'routine/timer',
  'docs', 'connections', 'agents', 'backup', 'storage', 'trash',
]
/** The most a row can have: a sound of one's own, so it can be edited and put back too. */
async function ownSound(app: Page) {
  const wav = Buffer.alloc(844)
  wav.write('RIFF', 0); wav.writeUInt32LE(836, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(800, 40)
  const dir = mkdtempSync(join(tmpdir(), 'devflow-sound-'))
  writeFileSync(join(dir, 'A long name for a sound.wav'), wav)
  await app.evaluate(() => { location.hash = '#/settings/notifications' })
  const which = app.getByRole('combobox', { name: 'Which sound' }), add = app.getByRole('dialog', { name: 'Add many sounds' })
  await which.click()
  await app.getByRole('option', { name: 'Add many or a folder…' }).click()
  await add.getByLabel('Folder of sounds').setInputFiles(dir)
  await add.getByRole('button', { name: 'Done' }).click()
  await which.click()
  await app.getByRole('option', { name: /^A long name/ }).click()
  await expect(app.getByRole('button', { name: 'Edit your sound' })).toBeVisible()
}

test('nothing in Settings is squashed or cut off, however narrow its window is', async ({ app }) => {
  test.setTimeout(120_000)
  await app.setViewportSize({ width: 1280, height: 860 })
  await ownSound(app)
  for (const place of PLACES) {
    await app.evaluate(p => { location.hash = `#/home?settings=${p}` }, place)
    await expect(app.locator(`#settings-${place.split('/')[0]}`)).toBeVisible()
    await app.waitForTimeout(150)
    const more = app.locator('.set-rest-toggle[aria-expanded=false]')
    if (await more.count()) await more.click()
    // Turned on, a reminder has its time beside it, and a way back.
    if (/routine|notif/.test(place)) await app.evaluate(() => { for (const i of document.querySelectorAll<HTMLInputElement>('.set-main input[role=switch]:not(:checked, :disabled)')) i.click() })
    for (const width of [340, 480, 620, 760, 960]) {
      await makeWide(app, width)
      await expect.configure({ soft: true, timeout: 2000 }).poll(() => squashed(app.locator('.set-window-main')), `${place}, ${width} wide`).toEqual([])
      if (process.env.SHOTS_DIR) await app.locator('.win').screenshot({ path: `${process.env.SHOTS_DIR}/w-${place.replace('/', '-')}-${width}.png`, animations: 'disabled' })
    }
  }
})

test('a narrow Settings window shows the list or one page', async ({ app }) => {
  await app.setViewportSize({ width: 1280, height: 860 })
  await app.evaluate(() => { location.hash = '#/settings' })
  const nav = app.getByRole('navigation', { name: 'Settings sections' }), back = app.getByRole('button', { name: 'All settings' })
  await expect(nav).toBeVisible()
  await expect(back).toBeHidden()
  await makeWide(app, 420)
  await nav.getByRole('link', { name: 'Docs' }).click()
  await expect(app.getByText('Check for changes')).toBeVisible()
  await expect(nav).toBeHidden()
  await back.click()
  await expect(nav).toBeVisible()
  await expect(app.getByText('Check for changes')).toBeHidden()
})
