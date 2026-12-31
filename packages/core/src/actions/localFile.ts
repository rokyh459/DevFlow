import { z } from 'zod'
import { ActionError } from './registry'

/*
 * A file an agent uploads can come as base64 (data) or as a path on the agent's computer (localPath).
 * The DevFlow MCP server reads a localPath and fills in data, name and mime before the call reaches
 * DevFlow; localPath stays in the input so the person sees where the file came from.
 */

export const fileFields = {
  name: z.string().trim().min(1).optional().describe('The file’s name; with localPath, its own name if left out'),
  data: z.string().optional().describe('File contents, base64. Leave out with localPath'),
  localPath: z.string().min(1).optional().describe('A file on this computer, instead of data: the DevFlow MCP server reads it and fills in data, name and mime'),
}

export const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? ''

/** The name and base64 contents, or why they are missing. */
export function fileOf(i: { name?: string; data?: string; localPath?: string }) {
  if (i.data === undefined) {
    throw new ActionError(i.localPath
      ? `${i.localPath} wasn’t read. Only the DevFlow MCP server reads localPath: update it (npx devflow-chrome-mcp@latest install), or pass data.`
      : 'Pass localPath (a file on this computer) or data (base64).')
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(i.data)) throw new ActionError('data has to be base64.')
  const name = i.name ?? (i.localPath ? baseName(i.localPath) : '')
  if (!name) throw new ActionError('Pass name.')
  return { name, data: i.data }
}

export const base64Size = (data: string) => Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
export const sizeText = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
