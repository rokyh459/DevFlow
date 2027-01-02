import { db } from '@devflow/core/database/db'
import type { UiPart } from '@devflow/kit/registry/parts'

const ofProject = (id: string) => db.moneyEntries.where('projectId').equals(id).filter(e => !e.deletedAt).count()
const form = () => import('./EntryForm')

export const expensesUi: UiPart = {
  pages: { expenses: () => import('./Pages').then(m => m.ExpensesPages) },
  settings: { expenses: () => import('./Settings').then(m => m.ExpensesPanel) },
  settingsFind: [{ module: 'expenses', items: [
    { section: 'expenses', id: 'money-currency', label: 'Main currency', find: 'money totals' },
    { section: 'expenses', id: 'money-rates', label: 'Exchange rates', find: 'currency convert' },
    { section: 'expenses', id: 'money-accounts', label: 'Separate accounts', find: 'cash bank card wallet balance' },
    { section: 'expenses', id: 'money-categories', label: 'Categories', find: 'expenses income' },
  ] }],
  commands: {
    'new.expense': () => form().then(m => m.openEntry({ kind: 'expense' })),
    'new.income': () => form().then(m => m.openEntry({ kind: 'income' })),
  },
  windows: {
    'money-entry': () => import('./EntryForm'),
    'money-import': () => import('./ImportForm'),
    'money-line': () => import('./LineForm'),
    'money-have': () => import('./HaveForm'),
    'money-loan': () => import('./LoanForms'),
    'money-payment': () => import('./LoanForms'),
    'money-goal': () => import('./GoalForms'),
    'money-saved': () => import('./GoalForms'),
  },
  projectTabs: [{ module: 'expenses.projects', path: 'expenses', load: () => import('./ProjectCosts').then(m => m.ProjectCosts), count: ofProject }],
  home: [{ module: 'expenses', load: () => import('./HomeCard').then(m => m.MoneyCard) }],
  search: [{ module: 'expenses', load: () => import('./search').then(m => m.moneyEntries) }],
}
