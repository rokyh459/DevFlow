/** Runs a function of page.ts, measure.ts or picking.ts in the inspected page. undefined: the page went away. */
export async function inPage<A extends unknown[], R>(tabId: number, func: (...args: A) => R, ...args: A) {
  const [answer] = await chrome.scripting.executeScript({ target: { tabId }, func, args })
  return answer?.result as Awaited<R> | undefined
}
