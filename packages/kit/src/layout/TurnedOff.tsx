import { Blocks } from 'lucide-react'
import { MODULE, ownerOf } from '@devflow/core/modules/catalog'
import { ButtonLink, EmptyState } from '@devflow/ui'
import { href } from '../routing/router'
import { Page } from './Page'

/** In place of what belongs to a module that is off. */
export const ModuleOff = ({ label }: { label: string }) => (
  <EmptyState art="missing" title={`${label} is turned off`} actions={<ButtonLink variant="primary" href={href('settings/modules')}>Open Modules</ButtonLink>}>
    What you made with it is still here, and comes back when you turn it on.
  </EmptyState>
)

/** A page of a module that is off: an old link, or a bookmark. */
export function TurnedOff({ page }: { page: string }) {
  const label = MODULE.get(ownerOf('pages', page) ?? '')?.label ?? 'This page'
  return <Page title={label} icon={Blocks}><ModuleOff label={label} /></Page>
}
