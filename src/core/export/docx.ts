import type { Block, Picture, Run } from './blocks'

/** A Word file (OOXML) from blocks: real headings, lists, tables, links and pictures, so it can be edited on. */

// eslint-disable-next-line no-control-regex
export const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006'
const RTL = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u
/** The text's width and the height of a page, in pixels; a picture is never bigger. */
const WIDE = 624, HIGH = 800, EMU = 9525
const BULLETS = 1

const style = (id: string, name: string, p: string, r: string, more = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>${more}<w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`
const heading = (n: number, size: number, before: number) => style(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="100"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:bCs/><w:color w:val="1F2430"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`, '<w:next w:val="Normal"/>')
const STYLES = `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
${[[44, 0], [32, 360], [27, 280], [24, 240], [22, 200], [22, 200]].map(([size, before], i) => heading(i + 1, size, before)).join('\n')}
${style('Quote', 'Quote', '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="C3C9D5"/></w:pBdr><w:ind w:left="240"/>', '<w:color w:val="4A5162"/>')}
${style('Code', 'Code', '<w:pBdr><w:top w:val="single" w:sz="4" w:space="6" w:color="E1E4EA"/><w:left w:val="single" w:sz="4" w:space="6" w:color="E1E4EA"/><w:bottom w:val="single" w:sz="4" w:space="6" w:color="E1E4EA"/><w:right w:val="single" w:sz="4" w:space="6" w:color="E1E4EA"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="F5F6F8"/><w:spacing w:line="252" w:lineRule="auto"/>', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/><w:sz w:val="19"/><w:szCs w:val="19"/>')}
${style('Caption', 'caption', '', '<w:color w:val="5B6273"/><w:sz w:val="19"/><w:szCs w:val="19"/>')}
${style('ListParagraph', 'List Paragraph', '<w:spacing w:after="60"/>', '')}
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0B57D0"/><w:u w:val="single"/></w:rPr></w:style>
</w:styles>`

