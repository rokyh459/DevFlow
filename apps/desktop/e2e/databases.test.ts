/**
 * The Databases pages in the desktop app, through the helper it starts itself. Needs the helper on this computer (set up
 * by the installed app, or by its installer) and a PostgreSQL on 127.0.0.1:5432 that takes postgres/postgres, so it
 * runs only when asked for: DATABASES=1.
 */
import { expect, test } from 'vitest'
import { click, crashed, errors, find, go, into, run, shot, sleep, type, until, withApp } from './harness'

if (process.env.DATABASES) withApp()

test.runIf(process.env.DATABASES)('what runs here is found, connected and opened, down to its diagram', async () => {
  await sleep(3000) // its windows are still being made
  await into('main')
  await click('Use a token instead')
  await type('input[aria-label="GitHub token"], input[name="token"], input[type="password"]', 'ghp_fake')
  await click('Continue')
  await until('the sidebar', () => run(`return !!document.querySelector('.nav-link')`), 30_000)
  await go('databases')
  await until('the server found', () => run(`return document.querySelector('.db-card .db-state.green') !== null`), 40_000)
  await shot('databases')
  const id = await runId()
  await go(`databases/${id}?db=postgres&tab=diagram`)
  await until('the diagram', () => run(`return document.querySelector('.db-diagram') && !document.querySelector('.db-dia-busy')`))
  await until('its tables drawn', () => run(`const c = document.querySelector('.db-diagram > canvas'), x = document.createElement('canvas').getContext('2d'); x.canvas.width = x.canvas.height = 60; x.drawImage(c, 0, 0, 60, 60); const d = x.getImageData(0, 0, 60, 60).data; return new Set([...d]).size > 12`))
  await shot('databases-diagram')
  await go('caches')
  await find('Add cache')
  await shot('caches')
  expect(await crashed()).toBeNull()
  expect(await errors()).toEqual([])
  expect(await errors('background')).toEqual([])
}, 120_000)

const runId = () => until('its id', () => run<string>(`return document.querySelector('.db-card a[href*="databases/"]')?.getAttribute('href').split('/').pop().split('?')[0]`))
