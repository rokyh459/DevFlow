/**
 * A doc's Markdown and the editor's document, both ways. The Markdown stays what DevFlow keeps, backs up and gives agents
 * (DevFlow's blocks included, see core/docs/markdown.ts); the editor only ever holds it while you write.
 * Whatever the editor can't show as itself comes back as text, so nothing is lost on the way.
 */

export * from './convert/note'
export * from './convert/read'
export * from './convert/write'
