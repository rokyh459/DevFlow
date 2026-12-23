import React, { useEffect, useRef, useState } from 'react'
import { onPhone } from '../../app/surface'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Check, ExternalLink, Github, ImageUp, Mail, Palette, Smile, Trash2, Type, X } from 'lucide-react'
import { db } from '../../database/db'
import { deleteWorkspace, LOGO_MAX_BYTES, updateWorkspace, WORKSPACE_COLORS, workspaceColor, type Workspace } from '../../core/workspace/registry'
import { currentWorkspace } from '../../core/workspace/scope'
import { renameBackupRepo, WORKSPACE_BRANCH } from '../../core/sync/backup'
import { followWorkspaceName } from '../../core/google/rename'
import { authSharedWith } from '../../core/session'
import { useAuth } from '../../app/format'
import { useGoogle } from '../../app/google'
import { useUi } from '../../app/state'
import { confirmAction } from '../../app/FormDialog'
import { openWorkspace, useCurrentWorkspace, useWorkspaces } from '../../app/workspace'
import { WorkspaceMark } from '../../app/WorkspaceMark'
import { Button, Input } from '../../ui'
import { SetGroup, SetNote, SetRow, SetSection } from './parts'

const toast = (text: string, tone?: 'error') => useUi.getState().toast({ text, ...(tone ? { tone } : {}) })

/** A picture made small and square, so it fits in devflow.json and costs nothing to show. */
async function shrink(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const side = 96, canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const crop = Math.min(bitmap.width, bitmap.height)
  canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, side, side)
  const url = canvas.toDataURL('image/webp', 0.85)
  if (url.length > LOGO_MAX_BYTES * 1.4) throw new Error('That picture is too big even made small. Try a simpler one.')
  return url
}

/** The workspace open here: what it is called and looks like, the accounts it uses, its backup repo. */
export function WorkspacePanel() {
  const ws = useCurrentWorkspace()
  const list = useWorkspaces() ?? []
  if (!ws) return null
  return (
    <SetSection id="workspace" title="Workspace" description={`Its projects, sign-ins and backup are its own. Switch or add one from ${onPhone() ? 'its mark at the top of a tab' : 'the top of the sidebar'}.`}>
      <Identity ws={ws} />
      <Accounts others={list.filter(w => w.id !== ws.id)} />
      <SetGroup title="Delete">
        <SetRow icon={<Trash2 size={16} />} title={`Delete ${ws.name} from this ${onPhone() ? 'phone' : 'computer'}`}
          hint={list.length > 1 ? 'Its backup repo and what it made in Google stay, so you can restore it here or on another computer.' : 'This is the only workspace. Make another one first.'}>
          <Button size="s" variant="danger" disabled={list.length < 2} icon={<Trash2 size={13} />}
            onClick={() => confirmAction(`Delete ${ws.name} here?`, `Its projects, tasks, notes, docs and sign-ins go from this ${onPhone() ? 'phone' : 'computer'}. Its backup repo on GitHub and its calendar and folders in Google stay. Changes not backed up yet are lost.`, 'Delete workspace',
              async () => { const next = list.find(w => w.id !== ws.id)!; await deleteWorkspace(ws.id); await openWorkspace(next.id) })}>Delete</Button>
        </SetRow>
      </SetGroup>
    </SetSection>
  )
}

