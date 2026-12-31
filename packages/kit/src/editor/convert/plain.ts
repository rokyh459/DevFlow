/**
 * A note's text is GitHub's Markdown alone: DevFlow's blocks, callouts and pictures in it stay the text they are, and a new
 * line is a new line. Set only while one is read or written, which happens at once.
 */
export let plain = false
export const asNote = <T>(fn: () => T): T => { plain = true; try { return fn() } finally { plain = false } }
