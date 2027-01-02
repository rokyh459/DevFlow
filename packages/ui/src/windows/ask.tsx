import { TriangleAlert } from 'lucide-react'
import { Button } from '../Button'
import { closers, hasDraft, findWindow, openWindow, asking, closeWindow, frontOf, useWindows } from './store'
import { WindowForm } from './form'

/** The person wants it closed: asks first when something typed would be lost. */
export function askToClose(id: string) {
  const own = closers.get(id)
  if (own) own()
  else if (hasDraft(id)) openWindow(close => <CloseQuestion id={id} close={close} />, { id: asking(id), icon: <TriangleAlert size={16} />, private: findWindow(id)?.private })
  else closeWindow(id)
}
/** The phone's Back: asks the window in front to close. False: none is open. */
export function closeFront() {
  const front = frontOf(useWindows.getState().list)
  if (front) askToClose(front.id)
  return !!front
}

function CloseQuestion({ id, close }: { id: string; close: () => void }) {
  const name = useWindows(s => s.list.find(w => w.id === id)?.name)
  return (
    <WindowForm question title={`Close “${name || 'this window'}”?`} description="What you typed will be lost. Minimize to keep it."
      footer={<><Button variant="ghost" data-autofocus onClick={close}>Cancel</Button><Button variant="danger" solid onClick={() => closeWindow(id)}>Close and lose it</Button></>} />
  )
}
