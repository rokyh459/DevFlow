import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * In development Vite adds the styles from JavaScript, after the first paint, and the picture of the page (packages/app/public/snapshot.js)
 * would show in the browser's own font until then. As links in <head> they hold the first paint, as the built stylesheet does.
 */
export function withStyles(html, origin = '') {
  if (!html.includes('snapshot.js')) return html
  const list = readFileSync(fileURLToPath(new URL('../../packages/app/src/styles/styles.ts', import.meta.url)), 'utf8')
  const links = [...list.matchAll(/^import '([^']+\.css)'/gm)].map(([, path]) => `<link rel="stylesheet" href="${origin}${new URL(path.replace(/^@devflow\/([^/]+)/, '/packages/$1/src'), 'http://x/packages/app/src/styles/').pathname}" />`)
  return html.replace(/[ \t]*<script src="[^"]*theme-init\.js">/, at => `    ${links.join('\n    ')}\n${at}`)
}
