/** `{{name}}` in an address, a header or a body stands for a variable of the environment. */
export interface Variable { name: string; value: string; secret?: boolean }
export const VARIABLE = /\{\{\s*([\w.-]+)\s*\}\}/g

/** `text` with its variables filled in. A value can use other variables; `missing` gets the names nobody gave a value. */
export function fill(text: string, vars: Variable[], missing: Set<string>, depth = 0): string {
  return text.replace(VARIABLE, (all, name: string) => {
    const found = vars.find(v => v.name === name)
    if (!found || depth > 5) { missing.add(name); return all }
    return fill(found.value, vars, missing, depth + 1)
  })
}

export const NAME = /^[\w.-]+$/
