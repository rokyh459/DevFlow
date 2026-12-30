import JSZip from 'jszip'
import { expect, test, vi } from 'vitest'
import { pack } from '@devflow/kit/downloads/downloadWork'
import { execute } from '@devflow/core/actions/registry'
import { Bundle, safeName } from '@devflow/core/export/bundle'
import { folderFiles, LOOSE, projectFiles, recordFiles, snippetName } from '@devflow/core/export/records'
import { canSave, savedName } from '@devflow/core/google/save'
import { db } from '@devflow/core/database/db'
import '../../../tests/support/helpers'

const run = async (name: string, input: unknown) => (await execute(name, input, { via: 'ui', actor: 'octo', session: null } as never)).result as any
const paths = (files: { path: string }[]) => files.map(f => f.path).sort()
const text = async (files: { path: string; read: () => unknown }[], path: string) => String(await files.find(f => f.path === path)!.read())

test('names every system takes', () => {
  expect(safeName('Plan: a/b?  "now"')).toBe('Plan- a-b- -now-')
  expect(safeName('../../etc/passwd')).not.toMatch(/\//)
  expect(safeName('   ')).toBe('Untitled')
  expect(safeName('con.txt')).toBe('_con.txt')
  expect(safeName('Ends with dots...')).toBe('Ends with dots')
  expect(safeName(`${'x'.repeat(300)}.pdf`)).toBe(`${'x'.repeat(100)}.pdf`)
  expect(safeName('Émile 計画 🚀')).toBe('Émile 計画 🚀')
  expect(['.', '..'].map(n => safeName(n))).toEqual(['Untitled', 'Untitled'])
})

test('two of one name both stay, whatever their case', () => {
  const b = new Bundle()
  expect(['Plan.md', 'plan.md', 'Plan.md'].map(n => b.add('a/', n, () => ''))).toEqual(['a/Plan.md', 'a/plan (2).md', 'a/Plan (3).md'])
  expect([b.folder('', 'Notes'), b.folder('', 'notes')]).toEqual(['Notes/', 'notes (2)/'])
})

test('a snippet gets the ending of its language, once', () => {
  expect(snippetName({ title: 'Deploy', language: 'bash' })).toBe('Deploy.sh')
  expect(snippetName({ title: 'deploy.sh', language: 'bash' })).toBe('deploy.sh')
  expect(snippetName({ title: 'x', language: 'cobol' })).toBe('x.txt')
})

test('Google’s own kinds become Office files; maps can’t be saved', () => {
  const g = (k: string) => `application/vnd.google-apps.${k}`
  expect(savedName({ id: '1', name: 'Budget', mimeType: g('spreadsheet') })).toBe('Budget.xlsx')
  expect(savedName({ id: '1', name: 'a.pdf', mimeType: 'application/pdf' })).toBe('a.pdf')
  expect([canSave({ mimeType: g('map') }), canSave({ mimeType: g('document') }), canSave({ mimeType: 'image/png' })]).toEqual([false, true, true])
})

test('a note brings the files it shows, and points to them', async () => {
  const file = await run('doc.attach', { projectId: null, name: 'my (first) shot.png', mime: 'image/png', data: btoa('pixels'), embed: true })
  const plain = await run('note.create', { projectId: null, title: '', body: '# Only text\n\nmore', kind: 'note' })
  const shows = await run('note.create', { projectId: null, title: 'Shot', body: `![a](file:${file.id}) and ![gone](file:nothere)`, kind: 'note' })
  expect(paths(await recordFiles({ type: 'note', items: [plain] }))).toEqual(['Only text.md'])
  const files = await recordFiles({ type: 'note', items: [shows] })
  expect(paths(files)).toEqual(['Shot.md', 'files/my (first) shot.png'])
  expect(await text(files, 'Shot.md')).toBe('# Shot\n\n![a](files/my%20%28first%29%20shot.png) and ![gone](file:nothere)\n')
  expect(new TextDecoder().decode(await files.find(f => f.path.startsWith('files/'))!.read() as Uint8Array)).toBe('pixels')
})

async function plan() {
  const p = await run('project.create', { name: 'Relay', goal: 'It works.' })
  const top = await run('folder.create', { projectId: p.id, name: 'Design' }), sub = await run('folder.create', { projectId: p.id, parentId: top.id, name: 'Old' })
  const t = await run('task.create', { projectId: p.id, title: '=Ship, it', description: 'Do it', acceptance: [{ text: 'Shipped' }] })
  await run('note.create', { projectId: p.id, taskId: t.id, body: 'Half way', kind: 'progress' })
  await run('note.create', { projectId: p.id, folderId: sub.id, title: 'Deep', body: 'x', kind: 'note' })
  await run('doc.create', { projectId: p.id, folderId: top.id, title: 'Spec', format: 'md', template: 'blank', body: 'The spec' })
  const gone = await run('note.create', { projectId: p.id, title: 'Gone', body: 'x', kind: 'note' })
  await run('note.delete', { id: gone.id })
  await run('note.create', { projectId: null, title: 'Loose', body: 'x', kind: 'note' })
  return { p, top }
}

test('a project: overview, tasks with a table, notes and docs in their folders, nothing from Trash', async () => {
  const { p } = await plan()
  const files = await projectFiles([p.id], ['tasks', 'notes', 'docs', 'snippets'])
  expect(paths(files)).toEqual(['Docs/Design/Spec.md', 'Notes/Design/Old/Deep.md', 'Overview.md', 'Tasks.csv', `Tasks/${p.key}-1 =Ship, it.md`])
  const task = await text(files, `Tasks/${p.key}-1 =Ship, it.md`)
  expect(task).toContain('- [ ] Shipped'); expect(task).toContain('Half way')
  expect(await text(files, 'Tasks.csv')).toContain(`${p.key}-1,"'=Ship, it"`)
})

test('several projects each get a folder, and what has none its own', async () => {
  const { p } = await plan()
  expect(paths(await projectFiles([p.id, LOOSE], ['notes']))).toEqual(['No project/Notes/Loose.md', 'Relay/Notes/Design/Old/Deep.md', 'Relay/Notes/Half way.md', 'Relay/Overview.md'])
})

test('a folder has the folders inside it', async () => {
  const { top } = await plan()
  expect(paths(await folderFiles((await db.folders.get(top.id))!))).toEqual(['Old/Deep.md', 'Spec.md'])
})

test('one file that can’t be read doesn’t stop the others, and is named', async () => {
  const seen = vi.fn()
  const r = await pack([{ path: 'a.txt', read: () => 'A' }, { path: 'b.txt', read: async () => { throw new Error('No access') } }], { onRead: seen })
  expect([r.saved, r.failed, seen.mock.calls.length]).toEqual([1, [{ path: 'b.txt', reason: 'No access' }], 2])
  const zip = await JSZip.loadAsync(await r.blob!.arrayBuffer())
  expect(Object.keys(zip.files)).toEqual(['a.txt', 'Not downloaded.txt'])
  expect(await zip.file('Not downloaded.txt')!.async('string')).toContain('b.txt: No access')
})

test('nothing readable gives no .zip, and stopping stops', async () => {
  expect((await pack([{ path: 'a', read: () => { throw new Error('no') } }])).blob).toBeNull()
  const abort = new AbortController(), read = vi.fn(async () => { abort.abort(); return 'x' })
  await expect(pack(Array.from({ length: 20 }, (_, i) => ({ path: `${i}`, read })), { signal: abort.signal })).rejects.toThrow()
  expect(read.mock.calls.length).toBeLessThan(6)
})
