import Dexie from 'dexie'
import { erdBlocks, erdFence, fromErdDoc, putBlocks } from '@devflow/core/erd/block'
import { renderDocMarkdown } from '@devflow/core/docs/markdown'
import { deserializeRecord } from '@devflow/core/sync/files'
import { DevFlowDB } from '@devflow/core/database/db'
import { docToMarkdown, docToNote, markdownToDoc, noteToDoc } from '@devflow/kit/editor/convert'
import { describe, expect, it } from 'vitest'
import { addColumns, addTable, applyEdits, changeColumn, mergeErd, relate, removeColumn, removeTable, renameTable, setColor, unrelate } from '@devflow/core/erd/edit'
import { erdFromSchema } from '@devflow/core/erd/fromSchema'
import { ERD_STARTER, erdOutline, tableTask } from '@devflow/core/erd/outline'
import { parseErd } from '@devflow/core/erd/parse'
import { DIALECTS, erdSql } from '@devflow/core/erd/sql'
import type { SchemaTable } from '@devflow/core/databases/client'

const CHAT = `users [icon: user, color: blue] {
    id string pk
    displayName string
    teams string
}

teams [icon: users, color: blue] {
    id string pk
    name string
}

"CI/CD" [icon: gear]{
    id string pk // the key
    userId string
}
folders { }

// Booking.x < Other.y
users.teams <> teams.id
"CI/CD".userId > users.id [color: green]
`
const names = (text: string) => parseErd(text).tables.map(t => t.name)

describe('reading', () => {
  it('takes Eraser’s own diagrams', () => {
    const erd = parseErd(CHAT)
    expect(erd.problems).toEqual([])
    expect(erd.tables.map(t => [t.name, t.color, t.columns.length])).toEqual([['users', 'blue', 3], ['teams', 'blue', 2], ['CI/CD', null, 2], ['folders', null, 0]])
    expect(erd.relations.map(r => [r.left.table, r.left.column, r.kind, r.right.table, r.right.column])).toEqual([['users', 'teams', '<>', 'teams', 'id'], ['CI/CD', 'userId', '>', 'users', 'id']])
  })
  it('knows types with brackets and quotes, flags, and settings', () => {
    const erd = parseErd('typeface clean\nnotation crows-feet\norders {\n  id serial pk\n  total numeric(10, 2) null\n  tags text[]\n  state enum(new, paid) unique\n  at "timestamp with time zone" not null default now()\n  user_id fk\n}')
    expect(erd.problems).toEqual([])
    expect(erd.tables[0].columns.map(c => [c.name, c.type, c.pk, c.fk, c.unique, c.nullable])).toEqual([
      ['id', 'serial', true, false, false, false], ['total', 'numeric(10, 2)', false, false, false, true], ['tags', 'text[]', false, false, false, false],
      ['state', 'enum(new, paid)', false, false, true, false], ['at', 'timestamp with time zone', false, false, false, false], ['user_id', '', false, true, false, false]])
  })
  it('draws the rest when a line is wrong, and says which one', () => {
    const erd = parseErd('users {\n  id uuid pk\n  id text\n}\n???\nposts\nusers >\nusers { }\nusers.id < posts.user_id\nopen {\n  a int')
    expect(erd.problems.map(p => [p.line, p.level])).toEqual([[3, 'error'], [5, 'error'], [6, 'error'], [7, 'error'], [8, 'error'], [9, 'hint'], [10, 'error']])
    expect(erd.tables.map(t => [t.name, !!t.implied])).toEqual([['users', false], ['open', false], ['posts', true]])
  })
  it('ends on any text', () => {
    for (const bad of ['{', '}', '[', '"', 'a {{{', 'a.b.c >', '> >', 'a [', 'a { b [c] }', 'a { } }', '-', 'a - ', '"" { }', 'a {\n(((\n}', 'a < > b']) expect(() => parseErd(bad)).not.toThrow()
    for (let n = 0; n < CHAT.length; n += 3) { parseErd(CHAT.slice(0, n)); parseErd(CHAT.slice(n)) }
  })
  it('tells auth.users the table from users.id the column', () => {
    const erd = parseErd('auth.users { id uuid pk }\nposts { user_id uuid }\nposts.user_id > auth.users.id\nposts > auth.users')
    expect(erd.problems).toEqual([])
    expect(erd.relations.map(r => [r.right.table, r.right.column])).toEqual([['auth.users', 'id'], ['auth.users', null]])
  })
})

