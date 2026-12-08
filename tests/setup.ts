import 'fake-indexeddb/auto'
import { beforeEach } from 'vitest'
import { DevFlowDB, useDatabase } from '../src/database/db'
import { resetBootstrap } from '../src/core/bootstrap'

let n = 0
beforeEach(async () => {
  useDatabase(new DevFlowDB(`test-${process.pid}-${n++}`))
  resetBootstrap()
})
