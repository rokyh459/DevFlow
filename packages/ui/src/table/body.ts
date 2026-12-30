import type { DataTableProps } from './types'
import type { Selection } from './useSelection'
import type { TableData } from './useTableState'

/** What the rows are drawn from, as a table or as cards. */
export interface BodyProps<T> { props: DataTableProps<T>; table: TableData<T>; pick: Selection<T>; handlers: (row: T, id: string) => Record<string, unknown>; detailId: (id: string) => string }
