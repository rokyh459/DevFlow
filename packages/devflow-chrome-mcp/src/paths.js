import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The name Chrome knows the helper by. The extension calls chrome.runtime.connectNative(HOST_NAME). */
export const HOST_NAME = 'com.devflow.mcp'

/** DevFlow's id in every browser: it follows from the key in its manifest (scripts/lib/extension-keys.mjs). */
export const RELEASE_ID = 'kfdgjlelbchnjeakddeobnobocoologa'

/** Where DevFlow's MCP files live: the installed app, the helper launcher, the socket, logs. */
export const home = () => process.env.DEVFLOW_HOME || path.join(os.homedir(), '.devflow')

/** The local socket the helper (started by Chrome) listens on and MCP servers (started by agents) connect to. */
export function socketPath() {
  if (process.platform === 'win32') {
    const tag = createHash('sha256').update(home()).digest('hex').slice(0, 12)
    return `\\\\.\\pipe\\devflow-mcp-${tag}`
  }
  return path.join(home(), 'bridge.sock')
}

/** Chrome's id for an unpacked extension: sha256 of its folder path, first 32 hex digits mapped 0-f → a-p. */
export function unpackedExtensionId(folder) {
  let p = path.resolve(folder)
  if (process.platform === 'win32') p = p.replace(/\//g, '\\')
  return idFrom(process.platform === 'win32' ? Buffer.from(p, 'utf16le') : Buffer.from(p, 'utf8'))
}
const idFrom = bytes => [...createHash('sha256').update(bytes).digest('hex').slice(0, 32)].map(d => String.fromCharCode(97 + parseInt(d, 16))).join('')

/** The id of a built extension: from the public key in its manifest, the same everywhere; without one, from its folder. */
export function builtExtensionId(folder) {
  const key = readJson(path.join(folder, 'manifest.json'))?.key
  return key ? idFrom(Buffer.from(key, 'base64')) : unpackedExtensionId(folder)
}

/** Chromium-family browsers and where each keeps its profiles (user data) on this OS. */
export function browsers() {
  const h = os.homedir()
  if (process.platform === 'darwin') {
    const s = path.join(h, 'Library', 'Application Support')
    return [
      { name: 'Google Chrome', data: path.join(s, 'Google', 'Chrome') },
      { name: 'Google Chrome Beta', data: path.join(s, 'Google', 'Chrome Beta') },
      { name: 'Google Chrome Canary', data: path.join(s, 'Google', 'Chrome Canary') },
      { name: 'Chrome for Testing', data: path.join(s, 'Google', 'Chrome for Testing') },
      { name: 'Chromium', data: path.join(s, 'Chromium') },
      { name: 'Brave', data: path.join(s, 'BraveSoftware', 'Brave-Browser') },
      { name: 'Microsoft Edge', data: path.join(s, 'Microsoft Edge') },
      { name: 'Vivaldi', data: path.join(s, 'Vivaldi') },
      { name: 'Arc', data: path.join(s, 'Arc', 'User Data') },
    ]
  }
  if (process.platform === 'win32') {
    const l = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local')
    return [
      { name: 'Google Chrome', data: path.join(l, 'Google', 'Chrome', 'User Data'), reg: 'Google\\Chrome' },
      { name: 'Chromium', data: path.join(l, 'Chromium', 'User Data'), reg: 'Chromium' },
      { name: 'Brave', data: path.join(l, 'BraveSoftware', 'Brave-Browser', 'User Data'), reg: 'BraveSoftware\\Brave-Browser' },
      { name: 'Microsoft Edge', data: path.join(l, 'Microsoft', 'Edge', 'User Data'), reg: 'Microsoft\\Edge' },
      { name: 'Vivaldi', data: path.join(l, 'Vivaldi', 'User Data'), reg: 'Vivaldi' },
    ]
  }
  const c = process.env.XDG_CONFIG_HOME || path.join(h, '.config')
  return [
    { name: 'Google Chrome', data: path.join(c, 'google-chrome') },
    { name: 'Google Chrome Beta', data: path.join(c, 'google-chrome-beta') },
    { name: 'Google Chrome Dev', data: path.join(c, 'google-chrome-unstable') },
    { name: 'Chrome for Testing', data: path.join(c, 'google-chrome-for-testing') },
    { name: 'Chromium', data: path.join(c, 'chromium') },
    { name: 'Brave', data: path.join(c, 'BraveSoftware', 'Brave-Browser') },
    { name: 'Microsoft Edge', data: path.join(c, 'microsoft-edge') },
    { name: 'Vivaldi', data: path.join(c, 'vivaldi') },
  ]
}

/** On macOS and Linux each browser reads user-level helper manifests from <user data>/NativeMessagingHosts. */
export const manifestDir = browser => path.join(browser.data, 'NativeMessagingHosts')

const readJson = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }

/**
 * Find DevFlow in the installed browsers' profiles: every extension whose manifest is named DevFlow.
 * Covers unpacked copies (path to a folder) and store installs (Extensions/<id>/<version>/).
 */
export function findInstalledDevFlow() {
  const found = []
  for (const browser of browsers()) {
    if (!existsSync(browser.data)) continue
    let profiles = []
    try { profiles = readdirSync(browser.data).filter(d => d === 'Default' || /^Profile \d+$/.test(d)) } catch { continue }
    for (const profile of profiles) {
      for (const prefs of ['Preferences', 'Secure Preferences']) {
        const settings = readJson(path.join(browser.data, profile, prefs))?.extensions?.settings ?? {}
        for (const [id, entry] of Object.entries(settings)) {
          if (!entry || typeof entry !== 'object' || found.some(f => f.id === id && f.browser === browser.name)) continue
          const folder = !entry.path ? null : path.isAbsolute(entry.path) ? entry.path : path.join(browser.data, profile, 'Extensions', entry.path)
          const name = entry.manifest?.name ?? (folder && readJson(path.join(folder, 'manifest.json'))?.name)
          if (name === 'DevFlow') found.push({ id, browser: browser.name, profile, path: entry.path ?? null, folder })
        }
      }
    }
  }
  return found
}
