/** The agent tools of modules. The list is made once; what is off is left out when it is told (core/agent/tools.ts). */
import { addSourceTools } from '../docs/agent'
import { addDeploymentTools } from '../deployments/agent'
import { addExpenseTools } from '../expenses/agent'
import { addCredentialTools } from '../passwords/agent'
import { addRoutineTools } from '../routine/agent'
import { addLighthouseTools } from '@devflow/core/agent/lighthouse'
import type { ToolKit } from '@devflow/core/agent/kit'

export const addModuleTools = (kit: ToolKit) => { addSourceTools(kit); addRoutineTools(kit); addExpenseTools(kit); addLighthouseTools(kit); addCredentialTools(kit); addDeploymentTools(kit) }
