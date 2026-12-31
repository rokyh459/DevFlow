/** Open DevFlow at a page, reusing its tab when there is one. */
export async function openPage(page: string) {
  const url = chrome.runtime.getURL(`index.html#/${page.replace(/^#?\/?/, '')}`)
  // getContexts finds DevFlow's own tabs without the "tabs" permission.
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] }).catch(() => [])
  const tab = contexts.find(c => c.documentUrl?.startsWith(chrome.runtime.getURL('index.html')) && c.tabId >= 0)
  if (tab) {
    await chrome.tabs.update(tab.tabId, { url, active: true })
    if (tab.windowId >= 0) await chrome.windows.update(tab.windowId, { focused: true })
  } else await chrome.tabs.create({ url })
}
