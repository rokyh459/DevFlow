/**
 * YouTube plays an embedded video only when the request for it names the page it is on (its Referer), and an
 * extension's pages send none (YouTube shows "Error 153"). Once you allow DevFlow to reach youtube-nocookie.com, one
 * rule names DevFlow's own site on the requests DevFlow's pages make for a player, and on no other.
 */
const ORIGIN = 'https://www.youtube-nocookie.com/*'
const RULE = 4153
const SITE = 'https://sami999khan999.github.io/devflow-site/'

const api = () => (typeof chrome !== 'undefined' && chrome.permissions && chrome.declarativeNetRequest ? chrome : null)

async function addRule() {
  const c = api()!
  await c.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [RULE],
    addRules: [{
      id: RULE, priority: 1,
      action: { type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType, requestHeaders: [{ header: 'referer', operation: 'set' as chrome.declarativeNetRequest.HeaderOperation, value: SITE }] },
      condition: { urlFilter: '||youtube-nocookie.com/embed/', resourceTypes: ['sub_frame' as chrome.declarativeNetRequest.ResourceType], initiatorDomains: [c.runtime.id] },
    }],
  })
}

/** Whether a YouTube player can play here: allowed, and its rule in place. Outside the extension (a page that stands alone) it can't be told. */
export async function youtubeReady(): Promise<boolean> {
  const c = api()
  if (!c) return true
  if (!(await c.permissions.contains({ origins: [ORIGIN] }).catch(() => false))) return false
  const rules = await c.declarativeNetRequest.getDynamicRules().catch(() => [])
  if (!rules.some(r => r.id === RULE)) await addRule().catch(() => {})
  return true
}

/** Asks for YouTube once; call it from a click. */
export async function allowYoutube(): Promise<boolean> {
  const c = api()
  if (!c) return true
  const ok = await c.permissions.request({ origins: [ORIGIN] }).catch(() => false)
  if (ok) await addRule()
  return ok
}
