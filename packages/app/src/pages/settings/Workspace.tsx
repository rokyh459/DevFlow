import React, { useEffect, useRef, useState } from 'react'
import { onPhone } from '@devflow/kit/routing/surface'
import { Check, Github, ImageUp, Mail, Palette, Plus, Smile, Trash2, Type, X } from 'lucide-react'
import { deleteWorkspace, isOwnColor, updateWorkspace, WORKSPACE_COLORS, workspaceColor, workspaceInk, type Workspace } from '@devflow/core/workspace/registry'
import { makeLogo } from '@devflow/core/media/logo'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { backend } from '@devflow/backend'
import { screens } from '../../backend'
import { followWorkspaceName } from '@devflow/core/google/rename'
import { authSharedWith } from '@devflow/core/session'
import { useAuth } from '@devflow/kit/data/format'
import { useGoogle } from '@devflow/kit/google/google'
import { useUi } from '@devflow/kit/data/state'
import { openWorkspace, useCurrentWorkspace, useWorkspaces } from '@devflow/kit/workspace/workspace'
import { WorkspaceMark } from '@devflow/kit/workspace/WorkspaceMark'
import { Button, ColorPicker, Input, Popover } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { askWhere } from './askWhere'
import { StatusSettings } from './Statuses'
import { isOn } from '@devflow/core/modules/flags'

const toast = (text: string, tone?: 'error') => useUi.getState().toast({ text, ...(tone ? { tone } : {}) })

/** The workspace open here: what it is called and looks like, the accounts it uses, its backup repo. */
export function WorkspacePanel() {
  const ws = useCurrentWorkspace()
  const list = useWorkspaces() ?? []
  if (!ws) return null
  return (
    <SetSection id="workspace" title="General">
      <Identity ws={ws} />
      <Accounts others={list.filter(w => w.id !== ws.id)} />
      <StatusSettings />
      <SetGroup title="Delete">
        <SetRow id="delete-workspace" icon={<Trash2 size={16} />} title={`Delete ${ws.name}`} hint={list.length > 1 ? undefined : 'This is your only workspace.'}>
          <Button size="s" variant="danger" disabled={list.length < 2} icon={<Trash2 size={13} />}
            onClick={() => void askWhere({
              title: `Delete ${ws.name}?`, submitLabel: 'Delete workspace', description: 'Google files stay.',
              here: `Everything in it leaves this ${onPhone() ? 'phone' : 'computer'}. Its GitHub backup and Google files stay. Changes not backed up yet are lost.`,
              remove: async everywhere => {
                const next = list.find(w => w.id !== ws.id)!
                if (everywhere) await backend.deleteEverywhere!()
                await deleteWorkspace(ws.id)
                await openWorkspace(next.id)
              },
            })}>Delete</Button>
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
  const own = isOwnColor(ws.color)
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
      const repo = await backend.workspaceRenamed().catch(e => ({ renamed: null, error: (e as Error).message }))
      await followWorkspaceName(ws.name, next).catch(() => {})
      toast(repo.error ?? (repo.renamed ? `Renamed. The backup repo is now ${repo.renamed}.` : 'Renamed.'), repo.error ? 'error' : undefined)
    } catch (e) { toast((e as Error).message, 'error'); setName(ws.name) } finally { setBusy(false) }
  }
  const upload = async (f: File | undefined) => {
    if (!f) return
    try { await save({ logo: { emoji: ws.logo.emoji ?? null, image: await makeLogo(f) } }) } catch (e) { toast((e as Error).message, 'error') }
  }

  return (
    <SetGroup>
      <SetRow id="workspace-name" icon={<Type size={16} />} title="Name" hint="Also renames its backup repo and Google calendar.">
        <form className="ws-name-form" data-clean={name.trim() === ws.name || undefined} onSubmit={e => { e.preventDefault(); void rename() }}>
          <Input size="s" aria-label="Workspace name" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
          {name.trim() !== ws.name && <Button size="s" type="submit" variant="primary" loading={busy} icon={<Check size={13} />}>Save</Button>}
        </form>
      </SetRow>
      <SetRow id="workspace-logo" icon={<WorkspaceMark ws={ws} />} title="Logo">
        <Input size="s" aria-label="Emoji" placeholder="Emoji" wrapperClassName="ws-emoji" leading={<Smile size={13} />} value={emoji}
          onChange={e => setEmoji([...e.target.value.trim()].slice(0, 2).join(''))} onBlur={() => { if (emoji !== (ws.logo.emoji ?? '')) void save({ logo: { emoji, image: ws.logo.image ?? null } }) }} />
        <input ref={file} type="file" accept="image/*" hidden onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} />
        <Button size="s" icon={<ImageUp size={13} />} onClick={() => file.current?.click()}>{ws.logo.image ? 'Change picture' : 'Picture'}</Button>
        {(ws.logo.image || ws.logo.emoji) && <Button size="s" variant="ghost" icon={<X size={13} />} onClick={() => { setEmoji(''); void save({ logo: {} }) }}>Clear</Button>}
      </SetRow>
      <SetRow id="workspace-colour" icon={<Palette size={16} />} title="Colour">
        <div className="ws-swatches" role="radiogroup" aria-label="Colour">
          {WORKSPACE_COLORS.map(c => (
            <button key={c} type="button" role="radio" aria-checked={ws.color === c} aria-label={c} className="ws-swatch" style={{ background: workspaceColor({ color: c }) }} onClick={() => save({ color: c })}>
              {ws.color === c && <Check size={12} />}
            </button>
          ))}
          <Popover label="Custom colour" placement="bottom-end" whole className="color-pop" trigger={t => (
            <button {...t} type="button" className="swatch custom" data-chosen={own || undefined} data-ink={workspaceInk(ws)} style={{ '--swatch': ws.color } as React.CSSProperties}
              aria-label={`Custom colour${own ? `, ${ws.color}` : ''}`} title="Another colour">{own ? <Check size={12} strokeWidth={3} /> : <Plus size={12} strokeWidth={3} />}</button>
          )}><ColorPicker value={own ? ws.color : ''} onChange={c => save({ color: c })} /></Popover>
        </div>
      </SetRow>
    </SetGroup>
  )
}

const BackendRows = React.lazy(() => screens.workspaceRows().then(C => ({ default: C })))

function Accounts({ others }: { others: Workspace[] }) {
  const auth = useAuth()
  const google = useGoogle()
  const [sharedWith, setShared] = useState<string | null>(null)
  useEffect(() => { void authSharedWith(currentWorkspace()).then(setShared) }, [auth?.login])
  const sharer = others.find(w => w.id === sharedWith)
  return (
    <SetGroup id="workspace-accounts" title="Accounts">
      <SetRow icon={<Github size={16} />} title={auth ? `@${auth.login}` : 'GitHub'} hint={sharer ? `Same sign-in as ${sharer.name}` : ''} />
      {isOn('google') && <SetRow icon={<Mail size={16} />} title={google?.email ?? 'Google'} hint={google ? `${google.services.length} service${google.services.length === 1 ? '' : 's'} connected` : 'Not connected'} />}
      <React.Suspense fallback={null}><BackendRows /></React.Suspense>
    </SetGroup>
  )
}

