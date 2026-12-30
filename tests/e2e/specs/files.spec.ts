import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import JSZip from 'jszip'
import { expect, test } from '../support/fixtures'
import { storage } from '../support/storageStub'

/** Every kind of file opens, in storage and in Docs, in the same viewers. One that is empty or encrypted says so. */
const OUT = process.env.OUT
const b64 = (s: string | Buffer) => Buffer.from(s as string).toString('base64')
const pdf = (pages: string[]) => {
  const parts = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    ...pages.flatMap((t, i) => { const s = `BT /F1 28 Tf 72 700 Td (${t}) Tj ET`; return [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${5 + i * 2} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`, `<</Length ${s.length}>>\nstream\n${s}\nendstream`] })]
  let out = '%PDF-1.4\n'
  const at = parts.map((p, i) => { const n = out.length; out += `${i + 1} 0 obj\n${p}\nendobj\n`; return n }), x = out.length
  return `${out}xref\n0 ${parts.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${parts.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`
}
const zip = async (files: Record<string, string>) => { const z = new JSZip(); for (const [n, c] of Object.entries(files)) z.file(n, c); return z.generateAsync({ type: 'base64' }) }
const NS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = (list: [string, string, string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${to}"/>`).join('')}</Relationships>`
const slide = (...lines: string[]) => `<p:sld xmlns:p="p" xmlns:a="a">${lines.map(l => `<a:p><a:r><a:t>${l}</a:t></a:r></a:p>`).join('')}</p:sld>`
const wav = () => { const n = 8000, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.sin(i / 6) * 9000, 44 + i * 2); return b }
/** As good as random, and the same every time. */
const scrambled = (n = 4000) => { let x = 123456789; return Buffer.from(Array.from({ length: n }, () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x & 255 })) }

const oct = 'application/octet-stream'
const files = async () => ({
  'report.pdf': { type: 'application/pdf', data: b64(pdf(['First page', 'Second page', 'Third page'])), says: '.pdf .pdf-page canvas' },
  'unnamed-pdf': { type: oct, data: b64(pdf(['No name'])), says: '.pdf .pdf-page canvas' },
  'empty.pdf': { type: 'application/pdf', data: '', says: 'text=This file is empty' },
  'secret.pdf': { type: oct, data: b64(scrambled()), says: 'text=has probably encrypted it' },
  'letter.docx': { type: oct, data: await zip({ '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>', '_rels/.rels': rels([['r1', 'officeDocument', 'word/document.xml']]), 'word/document.xml': '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Dear Ana, from Word</w:t></w:r></w:p></w:body></w:document>' }), says: 'text=Dear Ana, from Word' },
  'costs.xlsx': { type: oct, data: await zip({ 'xl/workbook.xml': `<workbook ${NS}><sheets><sheet name="Costs" sheetId="1" r:id="r1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': rels([['r1', 'worksheet', 'worksheets/sheet1.xml']]), 'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>From Excel</t></is></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>' }), says: 'text=From Excel' },
  'talk.pptx': { type: oct, data: await zip({ 'ppt/presentation.xml': `<p:presentation xmlns:p="p" ${NS}><p:sldIdLst><p:sldId id="256" r:id="r2"/><p:sldId id="257" r:id="r1"/></p:sldIdLst></p:presentation>`, 'ppt/_rels/presentation.xml.rels': rels([['r1', 'slide', 'slides/slide1.xml'], ['r2', 'slide', 'slides/slide2.xml']]), 'ppt/slides/slide1.xml': slide('Second', 'Later'), 'ppt/slides/slide2.xml': slide('Opening slide', 'Why we do this') }), says: '.file-slides li:first-child >> text=Opening slide' },
  'stuff.zip': { type: 'application/zip', data: await zip({ 'inside/a.txt': 'a', 'b.json': '{}' }), says: 'text=inside/a.txt' },
  'server.log.gz': { type: 'application/gzip', data: b64(gzipSync('started on port 8080')), says: 'text=started on port 8080' },
  'page.html': { type: 'text/html', data: b64('<h1>Hello</h1>'), says: '.page-frame' },
  'notes.md': { type: oct, data: b64('# Notes\n\nSome *words*'), says: 'text=/^Notes$/' },
  'table.csv': { type: 'text/csv', data: b64('name,count\nblue,3\n'), says: '.db-object .dt >> text=blue' },
  'main.ts': { type: 'video/mp2t', data: b64('export const answer = 42'), says: 'text=export const answer = 42' },
  'config': { type: oct, is: 'application/octet-stream', data: b64('port = 9000\nhost = local'), says: 'text=port = 9000' },
  'huge.log': { type: 'text/plain', data: b64('a line of a very long log\n'.repeat(40)), size: 900_000_000, says: 'text=Showing the beginning' },
  'ding.wav': { type: 'audio/wav', data: b64(wav()), says: 'button[aria-label="Play"]' },
  'type.woff2': { type: oct, data: readFileSync(FONT).toString('base64'), says: '.file-font >> text=quick brown fox >> nth=0' },
  'thing.bin': { type: oct, is: oct, data: b64(Buffer.from([0, 1, 2, 3, 0, 0, 72, 105, 0, 0])), says: 'text=00000000' },
})
const FONT = process.env.FONT ?? 'packages/app/public/fonts/ibm-plex-mono-latin-400-normal.woff2'

for (const half of [0, 1]) test(`every kind of file in storage opens in a viewer, ${half + 1} of 2`, async ({ app: page }) => {
  test.setTimeout(110_000)
  const all = await files()
  await storage(page, all)
  await page.evaluate(() => { location.hash = '#/storage/files1?bucket=uploads' })
  await page.setViewportSize({ width: 1280, height: 860 })
  const off: string[] = []
  for (const [name, { says }] of Object.entries(all).filter((_, i) => i % 2 === half)) {
    await page.locator('.cell-open', { hasText: name }).first().click()
    const win = page.locator('.win', { has: page.locator('.db-object') })
    const ok = await win.locator(says.replace('.db-object ', '')).first().waitFor({ timeout: 6000 }).then(() => true, () => false)
    if (!ok) off.push(`${name}: ${(await win.innerText().catch(() => 'no window')).slice(0, 200)}`)
    if (OUT) { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/f-${name}.png` }) }
    await win.getByRole('button', { name: 'Close' }).first().click()
    await expect(win).toHaveCount(0)
  }
  expect(off).toEqual([])
  if (half) return
  // On a phone, in the dark, the PDF fits too.
  await page.setViewportSize({ width: 390, height: 800 })
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await page.locator('.cell-open', { hasText: 'report.pdf' }).first().click()
  await expect(page.locator('.pdf .pdf-page canvas').first()).toBeVisible()
  await page.waitForTimeout(500)
  expect(await page.locator('.pdf').evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390)
  await expect(page.locator('.pdf.with-thumbs')).toHaveCount(0)
  if (OUT) await page.screenshot({ path: `${OUT}/f-phone.png` })
})

test('a PDF in Docs opens, an encrypted one says why it doesn’t, and the ring in the list is whole', async ({ app: page }) => {
  await page.evaluate(() => { location.hash = '#/inbox/docs' })
  await expect(page.getByText('No docs yet')).toBeVisible()
  await page.locator('input[type="file"]').first().setInputFiles([{ name: 'good.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf(['First page', 'Second page'])) }, { name: 'scrambled.pdf', mimeType: 'application/pdf', buffer: scrambled() }])
  await page.locator('.cell-open', { hasText: 'good.pdf' }).click()
  await expect(page.locator('.pdf-page canvas').first()).toBeVisible()
  await expect(page.locator('.pdf-page .textLayer', { hasText: 'First page' })).toBeAttached()
  if (OUT) { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/f-docs-pdf.png` }) }
  const link = page.locator('.doc-side:visible a', { hasText: 'scrambled' })
  await link.focus(); await page.keyboard.press('Enter')
  await expect(page.getByText('has probably encrypted it')).toBeVisible()
  await link.focus()
  // All of the ring is inside what the list shows.
  const ring = await link.evaluate(el => { const c = getComputedStyle(el), r = el.getBoundingClientRect(), box = el.closest('.scroll-area-inner')!.getBoundingClientRect(), out = parseFloat(c.outlineOffset) + parseFloat(c.outlineWidth); return { style: c.outlineStyle, left: r.left - out >= box.left, right: r.right + out <= box.right } })
  expect(ring).toEqual({ style: 'solid', left: true, right: true })
  if (OUT) await page.screenshot({ path: `${OUT}/f-docs-ring.png` })
})
