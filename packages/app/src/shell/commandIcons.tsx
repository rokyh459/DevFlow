import React from 'react'
import { Archive, ArrowRight, BadgeCheck, Braces, CalendarPlus, CircleDot, Code2, Container, Database, FileSpreadsheet, FileText, Flag, FolderKanban, FolderPlus, GitBranch, GitPullRequest, GraduationCap, Handshake, HardDrive, Boxes, Keyboard, Layers, ListTodo, Mail, Moon, NotebookPen, Package, PanelLeft, Plus, Repeat, Settings, SquareKanban, StickyNote, Tag, Timer, TrendingDown, TrendingUp, ArrowLeftRight, Undo2, Zap, type LucideIcon } from 'lucide-react'

const ICONS: Record<string, LucideIcon> = {
  undo: Undo2, sidebar: PanelLeft, 'edit-sidebar': PanelLeft, shortcuts: Keyboard, focus: Timer, sync: Archive, theme: Moon, create: Plus,
  'new.task': ListTodo, 'new.note': StickyNote, 'new.doc': FileText, 'new.snippet': Code2, 'new.project': FolderKanban, 'new.phase': Layers, 'new.milestone': Flag, 'new.folder': FolderPlus, 'new.handoff': Handshake,
  'new.habit': Repeat, 'new.routine': Repeat, 'new.template': Repeat, 'new.block': Timer, 'new.expense': TrendingDown, 'new.income': TrendingUp, 'new.transfer': ArrowLeftRight, 'new.journal': NotebookPen, 'new.event': CalendarPlus, 'new.mail': Mail, 'new.gdoc': FileText, 'new.gsheet': FileSpreadsheet,
  'new.issue': CircleDot, 'new.pull': GitPullRequest, 'new.branch': GitBranch, 'new.tag': Tag, 'new.release': Package, 'new.repo': BadgeCheck, 'new.gist': Braces, 'new.board': SquareKanban, 'new.skill': GraduationCap,
  'new.database': Database, 'new.cache': Container, 'new.storage': HardDrive, 'new.status': CircleDot, 'new.workspace': Boxes,
}
export function CommandIcon({ id, size = 15 }: { id: string; size?: number }) {
  const Icon = ICONS[id] ?? (id.startsWith('go.') ? ArrowRight : id.startsWith('settings.') ? Settings : id.startsWith('new.') ? Plus : Zap)
  return <Icon size={size} />
}
