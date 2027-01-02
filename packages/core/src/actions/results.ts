import type { Doc, EntityType, MoneyDebt, MoneyGoal, MoneyPlan, MoneyTemplate, Routine, Task, TypeMap } from '../model/schemas'

/** What the actions answer that aren’t one record made or changed, for those whose answer is read. */
export interface ActionResults {
  'account.board.add': { item: string }
  'data.import': { added: number }
  'day.plan': { id: string }
  'doc.attach': Doc
  'doc.link': Doc
  'docs.create': { documentId: string; url: string }
  'docs.fromDevflow': { documentId: string }
  'expenses.goal.save': MoneyGoal
  'expenses.loan.start': MoneyDebt
  'expenses.loan.update': MoneyDebt
  'expenses.monthly.line': MoneyPlan
  'gmail.draft': { draftId: string }
  'gmail.draft.update': { draftId: string }
  'passwords.save': { id: string }
  'pr.open': { number: number; url: string }
  'roadmap.apply': { refs: Record<string, string> }
  'routine.make': Routine
  'routine.onDay': { id: string }
  'sheets.create': { spreadsheetId: string; url: string }
  'sheets.export': { spreadsheetId: string; url: string }
  'source.apply': { docs: Doc[] }
  'source.move': { docs: Doc[] }
  'source.add': { docs: Doc[]; folders: { folder: string; docs: Doc[] }[] }
  'task.link': Task
  'task.start': { task: Task }
  'task.capture': Task
}

/** What an action answers, by its name: `task.create` gives the task. `unknown` for one that isn’t listed above. */
export type ResultOf<N extends string> =
  string extends N ? unknown
    : N extends keyof ActionResults ? ActionResults[N]
      : N extends `${infer T extends EntityType}.${'create' | 'update'}` ? TypeMap[T]
        : N extends `${EntityType}.${'delete' | 'restore'}` ? { id: string }
          : unknown
