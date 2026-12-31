import { z } from 'zod'
import { ActionError } from '../../actions/registry'
import { addsPhotos, getGoogle } from '../auth'
import { base64Size, fileFields, fileOf, sizeText } from '../../actions/localFile'
import { base64ToBytes } from '../../github/bytes'
import * as api from '../api'
import { MAX_PHOTO_BYTES } from './drive'
import { define, text } from './define'

/* ── Photos (adding only: DevFlow can't change or remove what is already there) ── */

/** The photo to add, or why it can't be: checked before the person is asked, and again when it runs. */
async function photoOf(i: { name?: string; data?: string; localPath?: string; mime?: string }) {
  const { name, data } = fileOf(i)
  if (!/^(image|video)\//.test(i.mime ?? '')) throw new ActionError(`Google Photos takes only photos and videos${i.mime ? `, not ${i.mime}` : ': pass mime'}.`)
  const size = base64Size(data)
  if (size > MAX_PHOTO_BYTES) throw new ActionError(`That is ${sizeText(size)}; DevFlow adds files up to ${sizeText(MAX_PHOTO_BYTES)} to Google Photos.`)
  if (!addsPhotos(await getGoogle())) throw new ActionError('Google hasn’t allowed DevFlow to add photos yet, and only the person can allow it: ask them to add one photo in DevFlow once (Docs → Upload → Google Photos), then try again.', 'conflict')
  return { name, data, size }
}
define({
  name: 'photos.add', service: 'photos', title: 'Add to Google Photos',
  description: 'Add a photo or video to Google Photos: a file on this computer (localPath), or base64 data with name and mime. It goes into the library; removing it again is done in Google Photos.',
  input: z.object({ ...fileFields, mime: z.string().optional().describe('image/… or video/…; default: from localPath') }).strict(),
  async preview(i) {
    const { name, size } = await photoOf(i)
    return { title: `Add “${name}” to Google Photos`, details: [...text('From', i.localPath), ...text('Type', i.mime), { label: 'Size', text: sizeText(size) }] }
  },
  async run(i) {
    const { name, data } = await photoOf(i)
    const item = await api.photosAdd({ name, mime: i.mime!, bytes: base64ToBytes(data) })
    return { result: { photosId: item.id, url: item.productUrl }, summary: `Added “${name}” to Google Photos` }
  },
})
