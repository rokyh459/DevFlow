import { ActionError } from '@devflow/core/actions/registry'
import { newId } from '@devflow/core/model/ids'
import { isDay, todayUtc } from '@devflow/core/secrets/dates'
import type { Entry } from '@devflow/core/secrets/entry'
import type { Env } from '@devflow/core/model/environments'
import { joinEnvs } from '@devflow/core/secrets/envs'
import { KIND, type FieldDef } from '@devflow/core/secrets/kinds'
import { envNamed } from './shared'

/* What an agent wrote, put in an entry. What it doesn't name stays as it is; an empty text clears. */
export interface Written {
  value?: string; environment?: string; fields?: Record<string, string>; ownFields?: Record<string, string>
  sites?: string[]; notes?: string
}
const is = (a: string, b: string) => a.toLowerCase() === b.trim().toLowerCase()

function checked(f: FieldDef, value: string, envs: readonly Env[]): string {
  if (!value) return ''
  if (f.type === 'environment') {
    // A name may have a comma in it.
    const whole = envs.some(e => is(e.name, value)), names = whole ? [value] : value.split(',').filter(n => n.trim())
    return joinEnvs([...new Set(names.map(n => envNamed(envs, n).id))], envs)
  }
  if (f.type === 'date' && !isDay(value)) throw new ActionError(`${f.label} is a day, such as 2027-03-31.`)
  if (f.type === 'number' && !Number.isFinite(Number(value))) throw new ActionError(`${f.label} is a number.`)
  if (!f.options) return value
  const option = f.options.find(o => is(o, value))
  if (!option) throw new ActionError(`${f.label} is one of: ${f.options.join(', ')}.`)
  return option
}

export function filled(entry: Entry, w: Written, envs: readonly Env[]): Entry {
  const def = KIND[entry.kind], e: Entry = { ...entry, fields: { ...entry.fields }, own: { ...entry.own }, envs: { ...entry.envs } }
  for (const [name, value] of Object.entries(w.fields ?? {})) {
    const field = def.fields.find(f => is(f.label, name) || is(f.id, name)), own = Object.keys(e.own).find(id => is(e.own[id].label, name))
    if (field) e.fields[field.id] = checked(field, value, envs)
    else if (own) e.own[own] = { ...e.own[own], value }
    else throw new ActionError(`A ${def.label.toLowerCase()} has no field “${name}”. It has: ${def.fields.map(f => f.label).join(', ')}. Anything else goes in ownFields.`)
  }
  for (const [label, value] of Object.entries(w.ownFields ?? {})) {
    const there = Object.keys(e.own).find(id => is(e.own[id].label, label))
    if (!value) { if (there) delete e.own[there] } else if (there) e.own[there] = { ...e.own[there], value }
    // Hidden: an agent doesn't say whether it is a secret.
    else e.own[newId()] = { label: label.trim(), type: 'hidden', value, order: Math.max(0, ...Object.values(e.own).map(o => o.order)) + 1 }
  }
  if (w.sites) {
    if (!def.sites) throw new ActionError(`A ${def.label.toLowerCase()} has no sites.`)
    e.sites = w.sites
  }
  if (w.notes !== undefined) e.notes = w.notes
  if (w.value === undefined) {
    if (w.environment) throw new ActionError('environment says where value goes: pass value too.')
    return e
  }
  if (!def.envs) throw new ActionError(`Only a key has a value. A ${def.label.toLowerCase()} has fields: ${def.fields.map(f => f.label).join(', ')}.`)
  const env = envNamed(envs, w.environment), was = e.envs[env.id]
  e.envs[env.id] = { ...(was ?? { before: '', until: null }), value: w.value }
  // Written down by hand, it would go on saying the older day.
  if (e.fields.rotated && was?.value && was.value !== w.value && w.fields?.rotated === undefined) e.fields.rotated = todayUtc()
  return e
}
