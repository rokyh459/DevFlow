/** What there is to begin with. Ids say what they are of, so two computers that start apart have the same ones once they sync. */
const id = (n: number) => `0000000000MNEY${String(n).padStart(12, '0')}`

export const CASH_ID = id(1)
export const VAULT_ID = id(2)
export const FIRST_CATEGORIES = ([
  ['expense', 'Food', '🍽️', '#d97706'], ['expense', 'Groceries', '🛒', '#65a30d'], ['expense', 'Transport', '🚌', '#0284c7'], ['expense', 'Home', '🏠', '#7c3aed'],
  ['expense', 'Bills', '🧾', '#dc2626'], ['expense', 'Health', '💊', '#0d9488'], ['expense', 'Shopping', '🛍️', '#db2777'], ['expense', 'Fun', '🎬', '#9333ea'],
  ['expense', 'Learning', '📚', '#2563eb'], ['expense', 'Gifts', '🎁', '#e11d48'], ['expense', 'Other', '📦', '#64748b'],
  ['income', 'Salary', '💼', '#16a34a'], ['income', 'Freelance', '💻', '#0891b2'], ['income', 'Gifts received', '🎁', '#ca8a04'], ['income', 'Other income', '💰', '#64748b'],
] as const).map(([kind, name, icon, color], i) => ({ id: id(100 + i), kind, name, icon, color, order: i + 1 }))
