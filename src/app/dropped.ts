/** Files dropped on the page, those inside folders too, with their path. */
export async function dropped(data: DataTransfer): Promise<{ file: File; path: string }[]> {
  // Read before anything waits: the browser empties the list once the event is over.
  const roots = [...data.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[], files = [...data.files]
  if (!roots.some(r => r.isDirectory)) return files.map(file => ({ file, path: file.name }))
  const out: { file: File; path: string }[] = []
  const walk = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) { out.push({ file: await new Promise<File>((a, b) => (entry as FileSystemFileEntry).file(a, b)), path: entry.fullPath.slice(1) }); return }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    // It gives a hundred or so at a time, and an empty list at the end.
    for (;;) { const some = await new Promise<FileSystemEntry[]>((a, b) => reader.readEntries(a, b)); if (!some.length) return; for (const e of some) await walk(e) }
  }
  for (const r of roots) await walk(r)
  return out
}
