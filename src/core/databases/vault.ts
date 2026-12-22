/**
 * Passwords as they are kept in chrome.storage: encrypted (AES-GCM). That storage is a plain file in the browser's profile, which
 * any program can read and another browser can copy. The key isn't in the profile: the helper keeps it in a file only this
 * user can read (~/.devflow/databases.key) and gives it to DevFlow alone. Here it is only in memory (chrome.storage.session).
 */
const KEY = 'devflow_db_key'
const bytes = (b64: string) => Uint8Array.from(atob(b64), c => c.charCodeAt(0))
const text = (b: Uint8Array) => btoa(String.fromCharCode(...b))

let key: Promise<CryptoKey> | null = null

/** `ask` gets the key from the helper. A failure isn't kept: the helper may be there next time. */
export function vaultKey(ask: () => Promise<string>): Promise<CryptoKey> {
  key ??= (async () => {
    const session = chrome.storage.session, kept = (await session?.get(KEY))?.[KEY] as string | undefined
    const raw = kept ?? await ask()
    const made = await crypto.subtle.importKey('raw', bytes(raw), 'AES-GCM', false, ['encrypt', 'decrypt'])
    if (!kept) await session?.set({ [KEY]: raw })
    return made
  })()
  key.catch(() => { key = null })
  return key
}

/** `id` is the connection's: what is sealed for one can't be opened as another's. */
export async function seal(k: CryptoKey, id: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) }, k, new TextEncoder().encode(secret))
  return `1.${text(iv)}.${text(new Uint8Array(sealed))}`
}
export async function unseal(k: CryptoKey, id: string, sealed: string) {
  const [, iv, body] = sealed.split('.')
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv), additionalData: new TextEncoder().encode(id) }, k, bytes(body)))
}

/**
 * chrome.storage's file (LevelDB) keeps what was overwritten until it merges the piece that has it with a newer one. This makes it:
 * a few megabytes on both sides of the key put its new value (`touch`) in a piece of its own, and a piece that is often
 * searched for nothing is merged with the one below, which is where the old value is.
 */
export async function flushStorage(near: string, touch: () => Promise<unknown>) {
  const area = chrome.storage.local, around = ['!devflow_flush', '~devflow_flush']
  // Random, so that it can't be packed small.
  const noise = () => Array.from({ length: 40 }, () => text(crypto.getRandomValues(new Uint8Array(45_000)))).join('')
  try {
    for (let i = 0; i < 2; i++) { await area.set({ [around[0]]: noise(), [around[1]]: noise() }); await touch() }
  } finally { await area.remove(around) }
  await area.set({ [around[0]]: noise(), [around[1]]: noise() })
  await area.remove(around)
  for (let i = 0; i < 12; i++) {
    await area.get(Array.from({ length: 800 }, (_, n) => `${near}.${n}`))
    await new Promise(r => setTimeout(r, 100))
  }
}
