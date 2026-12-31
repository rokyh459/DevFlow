import { settled, test, expect } from '../support/fixtures'

test('a question starts on Cancel, moves like any window, closes with Escape and returns focus', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  const opener = app.getByRole('button', { name: 'Open a confirmation' })
  await opener.click()
  const dialog = app.getByRole('dialog', { name: /Delete/ })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  for (const name of ['Put at the side', 'Minimize', 'Close']) await expect(dialog.getByRole('button', { name, exact: true })).toBeVisible()
  await settled(app)
  const bar = (await dialog.locator('.win-bar').boundingBox())!
  await app.mouse.move(bar.x + 60, bar.y + 20)
  await app.mouse.down()
  await app.mouse.move(bar.x + 160, bar.y + 70, { steps: 4 })
  await app.mouse.up()
  const moved = (await dialog.locator('.win-bar').boundingBox())!
  expect([Math.round(moved.x - bar.x), Math.round(moved.y - bar.y)]).toEqual([100, 50])
  await app.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(opener).toBeFocused()
})

test('the dropdown searches and picks with the keyboard', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  const trigger = app.getByRole('combobox', { name: 'Project (searchable)' })
  await trigger.focus()
  await app.keyboard.press('Enter')
  const listbox = app.getByRole('listbox')
  await expect(listbox).toBeVisible()
  await app.keyboard.type('pipe')
  await expect(app.getByRole('option')).toHaveCount(1)
  await expect(app.getByRole('option', { name: 'Data pipeline' })).toBeVisible()
  await app.keyboard.press('Enter')
  await expect(listbox).toBeHidden()
  await expect(trigger).toHaveText(/Data pipeline/)
  await expect(trigger).toBeFocused()

  // Typing on the closed trigger opens it with the search filled in; Escape closes without choosing.
  await app.keyboard.type('bil')
  await expect(app.getByRole('option', { name: 'Billing service' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(trigger).toHaveText(/Data pipeline/)

  // Several values.
  const labels = app.getByRole('combobox', { name: 'Labels (several)' })
  await labels.click()
  await app.getByRole('option', { name: 'docs' }).click()
  await expect(app.getByRole('option', { name: 'docs' })).toHaveAttribute('aria-selected', 'true')
  await app.keyboard.press('Escape')
  await expect(labels).toHaveText(/3 selected/)
})

test('tooltips show on keyboard focus and Escape hides them', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/design' })
  const button = app.getByRole('button', { name: 'Long text wraps' })
  await button.focus()
  await app.keyboard.press('Shift+Tab')
  await app.keyboard.press('Tab')
  // The previous button's tooltip may still be fading out; pick this one.
  const tip = app.getByRole('tooltip', { name: /^Connect a GitHub repo/ })
  await expect(tip).toHaveText('Connect a GitHub repo to back up and share this workspace with your team.')
  await expect(button).toHaveAttribute('aria-describedby', await tip.getAttribute('id') as string)
  await app.keyboard.press('Escape')
  await expect(tip).toHaveCount(0)
  await expect(button).toBeFocused()
})

test('a sound of one’s own: add a file, pick the part that plays, and it is the popup’s sound', async ({ app }) => {
  const sound = app.getByRole('combobox', { name: 'Which sound', exact: true }) // the list has the same name while it closes
  // Six seconds of a tone, as a WAV file.
  const rate = 8000, n = rate * 6, wav = Buffer.alloc(44 + n * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 440 * i / rate) * 20000), 44 + i * 2)
  await app.evaluate(() => { location.hash = '#/settings/notifications' })
  await sound.click()
  await app.getByRole('option', { name: 'Add your own…' }).click()
  const dialog = app.locator('.win', { hasText: 'Your own sound' })
  await dialog.locator('input[type=file]').first().setInputFiles({ name: 'ding.wav', mimeType: 'audio/wav', buffer: wav })
  const end = dialog.getByRole('slider', { name: 'Where it ends' })
  await expect(end).toHaveAttribute('aria-valuenow', '3')
  await end.focus()
  await app.keyboard.press('Shift+ArrowLeft')
  await expect(end).toHaveAttribute('aria-valuenow', '2.5')
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('ding')
  await dialog.getByRole('button', { name: 'Use this sound' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(sound).toContainText('ding')
  // Playing one from the list neither picks it nor closes the list.
  await sound.click()
  await app.getByRole('option', { name: 'Bell' }).hover()
  await app.getByRole('button', { name: 'Play “Bell”' }).click()
  await expect(app.getByRole('option', { name: 'Bell' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(sound).toContainText('ding')
  // Edit it again, then delete it: the system's sound is back.
  await app.getByRole('button', { name: 'Edit your sound' }).click()
  const editor = app.locator('.win', { hasText: 'Edit “ding”' })
  await expect(editor.getByRole('slider', { name: 'Where it ends' })).toHaveAttribute('aria-valuenow', '2.5')
  await editor.getByRole('button', { name: 'Delete' }).click()
  await expect(sound).toContainText('Your system’s')
})

test('a colour theme is chosen in Settings, works at once, and is there after a reload', async ({ app }) => {
  const accent = () => app.evaluate(() => { const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent'); c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)] })
  await app.evaluate(() => { location.hash = '#/settings/appearance' })
  await expect(app.getByRole('radio', { name: 'Blue' })).toBeChecked()
  const [r0, , b0] = await accent()
  expect(b0).toBeGreaterThan(r0)
  await app.getByText('Crimson', { exact: true }).click()
  const [r, g, b] = await accent()
  expect(r).toBeGreaterThan(Math.max(g, b) + 60)
  await app.getByText('Onyx', { exact: true }).click()
  expect(new Set(await accent()).size).toBe(1)
  await app.reload()
  await expect(app.locator('html')).toHaveAttribute('data-palette', 'onyx')
  await expect(app.getByRole('radio', { name: 'Onyx' })).toBeChecked()
})

test('the bar for selected rows is dark in every colour theme, and its count stands out on it', async ({ app }) => {
  for (const palette of ['blue', 'violet', 'emerald', 'amber', 'crimson', 'onyx']) for (const theme of ['light', 'dark']) {
    const [bar, count] = await app.evaluate(([p, t]) => {
      Object.assign(document.documentElement.dataset, { palette: p, theme: t })
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const light = (name: string) => {
        c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name); c.fillRect(0, 0, 1, 1)
        const [r, g, b] = [...c.getImageData(0, 0, 1, 1).data].map(v => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return [light('--dock-bg'), light('--dock-count')]
    }, [palette, theme])
    expect(bar, `${palette} ${theme}`).toBeLessThan(0.05)
    expect((count + 0.05) / (bar + 0.05), `${palette} ${theme}`).toBeGreaterThan(2.5)
  }
})

test('a segmented control too wide for its place brings the chosen option into view', async ({ app }) => {
  await app.evaluate(() => { location.hash = '#/sandbox' })
  const box = app.getByRole('group', { name: 'Statuses' }), last = box.getByRole('button', { name: 'Everything' })
  await expect(last).not.toBeInViewport({ ratio: 1 })
  await box.getByRole('button', { name: 'Open' }).focus()
  await app.keyboard.press('ArrowLeft')
  await expect(last).toBeFocused()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await expect(last).toBeInViewport({ ratio: 1 })
  await app.keyboard.press('ArrowRight')
  await expect(box.getByRole('button', { name: 'Open' })).toBeInViewport({ ratio: 1 })
})
