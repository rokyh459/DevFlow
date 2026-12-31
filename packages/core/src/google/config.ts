/*
 * Google services DevFlow can connect to. Each asks Google only for its own permissions, when it is connected,
 * so a person grants exactly what they use, and a service whose permission Google still has to review
 * (Gmail is "restricted") never holds up the others.
 *
 * The OAuth client is DevFlow's, public by design: the browser flow uses no secret. A build or a person can
 * use their own (VITE_GOOGLE_CLIENT_ID, or Settings → Connections), made in Google Cloud as a "Web application"
 * client whose redirect URI is this extension's (chrome.identity.getRedirectURL()).
 */

export const GOOGLE_CLIENT_ID: string = import.meta.env?.VITE_GOOGLE_CLIENT_ID || '879500178318-tamlmrdkv96kq3fh8d5mtgeu1mjqdv2o.apps.googleusercontent.com'

/**
 * The Android app's own client, made in the same Google Cloud project for its package name and signing key. Google recognises
 * the app by those, so this is never sent: it says that the client is there. Empty: the app says Google isn't set up.
 */
export const GOOGLE_ANDROID_CLIENT_ID: string = import.meta.env?.VITE_GOOGLE_ANDROID_CLIENT_ID || ''

export type GoogleService = 'drive' | 'docs' | 'calendar' | 'gmail' | 'photos' | 'contacts' | 'forms'

const G = 'https://www.googleapis.com/auth/'
export const SERVICES: Record<GoogleService, { label: string; scopes: string[]; about: string; agents: { read: string; write: string }; /** DevFlow can only look: there is nothing to ask about. */ readOnly?: boolean }> = {
  drive: {
    label: 'Google Drive', scopes: [`${G}drive.file`],
    about: 'Browse files and store attachments.',
    agents: { read: 'list and read the files DevFlow can see', write: 'add, rename, move or delete files' },
  },
  docs: {
    label: 'Google Docs, Sheets and Slides', scopes: [`${G}drive.file`],
    about: 'Read and edit documents.',
    agents: { read: 'read the documents DevFlow can see', write: 'create and edit them' },
  },
  calendar: {
    label: 'Google Calendar', scopes: [`${G}calendar.events`, `${G}calendar.calendarlist.readonly`],
    about: 'See and edit your events.',
    agents: { read: 'see calendars and events', write: 'add, change and delete events' },
  },
  gmail: {
    label: 'Gmail', scopes: [`${G}gmail.modify`],
    about: 'Read and send mail.',
    agents: { read: 'search and read mail', write: 'write drafts, send, archive or bin mail' },
  },
  photos: {
    label: 'Google Photos', scopes: [`${G}photospicker.mediaitems.readonly`],
    about: 'Add photos you pick to a project.',
    agents: { read: 'nothing: only you pick photos', write: 'add photos and videos' },
  },
  contacts: {
    label: 'Google Contacts', scopes: [`${G}contacts.readonly`, `${G}contacts.other.readonly`], readOnly: true,
    about: 'Suggests people in mail and invites.',
    agents: { read: 'look up people’s addresses and phone numbers', write: 'nothing' },
  },
  forms: {
    label: 'Google Forms', scopes: [`${G}forms.body.readonly`, `${G}forms.responses.readonly`], readOnly: true,
    about: 'Lets agents read forms and answers.',
    agents: { read: 'read forms and their answers', write: 'nothing' },
  },
}
export const SERVICE_IDS = Object.keys(SERVICES) as GoogleService[]
/** Lets DevFlow keep a calendar of its own for due dates: asked for only when the person turns that on. */
export const DEADLINE_SCOPE = `${G}calendar.app.created`
/** Lets DevFlow add photos to Google Photos and see the ones it added, no others: asked for the first time the person adds one. */
export const PHOTOS_ADD = [`${G}photoslibrary.appendonly`, `${G}photoslibrary.readonly.appcreateddata`]
export const PHOTOS_ADD_ORIGIN = 'https://photoslibrary.googleapis.com/*'
/** The wider Drive permission, asked for only when the person wants to see their whole Drive here. */
export const WHOLE_DRIVE = `${G}drive`
/** What was granted to accounts connected before DevFlow kept a list of it. */
export const EARLIER_SCOPES: Partial<Record<GoogleService, string[]>> = { gmail: [`${G}gmail.readonly`, `${G}gmail.compose`] }
export const BASE_SCOPES = ['openid', 'email', 'profile']

/** Hosts asked for when Google is first connected (optional permissions, so nobody else sees the prompt). */
export const GOOGLE_ORIGINS = [
  'https://www.googleapis.com/*', 'https://gmail.googleapis.com/*', 'https://docs.googleapis.com/*', 'https://sheets.googleapis.com/*',
  'https://slides.googleapis.com/*', 'https://forms.googleapis.com/*', 'https://people.googleapis.com/*',
  'https://photospicker.googleapis.com/*', 'https://openidconnect.googleapis.com/*', 'https://oauth2.googleapis.com/*', 'https://*.googleusercontent.com/*',
]

/** What agents may do with a service: nothing, read, or read and ask before changes. */
export type AgentAccess = 'off' | 'read' | 'ask'
