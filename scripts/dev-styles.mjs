import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * In development Vite adds the styles from JavaScript, after the first paint, and the picture of the page (public/snapshot.js)
 * would show in the browser's own font until then. As links in <head> they hold the first paint, as the built stylesheet does.
 */
export function withStyles(html, origin = '') {
  if (!html.includes('snapshot.js')) return html
  const list = readFileSync(fileURLToPath(new URL('../src/app/styles.ts', import.meta.url)), 'utf8')
  const links = [...list.matchAll(/^import '([^']+\.css)'/gm)].map(([, path]) => `<link rel="stylesheet" href="${origin}${new URL(path, 'http://x/src/app/').pathname}" />`)
  return html.replace(/[ \t]*<script src="[^"]*theme-init\.js">/, at => `    ${links.join('\n    ')}\n${at}`)
}
