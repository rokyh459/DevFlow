import { navigate } from '@devflow/kit/routing/router'
import { join, keysNow } from '../store/lock'
import { openEntry } from './EntryForm'

/** Locked, it is unlocked first: on its page. */
export async function newPassword() {
  await join()
  if (keysNow()) openEntry()
  else navigate('passwords')
}
