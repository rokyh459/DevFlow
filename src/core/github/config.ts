/**
 * DevFlow's GitHub OAuth app. The client ID is public by design (the device flow uses no secret).
 * A fork can use its own: VITE_GITHUB_CLIENT_ID at build time, for an app with "Enable Device Flow" ticked.
 */
export const GITHUB_CLIENT_ID: string = import.meta.env?.VITE_GITHUB_CLIENT_ID ?? 'Ov23liOaP2GtedroetvP'

/** Overridden only in the end-to-end test build, which talks to a local fake. */
export const GITHUB_API: string = import.meta.env?.VITE_GITHUB_API ?? 'https://api.github.com'
export const GITHUB_WEB: string = import.meta.env?.VITE_GITHUB_WEB ?? 'https://github.com'

/**
 * What DevFlow asks GitHub for: repos (code, issues, PRs, releases, Actions runs), workflow files, notifications,
 * Projects boards, security alerts, the teams of your organisations, and your own account (profile, who you follow,
 * gists, packages). A sign-in from before a scope was added
 * lacks it: the feature that needs it says so and offers to sign in again (scopes.ts).
 */
export const SCOPES = ['repo', 'workflow', 'notifications', 'project', 'security_events', 'read:org', 'user', 'gist', 'read:packages'] as const
export type Scope = typeof SCOPES[number]
export const OAUTH_SCOPE = SCOPES.join(' ')
