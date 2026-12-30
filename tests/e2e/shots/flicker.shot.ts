import { test, signIn } from '../support/fixtures'
import { seed } from '../support/seed'

// Frame by frame, what switching to the Tasks tab shows (SHOTS=1), not a test.
test.skip(!process.env.SHOTS, 'only with SHOTS=1')
test('tab switch frames', async ({ blank: app, github, extensionId }) => {
  test.setTimeout(120_000)
  const { relay } = await seed(github)
  await signIn(app, extensionId)
  for (const [from, to] of [['overview', 'tasks'], ['tasks', 'notes'], ['notes', 'tasks'], ['overview', 'tasks']]) {
    await app.evaluate(([id, from]) => { location.hash = `#/projects/${id}/${from}` }, [relay.id, from])
    await app.waitForTimeout(1500)
    const frames = await app.evaluate(async ([id, to]) => {
      const out: string[] = [], t0 = performance.now()
      const po = new PerformanceObserver(l => { for (const e of l.getEntries()) out.push(`long task at ${Math.round(e.startTime - t0)}ms for ${Math.round(e.duration)}ms`) })
      po.observe({ type: 'longtask' })
      let last = t0, gaps = 0, had = false
      const mo = new MutationObserver(() => { const has = !!document.querySelector('#main .load.skel'); if (has !== had) { out.push(`${Math.round(performance.now() - t0)}ms skeleton ${has ? 'in' : 'out'}`); had = has } })
      mo.observe(document.querySelector('#main')!, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
      location.hash = `#/projects/${id}/${to}`
      while (performance.now() - t0 < 2500) {
        await new Promise(requestAnimationFrame)
        const now = performance.now()
        if (now - last > 50) { out.push(`frame gap at ${Math.round(last - t0)}ms: ${Math.round(now - last)}ms`); gaps++ }
        last = now
        const skel = document.querySelector('#main .load.skel'), came = document.querySelector('#main .load[data-came]')
        const state = `skeleton=${skel ? 'yes' : 'no'} fading=${came ? getComputedStyle(came.firstElementChild!).opacity.slice(0, 4) : '-'}`
        if (out.at(-1)?.split(' ').slice(1).join(' ') !== state) out.push(`${Math.round(now - t0)} ${state}`)
      }
      po.disconnect(); mo.disconnect()
      return out
    }, [relay.id, to])
    console.log(`${from} → ${to}\n  ${frames.join('\n  ')}`)
  }
})
