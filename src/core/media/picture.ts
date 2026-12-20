/** What every browser draws. Others (HEIC, TIFF, camera files) are turned into WebP, when this browser can read them. */
const SHOWN = /^image\/(png|jpe?g|gif|webp|avif|svg\+xml|bmp)$/
const LONGEST = 2560

/** A picture as a doc can show it: as it is when it is small enough, else a WebP copy made on this computer. */
export async function webPicture(file: File, maxBytes: number): Promise<File> {
  const shown = SHOWN.test(file.type)
  // A copy of a GIF or a drawing would lose its movement or its lines: those stay as they are.
  if (shown && (file.size <= maxBytes || /gif|svg/.test(file.type))) return file
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) throw new Error(`${file.name} is a kind of picture this browser can’t show. Save it as a JPEG or PNG first.`)
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height))
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.86 })
  return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.webp`, { type: blob.type })
}
