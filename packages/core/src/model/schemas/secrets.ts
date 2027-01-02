import { z } from 'zod'
import { dayDate, record, ref } from './base'

/**
 * One thing in Passwords or among a project's credentials. What it is, its name included, is in `versions`, encrypted
 * on this device (core/secrets). In the open is only what has to work while Passwords is locked: which project it goes
 * to Trash with, and the day to say that something in it ends.
 */
export const secretSchema = record({
  projectId: ref.nullable().default(null),
  due: dayDate.nullable().default(null),
  versions: z.array(z.string().regex(/^\d+\.[\w.+/=-]+$/).max(4_000_000)).min(1).max(20).describe('Encrypted. More than one until two devices’ changes are put together'),
})