describe('changing', () => {
  it('leaves everything else as it was written', () => {
    const erd = parseErd(CHAT)
    expect(applyEdits(CHAT, renameTable(erd, 'users', 'people'))).toBe(CHAT.replace('users [icon: user,', 'people [icon: user,').replace('users.teams', 'people.teams').replace('> users.id', '> people.id'))
    expect(applyEdits(CHAT, changeColumn(CHAT, erd, 'CI/CD', 'userId', { name: 'owner id', nullable: true }))).toBe(CHAT.replace('    userId string', '    "owner id" string null').replace('.userId', '."owner id"'))
    expect(applyEdits(CHAT, removeColumn(CHAT, erd, 'users', 'teams'))).toBe(CHAT.replace('    teams string\n', '').replace('users.teams <> teams.id\n', ''))
    expect(applyEdits(CHAT, setColor(CHAT, erd.tables[0], null))).toBe(CHAT.replace('[icon: user, color: blue]', '[icon: user]'))
    expect(applyEdits(CHAT, setColor(CHAT, erd.tables[2], 'red'))).toContain('"CI/CD" [icon: gear, color: red]{')
    expect(applyEdits(CHAT, unrelate(CHAT, erd.relations[0]))).toBe(CHAT.replace('users.teams <> teams.id\n', ''))
    const gone = applyEdits(CHAT, removeTable(CHAT, erd, 'users'))
    expect(names(gone)).toEqual(['teams', 'CI/CD', 'folders'])
    expect(gone).toContain('// Booking.x < Other.y')
  })
  it('adds columns to a table written any way', () => {
    for (const text of ['a {\n    id int pk // key\n}', 'a { id int pk }', 'a { }', 'a {\n}', 'a [color: red]', 'x.y > a.id']) {
      const erd = parseErd(text), next = parseErd(applyEdits(text, addColumns(text, erd.byName.get('a')!, [{ name: 'n', type: 'int' }, { name: 'm m' }])))
      expect(next.problems.filter(p => p.level === 'error'), text).toEqual([])
      expect(next.byName.get('a')!.columns.map(c => c.name).slice(-2), text).toEqual(['n', 'm m'])
    }
    expect(applyEdits('a {\n    id int pk // key\n}', addColumns('a {\n    id int pk // key\n}', parseErd('a {\n    id int pk // key\n}').tables[0], [{ name: 'n' }]))).toBe('a {\n    id int pk // key\n    n\n}')
  })
  it('adds tables and relations, and turns a relation that is there', () => {
    let text = ''
    for (const n of ['a', 'b']) text = applyEdits(text, addTable(text, parseErd(text), n, [{ name: 'id', type: 'uuid', pk: true }]))
    const a = { table: 'a', column: 'id' }, b = { table: 'b', column: 'id' }
    text = applyEdits(text, relate(text, parseErd(text), a, '>', b))
    expect(text).toBe('a {\n  id uuid pk\n}\n\nb {\n  id uuid pk\n}\n\na.id > b.id\n')
    expect(applyEdits(text, relate(text, parseErd(text), b, '-', a))).toContain('a.id - b.id')
    expect(applyEdits(text, relate(text, parseErd(text), b, '>', a))).toContain('a.id < b.id')
    expect(relate(text, parseErd(text), b, '<', a)).toEqual([])
  })
  it('puts a piece in: tables replaced or added, relations once', () => {
    const next = mergeErd(CHAT, 'teams {\n  id uuid pk\n}\nplans {\n  id int pk $1\n}\nteams > plans\nusers.teams <> teams.id')
    const erd = parseErd(next)
    expect(erd.problems).toEqual([])
    expect(erd.byName.get('teams')).toMatchObject({ color: 'blue', columns: [{ name: 'id', type: 'uuid' }] })
    expect(erd.byName.get('plans')!.columns[0].extra).toEqual(['$1'])
    expect(erd.relations).toHaveLength(3)
    expect(next).toContain('// the key')
  })
})

