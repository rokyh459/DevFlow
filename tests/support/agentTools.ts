import { agentTools as tools, type ToolHost } from '@devflow/core/agent/tools'
import { worker } from '@devflow/backend'
import { addModuleTools } from '@devflow/modules/system/agent'

/** The agent tools with what the background gives them (background/mcpBridge.ts). */
export const agentTools = (host: Omit<ToolHost, 'sync' | 'addTools'>) => tools({ sync: () => worker.sync(), addTools: addModuleTools, ...host })
export { agentActions, runTool, toolList } from '@devflow/core/agent/tools'
