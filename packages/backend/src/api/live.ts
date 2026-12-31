import { API_URL } from './account'
import { LIVE, newsSchema } from './contract'

/** The server's word that something changed, for each signed-in account. It says only where; what it is comes with a sync. */

type News = (workspace: string, cursor: string) => void
interface Line { socket: WebSocket; open: boolean }
const lines = new Map<string, Line>()
export const isLive = (token: string) => !!lines.get(token)?.open

/** Connect what isn't, and let go of accounts nobody is signed in with any more. Safe to call often: it is how a lost line comes back. */
export function keepLive(tokens: ReadonlySet<string>, news: News) {
  for (const [token, line] of lines) if (!tokens.has(token)) { lines.delete(token); line.socket.close() }
  for (const token of tokens) {
    if (lines.has(token) || typeof WebSocket === 'undefined') continue
    let socket: WebSocket
    try { socket = new WebSocket(`${API_URL.replace(/^http/, 'ws')}${LIVE}`) } catch { return }
    const line: Line = { socket, open: false }
    lines.set(token, line)
    socket.onopen = () => { line.open = true; socket.send(JSON.stringify({ type: 'hello', token })) }
    socket.onmessage = e => {
      let said: unknown
      try { said = JSON.parse(String(e.data)) } catch { return }
      const read = newsSchema.safeParse(said)
      if (read.success) news(read.data.workspace, read.data.cursor)
    }
    // Tried again with the next minute's round.
    socket.onclose = () => { if (lines.get(token) === line) lines.delete(token) }
  }
}
