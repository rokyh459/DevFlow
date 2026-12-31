/**
 * The Databases, Caches and Object storage pages' side of the helper (packages/devflow-chrome-mcp/src/db): the servers
 * this computer knows, and the requests that go to them. An extension can't open a socket to a database, so every request goes
 * page → service worker → helper (native messaging), which runs it here and answers.
 *
 * The servers, passwords included, are kept in chrome.storage.local: on this computer only, never in the backup,
 * never shared with the desktop app or another workspace's sign-in. They belong to the computer, not a workspace.
 */

export * from './client/types'
export * from './client/call'
export * from './client/servers'
export * from './client/found'
