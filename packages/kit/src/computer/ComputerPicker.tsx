import type { ComponentProps } from 'react'
import { WindowForm } from '@devflow/ui'
import { HelperSetup } from './HelperSetup'
import { PathPicker } from './PathPicker'
import { useHelper } from './shared'

/** Files and folders of this computer, or how to get the helper that lists them. */
export function ComputerPicker(props: ComponentProps<typeof PathPicker>) {
  const { helper, check } = useHelper()
  if (helper.state === 'ready' || helper.state === 'checking') return <PathPicker {...props} />
  return <WindowForm title={props.title} onClose={props.close}><HelperSetup helper={helper} check={check} /></WindowForm>
}