function Identity({ ws }: { ws: Workspace }) {
  const [name, setName] = useState(ws.name)
  const [emoji, setEmoji] = useState(ws.logo.emoji ?? '')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { setName(ws.name); setEmoji(ws.logo.emoji ?? '') }, [ws.name, ws.logo.emoji])

  const save = async (patch: Parameters<typeof updateWorkspace>[1]) => {
    try { await updateWorkspace(ws.id, patch) } catch (e) { toast((e as Error).message, 'error') }
  }
  const rename = async () => {
    const next = name.trim()
    if (!next || next === ws.name) { setName(ws.name); return }
    setBusy(true)
    try {
      await updateWorkspace(ws.id, { name: next })
      // The backup repo and Google's names follow; neither is needed for anything to keep working.
      const repo = await renameBackupRepo().catch(e => ({ renamed: null, error: (e as Error).message }))
      await followWorkspaceName(ws.name, next).catch(() => {})
      toast(repo.error ?? (repo.renamed ? `Renamed. The backup repo is now ${repo.renamed}.` : 'Renamed.'), repo.error ? 'error' : undefined)
    } catch (e) { toast((e as Error).message, 'error'); setName(ws.name) } finally { setBusy(false) }
  }
  const upload = async (f: File | undefined) => {
    if (!f) return
    try { await save({ logo: { emoji: ws.logo.emoji ?? null, image: await shrink(f) } }) } catch (e) { toast((e as Error).message, 'error') }
  }

  return (
    <SetGroup>
      <SetRow icon={<Type size={16} />} title="Name" hint="Renaming it renames its backup repo on GitHub, and its calendar, folder and labels in Google.">
        <form className="ws-name-form" onSubmit={e => { e.preventDefault(); void rename() }}>
          <Input size="s" aria-label="Workspace name" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
          {name.trim() !== ws.name && <Button size="s" type="submit" variant="primary" loading={busy} icon={<Check size={13} />}>Save</Button>}
        </form>
      </SetRow>
      <SetRow icon={<WorkspaceMark ws={ws} />} title="Logo" hint="A picture, an emoji, or the first letter of the name on its colour.">
        <Input size="s" aria-label="Emoji" placeholder="Emoji" wrapperClassName="ws-emoji" leading={<Smile size={13} />} value={emoji}
          onChange={e => setEmoji([...e.target.value.trim()].slice(0, 2).join(''))} onBlur={() => { if (emoji !== (ws.logo.emoji ?? '')) void save({ logo: { emoji, image: ws.logo.image ?? null } }) }} />
        <input ref={file} type="file" accept="image/*" hidden onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} />
        <Button size="s" icon={<ImageUp size={13} />} onClick={() => file.current?.click()}>{ws.logo.image ? 'Change picture' : 'Picture'}</Button>
        {(ws.logo.image || ws.logo.emoji) && <Button size="s" variant="ghost" icon={<X size={13} />} onClick={() => { setEmoji(''); void save({ logo: {} }) }}>Clear</Button>}
      </SetRow>
      <SetRow icon={<Palette size={16} />} title="Colour" hint="Behind its letter or emoji, so the workspaces are told apart at a glance.">
        <div className="ws-swatches" role="radiogroup" aria-label="Colour">
          {WORKSPACE_COLORS.map(c => (
            <button key={c} type="button" role="radio" aria-checked={ws.color === c} aria-label={c} className="ws-swatch" style={{ background: workspaceColor({ color: c }) }} onClick={() => save({ color: c })}>
              {ws.color === c && <Check size={12} />}
            </button>
          ))}
        </div>
      </SetRow>
    </SetGroup>
  )
}

function Accounts({ others }: { others: Workspace[] }) {
  const auth = useAuth()
  const google = useGoogle()
  const backup = useLiveQuery(() => db.backup.get('backup'), [])
  const [sharedWith, setShared] = useState<string | null>(null)
  useEffect(() => { void authSharedWith(currentWorkspace()).then(setShared) }, [auth?.login])
  const sharer = others.find(w => w.id === sharedWith)
  return (
    <SetGroup title="Accounts">
      <SetRow icon={<Github size={16} />} title={auth ? `@${auth.login}` : 'GitHub'} hint={sharer ? `The same sign-in as ${sharer.name}: signing out here leaves ${sharer.name} signed in.` : 'Its own sign-in. Change it under GitHub.'} />
      <SetRow icon={<Mail size={16} />} title={google?.email ?? 'Google'} hint={google ? `${google.services.length} service${google.services.length === 1 ? '' : 's'} connected. Change them under Google.` : 'Not connected. Connect it under Google.'} />
      {backup && (
        <SetRow icon={<Archive size={16} />} title={<a className="set-link mono" href={`https://github.com/${backup.owner}/${backup.repo}`} target="_blank" rel="noreferrer">{backup.owner}/{backup.repo}<ExternalLink size={12} /></a>}
          hint={backup.branch.startsWith(WORKSPACE_BRANCH) ? `Its backup repo, shared with other workspaces: it backs up to its own branch, ${backup.branch}. Change it under Backup.` : 'Its backup repo. Change it under Backup.'} />
      )}
      {others.length > 0 && <SetNote>The other workspaces back up and send notifications while this one is open.</SetNote>}
    </SetGroup>
  )
}

