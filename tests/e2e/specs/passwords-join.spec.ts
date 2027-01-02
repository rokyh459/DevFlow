import type { Page } from '@playwright/test'
import { entryOf } from '@devflow/core/secrets/entry'
import { newRing } from '@devflow/core/secrets/ring'
import { sealEntry } from '@devflow/core/secrets/sealed'
import { expect, test } from '../support/fixtures'
import { add, go, keyParts, MASTER, row, setUp, unlock } from '../support/passwords'

const TWO = 'quiet harbour paints purple soup', THREE = 'eleven foxes borrow a ladder', NEXT = 'seven maples whisper about trains'
const notice = (app: Page) => app.getByRole('status').filter({ hasText: 'of their own' }).or(app.getByRole('status').filter({ hasText: 'of its own' }))

/** What a sync brings of devices that each set a master password: their keys, and copies of what is here with `versions`. */
async function bring(app: Page, rings: Record<string, unknown>, versions: { id: string; sealed: string }[] = []) {
  await app.evaluate(async ({ rings, versions }) => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    for (const { name } of await indexedDB.databases()) {
      const db = await done(indexedDB.open(name!))
      if (db.objectStoreNames.contains('secrets')) {
        const at = db.transaction(['secrets', 'kv'], 'readwrite'), kv = at.objectStore('kv'), secrets = at.objectStore('secrets')
        const had = await done(kv.get('secrets:rings'))
        if (had) await done(kv.put({ ...had, value: { ...had.value, ...rings } }))
        const [one] = await done(secrets.getAll())
        if (one) for (const { id, sealed } of versions) await done(secrets.put({ ...one, id, versions: [sealed] }))
      }
      db.close()
    }
  }, { rings, versions })
  await app.reload()
  await unlock(app)
}

test('another device’s master password can be put together with this one, also when it has saved nothing', async ({ app }) => {
  await setUp(app)
  const two = await newRing(TWO)
  await bring(app, { [two.id]: two.ring })
  await expect(notice(app)).toContainText('Another device has a master password of its own.')
  await expect(notice(app)).not.toContainText(/\d|passwords/)
  await expect(app.getByRole('heading', { name: 'No passwords yet' })).toBeVisible()
  // One can't be changed without the other, so this asks for both.
  await go(app, 'settings/passwords')
  await app.getByRole('button', { name: 'Change', exact: true }).click()
  await expect(app.getByRole('dialog', { name: 'Put them together' }).getByLabel('Master password of the other device')).toBeVisible()
})

test('three devices that each set a master password become one, and what they saved is there', async ({ app }) => {
  test.setTimeout(90_000)
  await setUp(app)
  await add(app, 'Hushmail', 'me', 'first-Secret-1')
  const two = await newRing(TWO), three = await newRing(THREE), a = '01JOINA0000000000000000000', b = '01JOINB0000000000000000000'
  await bring(app, { [two.id]: two.ring, [three.id]: three.ring }, [{ id: a, sealed: await sealEntry(two.keys, a, entryOf({ title: 'Of two' })) },
    { id: b, sealed: await sealEntry(three.keys, b, entryOf({ title: 'Of three' })) }])
  await expect(app.getByTestId('password-row')).toHaveCount(1)
  await notice(app).getByRole('button', { name: 'Put them together' }).click()
  const dialog = app.getByRole('dialog', { name: 'Put them together' })
  await dialog.getByLabel('Master password of this device').fill(MASTER)
  await dialog.getByLabel('Master password of other device 1').fill(TWO)
  await dialog.getByLabel('Master password of other device 2').fill(THREE)
  await dialog.getByLabel('New master password').fill(NEXT)
  await dialog.getByLabel('The same again').fill(NEXT)
  await dialog.getByRole('button', { name: 'Next' }).click()
  const parts = await keyParts(app)
  await dialog.getByLabel('Its last 2 groups').fill(parts.slice(-2).join(' '))
  await dialog.getByText('I keep it somewhere safe').click()
  await dialog.getByRole('button', { name: 'Put them together' }).click()
  for (const name of ['Hushmail', 'Of two', 'Of three']) await expect(row(app, name)).toBeVisible()
  await expect(notice(app)).toHaveCount(0)
})

test('what no master password here opens isn’t called passwords: it may be anything', async ({ app }) => {
  await setUp(app)
  await add(app, 'Hushmail', 'me', 'first-Secret-1')
  const lost = await newRing(TWO), id = '01JOINC0000000000000000000'
  await bring(app, {}, [{ id, sealed: await sealEntry(lost.keys, id, entryOf({ title: 'Lost' })) }])
  await expect(row(app, 'Hushmail')).toBeVisible()
  await expect(app.getByRole('status').filter({ hasText: 'Something here can’t be opened' })).toBeVisible()
  await expect(app.getByRole('button', { name: 'Put them together' })).toHaveCount(0)
})
