/** The page of the Inspect panel for one browser tab. */
export const inspectPage = (tabId: number) => `inspect?tab=${tabId}`

/**
 * Opens the Inspect panel beside a tab: each tab has a panel of its own, as with Chrome's DevTools. Call it straight from a
 * click and wait for nothing before it, or Chrome won't open it.
 */
export function openInspect(tabId: number): Promise<void> {
  void chrome.sidePanel.setOptions({ tabId, path: `index.html#/${inspectPage(tabId)}`, enabled: true })
  return chrome.sidePanel.open({ tabId })
}
