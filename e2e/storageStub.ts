import type { Page } from '@playwright/test'

/** An S3 server with these files, without a helper: DevFlow's own page of it. `reads` in sessionStorage: what was read. */
export async function storage(page: Page, files: Record<string, { type: string; data: string; size?: number; is?: string }>) {
  await page.addInitScript(files => {
    if (!globalThis.chrome?.runtime?.sendMessage) return // a page shown in its sandbox
    const send = chrome.runtime.sendMessage.bind(chrome.runtime), reads = JSON.parse(sessionStorage.getItem('reads') ?? '[]') as string[]
    const answer = (r: any): unknown => {
      const f = (files as any)[r.key]
      switch (r.op) {
        case 'secretKey': return { key: btoa('k'.repeat(32)) }
        case 'ping': return { version: '0.7.0', engines: ['mysql', 'mariadb', 'postgres', 'sqlite', 'mongodb', 'redis', 's3'] }
        case 'discover': return { servers: [] }
        case 'test': return { version: 'MinIO' }
        case 's3.buckets': return { buckets: [{ name: 'uploads', createdAt: null }] }
        case 's3.access': return { open: false, custom: false }
        case 's3.list': return { folders: ['invoices/'], objects: Object.entries(files as any).map(([key, v]: any) => ({ key, size: v.size ?? Math.floor(v.data.length * 0.75), modifiedAt: '2026-11-19T12:00:00Z', etag: `e-${key}`, storage: null })), next: null }
        case 's3.types': return { types: Object.fromEntries(r.keys.map((k: string) => [k, (files as any)[k].is ?? 'image/png'])) }
        case 's3.head': return { type: f.type, size: f.size ?? Math.floor(f.data.length * 0.75), modifiedAt: null, etag: `e-${r.key}`, cache: null, version: null, meta: {} }
        case 's3.read': reads.push(r.key); sessionStorage.setItem('reads', JSON.stringify(reads)); return { type: f.type, data: r.first ? f.data.slice(0, Math.floor(r.first / 3) * 4) : f.data }
        default: return {}
      }
    }
    ;(chrome.runtime as any).sendMessage = (m: any, ...rest: any[]) => (m?.type === 'devflow:db' ? new Promise(done => setTimeout(done, 40, { ok: true, result: answer(m.request) })) : send(m, ...rest))
  }, files)
  await page.reload()
  await page.evaluate(() => chrome.storage.local.set({ devflow_db_scan: { auto: false, ignored: [] }, devflow_db_servers: [{ id: 'files1', name: 'My files', engine: 's3', host: '127.0.0.1', port: 9000, user: '', password: '', database: '', source: 'manual', createdAt: '2026-01-01T00:00:00Z' }] }))
}
