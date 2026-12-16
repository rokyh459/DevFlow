import { test } from './fixtures'
import { FakeGoogle } from './fakeGoogle'
test('set', async ({ app, context }) => {
  const google = new FakeGoogle()
  await google.connect(context, app, { scopes: ['drive.file', 'calendar.events', 'calendar.calendarlist.readonly', 'calendar.app.created', 'gmail.modify', 'drive'] })
  await app.reload()
  await app.evaluate(() => { location.hash = '#/settings/connections' }); await app.waitForTimeout(2500)
  await app.screenshot({ path: '/tmp/claude-1000/s/636157895625/scratchpad/set.png', fullPage: true })
  console.log('BOXES', await app.getByRole('checkbox').allTextContents(), await app.locator('.setting-row strong').allTextContents())
})
