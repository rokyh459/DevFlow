export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export const RADIUS = 12
/**
 * A table looks the same at every zoom: its name on top, its columns under it. Between these two sizes (pixels to one of
 * the diagram's) the columns' text gives way, step by step, to lines as long as the text and where it stood.
 */
export const TEXT = 0.6, LINES = 0.2
/** Under this a line has no ends. */
export const PLAIN = 0.29
export const KEY = new Path2D('M2.6 17.4A2 2 0 0 0 2 18.8V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.2a2 2 0 0 0 1.4-.6l.8-.8a6.5 6.5 0 1 0-4-4z')
export const LINK = new Path2D('M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7')

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
