import { CHANGES_SCHEMA, runChanges } from '@devflow/core/agent/changes'
import type { ToolKit } from '@devflow/core/agent/kit'
import { expensesGetInput, readExpenses } from './agent/read'
import { ABOUT_EXPENSES, expenseDefs } from './agent/write'

export function addExpenseTools(kit: ToolKit) {
  const changes = expenseDefs(), covers = ['moneyAccount', 'moneyCategory', 'moneyEntry', 'moneyTemplate', 'moneyDebt', 'moneyGoal'].flatMap(t => [`${t}.create`, `${t}.update`,
    `${t}.delete`, `${t}.restore`])
  kit.add('expenses_get', 'Read the person’s money', 'Earned, spent, the month’s plan with its bills, entries, accounts, goals and loans.', expensesGetInput, { readOnlyHint: true },
    async i => (i.what === 'actions' ? `${ABOUT_EXPENSES}\n${kit.lines(changes)}` : readExpenses(i)))
  kit.push({
    name: 'expenses_write', title: 'Change the person’s money', covers, inputSchema: CHANGES_SCHEMA, annotations: {},
    description: 'Add what was spent or earned, pay bills, set what comes every month. First read expenses_get what:actions.',
    run: (raw, agent) => runChanges(kit, changes, raw, agent),
  })
}
