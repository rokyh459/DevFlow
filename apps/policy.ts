import type { Plugin } from 'vite'

/** Where the page itself may ask. GitHub: the API, files, and the stores its logs and archives lie in. Then Google's APIs, by service. */
const ASKED = [
  'https://api.github.com', 'https://*.githubusercontent.com', 'https://codeload.github.com', 'https://*.blob.core.windows.net',
  // Have I Been Pwned, when the person looks for known leaks (core/secrets/checkup.ts).
  'https://api.pwnedpasswords.com',
  ...['www', 'gmail', 'docs', 'sheets', 'slides', 'forms', 'people', 'photospicker', 'photoslibrary', 'openidconnect', 'oauth2'].map(s => `https://${s}.googleapis.com`),
  'https://*.googleusercontent.com',
]
/**
 * What the pages of the desktop and Android apps may load and run, with Tauri's own channel. It is in the pages themselves, not in tauri.conf.json: that one is for every file, also sandbox.html, whose
 * job is to run other people's scripts, away from DevFlow's data.
 */
const TAURI = ['ipc:', 'http://ipc.localhost', 'https://ipc.localhost']
/** The API client opens a socket to whatever address the person types. */
const SOCKETS = ['ws:', 'wss:']

export function appPolicy(): Plugin {
  const own = [process.env.VITE_GITHUB_API, process.env.VITE_API_URL].filter(u => u !== undefined)
  const content = [
    "default-src 'self'",
    // WebAssembly, for the slow hash of the master password (core/secrets/argon.ts). It allows no eval of scripts.
    "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
    // As in the extension: docs and mail show pictures, films and embeds from anywhere.
    "img-src 'self' data: blob: https:", "media-src 'self' data: blob: https:", "frame-src 'self' blob: https:",
    `connect-src 'self' data: blob: ${[...ASKED, ...TAURI, ...SOCKETS, ...own].join(' ')}`,
    "object-src 'none'", "base-uri 'none'", "form-action 'self'",
  ].join('; ')
  return { name: 'app-policy', apply: 'build', transformIndexHtml: { order: 'post', handler: html => {
    const page = html.replace(/<meta charset="UTF-8" \/>/i, tag => `${tag}<meta http-equiv="Content-Security-Policy" content="${content}" />`)
    if (page === html) throw new Error('This page has no <meta charset> for its policy to come after.')
    return page
  } } }
}
