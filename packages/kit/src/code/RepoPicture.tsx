import React, { useEffect, useState } from 'react'
import type { Picture } from '../layout/Thumb'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { github } from '@devflow/core/github/token'
import { splitRepo } from '@devflow/core/github/types'
import { MAX_PICTURE, isPicture, pictureType } from '@devflow/core/media/thumb'

const bytes = async (repo: string, sha: string, name: string) => new Blob([base64ToBytes(await (await github()).getBlob(splitRepo(repo), sha, true)) as BlobPart], { type: pictureType(name) })

/** A picture in a repo, by its contents: the same one on another branch isn't read again. */
export const repoPicture = (repo: string, { path, sha, size }: { path: string; sha: string; size: number | null }): Picture | null =>
  (isPicture(path) && sha && (size ?? 0) <= MAX_PICTURE ? { id: `git:${sha}`, read: () => bytes(repo, sha, path) } : null)

/** A changed picture, as it is after the change (as it was, when it was deleted). `children` when it can't be shown. */
export function RepoImage({ repo, sha, name, children }: { repo: string; sha: string; name: string; children: React.ReactNode }) {
  const [url, setUrl] = useState<string | null>(), alt = name.split('/').pop()!
  useEffect(() => {
    let live = true, made: string | undefined
    bytes(repo, sha, name).then(blob => { if (live) setUrl(made = URL.createObjectURL(blob)) }, () => { if (live) setUrl(null) })
    return () => { live = false; if (made) URL.revokeObjectURL(made) }
  }, [repo, sha, name])
  return url === null ? children : <div className="gh-image diff-image">{url && <img src={url} alt={alt} onError={() => setUrl(null)} />}</div>
}
