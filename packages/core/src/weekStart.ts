/** Browsers say a locale's first day of the week in one of two ways, and TypeScript knows neither. */
type WithWeek = Intl.Locale & { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } }

/** 0 = Sunday … 6, from the person's locale. */
export const weekStart = () => {
  try {
    const locale = new Intl.Locale(navigator.language) as WithWeek
    return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 7) % 7
  } catch { return 0 }
}