const column = (name: string, type: string, over = {}) => ({ name, type, nullable: false, primary: false, ...over })
const key = (columns: string[], table: string, targets: string[]) => ({ name: 'k', columns, schema: 'public', table, targets, onUpdate: '', onDelete: '' })
const SCHEMA: SchemaTable[] = [
  { schema: 'public', name: 'users', comment: '', uniques: [['email']], foreignKeys: [], columns: [column('id', 'uuid', { primary: true }), column('email', 'character varying(255)'), column('seen', 'timestamp with time zone', { nullable: true }), column('kind', "enum('a','b')"), column('odd', 'my own type')] },
  { schema: 'shop', name: 'order items', comment: '', uniques: [], foreignKeys: [key(['user_id'], 'users', ['id'])], columns: [column('user_id', 'uuid', { primary: true }), column('n', 'integer', { primary: true })] },
  { schema: 'public', name: 'notes', comment: '', uniques: [], foreignKeys: [{ ...key(['a', 'b'], 'order items', ['user_id', 'n']), schema: 'shop' }], columns: [column('a', 'uuid'), column('b', 'integer')] },
]
describe('a database', () => {
  it('comes in as text that says the same', () => {
    const text = erdFromSchema(SCHEMA), erd = parseErd(text)
    expect(erd.problems).toEqual([])
    expect(erd.tables.map(t => t.name)).toEqual(['users', 'shop.order items', 'notes'])
    expect(erd.tables[0].columns.map(c => [c.type, c.pk, c.unique, c.nullable])).toEqual([['uuid', true, false, false], ['varchar(255)', false, true, false], ['timestamptz', false, false, true], ["enum('a','b')", false, false, false], ['my own type', false, false, false]])
    expect(erd.relations.map(r => `${r.left.table}.${r.left.column}${r.kind}${r.right.table}.${r.right.column}`)).toEqual(['shop.order items.user_id>users.id', 'notes.a>shop.order items.user_id', 'notes.b>shop.order items.n'])
    expect(parseErd(erdFromSchema(SCHEMA, new Set(['notes']))).relations).toEqual([])
    // The key of two columns stays one key.
    expect(erdSql(erd, 'postgres').sql).toContain('FOREIGN KEY ("a", "b") REFERENCES "shop"."order items" ("user_id", "n")')
  })
})

describe('SQL', () => {
  it('is what the starter says, without anything guessed', () => {
    const { sql, notes } = erdSql(parseErd(ERD_STARTER), 'postgres')
    expect(notes).toEqual([])
    expect(sql).toBe('CREATE TABLE "users" (\n  "id" uuid NOT NULL,\n  "email" text NOT NULL UNIQUE,\n  "name" text,\n  "created_at" timestamp NOT NULL,\n  PRIMARY KEY ("id")\n);\n\nCREATE TABLE "projects" (\n  "id" uuid NOT NULL,\n  "owner_id" uuid NOT NULL,\n  "title" text NOT NULL,\n  PRIMARY KEY ("id"),\n  FOREIGN KEY ("owner_id") REFERENCES "users" ("id")\n);\n')
  })
  it('makes what a circle waits for at the end, and tables for many to many', () => {
    const erd = parseErd('a { id int pk\n b_id int null }\nb { id int pk\n a_id int }\na.b_id > b.id\nb.a_id > a.id\na <> b\na <> a')
    for (const d of ['postgres', 'mysql'] as const) expect(erdSql(erd, d).sql.match(/^ALTER TABLE/gm)).toHaveLength(1)
    expect(erdSql(erd, 'sqlite').sql).not.toContain('ALTER')
    expect(erdSql(erd, 'sqlite').sql).toContain('CREATE TABLE "a_b" (\n  "a_id" integer NOT NULL,\n  "b_id" integer NOT NULL,\n  PRIMARY KEY ("a_id", "b_id")')
    expect(erdSql(erd, 'sqlite').sql).toContain('"other_a_id"')
  })
  it('says what it had to decide', () => {
    for (const d of DIALECTS) {
      const { sql, notes } = erdSql(parseErd('User {\n  id Int\n}\nForm {\n  ownerId\n  x "; DROP"\n}\nUser.id < Form.ownerId\nForm > Plan'), d)
      expect(sql).not.toContain('; DROP')
      expect(notes.join('\n')).toMatch(/User.*made its key[\s\S]*Plan.*id is added/)
    }
  })
})

