import React, { useEffect, useRef, useState } from 'react'
import { FolderUp, ListMusic, Undo2 } from 'lucide-react'
import { dropped } from '../../app/dropped'
import { deleteCustomSound, importSounds, isSoundFile, type SoundImport as Result } from '../../core/notify/sounds'
import { Button, WindowForm, cx, openWindow } from '../../ui'

/*
 * Many sounds of one's own at once: any number of files, or a folder with the folders in it. They are added as soon as
 * they're picked, one after another; then the window says what came of it, and can take it all back.
 */

const sounds = (n: number) => `${n} ${n === 1 ? 'sound' : 'sounds'}`

export function openSoundImport() {
  openWindow(close => <SoundImport close={close} />, { id: 'sound-import', icon: <ListMusic size={16} /> })
}

function SoundImport({ close }: { close: () => void }) {
  const [over, setOver] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState<{ done: number; total: number; name: string } | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [undoing, setUndoing] = useState(false)
  const files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null), stop = useRef<AbortController | null>(null)
  // Closing the window stops it; what was added stays.
  useEffect(() => () => stop.current?.abort(), [])

  const take = async (picked: File[]) => {
    if (stop.current) return
    const list = picked.filter(isSoundFile)
    if (!list.length) { setError(picked.length ? 'There are no audio files in there. MP3, WAV, OGG, M4A and FLAC work.' : 'That folder is empty.'); return }
    const job = stop.current = new AbortController()
    setError(null)
    setNow({ done: 0, total: list.length, name: list[0].name })
    try {
      const r = await importSounds(list, { signal: job.signal, onStep: (done, name) => setNow({ done, total: list.length, name }) })
      setResult(r)
    } catch { setError('The sounds couldn’t be added. Try again.') } finally { stop.current = null; setNow(null) }
  }
  const drop = async (data: DataTransfer) => {
    try { await take((await dropped(data)).map(d => d.file)) } catch { setError('Those files couldn’t be read. Try choosing them instead.') }
  }
  const undo = async () => {
    setUndoing(true)
    try {
      for (const s of result!.added) await deleteCustomSound(s.id)
      setResult(null)
    } catch { setError('Some of the sounds couldn’t be removed. Try again.') } finally { setUndoing(false) }
  }
  const input = (ref: React.RefObject<HTMLInputElement | null>, label: string, more: object) => (
    <input ref={ref} type="file" multiple hidden aria-label={label} tabIndex={-1} {...more}
      // Picking a file isn't something typed that closing the window would lose.
      onInput={e => e.stopPropagation()} onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void take(f) }} />
  )

  return (
    <WindowForm title="Add many sounds"
      description="Each is named after its file and plays from its start, up to 8 seconds. Change any of them later with ✎. They go into your backup, so every computer has them."
      footer={now ? <Button onClick={() => stop.current?.abort()}>Stop</Button>
        : result ? <>
          {result.added.length > 0 && <Button variant="ghost" icon={<Undo2 size={14} />} loading={undoing} onClick={undo}>Undo</Button>}
          <Button variant="ghost" disabled={undoing} onClick={() => setResult(null)}>Add more</Button>
          <Button variant="primary" disabled={undoing} onClick={close}>Done</Button>
        </> : <Button variant="ghost" onClick={close}>Cancel</Button>}>
      <div className="snd-import">
        {now ? (
          <div className="snd-import-now">
            <p role="status"><span>Adding your sounds…</span><span>{now.done + 1} of {now.total}</span></p>
            <progress max={now.total} value={now.done} aria-label="Adding sounds" />
            <span className="file-name">{now.name}</span>
          </div>
        ) : result ? <>
          <p role="status">
            <strong>{result.added.length ? `${sounds(result.added.length)} added.` : 'No new sounds added.'}</strong>
            {result.same > 0 && ` ${sounds(result.same)} ${result.same === 1 ? 'was' : 'were'} already here.`}
            {result.added.length > 0 && ' Pick one in any sound list, under Your own.'}
          </p>
          {result.failed.length > 0 && (
            <div className="snd-import-failed">
              <p className="field-error">{result.failed.length} {result.failed.length === 1 ? 'file' : 'files'} couldn’t be added:</p>
              <ul className="file-list">{result.failed.map((f, i) => <li key={i}><span className="file-name">{f.name}</span><span className="muted">{f.why}</span></li>)}</ul>
            </div>
          )}
        </> : (
          <div className={cx('dropzone', over && 'over')} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
            onDrop={e => { e.preventDefault(); setOver(false); void drop(e.dataTransfer) }}>
            <FolderUp size={18} aria-hidden="true" />
            <span>
              <button type="button" className="link-btn" onClick={() => folder.current?.click()}>Choose a folder</button>
              <span className="muted"> or </span>
              <button type="button" className="link-btn" onClick={() => files.current?.click()}>choose files</button>
              <span className="muted">, or drop them here: up to 10 MB each</span>
            </span>
          </div>
        )}
        {error && <p className="field-error" role="alert">{error}</p>}
        {input(folder, 'Folder of sounds', { webkitdirectory: '' })}
        {input(files, 'Sound files', { accept: 'audio/*' })}
      </div>
    </WindowForm>
  )
}