const levels = (kind: 'bullet' | 'decimal') => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${kind}"/><w:lvlText w:val="${kind === 'bullet' ? ['•', '◦', '▪'][i % 3] : `%${i + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${360 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('')

export async function toDocx(blocks: Block[], title: string): Promise<Uint8Array> {
  const links: string[] = [], pictures: Picture[] = [], lists = new Map<number, { num: number; level: number; start: number }>()
  const linkId = (href: string) => { let i = links.indexOf(href); if (i < 0) i = links.push(href) - 1; return `rIdL${i}` }

  const props = (r: Run) => `${r.href ? '<w:rStyle w:val="Hyperlink"/>' : ''}${r.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ''}${r.bold ? '<w:b/><w:bCs/>' : ''}${r.italic ? '<w:i/><w:iCs/>' : ''}${r.strike ? '<w:strike/>' : ''}${r.code ? '<w:sz w:val="20"/><w:szCs w:val="20"/><w:shd w:val="clear" w:color="auto" w:fill="F0F1F4"/>' : ''}${RTL.test(r.text) ? '<w:rtl/>' : ''}`
  const words = (text: string) => text.split('\n').map(line => line.split('\t').map(t => (t ? `<w:t xml:space="preserve">${xml(t)}</w:t>` : '')).join('<w:tab/>')).join('<w:br/>')
  const drawn = (p: Picture) => {
    const n = pictures.push(p), by = Math.min(1, WIDE / p.width, HIGH / p.height), cx = Math.max(1, Math.round(p.width * by * EMU)), cy = Math.max(1, Math.round(p.height * by * EMU))
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="Picture ${n}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }
  const run = (r: Run) => {
    if (r.picture) return drawn(r.picture)
    const p = props(r), one = `<w:r>${p ? `<w:rPr>${p}</w:rPr>` : ''}${words(r.text)}</w:r>`
    return r.href ? `<w:hyperlink r:id="${linkId(r.href)}">${one}</w:hyperlink>` : one
  }
  const para = (runs: Run[], p: string) => `<w:p>${p ? `<w:pPr>${p}</w:pPr>` : ''}${runs.map(run).join('')}</w:p>`
  const bidi = (runs: Run[]) => (RTL.test(runs.map(r => r.text).join('')) ? '<w:bidi/>' : '')
  // The order of what is in a w:pPr is fixed: pStyle, keepNext, numPr, pBdr, shd, bidi, spacing, ind.
  const write = (b: Block): string => {
    switch (b.is) {
      case 'heading': return para(b.runs, `<w:pStyle w:val="Heading${b.level}"/>${bidi(b.runs)}`)
      case 'text': return para(b.runs, `${b.quote ? '<w:pStyle w:val="Quote"/>' : b.small ? '<w:pStyle w:val="Caption"/>' : ''}${bidi(b.runs)}${b.indent ? `<w:ind w:left="${360 * b.indent + (b.quote ? 240 : 0)}"/>` : ''}`)
      case 'item': {
        const level = Math.min(8, b.indent)
        if (b.mark === 'open' || b.mark === 'done') return para([{ text: `${b.mark === 'done' ? '☑' : '☐'}\t` }, ...b.runs], `<w:pStyle w:val="ListParagraph"/>${bidi(b.runs)}<w:ind w:left="${360 * (level + 1)}" w:hanging="360"/>`)
        if (b.mark === 'number' && !lists.has(b.list)) lists.set(b.list, { num: BULLETS + 1 + lists.size, level, start: b.n })
        return para(b.runs, `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${b.mark === 'number' ? lists.get(b.list)!.num : BULLETS}"/></w:numPr>${bidi(b.runs)}`)
      }
      case 'code': return `<w:p><w:pPr><w:pStyle w:val="Code"/>${b.indent ? `<w:ind w:left="${360 * b.indent}"/>` : ''}</w:pPr><w:r>${words(b.text)}</w:r></w:p>`
      case 'line': return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="D5D9E1"/></w:pBdr></w:pPr></w:p>'
      case 'page': return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
      case 'table': {
        const n = b.rows[0].length, each = Math.floor(9360 / n), edge = (at: string) => `<w:${at} w:val="single" w:sz="4" w:space="0" w:color="D5D9E1"/>`
        // Word wants a paragraph after a table, or two of them run together.
        return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(edge).join('')}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${each}"/>`.repeat(n)}</w:tblGrid>${b.rows.map((r, i) => {
          const top = b.head && !i
          return `<w:tr>${top ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${r.map(c => `<w:tc><w:tcPr><w:tcW w:w="${each}" w:type="dxa"/>${top ? '<w:shd w:val="clear" w:color="auto" w:fill="F0F1F4"/>' : ''}</w:tcPr>${para(top ? c.map(x => ({ ...x, bold: true })) : c, `<w:spacing w:after="0"/>`)}</w:tc>`).join('')}</w:tr>`
        }).join('')}</w:tbl><w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>`
      }
    }
  }
  const body = blocks.map(write).join('\n')
  const { default: Zip } = await import('jszip'), zip = new Zip()
  zip.file('[Content_Types].xml', `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${['png', 'jpeg', 'gif'].map(e => `<Default Extension="${e}" ContentType="image/${e}"/>`).join('')}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`)
  zip.file('_rels/.rels', `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${PKG}/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`)
  zip.file('docProps/core.xml', `${XML}<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title></cp:coreProperties>`)
  zip.file('word/document.xml', `${XML}<w:document ${W} xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body || '<w:p/>'}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`)
  zip.file('word/styles.xml', STYLES)
  zip.file('word/numbering.xml', `${XML}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels('bullet')}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels('decimal')}</w:abstractNum><w:num w:numId="${BULLETS}"><w:abstractNumId w:val="0"/></w:num>${[...lists.values()].map(l => `<w:num w:numId="${l.num}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${l.level}"><w:startOverride w:val="${l.start}"/></w:lvlOverride></w:num>`).join('')}</w:numbering>`)
  zip.file('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rIdS" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rIdN" Type="${R}/numbering" Target="numbering.xml"/>${links.map((l, i) => `<Relationship Id="rIdL${i}" Type="${R}/hyperlink" Target="${xml(l)}" TargetMode="External"/>`).join('')}${pictures.map((p, i) => `<Relationship Id="rIdP${i + 1}" Type="${R}/image" Target="media/picture${i + 1}.${p.ext}"/>`).join('')}</Relationships>`)
  pictures.forEach((p, i) => zip.file(`word/media/picture${i + 1}.${p.ext}`, p.data, { compression: 'STORE' }))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