it('an outline is a fraction of the text, and a task says what its table has', () => {
  const erd = parseErd(ERD_STARTER)
  expect(erdOutline(ERD_STARTER, 'names')).toBe('users(4), projects(3)\nprojects > users')
  expect(erdOutline(ERD_STARTER, 'keys', ['projects'])).toBe('projects [color: violet] {\n  id uuid pk\n  owner_id uuid fk\n}\nprojects.owner_id > users.id')
  expect(tableTask(erd, erd.tables[1], { id: 'X', title: 'Shop' })).toEqual({ title: 'Create the projects table', description: expect.stringContaining('From the diagram [Shop](#/open/doc/X).\n\n**Columns**\n\n- `id`: `uuid`, key') })
})

describe('in a doc', () => {
  const TEXT = 'users { id uuid pk }\n"a b" { id int }\n"a b" > users'
  it('is a block that keeps its text, places and title, in lists and quotes too', () => {
    const places = { users: [10, -20], 'a b': [300, 0] } as Record<string, [number, number]>, made = erdFence({ text: TEXT, places, title: 'Say "hi"' })
    const doc = `# T\n\n${made}\n\n- item\n\n${erdFence({ text: 'x { a int }', places: {} }, '  ')}\n\n\`\`\`\`md\n\`\`\`erd\nno { a int }\n\`\`\`\n\`\`\`\`\n`
    const found = erdBlocks(doc)
    expect(found.map(b => [b.text, b.places, b.title])).toEqual([[TEXT, places, 'Say ”hi”'], ['x { a int }', {}, undefined]])
    expect(doc.slice(found[0].from, found[0].to)).toBe(made)
    expect(putBlocks(doc, b => erdFence(b, b.indent))).toBe(doc)
  })
  it('goes through the editor unchanged', () => {
    const body = `Words.\n\n${erdFence({ text: TEXT, places: { users: [1, 2] }, title: 'Model' })}\n\nMore.\n`
    expect(docToMarkdown(markdownToDoc(body) as never)).toBe(body)
  })
  it('stays text in a note, which has no such block', () => {
    const note = '```erd\nusers { id uuid pk }\n```'
    expect(noteToDoc(note).content![0].type).toBe('codeBlock')
    expect(docToNote(noteToDoc(note) as never)).toBe(note)
  })
  it('is drawn in the reader, without letting names in as HTML', () => {
    const { html } = renderDocMarkdown(`${erdFence({ text: `${TEXT}\n"<img src=x onerror=1>" { id int }`, places: {} })}\n`)
    expect(html).toContain('class="erd-svg"')
    expect(html).toContain('>users</text>')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('NaN')
  })
  it('takes the place of the doc type it was for a day', () => {
    const old = { id: 'D', title: 'Data', format: 'erd', template: 'plan', body: TEXT, places: { users: [5, 6] } }, now = fromErdDoc(old)
    expect(now).toMatchObject({ id: 'D', title: 'Data', format: 'md', template: 'blank' })
    expect('places' in now).toBe(false)
    expect(erdBlocks(now.body)[0]).toMatchObject({ text: TEXT, places: { users: [5, 6] } })
    // A backup written then, read now.
    const read = deserializeRecord(`---\nid: D\nformat: erd\nplaces:\n  users: [5, 6]\n---\n\n${TEXT}\n`, 'md')
    expect(read.format).toBe('md')
    expect(erdBlocks(String(read.body))[0].places).toEqual({ users: [5, 6] })
  })
  it('is changed over in a database that has some', async () => {
    const name = `erd-old-${Date.now()}`, old = new Dexie(name)
    old.version(7).stores({ docs: 'id, projectId, folderId' })
    await old.table('docs').bulkAdd([{ id: 'D', title: 'Data', format: 'erd', body: TEXT, places: { users: [5, 6] } }, { id: 'M', format: 'md', body: 'as it was' }])
    old.close()
    const now = new DevFlowDB(name)
    expect(await now.docs.get('D')).toMatchObject({ format: 'md', body: `${erdFence({ text: TEXT, places: { users: [5, 6] } })}\n` })
    expect((await now.docs.get('M'))!.body).toBe('as it was')
    now.close()
  })
})
