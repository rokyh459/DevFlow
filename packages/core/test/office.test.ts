import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { excelText, parseRange, powerpointText, readExcel, wordText, writeExcel } from '@devflow/core/docs/office'

const zipOf = async (files: Record<string, string>) => { const z = new JSZip(); for (const [k, v] of Object.entries(files)) z.file(k, v); return z.generateAsync({ type: 'uint8array' }) }
const fileIn = async (bytes: Uint8Array, path: string) => (await JSZip.loadAsync(bytes)).file(path)?.async('string')
const M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const SHEET = `<worksheet ${M}><cols><col min="1" max="2" width="20"/></cols><sheetData>`
  + '<row r="1" spans="1:4"><c r="A1" s="1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
  + '<row r="3" spans="1:4" s="3" customFormat="1"><c r="A3" s="3"/><c r="B3" s="2"><v>46373</v></c><c r="C3"><v>2</v></c><c r="D3"><f>C3*2</f><v>4</v></c></row>'
  + '<row r="4"><c r="C4"><f t="shared" ref="C4:C5" si="0">A4+1</f><v>1</v></c></row><row r="5"><c r="C5"><f t="shared" si="0"/><v>1</v></c></row>'
  + '</sheetData><mergeCells count="1"><mergeCell ref="A6:B7"/></mergeCells><dataValidations count="1"><dataValidation type="list" sqref="C3"><formula1>"YES,NO"</formula1></dataValidation></dataValidations></worksheet>'
const book = (over: Record<string, string> = {}) => zipOf({
  '[Content_Types].xml': '<Types><Override PartName="/xl/workbook.xml" ContentType="x"/><Override PartName="/xl/calcChain.xml" ContentType="y"/></Types>',
  'xl/workbook.xml': `<workbook ${M}><sheets><sheet name="Work &amp; log" sheetId="1" r:id="rId1"/><sheet name="Q4" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="1"/></workbook>`,
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="rId3" Target="calcChain.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><r><t>Cur</t></r><r><t>rent &lt;project&gt;</t></r></si></sst>',
  'xl/styles.xml': '<styleSheet><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="0"/></cellXfs></styleSheet>',
  'xl/calcChain.xml': '<calcChain><c r="D3"/></calcChain>',
  'xl/worksheets/sheet1.xml': SHEET, 'xl/worksheets/sheet2.xml': `<worksheet ${M}><sheetData/></worksheet>`, 'xl/charts/chart1.xml': '<chart>kept</chart>', ...over,
})

