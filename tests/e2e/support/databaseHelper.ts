import type { Page } from '@playwright/test'

/** The pages with a stand-in for the helper: what it would find, and every request it got. */
export async function helper(page: Page) {
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime), files = ['C:/data/প্রজেক্ট demo.sqlite', null, 'C:/data/new.db']
    const servers = [
      { engine: 'postgres', host: '127.0.0.1', port: 5499, version: '17', label: 'shop-db', source: 'docker', container: 'shop-db', running: true, user: 'app', password: 'pa55word', database: 'shop' },
      { engine: 'mysql', host: '127.0.0.1', port: 3306, version: '8', label: 'old-db', source: 'docker', container: 'old-db', running: false, user: 'root', password: '', database: '' },
      { engine: 'redis', host: '127.0.0.1', port: 6399, version: '7', label: 'shop-cache', source: 'docker', container: 'shop-cache', running: true, user: '', password: '', database: '' },
      { engine: 's3', host: '127.0.0.1', port: 9099, version: '', label: 'shop-files', source: 'docker', container: 'shop-files', running: true, user: 'key', password: 'secret', database: 'us-east-1' },
    ]
    const answers: Record<string, (r: any) => unknown> = {
      secretKey: () => ({ key: btoa('k'.repeat(32)) }), ping: () => ({ version: '0.5.0', engines: ['mysql', 'mariadb', 'postgres', 'sqlite', 'mongodb', 'redis', 's3'] }), discover: () => ({ servers }), test: () => ({ version: '1.0' }),
      pickSqliteFile: () => ({ path: files.shift() }), databases: () => ({ databases: [{ name: 'shop', size: 1, tables: 0, encoding: 'UTF8', system: false }] }), 's3.buckets': () => ({ buckets: [] }),
    }
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
      message.type === 'devflow:db' ? Promise.resolve({ ok: true, result: answers[message.request.op]?.(message.request) ?? {} }) : send(message, ...rest)
  })
  await page.reload()
}
