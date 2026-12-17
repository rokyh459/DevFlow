/** Colours code blocks, loading highlight.js (core and common languages) only when a doc has code. */
let loading: Promise<typeof import('highlight.js/lib/core').default> | null = null

function load() {
  loading ??= (async () => {
    const [{ default: hljs }, ...langs] = await Promise.all([
      import('highlight.js/lib/core'),
      import('highlight.js/lib/languages/typescript'), import('highlight.js/lib/languages/javascript'), import('highlight.js/lib/languages/json'),
      import('highlight.js/lib/languages/bash'), import('highlight.js/lib/languages/shell'), import('highlight.js/lib/languages/css'),
      import('highlight.js/lib/languages/xml'), import('highlight.js/lib/languages/python'), import('highlight.js/lib/languages/rust'),
      import('highlight.js/lib/languages/go'), import('highlight.js/lib/languages/yaml'), import('highlight.js/lib/languages/sql'),
      import('highlight.js/lib/languages/markdown'), import('highlight.js/lib/languages/diff'), import('highlight.js/lib/languages/java'),
      import('highlight.js/lib/languages/kotlin'), import('highlight.js/lib/languages/swift'), import('highlight.js/lib/languages/ruby'),
      import('highlight.js/lib/languages/php'),
    ])
    const names = ['typescript', 'javascript', 'json', 'bash', 'shell', 'css', 'xml', 'python', 'rust', 'go', 'yaml', 'sql', 'markdown', 'diff', 'java', 'kotlin', 'swift', 'ruby', 'php']
    names.forEach((n, i) => hljs.registerLanguage(n, langs[i].default))
    hljs.registerAliases(['ts', 'tsx'], { languageName: 'typescript' })
    hljs.registerAliases(['js', 'jsx', 'mjs'], { languageName: 'javascript' })
    hljs.registerAliases(['sh', 'zsh'], { languageName: 'bash' })
    hljs.registerAliases(['html', 'svg'], { languageName: 'xml' })
    hljs.registerAliases(['py'], { languageName: 'python' })
    hljs.registerAliases(['yml'], { languageName: 'yaml' })
    hljs.registerAliases(['md'], { languageName: 'markdown' })
    return hljs
  })()
  return loading
}

/** Highlights every `pre code.language-…` under root that highlight.js knows. */
export async function highlightIn(root: ParentNode) {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre code[class*="language-"]:not(.hljs)')]
  if (!blocks.length) return
  const hljs = await load()
  for (const el of blocks) {
    const lang = /language-([\w-]+)/.exec(el.className)?.[1]
    if (!lang || !hljs.getLanguage(lang)) continue
    el.innerHTML = hljs.highlight(el.textContent ?? '', { language: lang, ignoreIllegals: true }).value
    el.classList.add('hljs')
  }
}

/** The same, for HTML as text (exports). */
export async function highlightHtml(html: string) {
  const t = document.createElement('template')
  t.innerHTML = html
  await highlightIn(t.content)
  return t.innerHTML
}

/** One piece of code as highlighted HTML; null when highlight.js doesn't know the language. */
export async function highlightCode(code: string, language: string | null): Promise<string | null> {
  if (!language) return null
  const hljs = await load()
  if (!hljs.getLanguage(language)) return null
  return hljs.highlight(code, { language, ignoreIllegals: true }).value
}
