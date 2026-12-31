import { signIn, test } from '../support/fixtures'
import { seed } from '../support/seed'

/** Not a test: Settings → Backup after a few backups. SHOTS=1 OUT=<dir> npx playwright test backup-list */
const OUT = process.env.OUT ?? 'build/test-results/backup-list'

test('backup list', async ({ blank: page, github, extensionId }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/index.html`)
  await seed(github)
  await signIn(page, extensionId)
  await page.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const backUp = () => page.evaluate(() => chrome.runtime.sendMessage({ type: 'devflow:backup-now' }))
  // Titles changed as an edit on this computer would, a backup after each.
  const change = (table: string, n: number, put: object) => page.evaluate(([table, n, put]) => new Promise<void>((ok, no) => {
    const r = indexedDB.open('devflow-v3')
    r.onsuccess = () => {
      const t = r.result.transaction(table as string, 'readwrite'), s = t.objectStore(table as string), q = s.getAll()
      q.onsuccess = () => q.result.slice(0, n as number).forEach((x: any) => s.put({ ...x, ...(put as object), updatedAt: new Date().toISOString() }))
      t.oncomplete = () => ok(); t.onerror = () => no(t.error)
    }
  }), [table, n, put] as const)
  for (const [table, n, put] of [['docs', 1, { description: 'How it works now' }], ['docs', 2, { description: 'Again' }], ['tasks', 6, { description: 'More' }], ['snippets', 1, { deletedAt: new Date().toISOString() }], ['docs', 1, { title: 'A very long title that says everything there is to say about how Relay sends and retries its deliveries' }]] as const) {
    await change(table, n, put)
    console.log(JSON.stringify(await backUp()))
  }
  for (const theme of ['dark', 'light']) for (const width of [1280, 390]) {
    await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`chrome-extension://${extensionId}/index.html#/settings/backup`)
    await page.reload()
    const row = page.locator('.sync-list time').first()
    await row.waitFor()
    // The list is read again when a backup ends, so the page is taken, not an element that may be replaced.
    await row.evaluate(e => e.closest('.sync-list')!.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: `${OUT}/backups-${theme}-${width}.png`, animations: 'disabled' })
  }
})
