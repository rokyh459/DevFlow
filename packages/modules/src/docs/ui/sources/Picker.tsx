import type { ComponentProps } from 'react'
import { sources } from '@devflow/core/local/sources'
import { HelperSetup } from '@devflow/kit/computer/HelperSetup'
import { PathPicker } from '@devflow/kit/computer/PathPicker'
import { useHelper } from '@devflow/kit/computer/shared'
import { WindowForm } from '@devflow/ui'

/** Files and folders of this computer, or how to get the helper that lists them. */
export function Picker(props: Omit<ComponentProps<typeof PathPicker>, 'browse'>) {
  const { helper, check } = useHelper()
  if (helper.state === 'ready' || helper.state === 'checking') return <PathPicker {...props} browse={sources.browse} />
  return <WindowForm title={props.title} onClose={props.close}><HelperSetup helper={helper} check={check} /></WindowForm>
}
