/** A setting as the search finds it. `id` is its row's, `tab` the one of its page it is on, `more` that it is folded away there. */
export interface SettingFind { id: string; section: string; label: string; /** What else it is looked for by, its old name too. */ find?: string; tab?: string; more?: true }
