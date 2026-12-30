import type { BackupConfig } from '@devflow/core/database/db'

/**
 * Is another GitHub account signed in than the one this backup belongs to? In a backup from before the account was
 * kept, that shows once its repo can't be seen (`paused`).
 */
export const accountChanged = (config: Pick<BackupConfig, 'owner' | 'account' | 'paused'>, login: string) =>
  config.account ? config.account.toLowerCase() !== login.toLowerCase() : config.paused === 'account' && config.owner.toLowerCase() !== login.toLowerCase()
