/* ── Gmail ── */

/** Who a list of addresses names that can't be one: "Ana <ana@example.com>, bo@example.com" is fine. */
export const badAddress = (list: string) => list.replace(/"[^"]*"/g, '').split(',').map(s => s.trim()).filter(Boolean).find(s => !/^[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$|^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s))

/** Where the address being typed starts: after the last comma that isn't inside quotes. */
export const lastPerson = (list: string) => { let quoted = false, at = 0; [...list].forEach((c, i) => { if (c === '"') quoted = !quoted; else if (!quoted && /[,;\n]/.test(c)) at = i + 1 }); return at }
/** "Ana Reyes <ana@example.com>", with quotes where the name would be read as two people. */
export const address = (p: { name: string; email: string }) => (p.name ? `${/[",;<>@()]/.test(p.name) ? `"${p.name.replace(/["\\]/g, '')}"` : p.name} <${p.email}>` : p.email)
