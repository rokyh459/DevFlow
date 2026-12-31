/** The agent tools of modules. The list is made once; what is off is left out when it is told (core/agent/tools.ts). */
import { addSourceTools } from '../docs/agent'
import { addRoutineTools } from '../routine/agent'
import type { ToolKit } from '@devflow/core/agent/kit'

export const addModuleTools = (kit: ToolKit) => { addSourceTools(kit); addRoutineTools(kit) }
