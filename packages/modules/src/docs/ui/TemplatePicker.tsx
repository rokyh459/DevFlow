import React, { useEffect, useRef } from 'react'
import { ChartNoAxesColumn, Check, ChevronDown, ClipboardList, File, Map, Scale, Telescope, Workflow } from 'lucide-react'
import { EXAMPLES } from '@devflow/core/docs/examples'
import { readerHtml, renderDocMarkdown } from '@devflow/core/docs/markdown'
import { readerCss } from '@devflow/core/docs/readerAssets'
import { TEMPLATES, type Template } from '@devflow/core/docs/templates'
import { DOC_TEMPLATE } from '@devflow/core/model/schemas'
import { Popover } from '@devflow/ui'

type Filled = Exclude<Template, 'blank'>
export const TEMPLATE_ICON = { plan: Map, spec: ClipboardList, architecture: Workflow, decision: Scale, research: Telescope, report: ChartNoAxesColumn, blank: File }
const FILLED = DOC_TEMPLATE.filter((t): t is Filled => t !== 'blank')

/** Closer together than in the reader, so that what tells one kind of doc from another is on the sheet. */
const SHEET_CSS = `
.reader { padding: 1.5rem 1.5rem 0; }
.reader-header { margin: 0 0 0.875rem; padding: 0 0 0.75rem; }
.reader-title { font-size: 1.625rem; line-height: 1.2; }
.prose > * { margin-top: 0.5rem; margin-bottom: 0.5rem; }
.prose > h2 { margin: 0.875rem 0 0.375rem; font-size: 1.125rem; color: var(--sheet-ink); }
.prose > h2:first-child { margin-top: 0; }`

/** The top of a filled-in doc, drawn by the reader itself and made small, in the theme the app is in. A picture: nothing in it can be used. */
function Example({ template }: { template: Filled }) {
  const host = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = host.current!
    const { title, body } = EXAMPLES[template]
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>${readerCss}${SHEET_CSS}</style>${readerHtml({ title, body: renderDocMarkdown(body).html })}`
    const apply = () => { el.dataset.theme = document.documentElement.dataset.theme }
    apply()
    const mo = new MutationObserver(apply)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [template])
  return <span ref={host} className="tpl-doc" />
}

/** What kind of doc to start: each shown as a sheet with an example on it. */
export function TemplatePicker({ value, onChange }: { value: Template; onChange: (t: Template) => void }) {
  const Icon = TEMPLATE_ICON[value]
  return (
    <Popover label="Template" className="tpl-pop" placement="bottom-start" trigger={p => (
      <button type="button" {...p} className="dropdown-trigger small" aria-label={`Template: ${TEMPLATES[value].label}`}>
        <Icon size={13} className="faint" /><span className="dropdown-value">{TEMPLATES[value].label}</span><ChevronDown size={14} className="dropdown-chevron" aria-hidden />
      </button>
    )}>{close => {
      const props = (t: Template) => ({ type: 'button' as const, 'data-template': t, 'aria-label': `${TEMPLATES[t].label}. ${TEMPLATES[t].use}`, 'aria-pressed': t === value, onClick: () => { onChange(t); close() } })
      const name = (t: Template) => { const I = TEMPLATE_ICON[t]; return <span className="tpl-name"><I size={15} aria-hidden /><strong>{TEMPLATES[t].label}</strong></span> }
      return <>
        <ul className="tpl-grid">{FILLED.map(t => (
          <li key={t}>
            <button className="tpl" {...props(t)}>
              <span className="tpl-stage" aria-hidden="true" inert>
                <span className="tpl-sheet"><Example template={t} /></span>
                {t === value && <span className="tpl-check"><Check size={13} strokeWidth={3} /></span>}
              </span>
              {name(t)}
              <span className="tpl-use">{TEMPLATES[t].use}</span>
            </button>
          </li>
        ))}</ul>
        <button className="tpl tpl-blank" {...props('blank')}>
          {name('blank')}<span className="tpl-use">Start with an empty page</span>
          {value === 'blank' && <Check size={15} className="tpl-blank-check" aria-hidden />}
        </button>
      </>
    }}</Popover>
  )
}
