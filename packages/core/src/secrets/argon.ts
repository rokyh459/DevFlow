import { argon2id } from 'hash-wasm'
import type { KdfParams } from './kdf'

export interface Asked extends KdfParams { password: Uint8Array; salt: Uint8Array }
export const argon = async ({ password, salt, memory, passes }: Asked) =>
  new Uint8Array(await argon2id({ password, salt, memorySize: memory, iterations: passes, parallelism: 1, hashLength: 32, outputType: 'binary' }))
