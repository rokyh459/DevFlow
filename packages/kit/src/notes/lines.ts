import { renderMarkdown } from '@devflow/ui/Markdown'

/** `mark`: its number or bullet, when it is in a list. */
export interface Line { text: string; mark?: string }

const words = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()

function fromList(list: Element): Line[] {
  const start = Number(list.getAttribute('start') ?? 1)
  return [...list.children].map((li, i) => {
    const own = li.cloneNode(true) as Element
    own.querySelectorAll('ul, ol').forEach(l => l.remove())
    return { text: words(own), mark: list.tagName === 'OL' ? `${start + i}.` : '•' }
  })
}

/** Markdown as plain lines, one for each paragraph and list item. What is nested in an item is left out, and headings are, unless there is nothing else. */
export function linesOf(source: string): Line[] {
  const all = [...new DOMParser().parseFromString(renderMarkdown(source), 'text/html').body.children]
  const text = all.filter(el => !/^H\d$/.test(el.tagName))
  return (text.length ? text : all).flatMap(el => (/^[OU]L$/.test(el.tagName) ? fromList(el) : [{ text: words(el) }])).filter(l => l.text)
}
