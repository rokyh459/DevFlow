import { createContext } from 'react'
import type { LiveData } from '@devflow/core/docs/render'

/** The project's roadmap, tasks and attached files, for the live blocks, pictures and videos. */
export const LiveContext = createContext<LiveData | null>(null)
