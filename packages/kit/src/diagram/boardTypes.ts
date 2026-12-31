import type { Places } from '@devflow/core/diagram/model'
import { BLOCK, type Glow } from './paint'

export interface View { x: number; y: number; k: number }
export interface Hooks { select(id: string | null, /** The row that was clicked, for a card that is read by its rows. */ row?: string | null): void; open(id: string): void; moved(places: Places): void; zoom(k: number): void; /** What is asked for is on screen. */ ready(): void; edit?: EditHooks }
/** For a diagram that is drawn here (modules/docs): a line pulled from a row to another table, and a table where there is none. */
export interface EditHooks { relate(from: { id: string; column: string }, to: { id: string; column: string | null }): void; add(x: number, y: number): void }
export interface Row { card: number; row: number }
export interface Tile { image: ImageBitmap; level: number; tx: number; ty: number; version: number }
/** The tiles of one zoom that are in view, there or not, and how large each is on screen. */
export interface Laid { size: number; list: { tx: number; ty: number; key: string; tile?: Tile }[] }

export const MIN = 0.02, MAX = 2.5, TILE = 512
/** Under this zoom rows are too small to pull a line from. */
export const PULL = 0.45
/** Tiles kept, 1 MB each, and asked for at once: few, so what is asked is what is on screen now. */
export const KEEP = 110, ASKED = 3, FADE = 220
/** Tiles come in zooms a factor √2 apart: never enlarged, and never much too big. */
export const scaleOf = (level: number) => 2 ** (level / 2)
/** The zoom whose tiles are shown at `s` pixels to one of the diagram's. */
export const levelOf = (s: number) => Math.ceil(Math.log2(s) * 2 - 0.01)
/** Zooms at which a table is drawn alike need no fade between them; in between, each shows a little more or less than the next. */
export const lookOf = (level: number) => { const s = scaleOf(level); return s < BLOCK ? -99 : s > 1 ? 99 : level }
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
