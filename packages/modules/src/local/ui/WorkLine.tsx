import React, { useRef } from 'react'
import { Check, Circle, CircleX, ScrollText, X } from 'lucide-react'
import type { LocalCompose } from '@devflow/core/local/client'
import { Button, Fold, IconButton } from '@devflow/ui'
import { openScriptLog, openUpLog } from './Services'
import { cancelWork, type Step, type Work } from './work'

const label = (step: Step, work: Work) => (step === 'containers' ? 'Containers' : step === 'ready' ? 'Ready' : work.script!.name)

/** Under the folder's name while Start work goes on: its steps, and what it waits for or why it couldn't go on. */
export function WorkLine({ folder, work, compose, again }: { folder: string; work: Work | undefined; compose?: LocalCompose; again: () => void }) {
  // What it said last stays while it closes.
  const last = useRef(work), shown = work?.steps.length ? work : last.current
  if (work?.steps.length) last.current = work
  const at = shown ? shown.steps.indexOf(shown.at) : 0, script = shown?.at === 'script' && shown.script, up = shown?.at === 'containers' && compose?.file && compose.up
  return (
    <Fold open={!!work?.steps.length}>
      {shown && <div className="work-line">
        <ol aria-label="Starting work">{shown.steps.map((step, i) => {
          const is = i < at ? 'done' : i > at ? 'next' : shown.error ? 'failed' : 'now'
          return <li key={step} data-is={is} aria-current={i === at ? 'step' : undefined}>{is === 'done' ? <Check aria-hidden="true" /> : is === 'now' ? <span className="spinner" aria-hidden="true" /> : is === 'failed' ? <CircleX aria-hidden="true" /> : <Circle aria-hidden="true" />}{label(step, shown)}</li>
        })}</ol>
        <p role={shown.error ? 'alert' : 'status'}>{shown.error ?? shown.note}</p>
        <div className="work-do">
          {(script || up) && <Button size="s" icon={<ScrollText size={12} />} onClick={() => (script ? openScriptLog(folder, script, again) : openUpLog(folder, compose!.file!, up || compose!.up!, again))}>Log</Button>}
          {shown.error && <IconButton small label="Dismiss" onClick={() => void cancelWork(folder)}><X size={14} /></IconButton>}
        </div>
      </div>}
    </Fold>
  )
}