describe('Excel files', () => {
  it('reads ranges the way people write them', () => {
    expect(parseRange("'Day ''1'!B2:D9")).toEqual({ sheet: "Day '1", top: 1, left: 1, bottom: 8, right: 3 })
    expect(parseRange('$C$4')).toEqual({ sheet: null, top: 3, left: 2, bottom: 3, right: 2 })
    expect(parseRange('Log').sheet).toBe('Log')
    expect(() => parseRange('Log!what')).toThrow(/isn’t a range/)
  })

  it('reads cells, formulas and merges, and takes "Q4" for the sheet of that name', async () => {
    const r = await readExcel(await book())
    expect(r.sheets).toEqual(['Work & log', 'Q4'])
    expect(r.rows[0]).toEqual(['Name', 'Current <project>'])
    expect(r.rows[2].slice(2)).toEqual(['2', '4'])
    expect(r.formulas).toMatchObject({ D3: '=C3*2' })
    expect((await readExcel(await book(), 'A1:C8')).merged).toBeUndefined() // nothing is written that far down
    expect((await readExcel(await book(), 'Q4')).sheet).toBe('Q4')
    expect((await readExcel(await book(), "'Work & log'!B1:B1")).rows).toEqual([['Current <project>']])
    await expect(readExcel(await book(), 'Nope!A1')).rejects.toThrow(/Work & log, Q4/)
  })

  it('changes only the cells it is asked to, and keeps looks, dropdowns and the rest of the file', async () => {
    const { bytes, changes } = await writeExcel(await book(), 'A3', [['a < b & "c"', '2026-12-17', 7]])
    expect(changes.map(c => [c.cell, c.after])).toEqual([['A3', 'a < b & "c"'], ['B3', '2026-12-17'], ['C3', '7']])
    const xml = (await fileIn(bytes, 'xl/worksheets/sheet1.xml'))!
    expect(xml).toContain('<c r="A3" s="3" t="inlineStr"><is><t xml:space="preserve">a &lt; b &amp; &quot;c&quot;</t></is></c>')
    expect(xml).toContain('<c r="B3" s="2"><v>46373</v></c>') // the same day, kept as a date
    expect(xml).toContain('<c r="D3"><f>C3*2</f><v>4</v></c>')
    expect(xml).toContain('<dataValidations count="1">')
    expect(xml).toContain('<row r="1" spans="1:4">')
    expect(await fileIn(bytes, 'xl/charts/chart1.xml')).toBe('<chart>kept</chart>')
    expect(await fileIn(bytes, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"')
    expect(await fileIn(bytes, 'xl/calcChain.xml')).toBeDefined()
    expect((await readExcel(bytes)).rows[2][0]).toBe('a < b & "c"')
  })

  it('makes rows and cells that are not there yet, in order, also on an empty sheet', async () => {
    const one = await writeExcel(await book(), 'B2', [['two'], [null], [true]])
    const xml = (await fileIn(one.bytes, 'xl/worksheets/sheet1.xml'))!
    expect([...xml.matchAll(/<row r="(\d)"/g)].map(m => m[1])).toEqual(['1', '2', '3', '4', '5'])
    expect(xml).toContain('<c r="B4" t="b"><v>1</v></c><c r="C4">')
    expect(xml).toContain('<c r="B3" s="2"/>')
    const two = await writeExcel(await book(), 'Q4!C2', [['=1+1']])
    expect((await readExcel(two.bytes, 'Q4!C2')).formulas).toEqual({ C2: '=1+1' })
    expect(await fileIn(two.bytes, 'xl/calcChain.xml')).toBeUndefined()
    expect(await fileIn(two.bytes, '[Content_Types].xml')).toBe('<Types><Override PartName="/xl/workbook.xml" ContentType="x"/></Types>')
    expect(await fileIn(two.bytes, 'xl/_rels/workbook.xml.rels')).not.toContain('calcChain')
  })

  it('refuses what would be lost or break the file', async () => {
    await expect(writeExcel(await book(), 'B6', [['hidden']])).rejects.toThrow(/Write to A6/)
    expect((await writeExcel(await book(), 'A6', [['shown', null]])).changes).toHaveLength(1)
    await expect(writeExcel(await book(), 'C4', [['x']])).rejects.toThrow(/other cells share/)
    await expect(writeExcel(await book(), 'A1:B1', [['1', '2', '3']])).rejects.toThrow(/don’t fit/)
    await expect(writeExcel(await book(), 'Q4', [['x']])).rejects.toThrow(/Say which cell/)
    await expect(writeExcel(await book({ 'xl/worksheets/sheet1.xml': SHEET.replace('<mergeCells', '<sheetProtection sheet="1"/><mergeCells') }), 'A1', [['x']])).rejects.toThrow(/protected/)
    await expect(readExcel(new Uint8Array([0xd0, 0xcf, 1, 2]))).rejects.toThrow(/old Office file/)
    expect((await writeExcel(await book(), 'A1', [['Name']])).changes).toEqual([])
  })

  it('reads a workbook whose tags carry a prefix', async () => {
    const x = (s: string) => s.replace(/<(\/?)(?!\?)/g, '<$1x:').replace('xmlns=', 'xmlns:x=')
    const bytes = await book({ 'xl/worksheets/sheet1.xml': x(SHEET), 'xl/sharedStrings.xml': x('<sst><si><t>Name</t></si><si><t>B</t></si></sst>') })
    expect((await readExcel(bytes)).rows[0]).toEqual(['Name', 'B'])
    expect(await fileIn((await writeExcel(bytes, 'A1', [['Who']])).bytes, 'xl/worksheets/sheet1.xml')).toContain('<x:c r="A1" s="1" t="inlineStr"><x:is><x:t xml:space="preserve">Who</x:t></x:is></x:c>')
  })

  it('gives every sheet as CSV', async () => expect(await excelText(await book())).toMatch(/^# Work & log\nName,Current <project>\n[\s\S]+# Q4\n$/))
})

describe('Word and PowerPoint files', () => {
  it('reads a Word file as Markdown', async () => {
    const p = (t: string, more = '') => `<w:p w:rsid="1"><w:pPr>${more}</w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`
    const bytes = await zipOf({
      'word/styles.xml': '<w:styles><w:style w:type="paragraph" w:styleId="Ttl"><w:name w:val="heading 2"/></w:style></w:styles>',
      'word/document.xml': `<w:document><w:body>${p('Plan', '<w:pStyle w:val="Ttl"/>')}<w:p/><w:p><w:r><w:t>One </w:t></w:r><w:r><w:delText>gone</w:delText></w:r><w:r><w:t>&amp; two</w:t></w:r></w:p>${p('Point', '<w:numPr><w:ilvl w:val="0"/></w:numPr>')}<w:tbl><w:tblPr/><w:tr><w:tc><w:tcPr/>${p('A')}</w:tc><w:tc>${p('B')}</w:tc></w:tr><w:tr><w:tc>${p('1')}</w:tc><w:tc>${p('2')}</w:tc></w:tr></w:tbl>${p('End')}</w:body></w:document>`,
    })
    expect(await wordText(bytes)).toBe('## Plan\n\nOne & two\n- Point\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nEnd')
  })
  it('reads slides in the order they are shown', async () => {
    const s = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`
    expect(await powerpointText(await zipOf({ 'ppt/presentation.xml': '<p:p><p:sldId id="2" r:id="b"/><p:sldId id="1" r:id="a"/></p:p>', 'ppt/_rels/presentation.xml.rels': '<R><Relationship Id="a" Target="slides/slide1.xml"/><Relationship Id="b" Target="slides/slide2.xml"/></R>', 'ppt/slides/slide1.xml': s('Last'), 'ppt/slides/slide2.xml': s('First') }))).toBe('## Slide 1\n\nFirst\n\n## Slide 2\n\nLast')
  })
})
