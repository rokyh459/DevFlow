/**
 * DevFlow's GitHub OAuth app. The client ID is public by design (the device flow uses no secret).
 * A fork can use its own: VITE_GITHUB_CLIENT_ID at build time, for an app with "Enable Device Flow" ticked.
 */
export const GITHUB_CLIENT_ID: string = import.meta.env?.VITE_GITHUB_CLIENT_ID ?? 'Ov23liOaP2GtedroetvP'

/** Overridden only in the end-to-end test build, which talks to a local fake. */
export const GITHUB_API: string = import.meta.env?.VITE_GITHUB_API ?? 'https://api.github.com'
export const GITHUB_WEB: string = import.meta.env?.VITE_GITHUB_WEB ?? 'https://github.com'

export const OAUTH_SCOPE = 'repo'
