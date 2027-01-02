import { describe, expect, it } from 'vitest'
import { guessColumns, guessOrder, readBankAmount, readDate, readSheet, rowsOf } from '@devflow/core/money/import'
import { moneyCategorySchema, moneyEntrySchema } from '@devflow/core/model/schemas/money'

const NOW = '2026-12-30T00:00:00.000Z', base = { createdAt: NOW, updatedAt: NOW }, account = { id: 'a', currency: 'USD' }
const entry = (date: string, amount: number, title = '', categoryId: string | null = null) =>
  moneyEntrySchema.parse({ ...base, id: `${date}${amount}${title}`, date, title, money: { kind: 'expense', accountId: 'a', currency: 'USD', amount, parts: [{ categoryId, amount }] } })
const food = moneyCategorySchema.parse({ ...base, id: 'food', name: 'Food', kind: 'expense' })
const read = (text: string, over: object = {}, entries: ReturnType<typeof entry>[] = []) => {
  const sheet = readSheet(text), columns = guessColumns(sheet.names), order = guessOrder(sheet.rows.map(r => r[columns.date])) ?? 'dmy'
  return rowsOf(sheet, { columns, order, account, flip: false, ...over }, entries, [food])
}

it.each([
  ['12.50', 1250], ['-12.50', -1250], ['−12.50', -1250], ['$1,250.00', 125000], ['-$5', -500], ['(12.50)', -1250], ['12.50-', -1250], ['12.50 DR', -1250], ['12.50 CR', 1250],
  ['1.250,50 €', 125050], ['USD 3', 300], ['Tk. 40', 4000], ['', null], ['n/a', null], ['12.345', null],
])('reads %s as a bank writes it', (text, n) => expect(readBankAmount(text, 'USD')).toBe(n))

it.each([
  ['2026-12-05', 'dmy', '2026-12-05'], ['2026-12-05T10:00:00Z', 'dmy', '2026-12-05'], ['5/12/2026', 'dmy', '2026-12-05'], ['12/5/2026', 'mdy', '2026-12-05'], ['05.12.26', 'dmy', '2026-12-05'],
  ['5 Dec 2026', 'dmy', '2026-12-05'], ['Dec 5, 2026', 'mdy', '2026-12-05'], ['31/02/2026', 'dmy', null], ['13/13/2026', 'dmy', null], ['', 'dmy', null], ['yesterday', 'dmy', null],
] as const)('reads the date %s (%s)', (text, order, date) => expect(readDate(text, order)).toBe(date))

it('tells which comes first from a number above 12, and says when it can’t', () => {
  expect([guessOrder(['1/2/2026', '13/2/2026']), guessOrder(['1/2/2026', '2/13/2026']), guessOrder(['1/2/2026']), guessOrder(['2026-01-02'])]).toEqual(['dmy', 'mdy', null, 'dmy'])
})

describe('a file', () => {
  it('with one amount, commas in quotes and a category that is known', () => {
    const { rows, bad } = read('Date,Description,Amount,Category\n2026-12-05,"Shop, corner",-12.50,food\n2026-12-06,Salary,5000,\nTotal,,,\n')
    expect(rows).toEqual([
      { line: 2, date: '2026-12-05', title: 'Shop, corner', amount: -1250, categoryId: 'food', there: false }, { line: 3, date: '2026-12-06', title: 'Salary', amount: 500000,
        categoryId: null, there: false }])
    expect(bad).toEqual([4])
  })
  it('with semicolons, and what went out and came in apart', () => {
    expect(read('Date;Details;Debit;Credit;Balance\n05.12.2026;Rent;900,00;;100\n20.12.2026;Pay;;1.500,00;1600').rows.map(r => [r.date, r.amount])).toEqual([['2026-12-05', -90000],
      ['2026-12-20', 150000]])
  })
  it('from a card, where spending has no minus', () => {
    expect(read('Date,Name,Amount\n2026-12-05,Shop,12', { flip: true }).rows[0].amount).toBe(-1200)
  })
  it('says what is there already, once for each', () => {
    const { rows } = read('Date,Name,Amount\n2026-12-05,Coffee,-3\n2026-12-05,Coffee,-3\n2026-12-05,Coffee,-4', {}, [entry('2026-12-05', 300)])
    expect(rows.map(r => r.there)).toEqual([true, false, false])
  })
  it('gets the category the same name had the last time', () => {
    expect(read('Date,Name,Amount\n2026-12-05,CORNER shop,-3', {}, [entry('2026-11-01', 999, 'Corner Shop', 'food')]).rows[0].categoryId).toBe('food')
  })
  it('without rows says so', () => expect(() => readSheet('Date,Amount\n')).toThrow(/no rows/))
})
