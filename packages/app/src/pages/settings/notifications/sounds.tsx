import { useSyncExternalStore } from 'react'
import { Pencil, Play, Square } from 'lucide-react'
import { nowPlaying, onPlaying, SOUND_LABEL, SOUND_NAMES, toggleSound, type CustomSound, type SoundId } from '@devflow/core/notify/sounds'
import { IconButton } from '@devflow/ui'
import { openSoundEditor } from '../SoundEditor'

export const ADD = '__add', ADD_MANY = '__add-many'

/**
 * Every sound there is to pick, the same in the main Sound row and in each kind's: DevFlow's, then the person's own,
 * each with Play (and Edit for their own), and a way to add one. `use` takes a sound just added or edited.
 */
export function soundOptions(mine: CustomSound[], use: (s: CustomSound) => void, playing: SoundId | null) {
  const play = (id: SoundId, name: string) => playing === id
    ? { label: `Stop “${name}”`, icon: <Square size={11} fill="currentColor" />, keepOpen: true, run: () => toggleSound(id) }
    : { label: `Play “${name}”`, icon: <Play size={13} />, keepOpen: true, run: () => toggleSound(id) }
  return [
    ...SOUND_NAMES.map(n => ({ value: n as string, label: SOUND_LABEL[n], group: 'DevFlow', actions: n === 'system' ? undefined : [play(n, SOUND_LABEL[n])] })),
    ...mine.map(m => ({ value: `custom:${m.id}`, label: m.name, group: 'Your own', actions: [play(`custom:${m.id}`, m.name), { label: `Edit “${m.name}”`, icon: <Pencil size={13} />, run: () => openSoundEditor(m, use) }] })),
    { value: ADD, label: 'Add your own…', group: 'Your own' },
    { value: ADD_MANY, label: 'Add many or a folder…', group: 'Your own' },
  ]
}

/** The sound playing on this page now, if any. */
export const usePlaying = () => useSyncExternalStore(onPlaying, nowPlaying)

/**
 * Hear a sound before choosing it. While it plays the button says so, a stop square on the accent with a soft ring
 * that breathes, and pressing it again stops it.
 */
export function PlayButton({ id, disabled, label }: { id: SoundId | null; disabled?: boolean; label: string }) {
  const playing = usePlaying()
  const on = !!id && playing === id
  return (
    <IconButton small className="sound-play" data-playing={on || undefined} aria-pressed={on} label={on ? 'Stop' : label}
      disabled={disabled || !id || id === 'system'} onClick={() => id && toggleSound(id)}>
      {on ? <Square size={11} fill="currentColor" /> : <Play size={13} />}
    </IconButton>
  )
}
