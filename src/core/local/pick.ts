/** Several files and folders of this computer, chosen from folder after folder. */
export interface Pick { path: string; name: string; folder: boolean }

/** Whether something is in a folder, at any depth. */
export const isIn = (path: string, folder: string) => path !== folder && [`${folder}/`, `${folder}\\`, /[\\/]$/.test(folder) ? folder : ''].some(start => !!start && path.startsWith(start))
/** The chosen folder something is in, which covers it already. */
export const coveredBy = (path: string, picks: Pick[]) => picks.find(p => p.folder && isIn(path, p.path))

/** Chooses these too, or no more. A folder takes the place of what was chosen in it. */
export function choose(picks: Pick[], items: Pick[], on: boolean): Pick[] {
  const these = new Set(items.map(i => i.path))
  if (!on) return picks.filter(p => !these.has(p.path))
  const had = new Set(picks.map(p => p.path)), all = [...picks, ...items.filter(i => !had.has(i.path))]
  return all.filter(p => !coveredBy(p.path, all))
}
