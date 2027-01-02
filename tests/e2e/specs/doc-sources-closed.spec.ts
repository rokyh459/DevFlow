import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from '../support/fixtures'
import { test } from '../support/local'

test('a changed file is taken in while no page of DevFlow is open', async ({ page, home }) => {
  const file = join(home, 'code/shop/plan.md'), context = page.context()
  writeFileSync(file, 'one\n')
  await page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: 'Docs' }).click()
  await page.getByRole('button', { name: 'Listen to files and folders' }).first().click()
  const picker = page.getByRole('dialog', { name: 'From this computer' })
  await picker.getByLabel('File or folder', { exact: true }).fill(file)
  await picker.getByRole('button', { name: 'Add plan.md' }).click()
  await expect(picker).toHaveCount(0)
  await page.evaluate(() => chrome.storage.local.set({ devflow_listen: { every: 5, auto: true, gone: 'ask' } }))

  const worker = context.serviceWorkers()[0]
  await context.newPage() // or the browser closes with its last page
  await page.close()
  writeFileSync(file, 'two\n')
  // The worker comes by every minute: now, instead of waiting for that.
  await worker.evaluate(() => chrome.alarms.create('devflow-tick', { when: Date.now() }))
  const texts = () => worker.evaluate(async () => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error) }), out: string[] = []
    for (const { name } of await indexedDB.databases()) {
      const db = await done(indexedDB.open(name!))
      if (db.objectStoreNames.contains('docs')) out.push(...(await done(db.transaction('docs').objectStore('docs').getAll())).map((d: { body: string }) => d.body))
      db.close()
    }
    return out
  })
  await expect.poll(texts, { timeout: 45_000 }).toContain('two\n')
})
