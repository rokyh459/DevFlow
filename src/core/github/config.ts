/**
 * DevFlow's GitHub OAuth app. The client ID is public by design (the device flow uses no secret).
 * Register one at https://github.com/settings/applications/new and tick "Enable Device Flow".
 * While this is empty, the sign-in page only offers pasting a token.
 */
export const GITHUB_CLIENT_ID: string = import.meta.env?.VITE_GITHUB_CLIENT_ID ?? ''

/** Overridden only in the end-to-end test build, which talks to a local fake. */
export const GITHUB_API: string = import.meta.env?.VITE_GITHUB_API ?? 'https://api.github.com'
export const GITHUB_WEB: string = import.meta.env?.VITE_GITHUB_WEB ?? 'https://github.com'

export const OAUTH_SCOPE = 'repo'
