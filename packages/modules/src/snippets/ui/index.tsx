import type { UiPart } from '@devflow/kit/registry/parts'

const code = () => import('./Snippets')

export const snippetsUi: UiPart = {
  pages: { snippets: () => code().then(m => m.Snippets) },
  commands: { 'new.snippet': () => code().then(m => m.newSnippet()) },
  windows: {
    snippet: () => import('./Snippets'),
  },
  search: [{ module: 'snippets', load: () => import('./search').then(m => m.snippetEntries) }],
}
