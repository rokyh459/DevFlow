/** The scripts the Inspect panel has Chrome put in pages: `devflow-inspect:<which>:<tab>`. */
export const SCRIPT = 'devflow-inspect:'
export const scriptIds = (tabId: number) => [`${SCRIPT}page:${tabId}`, `${SCRIPT}relay:${tabId}`]

const OPEN = 'devflow:inspecting'
/** From the background: is there a panel for this tab? It answers what `asksOpen` knows. */
export const stillOpen = async (tabId: number) => (await chrome.runtime.sendMessage({ type: OPEN, tabId }).catch(() => null)) === true
export const asksOpen = (message: unknown, tabId: number) => { const m = message as { type?: unknown; tabId?: unknown } | null; return m?.type === OPEN && m.tabId === tabId }
